import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vite-plus/test";

import { isColorAnswer, silenceReplies } from "./replies.ts";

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

describe(isColorAnswer, () => {
  it.each([
    "\u001B]4;1;rgb:ffff/5d5d/5757\u001B\\",
    "\u001B]4;255;rgb:eeee/eeee/e6e6\u001B\\",
    "\u001B]10;rgb:f7f7/f7f7/eeee\u001B\\",
    "\u001B]11;rgb:2727/2a2a/3838\u001B\\",
    "\u001B]12;rgb:f7f7/f7f7/eeee\u001B\\",
  ])("finds the answer %j", (answer) => {
    expect(isColorAnswer(answer)).toBeTruthy();
  });

  it.each([
    { data: "a", name: "a letter" },
    { data: "\u001B", name: "Escape" },
    { data: "\u001B]", name: "Alt with a bracket" },
    { data: "\u001B[A", name: "an arrow key" },
    { data: "\u001B[<0;12;8M", name: "a click" },
    { data: "11;rgb:2727/2a2a/3838", name: "pasted text about a color" },
    {
      data: "\u001B[200~\u001B]11;rgb:2727/2a2a/3838\u001B\\\u001B[201~",
      name: "a bracketed paste of an answer",
    },
  ])("lets $name through", ({ data }) => {
    expect(isColorAnswer(data)).toBeFalsy();
  });
});
