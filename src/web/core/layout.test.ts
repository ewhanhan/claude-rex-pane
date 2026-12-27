import { describe, expect, it } from "vite-plus/test";

import { blocksIn, focusedBlock, placePanes, terminalsIn } from "./layout.ts";
import type { Layer, ShownTab } from "./state.ts";

const tiled: Layer = {
  blockIds: ["a", "b"],
  isFloating: false,
  leaves: [
    { blockId: "a", isTerminal: true, label: null, rect: [0, 0, 0.5, 1] },
    { blockId: "b", isTerminal: false, label: null, rect: [0.5, 0, 0.5, 1] },
  ],
};

const floating: Layer = {
  blockIds: ["f"],
  isFloating: true,
  leaves: [
    {
      blockId: "f",
      isTerminal: true,
      label: "notes",
      rect: [0.2, 0.2, 0.6, 0.6],
    },
  ],
};

const minimized: Layer = { ...floating, leaves: [] };

const tabWith = (extra: Partial<ShownTab> = {}) =>
  ({
    focusedId: null,
    id: "t",
    label: null,
    layers: [tiled, floating],
    zoomedId: null,
    ...extra,
  }) satisfies ShownTab;

const summary = (tab: ShownTab) =>
  placePanes(tab).map((pane) => [
    pane.blockId,
    pane.rect,
    pane.z,
    pane.isFloating,
  ]);

describe(placePanes, () => {
  it("places tiled panes under floating ones", () => {
    expect(summary(tabWith())).toStrictEqual([
      ["a", [0, 0, 0.5, 1], 1, false],
      ["b", [0.5, 0, 0.5, 1], 1, false],
      ["f", [0.2, 0.2, 0.6, 0.6], 11, true],
    ]);
  });

  it("draws a zoomed tiled pane full size behind floating layers", () => {
    expect(summary(tabWith({ zoomedId: "b" }))).toStrictEqual([
      ["b", [0, 0, 1, 1], 1, false],
      ["f", [0.2, 0.2, 0.6, 0.6], 11, true],
    ]);
  });

  it("draws a zoomed floating pane over everything", () => {
    expect(summary(tabWith({ zoomedId: "f" }))).toStrictEqual([
      ["a", [0, 0, 0.5, 1], 1, false],
      ["b", [0.5, 0, 0.5, 1], 1, false],
      ["f", [0, 0, 1, 1], 1000, false],
    ]);
  });

  it("leaves out a minimized layer, but counts it for the ones above", () => {
    const tab = tabWith({ layers: [tiled, minimized, floating] });

    expect(summary(tab).map(([id, , z]) => [id, z])).toStrictEqual([
      ["a", 1],
      ["b", 1],
      ["f", 12],
    ]);
  });
});

describe(terminalsIn, () => {
  it("lists the terminals that can be shown, even behind a zoomed one", () => {
    expect(terminalsIn(tabWith({ zoomedId: "a" }))).toStrictEqual(["a", "f"]);
    expect(terminalsIn(tabWith({ layers: [minimized] }))).toStrictEqual([]);
  });
});

describe(blocksIn, () => {
  it("lists every block, minimized or not a terminal", () => {
    expect(blocksIn(tabWith({ layers: [tiled, minimized] }))).toStrictEqual([
      "a",
      "b",
      "f",
    ]);
  });
});

describe(focusedBlock, () => {
  it("falls back to the first block", () => {
    expect(focusedBlock(tabWith({ focusedId: "f" }))).toBe("f");
    expect(focusedBlock(tabWith())).toBe("a");
    expect(focusedBlock(tabWith({ layers: [] }))).toBeNull();
  });
});
