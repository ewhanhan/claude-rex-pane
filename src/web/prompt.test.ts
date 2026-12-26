import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vite-plus/test";

import { onPromptRedraw } from "./prompt.ts";

const PROMPT = "\u001B]133;A\u0007~/dev\r\n> \u001B]133;B\u0007";
const COMMAND_START = "\u001B]133;C\u0007";
const COMMAND_END = "\u001B]133;D;0\u0007";

const watched = () => {
  const terminal = new Terminal({ allowProposedApi: true });
  const counts = { redraws: 0 };

  onPromptRedraw(terminal, () => {
    counts.redraws += 1;
  });

  const write = async (data: string) => {
    const { promise, resolve } = Promise.withResolvers<null>();
    terminal.write(data, () => {
      resolve(null);
    });
    await promise;
  };

  return { counts, terminal, write };
};

describe(onPromptRedraw, () => {
  it("reports a prompt that the shell draws again after a resize", async () => {
    const { counts, terminal, write } = watched();

    await write(PROMPT);
    terminal.resize(60, 24);
    await write(PROMPT);

    expect(counts.redraws).toBe(1);
  });

  it("reports it when the pane never saw the prompt being drawn", async () => {
    const { counts, terminal, write } = watched();

    terminal.resize(60, 24);
    await write(PROMPT);

    expect(counts.redraws).toBe(1);
  });

  it("reports each resize once", async () => {
    const { counts, terminal, write } = watched();

    terminal.resize(60, 24);
    await write(PROMPT + PROMPT);
    terminal.resize(90, 24);
    await write(PROMPT);

    expect(counts.redraws).toBe(2);
  });

  it("ignores a new prompt when nothing was resized", async () => {
    const { counts, write } = watched();

    await write(PROMPT + COMMAND_START + COMMAND_END + PROMPT);

    expect(counts.redraws).toBe(0);
  });

  it("ignores the next prompt once a fresh copy has replaced the screen", async () => {
    const { counts, terminal, write } = watched();

    terminal.resize(60, 24);
    await write(`\u001Bc${PROMPT}`);

    expect(counts.redraws).toBe(0);
  });

  it("ignores the next prompt when the resize came during a command", async () => {
    const { counts, terminal, write } = watched();

    await write(PROMPT + COMMAND_START);
    terminal.resize(60, 24);
    await write(COMMAND_END + PROMPT);

    expect(counts.redraws).toBe(0);
  });
});
