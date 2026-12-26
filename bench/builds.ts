import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { createInterface } from "node:readline";

import { addressFor, greetingSchema } from "../src/shared/page-protocol.ts";

export const startBuild = async (folder: string) => {
  const server = spawn(
    process.execPath,
    [path.join(folder, "server.js"), path.join(folder, "page")],
    { stdio: ["pipe", "pipe", "inherit"] }
  );

  const lines = await once(createInterface(server.stdout), "line");
  const greeting = greetingSchema.parse(JSON.parse(lines.join("")));

  return {
    name: path.basename(folder),
    addressOf: (label: string, cwd: string) =>
      addressFor(greeting, { cwd, label }),
    stop: () => {
      server.kill();
    },
  };
};

export type Build = Awaited<ReturnType<typeof startBuild>>;
