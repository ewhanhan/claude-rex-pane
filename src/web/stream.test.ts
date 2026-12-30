import { describe, expect, it } from "vite-plus/test";

import type { StreamMessage } from "./api.ts";
import { createStreamParser } from "./stream.ts";

const NONCE = "123456789";

const encode = (text: string) => new TextEncoder().encode(text);

const framed = (
  body: Record<string, number | string | string[]>,
  nonce = NONCE
) => `\u001B_rex1;${nonce};${JSON.stringify(body)}\u001B\\`;

const run = (chunks: readonly Uint8Array[]) => {
  const output: string[] = [];
  const messages: StreamMessage[] = [];
  const snapshots: string[] = [];
  const decoder = new TextDecoder();

  const push = createStreamParser(NONCE, {
    message: (message) => {
      messages.push(message);
    },
    output: (bytes) => {
      output.push(decoder.decode(bytes));
    },
    snapshot: (start) => {
      snapshots.push(decoder.decode(start));
    },
  });

  for (const chunk of chunks) {
    push(chunk);
  }

  return { messages, snapshots, output: output.join("") };
};

const resize = { cols: 80, rows: 24, type: "resize" };

describe("stream parser", () => {
  it("keeps the snapshot apart from the output and the messages", () => {
    const snapshot = "GHOSTSNP\u0000\u0001binary\u001B_junk";
    const result = run([encode(`${snapshot}${framed(resize)}hello`)]);

    expect(result).toStrictEqual({
      messages: [resize],
      output: "hello",
      snapshots: [snapshot],
    });
  });

  it("handles a message split across every possible chunk boundary", () => {
    const exited = { exit_code: 0, type: "child_exited" };
    const whole = `snap${framed(resize)}ab${framed(exited)}cd`;

    const splits = Array.from({ length: whole.length + 1 }, (_, at) =>
      run([encode(whole.slice(0, at)), encode(whole.slice(at))])
    );

    expect(splits).toStrictEqual(
      splits.map(() => ({
        messages: [resize, exited],
        output: "abcd",
        snapshots: ["snap"],
      }))
    );
  });

  it("passes through look-alike messages with the wrong nonce", () => {
    const fake = framed({ cols: 9, rows: 9, type: "resize" }, "999");
    const result = run([encode(`snap${framed(resize)}x${fake}y`)]);

    expect(result).toStrictEqual({
      messages: [resize],
      output: `x${fake}y`,
      snapshots: ["snap"],
    });
  });

  it("keeps only the start of a long snapshot", () => {
    const piece = "s".repeat(3000);

    const { snapshots } = run([
      encode(piece),
      encode(piece),
      encode(`${piece}${framed(resize)}`),
    ]);

    expect(snapshots).toStrictEqual(["s".repeat(4096)]);
  });

  it("does not hold back plain output after the snapshot", () => {
    expect(run([encode(`snap${framed(resize)}`), encode("k")]).output).toBe(
      "k"
    );
  });

  it("reads a long message that arrives in many pieces", () => {
    const palette = Array.from(
      { length: 60_000 },
      (_, index) => `${index}=#000000`
    );

    const theme = { palette, type: "theme" };
    const whole = encode(`snap${framed(theme)}after`);

    const pieces = Array.from(
      { length: Math.ceil(whole.length / 4096) },
      (_, index) => whole.subarray(index * 4096, (index + 1) * 4096)
    );

    const result = run(pieces);

    expect(pieces.length).toBeGreaterThan(200);
    expect(result).toStrictEqual({
      messages: [theme],
      output: "after",
      snapshots: ["snap"],
    });
  });

  it("ignores message types it does not know", () => {
    const result = run([
      encode(`snap${framed(resize)}a${framed({ type: "later" })}b`),
    ]);

    expect(result).toStrictEqual({
      messages: [resize],
      output: "ab",
      snapshots: ["snap"],
    });
  });
});
