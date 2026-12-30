const MAGIC = new TextEncoder().encode("GHOSTSNP");
const VERSION = 1;
const VERSION_AT = 8;

const TERMINAL_RECORD = 1;
const RECORD_AT = 10;
const TERMINAL_AT = 20;

const TAB_STOPS_AT = 103;
const IS_CHANGED_AT = 4;
const CHANGED_COLOR_AT = 5;

const DYNAMIC_COLORS = [
  { at: 71, code: 10 },
  { at: 63, code: 11 },
  { at: 79, code: 12 },
];

const COLORS = 256;
const COLOR_BYTES = 3;
const MASK_BYTES = 32;

/** How much of a snapshot holds the colors, for up to 19,000 columns. */
export const COLORS_END = 4096;

const viewOf = ({ buffer, byteLength, byteOffset }: Uint8Array) =>
  new DataView(buffer, byteOffset, byteLength);

const terminalIn = (snapshot: Uint8Array) => {
  const isKnown =
    snapshot.length >= TERMINAL_AT + TAB_STOPS_AT &&
    MAGIC.every((byte, at) => snapshot[at] === byte) &&
    viewOf(snapshot).getUint16(VERSION_AT, true) === VERSION &&
    viewOf(snapshot).getUint16(RECORD_AT, true) === TERMINAL_RECORD;

  return isKnown ? snapshot.subarray(TERMINAL_AT) : null;
};

const command = (parts: readonly (number | string)[]) =>
  `\u001B]${parts.join(";")}\u001B\\`;

const colorAt = (terminal: Uint8Array, at: number) =>
  `#${Array.from(terminal.subarray(at, at + COLOR_BYTES), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")}`;

const isSet = (mask: Uint8Array, index: number) => {
  const byte = mask[Math.floor(index / 8)] ?? 0;

  return Math.floor(byte / 2 ** (index % 8)) % 2 === 1;
};

const paletteIn = (terminal: Uint8Array) => {
  const columns = viewOf(terminal).getUint16(0, true);
  const maskAt = TAB_STOPS_AT + Math.ceil(columns / 8) + COLORS * COLOR_BYTES;
  const mask = terminal.subarray(maskAt, maskAt + MASK_BYTES);
  const entries: (number | string)[] = [];
  let at = maskAt + MASK_BYTES;

  for (let index = 0; index < COLORS; index += 1) {
    if (isSet(mask, index)) {
      entries.push(index, colorAt(terminal, at));
      at += COLOR_BYTES;
    }
  }

  return { end: at, entries };
};

/**
 * Reads the colors that programs changed from the start of the snapshot that
 * Rex sends on a new connection. Returns the commands that set them again, or
 * nothing if no color was changed. No call of Rex's API returns the changed
 * foreground, background, and cursor.
 *
 * The snapshot has Ghostty's format, which `src/terminal/snapshot` in Ghostty's
 * repository describes. Each change of the layout gets a new version. This
 * reads version 1, and returns nothing for any other.
 */
export const programColors = (snapshot: Uint8Array) => {
  const terminal = terminalIn(snapshot);

  if (terminal === null) {
    return "";
  }

  const { end, entries } = paletteIn(terminal);

  if (terminal.length < end) {
    return "";
  }

  const palette = entries.length === 0 ? "" : command([4, ...entries]);

  const others = DYNAMIC_COLORS.map(({ at, code }) =>
    terminal[at + IS_CHANGED_AT] === 1
      ? command([code, colorAt(terminal, at + CHANGED_COLOR_AT)])
      : ""
  );

  return [palette, ...others].join("");
};
