const START = "\u001B[M";
const OFFSET = 32;
const BUTTONS = ["left", "middle", "right"] as const;
const BUTTON_CODES = 4;
const DOWN = 1;
const MOTION = 32;
const WHEEL = 64;

const MODIFIERS = [
  { bit: 4, name: "shift" },
  { bit: 8, name: "alt" },
  { bit: 16, name: "ctrl" },
] as const;

/**
 * Reads a mouse report in the old format, which has one byte each for the
 * button, the column, and the row. Rex takes text as UTF-8, where a byte above
 * 127 becomes two, so it has to make the report for the program itself.
 */
export const readMouseReport = (report: string) => {
  const [code = 0, column = 1, row = 1] = Array.from(
    report.slice(START.length),
    (character) => (character.codePointAt(0) ?? 0) - OFFSET
  );

  const has = (bit: number) => Math.floor(code / bit) % 2 === 1;

  const place = {
    mods: MODIFIERS.flatMap(({ bit, name }) => (has(bit) ? [name] : [])).join(
      "+"
    ),
    x: column - 1,
    y: row - 1,
  };

  if (has(WHEEL)) {
    const delta = has(DOWN) ? 1 : -1;

    return {
      payload: { ...place, delta_mode: "line", delta_y: delta },
      type: "wheel",
    } as const;
  }

  const button = BUTTONS[code % BUTTON_CODES] ?? "unknown";
  const change = button === "unknown" ? "release" : "press";

  return {
    payload: { ...place, action: has(MOTION) ? "motion" : change, button },
    type: "mouse",
  } as const;
};

export type MouseReport = ReturnType<typeof readMouseReport>;
