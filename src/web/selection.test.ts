import { describe, expect, it } from "vite-plus/test";

import type { LayoutNode, Rect, RexWindow, SessionView } from "./api.ts";
import { placePanes } from "./layout.ts";
import { createSelection } from "./selection.ts";

const FULL: Rect = [0, 0, 1, 1];

const layoutOf = (blocks: readonly string[]) => {
  let layout: LayoutNode = { block_id: blocks[0], rect: FULL };

  for (const id of blocks.slice(1)) {
    const after = { block_id: id, rect: FULL };
    layout = { rect: FULL, split: { after, before: layout } };
  }

  return layout;
};

const windowOf = (id: string, ...blocks: readonly string[]) => {
  const window: RexWindow = {
    focused_block_id: blocks[0],
    layers: [
      {
        blocks: blocks.map((block) => ({ block_id: block })),
        kind: "tiled",
        layout: layoutOf(blocks),
      },
    ],
    window_id: id,
  };

  return window;
};

const shown = (window: RexWindow | undefined) =>
  window === undefined ? [] : placePanes(window).map((pane) => pane.blockId);

const one = windowOf("one", "a", "b", "c");
const two = windowOf("two", "d");
const three = windowOf("three", "e");

const viewOf = (active: string, ...windows: RexWindow[]) => {
  const view: SessionView = {
    active_window_id: active,
    revision: 1,
    session_id: "s",
    windows,
  };

  return view;
};

describe("the pane's tab", () => {
  it("starts on the one Rex has in front, then stays its own", () => {
    const selection = createSelection();

    expect(selection.windowOf(viewOf("two", one, two))?.window_id).toBe("two");
    expect(selection.windowOf(viewOf("one", one, two))?.window_id).toBe("two");
  });

  it("changes when another one is selected", () => {
    const selection = createSelection();
    const view = viewOf("one", one, two);
    selection.windowOf(view);
    selection.select("two");

    expect(selection.windowOf(view)?.window_id).toBe("two");
  });

  it("waits for a new tab that Rex has not listed yet", () => {
    const selection = createSelection();
    selection.windowOf(viewOf("one", one));
    selection.select("two");

    expect(selection.windowOf(viewOf("one", one))?.window_id).toBe("one");
    expect(selection.windowOf(viewOf("one", one, two))?.window_id).toBe("two");
  });

  it("gives way to its neighbor when it is closed", () => {
    const selection = createSelection();
    selection.windowOf(viewOf("two", one, two, three));

    expect(selection.windowOf(viewOf("one", one, three))?.window_id).toBe(
      "three"
    );
    expect(selection.windowOf(viewOf("one", one))?.window_id).toBe("one");
  });

  it("starts over with another session", () => {
    const selection = createSelection();
    selection.windowOf(viewOf("one", one, two));
    selection.windowOf(null);

    expect(selection.windowOf(viewOf("two", one, two))?.window_id).toBe("two");
  });
});

describe("the pane's focus", () => {
  it("stays where the pane put it when Rex moves its own", () => {
    const selection = createSelection();
    selection.windowOf(viewOf("one", one));
    selection.focus("b");
    const moved = viewOf("one", { ...one, focused_block_id: "c" });

    expect(selection.windowOf(moved)?.focused_block_id).toBe("b");
  });

  it("goes to a new split as soon as Rex lists it", () => {
    const selection = createSelection();
    selection.windowOf(viewOf("two", two));
    selection.focus("new");

    expect(selection.windowOf(viewOf("two", two))?.focused_block_id).toBe("d");
    expect(
      selection.windowOf(viewOf("two", windowOf("two", "d", "new")))
        ?.focused_block_id
    ).toBe("new");
  });

  it("starts where Rex has it, then stays its own", () => {
    const selection = createSelection();
    const moved = viewOf("one", { ...one, focused_block_id: "c" });

    expect(selection.windowOf(moved)?.focused_block_id).toBe("c");
    expect(selection.windowOf(viewOf("one", one))?.focused_block_id).toBe("c");
  });

  it("returns to the pane used before when its pane closes", () => {
    const selection = createSelection();
    selection.windowOf(viewOf("one", one));
    selection.focus("b");
    selection.windowOf(viewOf("one", one));
    const left = { ...windowOf("one", "a", "c"), focused_block_id: "c" };

    expect(selection.windowOf(viewOf("one", left))?.focused_block_id).toBe("a");
  });

  it("falls back to Rex's when every pane it used is closed", () => {
    const selection = createSelection();
    selection.windowOf(viewOf("one", one));
    const left = { ...windowOf("one", "b", "c"), focused_block_id: "c" };

    expect(selection.windowOf(viewOf("one", left))?.focused_block_id).toBe("c");
  });

  it("steps through the panes and around the ends", () => {
    const selection = createSelection();
    const view = viewOf("one", one);

    const visited = [1, 1, 1, -1].map((offset) => {
      selection.step(view, offset);

      return selection.windowOf(view)?.focused_block_id;
    });

    expect(visited).toStrictEqual(["b", "c", "a", "c"]);
  });
});

describe("the pane's zoom", () => {
  it("is its own, and ends when focus moves", () => {
    const selection = createSelection();
    const zoomedInRex = viewOf("one", { ...one, tiled_zoomed_block_id: "a" });

    expect(shown(selection.windowOf(zoomedInRex))).toStrictEqual([
      "a",
      "b",
      "c",
    ]);

    selection.toggleZoom("b");

    expect(shown(selection.windowOf(zoomedInRex))).toStrictEqual(["b"]);

    selection.step(zoomedInRex, 1);

    expect(shown(selection.windowOf(zoomedInRex))).toStrictEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("ends when toggled again", () => {
    const selection = createSelection();
    const view = viewOf("one", one);
    selection.toggleZoom("b");
    selection.windowOf(view);
    selection.toggleZoom("b");

    expect(shown(selection.windowOf(view))).toHaveLength(3);
  });
});
