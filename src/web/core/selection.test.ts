import { describe, expect, it } from "vite-plus/test";

import { placePanes } from "./layout.ts";
import { createSelection } from "./selection.ts";
import type { Session, ShownTab, Tab } from "./state.ts";

const tabWith = (id: string, ...blockIds: readonly string[]) =>
  ({
    id,
    focusedId: blockIds[0] ?? null,
    label: null,
    layers: [
      {
        blockIds,
        isFloating: false,
        leaves: blockIds.map((blockId) => ({
          blockId,
          isTerminal: true,
          label: null,
          rect: [0, 0, 1, 1],
        })),
      },
    ],
  }) satisfies Tab;

const shown = (tab: ShownTab | null) =>
  tab === null ? [] : placePanes(tab).map((pane) => pane.blockId);

const one = tabWith("one", "a", "b", "c");
const two = tabWith("two", "d");
const three = tabWith("three", "e");

const sessionWith = (activeTabId: string, ...tabs: readonly Tab[]) =>
  ({ activeTabId, tabs, id: "s", revision: 1 }) satisfies Session;

describe("the pane's tab", () => {
  it("starts on the one Rex has in front, then stays its own", () => {
    const selection = createSelection();

    expect(selection.tabOf(sessionWith("two", one, two))?.id).toBe("two");
    expect(selection.tabOf(sessionWith("one", one, two))?.id).toBe("two");
  });

  it("changes when another one is selected", () => {
    const selection = createSelection();
    const session = sessionWith("one", one, two);
    selection.tabOf(session);
    selection.select("two");

    expect(selection.tabOf(session)?.id).toBe("two");
  });

  it("waits for a new tab that Rex has not listed yet", () => {
    const selection = createSelection();
    selection.tabOf(sessionWith("one", one));
    selection.select("two");

    expect(selection.tabOf(sessionWith("one", one))?.id).toBe("one");
    expect(selection.tabOf(sessionWith("one", one, two))?.id).toBe("two");
  });

  it("gives way to its neighbor when it is closed", () => {
    const selection = createSelection();
    selection.tabOf(sessionWith("two", one, two, three));

    expect(selection.tabOf(sessionWith("one", one, three))?.id).toBe("three");
    expect(selection.tabOf(sessionWith("one", one))?.id).toBe("one");
  });

  it("starts over with another session", () => {
    const selection = createSelection();
    selection.tabOf(sessionWith("one", one, two));
    selection.tabOf(null);

    expect(selection.tabOf(sessionWith("two", one, two))?.id).toBe("two");
  });
});

describe("the pane's focus", () => {
  it("stays where the pane put it when Rex moves its own", () => {
    const selection = createSelection();
    selection.tabOf(sessionWith("one", one));
    selection.focus("b");
    const moved = sessionWith("one", { ...one, focusedId: "c" });

    expect(selection.tabOf(moved)?.focusedId).toBe("b");
  });

  it("goes to a new split as soon as Rex lists it", () => {
    const selection = createSelection();
    selection.tabOf(sessionWith("two", two));
    selection.focus("new");

    expect(selection.tabOf(sessionWith("two", two))?.focusedId).toBe("d");
    expect(
      selection.tabOf(sessionWith("two", tabWith("two", "d", "new")))?.focusedId
    ).toBe("new");
  });

  it("starts where Rex has it, then stays its own", () => {
    const selection = createSelection();
    const moved = sessionWith("one", { ...one, focusedId: "c" });

    expect(selection.tabOf(moved)?.focusedId).toBe("c");
    expect(selection.tabOf(sessionWith("one", one))?.focusedId).toBe("c");
  });

  it("returns to the pane used before when its pane closes", () => {
    const selection = createSelection();
    selection.tabOf(sessionWith("one", one));
    selection.focus("b");
    selection.tabOf(sessionWith("one", one));
    const left = { ...tabWith("one", "a", "c"), focusedId: "c" };

    expect(selection.tabOf(sessionWith("one", left))?.focusedId).toBe("a");
  });

  it("falls back to Rex's when every pane it used is closed", () => {
    const selection = createSelection();
    selection.tabOf(sessionWith("one", one));
    const left = { ...tabWith("one", "b", "c"), focusedId: "c" };

    expect(selection.tabOf(sessionWith("one", left))?.focusedId).toBe("c");
  });

  it("steps through the panes and around the ends", () => {
    const selection = createSelection();
    const session = sessionWith("one", one);

    const visited = [1, 1, 1, -1].map((offset) => {
      selection.step(session, offset);

      return selection.tabOf(session)?.focusedId;
    });

    expect(visited).toStrictEqual(["b", "c", "a", "c"]);
  });
});

describe("the pane's zoom", () => {
  it("is its own, and ends when focus moves", () => {
    const selection = createSelection();
    const session = sessionWith("one", one);

    expect(shown(selection.tabOf(session))).toStrictEqual(["a", "b", "c"]);

    selection.toggleZoom("b");

    expect(shown(selection.tabOf(session))).toStrictEqual(["b"]);

    selection.step(session, 1);

    expect(shown(selection.tabOf(session))).toStrictEqual(["a", "b", "c"]);
  });

  it("ends when toggled again", () => {
    const selection = createSelection();
    const session = sessionWith("one", one);
    selection.toggleZoom("b");
    selection.tabOf(session);
    selection.toggleZoom("b");

    expect(shown(selection.tabOf(session))).toHaveLength(3);
  });
});
