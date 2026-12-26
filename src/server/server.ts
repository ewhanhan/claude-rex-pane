import { randomBytes, timingSafeEqual } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { connect } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import type { Duplex } from "node:stream";

import { z } from "zod";

import { readAppearance } from "./appearance.ts";

const HOSTNAME = "rex.localhost";
const LOOPBACK = "127.0.0.1";
const UPSTREAM_PATHS = new Set(["/api/control", "/api/data"]);

const DROPPED_HEADERS = new Set([
  "cookie",
  "origin",
  "sec-websocket-extensions",
]);

const CONTENT_TYPES = new Map([
  [".css", "text/css"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript"],
  [".woff2", "font/woff2"],
]);

const APPEARANCE_START = '<script type="application/json" id="appearance">';
const EMPTY_APPEARANCE = `${APPEARANCE_START}</script>`;

const rexSocket =
  process.env["REX_SOCKET"] ??
  path.join(homedir(), "Library/Application Support/rex/server.sock");

const pageFolder =
  process.argv[2] ?? path.join(import.meta.dirname, "../../plugin/page");

const token = randomBytes(32).toString("base64url");

const loadPage = async () => {
  const entries = await readdir(pageFolder, {
    recursive: true,
    withFileTypes: true,
  });

  const files = entries.filter((entry) => entry.isFile());

  return new Map(
    await Promise.all(
      files.map(async (file) => {
        const location = path.join(file.parentPath, file.name);
        const route = location.slice(pageFolder.length);

        return [
          route === "/index.html" ? "/" : route,
          {
            body: await readFile(location),
            type:
              CONTENT_TYPES.get(path.extname(location)) ??
              "application/octet-stream",
          },
        ] as const;
      })
    )
  );
};

const isTokenValid = (given: string | null) => {
  const received = Buffer.from(given ?? "");
  const expected = Buffer.from(token);

  return (
    received.length === expected.length && timingSafeEqual(received, expected)
  );
};

const replayHandshake = (request: IncomingMessage, route: string) => {
  const headers = Object.entries(request.headersDistinct).flatMap(
    ([name, values]) =>
      DROPPED_HEADERS.has(name)
        ? []
        : (values ?? []).map((value) => `${name}: ${value}`)
  );

  return [`GET ${route} HTTP/1.1`, ...headers, "", ""].join("\r\n");
};

const refuse = (client: Duplex) => {
  client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
};

const boundAddress = z.object({ port: z.number() });
const page = await loadPage();
const server = createServer();

const readAppearanceText = async () =>
  JSON.stringify(await readAppearance()).replaceAll("<", String.raw`\u003c`);

let appearance = readAppearanceText();

const ownHost = () =>
  `${HOSTNAME}:${boundAddress.parse(server.address()).port}`;

const sendAppearance = async (response: ServerResponse) => {
  appearance = readAppearanceText();
  const body = await appearance;

  response
    .writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
      "X-Content-Type-Options": "nosniff",
    })
    .end(body);
};

const withAppearance = async (html: Buffer) => {
  const filled = `${APPEARANCE_START}${await appearance}</script>`;

  return html.toString().replace(EMPTY_APPEARANCE, () => filled);
};

const sendFile = async (
  { body, type }: { readonly body: Buffer; readonly type: string },
  response: ServerResponse
) => {
  const content = type.startsWith("text/html")
    ? await withAppearance(body)
    : body;

  response
    .writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'self'; connect-src 'self' ws://${ownHost()}; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'`,
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
    })
    .end(content);
};

server.on("request", (request: IncomingMessage, response: ServerResponse) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");

  if (request.method === "GET" && pathname === "/appearance.json") {
    void sendAppearance(response);

    return;
  }

  const file = request.method === "GET" ? page.get(pathname) : undefined;

  if (file === undefined) {
    response.writeHead(404).end("Not found");

    return;
  }

  void sendFile(file, response);
});

server.on(
  "upgrade",
  (request: IncomingMessage, client: Duplex, head: Buffer) => {
    const url = new URL(request.url ?? "/", "http://localhost");

    const isOwnPage = request.headers.origin === `http://${ownHost()}`;

    if (
      !(isOwnPage && UPSTREAM_PATHS.has(url.pathname)) ||
      !isTokenValid(url.searchParams.get("token"))
    ) {
      refuse(client);

      return;
    }

    const upstream = connect(rexSocket, () => {
      upstream.write(replayHandshake(request, url.pathname));
      upstream.write(head);
      client.pipe(upstream).pipe(client);
    });

    upstream.on("error", () => {
      client.destroy();
    });
    client.on("error", () => {
      upstream.destroy();
    });
  }
);

server.listen(0, LOOPBACK, () => {
  const url = `http://${ownHost()}/#token=${token}`;

  process.stdout.write(`${JSON.stringify({ url })}\n`);
});

process.stdin.on("end", () => {
  process.exit();
});

process.stdin.resume();
