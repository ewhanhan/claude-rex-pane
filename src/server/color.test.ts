import { describe, expect, it } from "vite-plus/test";

import { toHex } from "./color.ts";

describe(toHex, () => {
  it.each([
    [0, 0, 0, "#000000"],
    [1, 1, 1, "#ffffff"],
    [0.155081, 0.164323, 0.215234, "#272a38"],
    [0, 1, 0, "#00ff00"],
  ])("turns Display P3 %f %f %f into %s", (red, green, blue, hex) => {
    expect(toHex({ blue, green, red })).toBe(hex);
  });
});
