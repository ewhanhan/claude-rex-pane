import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vite-plus/test";

const colorsOf = async (codes: string) => {
  const xterm = new Terminal({ allowProposedApi: true });
  const { promise, resolve } = Promise.withResolvers<null>();
  xterm.write(`\u001B[${codes}mX`, () => {
    resolve(null);
  });
  await promise;
  const cell = xterm.buffer.active.getLine(0)?.getCell(0);

  return {
    background: cell?.getBgColor().toString(16),
    text: cell?.getFgColor().toString(16),
  };
};

describe("colors with colons", () => {
  it.each([
    { codes: "38:2:224:226:234;48:2:20:22:27", name: "without a color space" },
    { codes: "38:2::224:226:234;48:2::20:22:27", name: "with an empty one" },
    { codes: "38:2:1:224:226:234;48:2:1:20:22:27", name: "with a color space" },
    { codes: "38;2;224;226;234;48;2;20;22;27", name: "with semicolons" },
  ])("reads red, green, and blue $name", async ({ codes }) => {
    await expect(colorsOf(codes)).resolves.toStrictEqual({
      background: "14161b",
      text: "e0e2ea",
    });
  });

  it("reads a color from the palette", async () => {
    await expect(colorsOf("38:5:99;48:5:7")).resolves.toStrictEqual({
      background: "7",
      text: "63",
    });
  });
});
