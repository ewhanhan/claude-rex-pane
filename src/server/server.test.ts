import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { z } from "zod";

const LOOPBACK = "127.0.0.1";
const SWITCHED = "HTTP/1.1 101 Switching Protocols\r\n\r\n";
const PAGE = '<script type="application/json" id="appearance"></script>';

const greeting = z.object({ url: z.string() });
const remembered = z.object({ id: z.string().nullable(), key: z.string() });

const start = async (folder: string) => {
  const child = spawn(
    process.execPath,
    [
      path.join(import.meta.dirname, "server.ts"),
      path.join(folder, "page"),
      path.join(folder, "data"),
    ],
    {
      env: { ...process.env, REX_SOCKET: path.join(folder, "rex.sock") },
      stdio: ["pipe", "pipe", "ignore"],
    }
  );

  const lines = await once(createInterface(child.stdout), "line");
  const { url } = greeting.parse(JSON.parse(lines.join("")));
  const { hash, origin, port } = new URL(url);
  const token = new URLSearchParams(hash.slice(1)).get("token") ?? "";

  return { child, origin, token, port: Number(port) };
};

type Running = Awaited<ReturnType<typeof start>>;

const firstLine = async (port: number, ...lines: readonly string[]) => {
  const socket = connect(port, LOOPBACK);
  socket.write([...lines, "", ""].join("\r\n"));
  let received = "";

  for await (const chunk of socket) {
    received += String(chunk);

    if (received.includes("\r\n")) {
      break;
    }
  }

  return received.split("\r\n")[0] ?? "";
};

const upgrade = async (
  { origin, port, token }: Running,
  route = `/api/control?token=${token}`
) =>
  await firstLine(
    port,
    `GET ${route} HTTP/1.1`,
    `Host: ${new URL(origin).host}`,
    `Origin: ${origin}`,
    "Connection: Upgrade",
    "Upgrade: websocket",
    "Cookie: secret=1"
  );

const isServing = async ({ port }: Running) => {
  const response = await fetch(`http://${LOOPBACK}:${port}/`);

  return response.ok;
};

const askSession = async (
  { port, token }: Running,
  method: "GET" | "PUT",
  values: Readonly<Record<string, string>>
) => {
  const query = new URLSearchParams({ token, ...values }).toString();

  return await fetch(`http://${LOOPBACK}:${port}/session?${query}`, { method });
};

const recall = async (server: Running, cwd: string) => {
  const response = await askSession(server, "GET", { cwd });

  return remembered.parse(await response.json());
};

describe("the page server", () => {
  const handshakes: string[] = [];

  const rex = createServer((socket) => {
    socket.on("error", () => {
      socket.destroy();
    });
    socket.once("data", (chunk) => {
      handshakes.push(String(chunk));
      socket.write(SWITCHED);
    });
  });

  let folder = "";
  let server: Running;
  let neighbor: Running;

  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "rex-pane-test-"));
    await mkdir(path.join(folder, "page"));
    await writeFile(path.join(folder, "page", "index.html"), PAGE);
    rex.listen(path.join(folder, "rex.sock"));
    await once(rex, "listening");
    [server, neighbor] = await Promise.all([start(folder), start(folder)]);
  });

  afterAll(async () => {
    server.child.kill();
    neighbor.child.kill();
    rex.close();
    await rm(folder, { recursive: true });
  });

  it("refuses an address it cannot read, and keeps running", async () => {
    await expect(
      firstLine(server.port, "GET // HTTP/1.1", "Host: x")
    ).resolves.toBe("HTTP/1.1 404 Not Found");
    await expect(upgrade(server, "//")).resolves.toBe("HTTP/1.1 403 Forbidden");
    await expect(isServing(server)).resolves.toBeTruthy();
  });

  it("keeps running when a refused client hangs up", async () => {
    const socket = connect(server.port, LOOPBACK);
    await once(socket, "connect");
    socket.write(
      "GET /api/control HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n"
    );
    socket.resetAndDestroy();
    await once(socket, "close");

    await expect(isServing(server)).resolves.toBeTruthy();
  });

  it("leaves no address of its port to another program", async () => {
    const other = createServer().listen(server.port, "::1");
    const listening = once(other, "listening");

    await expect(listening).rejects.toThrow("EADDRINUSE");
  });

  it("lets nobody reach Rex without the token, origin and path", async () => {
    const stranger = { ...server, origin: "http://example.com" };
    const before = handshakes.length;

    const answers = await Promise.all([
      upgrade(server, "/api/control?token=no"),
      upgrade(server, `/other?token=${server.token}`),
      upgrade(stranger),
    ]);

    expect(new Set(answers)).toStrictEqual(new Set(["HTTP/1.1 403 Forbidden"]));
    expect(handshakes).toHaveLength(before);
  });

  it("joins its page to Rex without passing on secrets", async () => {
    await expect(upgrade(server)).resolves.toContain("101");

    const handshake = handshakes.at(-1) ?? "";

    expect(handshake).toContain("GET /api/control HTTP/1.1");
    expect(handshake).not.toContain(server.token);
    expect(handshake).not.toContain("secret=1");
  });

  it("shares each folder's session with other page servers", async () => {
    const id = "session:1";
    const { status } = await askSession(server, "PUT", { cwd: "/a/app", id });
    const own = await recall(neighbor, "/a/app");
    const twin = await recall(neighbor, "/b/a/app");

    expect(status).toBe(204);
    expect(own.id).toBe(id);
    expect(twin.id).toBeNull();
    expect(twin.key).not.toBe(own.key);
  });

  it("tells and changes no session without the token", async () => {
    const stranger = { ...server, token: "no" };
    const cwd = "/kept";
    const change = await askSession(stranger, "PUT", { cwd, id: "session:9" });
    const look = await askSession(stranger, "GET", { cwd });

    expect(change.status).toBe(403);
    expect(look.status).toBe(403);
    await expect(recall(server, cwd)).resolves.toMatchObject({ id: null });
  });
});
