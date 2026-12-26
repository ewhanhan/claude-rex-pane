import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Remembered } from "../shared/page-protocol.ts";
import { systemError } from "./errors.ts";

const keyOf = (cwd: string) => createHash("sha256").update(cwd).digest("hex");

export const createSessions = (folder: string) => {
  const fileOf = (cwd: string) => path.join(folder, `${keyOf(cwd)}.session`);

  const readId = async (cwd: string) => {
    try {
      return await readFile(fileOf(cwd), "utf-8");
    } catch (error) {
      if (systemError.safeParse(error).data?.code === "ENOENT") {
        return null;
      }

      throw error;
    }
  };

  return {
    recall: async (cwd: string) =>
      ({
        id: await readId(cwd),
        key: keyOf(cwd),
      }) satisfies Remembered,
    remember: async (cwd: string, id: string) => {
      await mkdir(folder, { recursive: true });
      await writeFile(fileOf(cwd), id);
    },
  };
};
