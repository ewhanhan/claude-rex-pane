import { randomBytes, timingSafeEqual } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { connect } from "node:net";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { Duplex } from "node:stream";

import { REX_HOST } from "../shared/host.ts";
import { greetingFor, ROUTES } from "../shared/page-protocol.ts";
import { REX_SOCKET } from "../shared/rex-socket.ts";
import { readAppearance } from "./appearance.ts";
import { listenOnLoopback } from "./loopback.ts";
import { createSessions } from "./sessions.ts";

const UPSTREAM_PATHS = new Set<string>([ROUTES.control, ROUTES.data]);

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

const rexSocket = process.env["REX_SOCKET"] ?? path.join(homedir(), REX_SOCKET);

const pageFolder =
  process.argv[2] ?? path.join(import.meta.dirname, "../../plugin/page");

const sessions = createSessions(
  process.argv[3] ?? path.join(tmpdir(), "rex-pane")
);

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

const readUrl = ({ url }: IncomingMessage) => {
  const full = `http://${REX_HOST}${url ?? "/"}`;

  return URL.canParse(full) ? new URL(full) : null;
};

const hostOf = ({ socket }: IncomingMessage) =>
  `${REX_HOST}:${socket.localPort}`;

const page = await loadPage();

const readAppearanceText = async () =>
  JSON.stringify(await readAppearance()).replaceAll("<", String.raw`\u003c`);

let appearance = readAppearanceText();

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
  host: string,
  response: ServerResponse
) => {
  const content = type.startsWith("text/html")
    ? await withAppearance(body)
    : body;

  response
    .writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'self'; connect-src 'self' ws://${host}; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'`,
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
    })
    .end(content);
};

const answerSession = async (
  method: string | undefined,
  values: URLSearchParams,
  response: ServerResponse
) => {
  const cwd = values.get("cwd") ?? "";
  const id = values.get("id") ?? "";

  if (!isTokenValid(values.get("token"))) {
    response.writeHead(403).end();
  } else if (method === "GET" && cwd !== "") {
    const body = JSON.stringify(await sessions.recall(cwd));

    response
      .writeHead(200, {
        "Cache-Control": "no-store",
        "Content-Type": "application/json",
      })
      .end(body);
  } else if (method === "PUT" && cwd !== "" && id !== "") {
    await sessions.remember(cwd, id);
    response.writeHead(204).end();
  } else {
    response.writeHead(400).end();
  }
};

const route = async (request: IncomingMessage, response: ServerResponse) => {
  const { method } = request;
  const url = readUrl(request);
  const file = method === "GET" ? page.get(url?.pathname ?? "") : undefined;

  if (url?.pathname === ROUTES.session) {
    await answerSession(method, url.searchParams, response);
  } else if (method === "GET" && url?.pathname === ROUTES.appearance) {
    await sendAppearance(response);
  } else if (file === undefined) {
    response.writeHead(404).end("Not found");
  } else {
    await sendFile(file, hostOf(request), response);
  }
};

const answer = async (request: IncomingMessage, response: ServerResponse) => {
  try {
    await route(request, response);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
};

const joinRex = (request: IncomingMessage, client: Duplex, head: Buffer) => {
  client.on("error", () => {
    client.destroy();
  });

  const url = readUrl(request);

  if (
    url === null ||
    !UPSTREAM_PATHS.has(url.pathname) ||
    request.headers.origin !== `http://${hostOf(request)}` ||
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
  client.on("close", () => {
    upstream.destroy();
  });
};

const port = await listenOnLoopback(() =>
  createServer((request, response) => {
    void answer(request, response);
  }).on("upgrade", joinRex)
);

const greeting = greetingFor(`http://${REX_HOST}:${port}`, token);

process.stdout.write(`${JSON.stringify(greeting)}\n`);

process.stdin.on("end", () => {
  process.exit();
});

process.stdin.resume();
