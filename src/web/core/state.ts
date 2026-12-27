/** A horizontal split puts the new pane to the right of the old one. */
export type Direction = "horizontal" | "vertical";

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

/** The program in front. `home` is null when Rex doesn't say. */
export interface Process {
  readonly command: string;
  readonly home: string | null;
  readonly path: string;
}

/** What a pane's header says about its program. */
export interface Title {
  readonly folder: string;
  readonly path: string;
  readonly program: string;
}

/**
 * The pane's own tab, focus, and zoom. Rex keeps one of each per session, so
 * changing Rex's would also move every other app that shows the session.
 * `recent` has the blocks that had the focus, newest first. `wanted` is a tab
 * that was selected, but that Rex may not have listed yet.
 */
export interface Selection {
  readonly recent: readonly string[];
  readonly shown: { readonly id: string; readonly index: number } | null;
  readonly wanted: string | null;
  readonly zoomed: ReadonlySet<string>;
}

/** `isOpening` ends when the page has read a session for the first time. */
export interface State {
  readonly home: string;
  readonly isConnected: boolean;
  readonly isOpening: boolean;
  readonly selection: Selection;
  readonly session: Session | null;
  readonly titles: ReadonlyMap<string, Title>;
}

export const START: State = {
  home: "",
  isConnected: false,
  isOpening: true,
  selection: { recent: [], shown: null, wanted: null, zoomed: new Set() },
  session: null,
  titles: new Map(),
};

/** Rex's answers and events can arrive out of order. */
export const newerSession = (held: Session | null, next: Session) =>
  held === null || held.id !== next.id || next.revision >= held.revision
    ? next
    : held;
