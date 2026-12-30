import { jsonText, streamMessage } from "./api.ts";
import type { StreamMessage } from "./api.ts";
import { COLORS_END } from "./rex/snapshot.ts";

const ESC = 0x1b;
const BACKSLASH = 0x5c;
const UNDERSCORE = 0x5f;
const TERMINATOR_LENGTH = 2;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface StreamHandlers {
  readonly message: (message: StreamMessage) => void;
  readonly output: (bytes: Uint8Array) => void;
  /** Gets the start of the snapshot, before the first message. */
  readonly snapshot: (start: Uint8Array) => void;
}

interface Scanning {
  readonly kind: "scanning";
  readonly tail: Uint8Array;
}

interface Collecting {
  buffer: Uint8Array;
  readonly kind: "collecting";
  length: number;
}

const matchesAt = (bytes: Uint8Array, at: number, marker: Uint8Array) => {
  const length = Math.min(marker.length, bytes.length - at);

  for (let index = 1; index < length; index += 1) {
    if (bytes[at + index] !== marker[index]) {
      return false;
    }
  }

  return true;
};

const findMarker = (bytes: Uint8Array, marker: Uint8Array) => {
  let underscore = bytes.indexOf(UNDERSCORE);

  while (underscore !== -1) {
    const start = underscore - 1;

    if (bytes[start] === ESC && matchesAt(bytes, start, marker)) {
      return start;
    }

    underscore = bytes.indexOf(UNDERSCORE, underscore + 1);
  }

  return bytes.at(-1) === ESC ? bytes.length - 1 : -1;
};

const findTerminator = (bytes: Uint8Array, from: number) => {
  let at = bytes.indexOf(ESC, from);

  while (at !== -1) {
    if (bytes[at + 1] === BACKSLASH) {
      return at;
    }

    at = bytes.indexOf(ESC, at + 1);
  }

  return -1;
};

const concat = (first: Uint8Array, second: Uint8Array) => {
  if (first.length === 0) {
    return second;
  }

  const joined = new Uint8Array(first.length + second.length);
  joined.set(first);
  joined.set(second, first.length);

  return joined;
};

const append = (state: Collecting, chunk: Uint8Array) => {
  const length = state.length + chunk.length;

  if (length > state.buffer.length) {
    const grown = new Uint8Array(Math.max(length, state.buffer.length * 2));
    grown.set(state.buffer.subarray(0, state.length));
    state.buffer = grown;
  }

  state.buffer.set(chunk, state.length);
  state.length = length;
};

const framedMessage = jsonText.pipe(streamMessage);

export const createStreamParser = (nonce: string, handlers: StreamHandlers) => {
  const marker = encoder.encode(`\u001B_rex1;${nonce};`);
  const empty = new Uint8Array(0);
  let state: Collecting | Scanning = { kind: "scanning", tail: empty };
  let pastSnapshot = false;
  let snapshot: Uint8Array = empty;

  const emit = (bytes: Uint8Array) => {
    if (!pastSnapshot) {
      const missing = COLORS_END - snapshot.length;
      snapshot = concat(snapshot, bytes.slice(0, missing));
    } else if (bytes.length > 0) {
      handlers.output(bytes);
    }
  };

  const scan = (bytes: Uint8Array) => {
    const start = findMarker(bytes, marker);

    if (start === -1) {
      emit(bytes);
      state = { kind: "scanning", tail: empty };

      return empty;
    }

    emit(bytes.subarray(0, start));

    if (bytes.length - start < marker.length) {
      state = { kind: "scanning", tail: bytes.slice(start) };

      return empty;
    }

    state = { buffer: empty, kind: "collecting", length: 0 };

    return bytes.subarray(start + marker.length);
  };

  const collect = (current: Collecting, chunk: Uint8Array) => {
    const searchFrom = Math.max(0, current.length - 1);
    append(current, chunk);

    const end = findTerminator(
      current.buffer.subarray(0, current.length),
      searchFrom
    );

    if (end === -1) {
      return empty;
    }

    if (!pastSnapshot) {
      pastSnapshot = true;
      handlers.snapshot(snapshot);
    }

    state = { kind: "scanning", tail: empty };

    const { data: message } = framedMessage.safeParse(
      decoder.decode(current.buffer.subarray(0, end))
    );

    if (message !== undefined) {
      handlers.message(message);
    }

    return current.buffer.subarray(end + TERMINATOR_LENGTH, current.length);
  };

  return (chunk: Uint8Array) => {
    let rest = chunk;

    while (rest.length > 0) {
      rest =
        state.kind === "scanning"
          ? scan(concat(state.tail, rest))
          : collect(state, rest);
    }
  };
};
