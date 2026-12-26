import { once } from "node:events";
import type { Server } from "node:http";

import { z } from "zod";

import { systemError } from "./errors.ts";

const boundAddress = z.object({ port: z.number() });
const NO_IPV6 = new Set(["EADDRNOTAVAIL", "EAFNOSUPPORT"]);

const listen = async (server: Server, host: string, port: number) => {
  server.listen(port, host);
  await once(server, "listening");
};

/**
 * Browsers try both loopback addresses for a `.localhost` name, so another
 * program could answer on the one left free and read the page's token.
 */
export const listenOnLoopback = async (
  create: () => Server
): Promise<number> => {
  const server = create();
  await listen(server, "127.0.0.1", 0);
  const { port } = boundAddress.parse(server.address());

  try {
    await listen(create(), "::1", port);
  } catch (error) {
    const { code } = systemError.parse(error);

    if (code === "EADDRINUSE") {
      server.close();

      return await listenOnLoopback(create);
    }

    if (!NO_IPV6.has(code)) {
      throw error;
    }
  }

  return port;
};
