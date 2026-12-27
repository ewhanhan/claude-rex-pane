import { terminalsIn } from "./layout.ts";
import type { Session, ShownTab, Tab } from "./state.ts";

interface Shown {
  readonly id: string;
  readonly index: number;
}

/**
 * The pane's own tab, focus and zoom. Rex keeps one of each per session, so
 * changing Rex's would also move every other app that shows the session.
 */
export const createSelection = () => {
  const zoomed = new Set<string>();
  let recent: readonly string[] = [];
  let shown: Shown | null = null;
  let wanted: string | null = null;

  const focus = (blockId: string) => {
    recent = [blockId, ...recent.filter((id) => id !== blockId)];
  };

  const own = (tab: Tab) => {
    const terminals = terminalsIn(tab);

    const focusedId =
      recent.find((id) => terminals.includes(id)) ?? tab.focusedId;

    const zoomedId =
      terminals.find((id) => id === focusedId && zoomed.has(id)) ?? null;

    return { ...tab, focusedId, zoomedId } satisfies ShownTab;
  };

  const pick = ({ activeTabId, tabs }: Session) => {
    const withId = (id: string | null | undefined) =>
      tabs.find((tab) => tab.id === id);

    const initial =
      shown === null
        ? withId(activeTabId)
        : tabs[Math.min(shown.index, tabs.length - 1)];

    return withId(wanted) ?? withId(shown?.id) ?? initial ?? tabs[0];
  };

  const settle = (tab: Tab) => {
    const settled = own(tab);

    for (const id of terminalsIn(tab)) {
      if (id !== settled.focusedId) {
        zoomed.delete(id);
      } else if (!recent.includes(id)) {
        recent = [...recent, id];
      }
    }

    return settled;
  };

  const tabOf = (session: Session | null) => {
    if (session === null) {
      shown = null;
      wanted = null;

      return null;
    }

    const tab = pick(session);

    if (tab === undefined) {
      return null;
    }

    shown = { id: tab.id, index: session.tabs.indexOf(tab) };
    wanted = wanted === tab.id ? null : wanted;

    return settle(tab);
  };

  return {
    focus,
    own,
    tabOf,
    select: (tabId: string) => {
      wanted = tabId;
    },
    step: (session: Session, offset: number) => {
      const tab = tabOf(session);
      const terminals = tab === null ? [] : terminalsIn(tab);
      const from = terminals.indexOf(tab?.focusedId ?? "");
      const next = terminals.at((from + offset) % terminals.length);

      if (next !== undefined) {
        focus(next);
      }
    },
    toggleZoom: (blockId: string) => {
      focus(blockId);

      if (!zoomed.delete(blockId)) {
        zoomed.add(blockId);
      }
    },
  };
};
