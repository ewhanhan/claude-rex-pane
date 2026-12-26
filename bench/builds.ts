import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { createInterface } from "node:readline";

import { z } from "zod";

const greeting = z.object({ url: z.string() });

export const startBuild = async (folder: string) => {
  const server = spawn(
    process.execPath,
    [path.join(folder, "server.js"), path.join(folder, "page")],
    { stdio: ["pipe", "pipe", "inherit"] }
  );

  const lines = await once(createInterface(server.stdout), "line");
  const { url } = greeting.parse(JSON.parse(lines.join("")));

  return {
    name: path.basename(folder),
    addressOf: (label: string) =>
      `${url}&${new URLSearchParams({ label, cwd: process.cwd() }).toString()}`,
    stop: () => {
      server.kill();
    },
  };
};

export type Build = Awaited<ReturnType<typeof startBuild>>;
