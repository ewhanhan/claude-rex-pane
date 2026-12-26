import type { RexWindow, SessionView } from "./api.ts";
import { terminalsIn } from "./layout.ts";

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

  const own = (window: RexWindow) => {
    const terminals = terminalsIn(window);

    const focused =
      recent.find((id) => terminals.includes(id)) ?? window.focused_block_id;

    const zoom = terminals.find((id) => id === focused && zoomed.has(id));

    return {
      ...window,
      focused_block_id: focused,
      tiled_zoomed_block_id: zoom,
      zoomed_block_id: zoom,
    } satisfies RexWindow;
  };

  const pick = (view: SessionView) => {
    const windows = view.windows ?? [];

    const withId = (id: string | null | undefined) =>
      windows.find((window) => window.window_id === id);

    const initial =
      shown === null
        ? withId(view.active_window_id)
        : windows[Math.min(shown.index, windows.length - 1)];

    return withId(wanted) ?? withId(shown?.id) ?? initial ?? windows[0];
  };

  const settle = (window: RexWindow) => {
    const settled = own(window);
    const focused = settled.focused_block_id;

    for (const id of terminalsIn(window)) {
      if (id !== focused) {
        zoomed.delete(id);
      } else if (!recent.includes(id)) {
        recent = [...recent, id];
      }
    }

    return settled;
  };

  const windowOf = (view: SessionView | null) => {
    if (view === null) {
      shown = null;
      wanted = null;
    }

    const window = view === null ? undefined : pick(view);

    if (window === undefined) {
      return window;
    }

    const id = window.window_id;
    shown = { id, index: view?.windows?.indexOf(window) ?? 0 };
    wanted = wanted === id ? null : wanted;

    return settle(window);
  };

  return {
    focus,
    own,
    windowOf,
    select: (windowId: string) => {
      wanted = windowId;
    },
    step: (view: SessionView, offset: number) => {
      const window = windowOf(view);
      const terminals = window === undefined ? [] : terminalsIn(window);
      const from = terminals.indexOf(window?.focused_block_id ?? "");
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
