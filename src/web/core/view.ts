import { blocksIn, placePanes } from "./layout.ts";
import type { Placement } from "./layout.ts";
import { currentTab, own } from "./selection.ts";
import type { ShownTab, State, Title } from "./state.ts";
import { paneName, tabName } from "./title.ts";

export interface TabView {
  readonly id: string;
  readonly isCurrent: boolean;
  readonly name: string;
}

export interface PaneView extends Omit<Placement, "isTerminal" | "label"> {
  readonly isFocused: boolean;
  readonly name: string;
  readonly sessionId: string;
  readonly title: Title | null;
}

/**
 * `blockIds` has every block of the session, because a pane that isn't in
 * `panes` keeps its terminal until its block closes.
 */
export interface View {
  readonly blockIds: ReadonlySet<string>;
  readonly canSplit: boolean;
  readonly isAlone: boolean;
  readonly isConnected: boolean;
  readonly isEmpty: boolean;
  readonly panes: readonly PaneView[];
  readonly tabs: readonly TabView[];
}

const panesIn = (tab: ShownTab, sessionId: string, titles: State["titles"]) => {
  const terminals = placePanes(tab).filter((placement) => placement.isTerminal);

  return terminals.map(({ blockId, isFloating, label, rect, z }) => {
    const title = titles.get(blockId);

    return {
      blockId,
      isFloating,
      rect,
      sessionId,
      z,
      isFocused: terminals.length > 1 && blockId === tab.focusedId,
      name: paneName(label, title),
      title: title ?? null,
    } satisfies PaneView;
  });
};

export const viewOf = ({
  isConnected,
  isOpening,
  selection,
  session,
  titles,
}: State) => {
  const tabs = session?.tabs ?? [];
  const current = currentTab(selection, session);

  return {
    isConnected,
    blockIds: new Set(tabs.flatMap(blocksIn)),
    canSplit: isConnected && current !== null,
    isAlone: current !== null && blocksIn(current).length < 2,
    isEmpty: current === null && !isOpening,
    panes:
      session === null || current === null
        ? []
        : panesIn(current, session.id, titles),
    tabs: tabs.map(
      (tab) =>
        ({
          id: tab.id,
          isCurrent: tab.id === current?.id,
          name: tabName(own(selection, tab), titles),
        }) satisfies TabView
    ),
  } satisfies View;
};
