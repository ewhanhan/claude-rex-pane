import { describe, test } from "vite-plus/test";

import { createStreamParser } from "./stream.ts";
import type { StreamHandlers } from "./stream.ts";

const TOTAL_BYTES = 4 * 1024 * 1024;
const NONCE = "123456789";
const encoder = new TextEncoder();

const header = encoder.encode(
  `snap\u001B_rex1;${NONCE};{"type":"resize","cols":80,"rows":24}\u001B\\`
);

const repeated = (line: string) =>
  encoder.encode(line.repeat(Math.ceil(TOTAL_BYTES / line.length)));

const longMessage = encoder.encode(
  `\u001B_rex1;${NONCE};{"type":"theme","background":"${"0".repeat(1024 * 1024)}"}\u001B\\`
);

const payloads = {
  "1 MB message": longMessage,
  "coloured output, 4 MB": repeated(
    "\u001B[31mred\u001B[0m \u001B[1;32mgreen\u001B[0m text\r\n"
  ),
  "plain output, 4 MB": repeated(
    "the quick brown fox jumps over the lazy dog\r\n"
  ),
};

const seen = { bytes: 0, messages: 0 };

const handlers: StreamHandlers = {
  message: () => {
    seen.messages += 1;
  },
  output: (bytes) => {
    seen.bytes += bytes.length;
  },
  snapshot: (start) => {
    seen.bytes += start.length;
  },
};

const split = (payload: Uint8Array, size: number) =>
  Array.from({ length: Math.ceil(payload.length / size) }, (_, index) =>
    payload.subarray(index * size, (index + 1) * size)
  );

const parse = (chunks: readonly Uint8Array[]) => {
  const push = createStreamParser(NONCE, handlers);
  push(header);

  for (const chunk of chunks) {
    push(chunk);
  }
};

describe.each(Object.entries(payloads))("%s", (_name, payload) => {
  test.for([256, 4096, 65_536])("in %i B chunks", async (size, { bench }) => {
    const chunks = split(payload, size);

    await bench("split", () => {
      parse(chunks);
    }).run();
  });
});
