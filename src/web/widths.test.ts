import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vite-plus/test";

import { rexWidths } from "./widths.ts";

const written = async (chunks: readonly string[], cols = 80) => {
  const terminal = new Terminal({ allowProposedApi: true, cols });

  terminal.unicode.register(rexWidths);
  terminal.unicode.activeVersion = rexWidths.version;

  const { promise, resolve } = Promise.withResolvers<null>();

  for (const chunk of chunks) {
    terminal.write(chunk);
  }

  terminal.write("", () => {
    resolve(null);
  });
  await promise;

  return terminal.buffer.active;
};

const columnsOf = async (chunks: readonly string[]) => {
  const { cursorX } = await written(["a", ...chunks, "b"]);

  return cursorX - 2;
};

describe("the widths of characters, as measured in Rex", () => {
  it.each([
    { columns: 1, name: "a letter", text: "x" },
    { columns: 1, name: "a digit", text: "1" },
    { columns: 1, name: "an accent on a letter", text: "e\u0301" },
    { columns: 1, name: "a Nerd Font icon", text: "\uE0A0" },
    { columns: 1, name: "a heart in text style", text: "\u2764" },
    { columns: 1, name: "a letter with an emoji selector", text: "x\uFE0F" },
    { columns: 0, name: "a zero-width space", text: "\u200B" },
    { columns: 1, name: "a soft hyphen", text: "\u00AD" },
    { columns: 4, name: "two Chinese characters", text: "漢字" },
    { columns: 2, name: "a check mark", text: "\u2705" },
    { columns: 2, name: "a warning sign", text: "\u26A0\uFE0F" },
    { columns: 2, name: "a red heart", text: "\u2764\uFE0F" },
    { columns: 2, name: "a keycap", text: "1\uFE0F\u20E3" },
    { columns: 2, name: "a skin tone", text: "\u{1F44D}\u{1F3FD}" },
    { columns: 2, name: "a narrow sign with a skin tone", text: "☝\u{1F3FD}" },
    { columns: 4, name: "a skin tone after a rocket", text: "🚀\u{1F3FD}" },
    { columns: 2, name: "a flag", text: "\u{1F1E8}\u{1F1E6}" },
    {
      columns: 4,
      name: "two flags",
      text: "\u{1F1E8}\u{1F1E6}\u{1F1FA}\u{1F1F8}",
    },
    { columns: 2, name: "a family", text: "👨\u200D👩\u200D👧" },
    {
      columns: 2,
      name: "two people with skin tones",
      text: "👩\u{1F3FD}\u200D🤝\u200D👨\u{1F3FB}",
    },
    { columns: 2, name: "a rainbow flag", text: "\u{1F3F3}\uFE0F\u200D🌈" },
    { columns: 4, name: "two emoji side by side", text: "👨👩" },
    { columns: 2, name: "an emoji from Unicode 15", text: "\u{1FAE8}" },
    { columns: 2, name: "a Hindi syllable", text: "\u0928\u093F" },
    { columns: 4, name: "a Hindi word", text: "हिन्दी" },
    { columns: 2, name: "a linked Khmer syllable", text: "ខ្មែ" },
    { columns: 2, name: "a Thai syllable", text: "\u0E19\u0E49\u0E33" },
    {
      columns: 2,
      name: "a Korean syllable in parts",
      text: "\u1112\u1161\u11AB",
    },
  ])("gives $name $columns columns", async ({ columns, text }) => {
    await expect(columnsOf([text])).resolves.toBe(columns);
  });

  it("measures an emoji that arrives in pieces as one", async () => {
    await expect(
      columnsOf(["\u{1F44D}", "\u{1F3FD}", "\u2764", "\uFE0F"])
    ).resolves.toBe(4);
  });

  it("keeps an emoji in one cell, so that it is drawn whole", async () => {
    const buffer = await written(["\u{1F1E8}\u{1F1E6}👨\u200D👩\u200D👧"]);
    const line = buffer.getLine(0);

    expect(line?.getCell(0)?.getChars()).toBe("\u{1F1E8}\u{1F1E6}");
    expect(line?.getCell(2)?.getChars()).toBe("👨\u200D👩\u200D👧");
  });

  it("does not join an emoji to the one before the cursor moved", async () => {
    const { cursorX } = await written(["👨\u200D", "\u001B[10G", "👩"]);

    expect(cursorX).toBe(11);
  });
});
