type Color = readonly [red: number, green: number, blue: number];

interface Colors {
  readonly background?: Color;
  readonly cursor?: Color;
  readonly foreground?: Color;
  readonly palette?: Readonly<Record<number, Color>>;
}

const COLUMNS = 81;
const TAB_STOP_BYTES = 11;
const THEME_COLOR = [1, 0x27, 0x2a, 0x38];

const bytes = (length: number, value = 0) =>
  Array.from({ length }, () => value);

const dynamic = (color?: Color) => [
  ...THEME_COLOR,
  ...(color === undefined ? bytes(4) : [1, ...color]),
];

const maskOf = (indexes: readonly number[]) => {
  const mask = new Uint8Array(32);

  for (const index of indexes) {
    const at = Math.floor(index / 8);
    mask[at] = (mask[at] ?? 0) + 2 ** (index % 8);
  }

  return mask;
};

/** The start of a snapshot of a terminal in which programs changed `colors`. */
export const snapshotWith = (
  { background, cursor, foreground, palette = {} }: Colors = {},
  { record = 1, version = 1 } = {}
) => {
  const terminal = [
    COLUMNS,
    ...bytes(62),
    ...dynamic(background),
    ...dynamic(foreground),
    ...dynamic(cursor),
    ...bytes(16, 255),
    ...bytes(TAB_STOP_BYTES, 1),
    ...bytes(256 * 3, 0x99),
    ...maskOf(Object.keys(palette).map(Number)),
    ...Object.values(palette).flat(),
    ...bytes(8),
  ];

  const header = new DataView(new ArrayBuffer(12));
  header.setUint16(0, version, true);
  header.setUint16(2, record, true);
  header.setUint32(4, terminal.length, true);

  return Uint8Array.from([
    ...new TextEncoder().encode("GHOSTSNP"),
    ...new Uint8Array(header.buffer),
    ...terminal,
  ]);
};
