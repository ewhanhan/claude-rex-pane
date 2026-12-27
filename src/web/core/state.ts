/** Left, top, width, and height, each as a share of the tab. */
export type Rect = readonly [number, number, number, number];

/** A block that a layer shows, and where. */
export interface Leaf {
  readonly blockId: string;
  readonly isTerminal: boolean;
  readonly label: string | null;
  readonly rect: Rect;
}

/**
 * `blockIds` has every block of the layer. `leaves` has only the ones that it
 * shows, so it is empty while the layer is minimized.
 */
export interface Layer {
  readonly blockIds: readonly string[];
  readonly isFloating: boolean;
  readonly leaves: readonly Leaf[];
}

/** `label` is null until a person names the tab. */
export interface Tab {
  readonly focusedId: string | null;
  readonly id: string;
  readonly label: string | null;
  readonly layers: readonly Layer[];
}

/** A tab with the pane's own focus and zoom. */
export interface ShownTab extends Tab {
  readonly zoomedId: string | null;
}

export interface Session {
  readonly activeTabId: string | null;
  readonly id: string;
  readonly revision: number;
  readonly tabs: readonly Tab[];
}

/** Rex's answers and events can arrive out of order. */
export const newerSession = (held: Session | null, next: Session) =>
  held === null || held.id !== next.id || next.revision >= held.revision
    ? next
    : held;
