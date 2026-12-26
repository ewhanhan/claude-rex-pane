import { describe, expect, it } from "vite-plus/test";

import { readHistory } from "./history.ts";

const HEAD = "\u001B[?2004h\u001B[H";
const PIECE = 300_000;

const isInsideCharacter = (byte = 0) => byte >= 0x80 && byte < 0xc0;

const blob = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  const reads: number[] = [];

  const endOfPiece = (offset: number) => {
    let end = Math.min(offset + PIECE, bytes.length);

    while (isInsideCharacter(bytes[end])) {
      end -= 1;
    }

    return end;
  };

  return {
    first: {
      content: new TextDecoder().decode(bytes.subarray(0, endOfPiece(0))),
      id: 7,
      total: bytes.length,
    },
    readPiece: async ({ offset }: { readonly offset: number }) => {
      await Promise.resolve();
      reads.push(offset);
      const end = endOfPiece(offset);

      return {
        data: new TextDecoder().decode(bytes.subarray(offset, end)),
        eof: end === bytes.length,
      };
    },
    reads,
  };
};

const lines = (count: number) =>
  Array.from({ length: count }, (_, index) => `line ${index}\r\n`).join("");

describe(readHistory, () => {
  it("returns a short screen as it is", async () => {
    const { readPiece, reads } = blob("");

    await expect(readHistory({ content: "short" }, readPiece)).resolves.toBe(
      "short"
    );
    expect(reads).toStrictEqual([]);
  });

  it("joins every piece of a medium history", async () => {
    const text = HEAD + lines(60_000);
    const { first, readPiece } = blob(text);

    await expect(readHistory(first, readPiece)).resolves.toBe(text);
  });

  it("keeps the terminal state and the newest whole lines of a long history", async () => {
    const text = HEAD + lines(400_000);
    const { first, readPiece } = blob(text);
    const history = await readHistory(first, readPiece);

    expect(history.startsWith(`${HEAD}line `)).toBeTruthy();
    expect(history.endsWith("line 399999\r\n")).toBeTruthy();
    expect(text.endsWith(history.slice(HEAD.length))).toBeTruthy();
    expect(history.length).toBeGreaterThan(2_000_000);
    expect(history.length).toBeLessThan(2_200_000);
  });

  it.each([0, 1, 2, 3])(
    "keeps every symbol when the cut is %i bytes further into a line of symbols",
    async (extra) => {
      const symbols = `${"🚀".repeat(9)}\r\n`.repeat(80_000);
      const text = `${HEAD}${symbols}${"x".repeat(extra)}`;
      const { first, readPiece } = blob(text);
      const history = await readHistory(first, readPiece);

      expect(history.startsWith(`${HEAD}🚀`)).toBeTruthy();
      expect(text.endsWith(history.slice(HEAD.length))).toBeTruthy();
      expect(history.length).toBeGreaterThan(1_000_000);
    }
  );

  it("keeps replacement characters that a program printed", async () => {
    const printed = `${"\uFFFD".repeat(50)}\r\n`.repeat(20_000);
    const text = `${HEAD}${printed}x`;
    const { first, readPiece } = blob(text);
    const history = await readHistory(first, readPiece);

    expect(history.startsWith(`${HEAD}\uFFFD`)).toBeTruthy();
    expect(text.endsWith(history.slice(HEAD.length))).toBeTruthy();
    expect(history.length).toBeGreaterThan(700_000);
  });

  it("keeps all of the text when a long history has no line end", async () => {
    const text = `${HEAD}${"x".repeat(3_000_000)}`;
    const { first, readPiece } = blob(text);

    await expect(readHistory(first, readPiece)).resolves.toBe(
      `${HEAD}${"x".repeat(2 * 1024 * 1024)}`
    );
  });

  it("keeps all of the first piece when it doesn't mark where the text starts", async () => {
    const { first, readPiece } = blob(lines(400_000));
    const history = await readHistory(first, readPiece);

    expect(history.startsWith(`${first.content}line `)).toBeTruthy();
  });
});
