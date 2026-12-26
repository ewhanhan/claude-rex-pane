import { spawn } from "node:child_process";
import { once } from "node:events";
import { homedir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";

const REX = path.join(
  homedir(),
  "Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"
);

const rex = async (...args: readonly string[]) => {
  const child = spawn(REX, args, { stdio: ["ignore", "pipe", "pipe"] });

  const [output, problem] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, "close"),
  ]);

  if (child.exitCode !== 0) {
    throw new Error(problem.trim());
  }

  return output;
};

export const linesOf = (screen: string) =>
  screen
    .trimEnd()
    .split("\n")
    .map((line) => line.trimEnd());

export const runIn = async (session: string, command: string) => {
  await rex("send", "--submit", "-s", session, command);
};

export const interrupt = async (session: string) => {
  await rex("send", "-s", session, "\u0003");
};

export const readLines = async (session: string) =>
  linesOf(await rex("capture", "-s", session));

export const endSession = async (session: string) => {
  await Promise.allSettled([rex("session", "kill", session)]);
};
