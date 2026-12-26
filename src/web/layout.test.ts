import { describe, expect, it } from "vite-plus/test";

import type { Layer, RexWindow } from "./api.ts";
import { placePanes } from "./layout.ts";

const tiled: Layer = {
  blocks: [{ block_id: "a" }, { block_id: "b", creator_name: "com.other" }],
  kind: "tiled",
  layout: {
    rect: [0, 0, 1, 1],
    split: {
      after: { block_id: "b", rect: [0.5, 0, 0.5, 1] },
      before: { block_id: "a", rect: [0, 0, 0.5, 1] },
    },
  },
};

const floating: Layer = {
  blocks: [{ block_id: "f", label: "notes" }],
  kind: "floating",
  layout: { block_id: "f", rect: [0.2, 0.2, 0.6, 0.6] },
};

const window = (extra: Partial<RexWindow> = {}) => {
  const value: RexWindow = {
    layers: [tiled, floating],
    window_id: "w",
    ...extra,
  };

  return value;
};

const summary = (value: RexWindow) =>
  placePanes(value).map((pane) => [
    pane.blockId,
    pane.rect,
    pane.z,
    pane.floating,
  ]);

describe(placePanes, () => {
  it("places tiled panes under floating ones", () => {
    expect(summary(window())).toStrictEqual([
      ["a", [0, 0, 0.5, 1], 1, false],
      ["b", [0.5, 0, 0.5, 1], 1, false],
      ["f", [0.2, 0.2, 0.6, 0.6], 11, true],
    ]);
  });

  it("marks blocks that are not terminals and keeps labels", () => {
    expect(
      placePanes(window()).map((pane) => [pane.terminal, pane.label])
    ).toStrictEqual([
      [true, undefined],
      [false, undefined],
      [true, "notes"],
    ]);
  });

  it("draws a zoomed tiled pane full size behind floating layers", () => {
    const zoomed = window({
      tiled_zoomed_block_id: "b",
      zoomed_block_id: "b",
    });

    expect(summary(zoomed)).toStrictEqual([
      ["b", [0, 0, 1, 1], 1, false],
      ["f", [0.2, 0.2, 0.6, 0.6], 11, true],
    ]);
  });

  it("draws a zoomed floating pane over everything", () => {
    expect(summary(window({ zoomed_block_id: "f" })).at(-1)).toStrictEqual([
      "f",
      [0, 0, 1, 1],
      1000,
      false,
    ]);
  });

  it("leaves out minimized and empty layers", () => {
    const value = window({
      layers: [
        { kind: "tiled", layout: null },
        { ...floating, state: "minimized" },
      ],
    });

    expect(placePanes(value)).toStrictEqual([]);
    expect(placePanes({ window_id: "w" })).toStrictEqual([]);
  });
});
