import { describe, expect, it } from "vite-plus/test";

import { readHistory } from "./history.ts";

const HEAD = "\u001B[?2004h\u001B[H";
const PIECE = 300_000;

const blob = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  const reads: number[] = [];

  return {
    first: {
      content: new TextDecoder().decode(bytes.subarray(0, PIECE)),
      id: 7,
      total: bytes.length,
    },
    readPiece: async ({ offset }: { readonly offset: number }) => {
      await Promise.resolve();
      reads.push(offset);
      const end = Math.min(offset + PIECE, bytes.length);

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
});
