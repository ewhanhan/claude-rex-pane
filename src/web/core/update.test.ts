import { describe, expect, it } from "vite-plus/test";

import { currentTab } from "./selection.ts";
import { START } from "./state.ts";
import type { Session, State, Tab } from "./state.ts";
import { update } from "./update.ts";
import type { StateEvent } from "./update.ts";
import { viewOf } from "./view.ts";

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

const one = tabWith("one", "a", "b", "c");
const two = tabWith("two", "d");
const three = tabWith("three", "e");

const read = (activeTabId: string, ...tabs: readonly Tab[]) =>
  ({
    kind: "sessionRead",
    session: { activeTabId, tabs, id: "s", revision: 1 } satisfies Session,
  }) satisfies StateEvent;

const after = (...events: readonly StateEvent[]) => {
  let state = START;

  for (const event of events) {
    state = update(state, event);
  }

  return state;
};

const current = ({ selection, session }: State) =>
  currentTab(selection, session);

const shown = (state: State) => viewOf(state).panes.map((pane) => pane.blockId);

describe("the pane's tab", () => {
  it("starts on the one Rex has in front, then stays its own", () => {
    expect(current(after(read("two", one, two)))?.id).toBe("two");
    expect(
      current(after(read("two", one, two), read("one", one, two)))?.id
    ).toBe("two");
  });

  it("changes when another one is selected", () => {
    const state = after(read("one", one, two), {
      kind: "tabSelected",
      tabId: "two",
    });

    expect(current(state)?.id).toBe("two");
  });

  it("waits for a new tab that Rex has not listed yet", () => {
    const waiting = after(read("one", one), {
      kind: "tabSelected",
      tabId: "two",
    });

    expect(current(waiting)?.id).toBe("one");
    expect(current(update(waiting, read("one", one, two)))?.id).toBe("two");
  });

  it("gives way to its neighbor when it is closed", () => {
    const state = after(read("two", one, two, three), read("one", one, three));

    expect(current(state)?.id).toBe("three");
    expect(current(update(state, read("one", one)))?.id).toBe("one");
  });

  it("starts over with another session", () => {
    const state = after(
      read("one", one, two),
      { kind: "sessionLost" },
      read("two", one, two)
    );

    expect(current(state)?.id).toBe("two");
  });
});

describe("the pane's focus", () => {
  it("stays where the pane put it when Rex moves its own", () => {
    const state = after(
      read("one", one),
      { blockId: "b", kind: "blockFocused" },
      read("one", { ...one, focusedId: "c" })
    );

    expect(current(state)?.focusedId).toBe("b");
  });

  it("goes to a new split as soon as Rex lists it", () => {
    const waiting = after(read("two", two), {
      blockId: "new",
      kind: "blockFocused",
    });

    const listed = update(waiting, read("two", tabWith("two", "d", "new")));

    expect(current(waiting)?.focusedId).toBe("d");
    expect(current(listed)?.focusedId).toBe("new");
  });

  it("starts where Rex has it, then stays its own", () => {
    const state = after(read("one", { ...one, focusedId: "c" }));

    expect(current(state)?.focusedId).toBe("c");
    expect(current(update(state, read("one", one)))?.focusedId).toBe("c");
  });

  it("returns to the pane used before when its pane closes", () => {
    const state = after(
      read("one", one),
      { blockId: "b", kind: "blockFocused" },
      read("one", { ...tabWith("one", "a", "c"), focusedId: "c" })
    );

    expect(current(state)?.focusedId).toBe("a");
  });

  it("falls back to Rex's when every pane it used is closed", () => {
    const state = after(
      read("one", one),
      read("one", { ...tabWith("one", "b", "c"), focusedId: "c" })
    );

    expect(current(state)?.focusedId).toBe("c");
  });

  it("steps through the panes and around the ends", () => {
    const steps = [1, 1, 1, -1].map(
      (offset) => ({ offset, kind: "focusStepped" }) as const
    );

    const visited = steps.map(
      (_, index) =>
        current(after(read("one", one), ...steps.slice(0, index + 1)))
          ?.focusedId
    );

    expect(visited).toStrictEqual(["b", "c", "a", "c"]);
  });
});

describe("the pane's zoom", () => {
  const zoomed = after(read("one", one), { blockId: "b", kind: "zoomToggled" });

  it("is its own, and ends when focus moves", () => {
    expect(shown(after(read("one", one)))).toStrictEqual(["a", "b", "c"]);
    expect(shown(zoomed)).toStrictEqual(["b"]);
    expect(
      shown(update(zoomed, { kind: "focusStepped", offset: 1 }))
    ).toStrictEqual(["a", "b", "c"]);
  });

  it("ends when toggled again", () => {
    const state = update(zoomed, { blockId: "b", kind: "zoomToggled" });

    expect(shown(state)).toHaveLength(3);
  });

  it("stays while another tab is shown", () => {
    const away = update(
      after(read("one", one, two), { blockId: "b", kind: "zoomToggled" }),
      { kind: "tabSelected", tabId: "two" }
    );

    const back = update(away, { kind: "tabSelected", tabId: "one" });

    expect(shown(away)).toStrictEqual(["d"]);
    expect(shown(back)).toStrictEqual(["b"]);
  });
});

describe(update, () => {
  it("returns the same state for an older reading of the session", () => {
    const state = after(read("one", one));
    const older = { ...read("two", two).session, revision: 0 };

    expect(update(state, { kind: "sessionRead", session: older })).toBe(state);
  });

  it("shortens each folder with the last home folder that it read", () => {
    const process = { command: "/bin/zsh", home: "/Users/ada" };

    const { titles } = after(
      {
        blockId: "a",
        kind: "programRead",
        process: { ...process, path: "/Users/ada/dev" },
      },
      {
        blockId: "b",
        kind: "programRead",
        process: { ...process, home: null, path: "/Users/ada" },
      }
    );

    expect(titles.get("a")?.folder).toBe("~/dev");
    expect(titles.get("b")?.folder).toBe("~");
  });
});
