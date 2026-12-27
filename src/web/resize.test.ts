import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vite-plus/test";

import { createResize } from "./resize.ts";

const opened = (columns: number, rows = 6) => {
  const xterm = new Terminal({
    rows,
    allowProposedApi: true,
    cols: columns,
    reflowCursorLine: true,
  });

  const { inOrder, resize } = createResize(xterm);

  const write = (data: string) => {
    inOrder(() => {
      xterm.write(data);
    });
  };

  const settle = async () => {
    const { promise, resolve } = Promise.withResolvers<null>();
    inOrder(() => {
      xterm.write("", () => {
        resolve(null);
      });
    });
    await promise;
  };

  const lines = async () => {
    await settle();
    const { active } = xterm.buffer;
    const joined: string[] = [];

    for (let row = 0; row < active.length; row += 1) {
      const line = active.getLine(row);
      const text = line?.translateToString(true) ?? "";

      if (line?.isWrapped === true) {
        joined.push(`${joined.pop() ?? ""}${text}`);
      } else {
        joined.push(text);
      }
    }

    return joined.join("\n").trimEnd().split("\n");
  };

  return { lines, resize, settle, write, xterm };
};

const TEXT = "abcdefghijklmnopqrstuvwxyz";

describe(createResize, () => {
  it.each([
    { columns: 30, name: "narrowed", to: 10 },
    { columns: 10, name: "widened", to: 30 },
    { columns: 30, name: "narrowed so that the text fills the row", to: 13 },
    { columns: 13, name: "widened when the text filled the row", to: 20 },
    { columns: 26, name: "widened when the text filled one row", to: 40 },
  ])("continues the cursor's line when $name", async ({ columns, to }) => {
    const { lines, resize, write } = opened(columns);

    write(TEXT);
    resize(to, 6);
    write("123");

    await expect(lines()).resolves.toStrictEqual([`${TEXT}123`]);
  });

  it.each([
    { columns: 30, to: 13 },
    { columns: 24, to: 20 },
    { columns: 17, to: 9 },
    { columns: 12, to: 31 },
  ])(
    "keeps the accent on each letter from $columns to $to columns",
    async ({ columns, to }) => {
      const { lines, resize, write } = opened(columns, 12);
      const text = "e\u0301a-o\u0302bc-n\u0303-u\u0308def.".repeat(4);

      write(text);
      resize(to, 12);

      await expect(lines()).resolves.toStrictEqual([text]);
    }
  );

  it.each([5, 6, 7, 9, 11])(
    "continues wide characters at %i columns",
    async (columns) => {
      const { lines, resize, write } = opened(30);

      write("漢字漢字漢字漢字");
      resize(columns, 6);
      write("ab");
      resize(30, 6);
      write("cd");

      await expect(lines()).resolves.toStrictEqual(["漢字漢字漢字漢字abcd"]);
    }
  );

  it("keeps a cursor that is inside the text on the same character", async () => {
    const { lines, resize, write } = opened(30);

    write(`${TEXT}\u001B[6D`);
    resize(9, 6);
    write("U");

    await expect(lines()).resolves.toStrictEqual([TEXT.replace("u", "U")]);
  });

  it("continues the last line when the screen is full", async () => {
    const { lines, resize, write } = opened(30, 3);

    write(`one\r\ntwo\r\nthree\r\n${TEXT}`);
    resize(13, 3);
    write("123");

    await expect(lines()).resolves.toStrictEqual([
      "one",
      "two",
      "three",
      `${TEXT}123`,
    ]);
  });

  it("continues a full row after widening with long lines above", async () => {
    const { lines, resize, write } = opened(6);
    const long = TEXT.repeat(2).slice(0, 35);

    write(`${long}\r\n${long}\r\n${long}`);
    resize(7, 6);
    write("123");

    await expect(lines()).resolves.toStrictEqual([long, long, `${long}123`]);
  });

  it("keeps the order of output and resizes that arrive together", async () => {
    const { lines, resize, write, xterm } = opened(30);

    write(TEXT);
    resize(10, 6);
    write("1");
    resize(20, 6);
    resize(8, 6);
    write("2");

    await expect(lines()).resolves.toStrictEqual([`${TEXT}12`]);
    expect(xterm.cols).toBe(8);
  });

  it("reads output that came before a resize at the old width", async () => {
    const { resize, settle, write, xterm } = opened(30);

    write("\u001B[999CX\u001B[1;1H");
    resize(40, 6);
    await settle();

    expect(xterm.buffer.active.getLine(0)?.translateToString(true)).toBe(
      `${" ".repeat(29)}X`
    );
  });

  it("continues a full row when only the height changes", async () => {
    const { lines, resize, write } = opened(13);

    write(TEXT);
    resize(13, 9);
    write("123");

    await expect(lines()).resolves.toStrictEqual([`${TEXT}123`]);
  });

  it("leaves the cursor of a full-screen program alone", async () => {
    const { resize, settle, write, xterm } = opened(10);

    write(`\u001B[?1049h${TEXT}`);
    resize(30, 6);
    await settle();

    expect(xterm.buffer.active.cursorX).toBe(6);
    expect(xterm.buffer.active.cursorY).toBe(2);
  });

  it("keeps the cursor in place when only the height changes", async () => {
    const { resize, settle, write, xterm } = opened(30);

    write(`${TEXT}\u001B[3;5H`);
    resize(30, 9);
    await settle();

    expect(xterm.buffer.active.cursorX).toBe(4);
    expect(xterm.buffer.active.cursorY).toBe(2);
  });

  it("does nothing after the terminal is closed", async () => {
    const { resize, write, xterm } = opened(30);
    const { promise, resolve } = Promise.withResolvers<null>();

    write(TEXT);
    resize(10, 6);
    xterm.dispose();
    setTimeout(() => {
      resolve(null);
    }, 20);

    await expect(promise).resolves.toBeNull();
  });
});
