import { describe, expect, it } from "vite-plus/test";

import { snapshotWith } from "./snapshot.fixture.ts";
import { programColors } from "./snapshot.ts";

describe(programColors, () => {
  it("returns nothing when no program changed a color", () => {
    expect(programColors(snapshotWith())).toBe("");
  });

  it("sets each color that a program changed", () => {
    const colors = programColors(
      snapshotWith({
        background: [0x33, 0x11, 0x22],
        cursor: [0x44, 0xff, 0x44],
        foreground: [0xaa, 0xbb, 0x0c],
        palette: { 1: [0x12, 0x34, 0x56], 200: [0x65, 0x43, 0x21] },
      })
    );

    expect(colors).toBe(
      "\u001B]4;1;#123456;200;#654321\u001B\\\u001B]10;#aabb0c\u001B\\\u001B]11;#331122\u001B\\\u001B]12;#44ff44\u001B\\"
    );
  });

  it("reads the first and the last color of the palette", () => {
    const colors = programColors(
      snapshotWith({ palette: { 0: [1, 2, 3], 255: [4, 5, 6] } })
    );

    expect(colors).toBe("\u001B]4;0;#010203;255;#040506\u001B\\");
  });

  const changed = { background: [1, 2, 3], palette: { 7: [4, 5, 6] } } as const;
  const whole = snapshotWith(changed);

  it.each([
    { bytes: new Uint8Array(0), name: "nothing" },
    { bytes: new TextEncoder().encode("prompt% ".repeat(20)), name: "text" },
    { bytes: snapshotWith(changed, { version: 2 }), name: "another version" },
    { bytes: snapshotWith(changed, { record: 2 }), name: "another record" },
    { bytes: whole.subarray(0, 40), name: "a piece without the colors" },
    { bytes: whole.subarray(0, -9), name: "a piece that ends in a color" },
  ])("returns nothing when it gets $name", ({ bytes }) => {
    expect(programColors(bytes)).toBe("");
  });
});
