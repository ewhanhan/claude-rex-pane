import { terminalsIn } from "./layout.ts";
import type { Selection, Session, ShownTab, Tab } from "./state.ts";

export const focusBlock = (selection: Selection, blockId: string) =>
  ({
    ...selection,
    recent: [blockId, ...selection.recent.filter((id) => id !== blockId)],
  }) satisfies Selection;

export const selectTab = (selection: Selection, tabId: string) =>
  ({ ...selection, wanted: tabId }) satisfies Selection;

export const toggleZoom = (selection: Selection, blockId: string) => {
  const zoomed = new Set(selection.zoomed);

  if (!zoomed.delete(blockId)) {
    zoomed.add(blockId);
  }

  return { ...focusBlock(selection, blockId), zoomed } satisfies Selection;
};

/** Gives a tab the pane's focus and zoom in place of Rex's. */
export const own = ({ recent, zoomed }: Selection, tab: Tab) => {
  const terminals = terminalsIn(tab);

  const focusedId =
    recent.find((id) => terminals.includes(id)) ?? tab.focusedId;

  const zoomedId =
    terminals.find((id) => id === focusedId && zoomed.has(id)) ?? null;

  return { ...tab, focusedId, zoomedId } satisfies ShownTab;
};

export const currentTab = (selection: Selection, session: Session | null) => {
  const tab = session?.tabs.find((each) => each.id === selection.shown?.id);

  return tab === undefined ? null : own(selection, tab);
};

export const stepFocus = (
  selection: Selection,
  session: Session,
  offset: number
) => {
  const tab = currentTab(selection, session);
  const terminals = tab === null ? [] : terminalsIn(tab);
  const from = terminals.indexOf(tab?.focusedId ?? "");
  const next = terminals.at((from + offset) % terminals.length);

  return next === undefined ? selection : focusBlock(selection, next);
};

const pick = ({ shown, wanted }: Selection, { activeTabId, tabs }: Session) => {
  const withId = (id: string | null | undefined) =>
    tabs.find((tab) => tab.id === id);

  const initial =
    shown === null
      ? withId(activeTabId)
      : tabs[Math.min(shown.index, tabs.length - 1)];

  return withId(wanted) ?? withId(shown?.id) ?? initial ?? tabs[0];
};

/**
 * Brings the selection in line with the session. A closed tab gives way to its
 * neighbor. Zoom ends when the focus moves. The first focus of a tab comes from
 * Rex, and then stays the pane's own.
 */
export const settle = (selection: Selection, session: Session | null) => {
  if (session === null) {
    return { ...selection, shown: null, wanted: null } satisfies Selection;
  }

  const tab = pick(selection, session);

  if (tab === undefined) {
    return selection;
  }

  const { recent, wanted, zoomed } = selection;
  const { focusedId } = own(selection, tab);
  const terminals = terminalsIn(tab);

  const isFirstFocus =
    focusedId !== null &&
    terminals.includes(focusedId) &&
    !recent.includes(focusedId);

  return {
    recent: isFirstFocus ? [...recent, focusedId] : recent,
    shown: { id: tab.id, index: session.tabs.indexOf(tab) },
    wanted: wanted === tab.id ? null : wanted,
    zoomed: new Set(
      [...zoomed].filter((id) => id === focusedId || !terminals.includes(id))
    ),
  } satisfies Selection;
};
