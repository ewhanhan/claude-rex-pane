import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vite-plus/test";

import { silenceReplies } from "./replies.ts";

const QUESTIONS = [
  "\u001B[c",
  "\u001B[>c",
  "\u001B[5n",
  "\u001B[6n",
  "\u001B[?6n",
  "\u001B[4$p",
  "\u001B[?2026$p",
  "\u001BP$qm\u001B\\",
].join("");

const repliesFrom = async (isSilenced: boolean) => {
  const terminal = new Terminal({ allowProposedApi: true });
  const replies: string[] = [];

  if (isSilenced) {
    silenceReplies(terminal);
  }

  terminal.onData((data) => replies.push(data));

  const { promise, resolve } = Promise.withResolvers<null>();
  terminal.write(QUESTIONS, () => {
    resolve(null);
  });
  await promise;

  return replies;
};

describe(silenceReplies, () => {
  it("leaves every question for Rex to answer", async () => {
    await expect(repliesFrom(false)).resolves.not.toHaveLength(0);
    await expect(repliesFrom(true)).resolves.toStrictEqual([]);
  });
});
