import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vite-plus/test";

import { onTyped } from "./replies.ts";

const QUESTIONS = [
  "\u001B[c",
  "\u001B[>c",
  "\u001B[5n",
  "\u001B[6n",
  "\u001B[?6n",
  "\u001B[4$p",
  "\u001B[?2026$p",
  "\u001BP$qm\u001B\\",
];

const listen = () => {
  const xterm = new Terminal({ allowProposedApi: true });
  const reported: string[] = [];
  const typed: string[] = [];

  xterm.onData((data) => reported.push(data));
  onTyped(xterm, (data) => {
    typed.push(data);
  });

  const print = async (text: string) => {
    const { promise, resolve } = Promise.withResolvers<null>();
    xterm.write(text, () => {
      resolve(null);
    });
    await promise;
  };

  return { print, reported, typed, xterm };
};

describe(onTyped, () => {
  it.each(QUESTIONS)(
    "leaves the question %j for Rex to answer",
    async (question) => {
      const { print, reported, typed } = listen();
      await print(question);

      expect(reported).toHaveLength(1);
      expect(typed).toStrictEqual([]);
    }
  );

  it("reports what is typed between the questions of a program", async () => {
    const { print, typed, xterm } = listen();
    xterm.input("a");
    await print(QUESTIONS.join(""));
    xterm.input("b");
    await print(QUESTIONS.join(""));

    expect(typed).toStrictEqual(["a", "b"]);
  });

  it("reports typed text that looks like an answer", () => {
    const { typed, xterm } = listen();
    xterm.input("\u001B]11;rgb:2727/2a2a/3838\u001B\\");

    expect(typed).toHaveLength(1);
  });
});
