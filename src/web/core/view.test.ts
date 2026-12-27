import { describe, expect, it } from "vite-plus/test";

import { START } from "./state.ts";
import type { Leaf, Session, State } from "./state.ts";
import { update } from "./update.ts";
import { viewOf } from "./view.ts";

const leaf = (blockId: string, given: Partial<Leaf> = {}) =>
  ({
    blockId,
    isTerminal: true,
    label: null,
    rect: [0, 0, 1, 1],
    ...given,
  }) satisfies Leaf;

const stateWith = (...leaves: readonly Leaf[]) => {
  const session: Session = {
    activeTabId: "one",
    id: "s",
    revision: 1,
    tabs: [
      {
        focusedId: leaves[0]?.blockId ?? null,
        id: "one",
        label: null,
        layers: [
          {
            leaves,
            blockIds: leaves.map((each) => each.blockId),
            isFloating: false,
          },
        ],
      },
      { focusedId: "z", id: "two", label: "deploy", layers: [] },
    ],
  };

  return update(START, { session, kind: "sessionRead" });
};

const connected = (state: State) =>
  update(state, { isConnected: true, kind: "connectionChanged" });

const focusOf = (state: State) =>
  viewOf(state).panes.map((pane) => pane.isFocused);

describe(viewOf, () => {
  it("shows nothing until a session was read", () => {
    const view = viewOf(START);

    expect(view.panes).toStrictEqual([]);
    expect(view.isEmpty).toBeFalsy();
  });

  it("is empty when the session is gone or has no tabs", () => {
    const lost = update(stateWith(leaf("a")), { kind: "sessionLost" });

    expect(viewOf(lost).isEmpty).toBeTruthy();
    expect(viewOf(stateWith(leaf("a"))).isEmpty).toBeFalsy();
  });

  it("names a tab after its label, or the program with the focus", () => {
    const state = update(stateWith(leaf("a")), {
      blockId: "a",
      kind: "programRead",
      process: { command: "vim", home: null, path: "/work" },
    });

    expect(viewOf(state).tabs).toStrictEqual([
      { id: "one", isCurrent: true, name: "vim" },
      { id: "two", isCurrent: false, name: "deploy" },
    ]);
  });

  it("marks the focus only when there is a choice", () => {
    expect(focusOf(stateWith(leaf("a")))).toStrictEqual([false]);
    expect(focusOf(stateWith(leaf("a"), leaf("b")))).toStrictEqual([
      true,
      false,
    ]);
  });

  it("leaves out a block that isn't a terminal, but still counts it", () => {
    const view = viewOf(stateWith(leaf("a"), leaf("b", { isTerminal: false })));

    expect(view.panes.map((pane) => pane.blockId)).toStrictEqual(["a"]);
    expect(view.isAlone).toBeFalsy();
    expect([...view.blockIds]).toStrictEqual(["a", "b"]);
  });

  it("can split only while connected and with a tab", () => {
    expect(viewOf(stateWith(leaf("a"))).canSplit).toBeFalsy();
    expect(viewOf(connected(stateWith(leaf("a")))).canSplit).toBeTruthy();
    expect(viewOf(connected(START)).canSplit).toBeFalsy();
  });
});
