import {
  focusBlock,
  selectTab,
  settle,
  stepFocus,
  toggleZoom,
} from "./selection.ts";
import { newerSession } from "./state.ts";
import type { Process, Session, State } from "./state.ts";
import { titleFrom } from "./title.ts";

export type StateEvent =
  | { readonly blockId: string; readonly kind: "blockFocused" }
  | {
      readonly blockId: string;
      readonly kind: "programRead";
      readonly process: Process;
    }
  | { readonly blockId: string; readonly kind: "zoomToggled" }
  | { readonly isConnected: boolean; readonly kind: "connectionChanged" }
  | { readonly kind: "focusStepped"; readonly offset: number }
  | { readonly kind: "sessionLost" }
  | { readonly kind: "sessionRead"; readonly session: Session }
  | { readonly kind: "tabSelected"; readonly tabId: string };

const readProgram = (state: State, blockId: string, process: Process) => {
  const home = process.home ?? state.home;
  const titles = new Map(state.titles).set(blockId, titleFrom(process, home));

  return { ...state, home, titles } satisfies State;
};

const readSession = (state: State, next: Session) => {
  const session = newerSession(state.session, next);

  return session === state.session
    ? state
    : ({ ...state, isOpening: false, session } satisfies State);
};

const change = (state: State, event: StateEvent) => {
  const { selection, session } = state;

  switch (event.kind) {
    case "blockFocused": {
      return { ...state, selection: focusBlock(selection, event.blockId) };
    }

    case "connectionChanged": {
      return { ...state, isConnected: event.isConnected };
    }

    case "focusStepped": {
      return session === null
        ? state
        : { ...state, selection: stepFocus(selection, session, event.offset) };
    }

    case "programRead": {
      return readProgram(state, event.blockId, event.process);
    }

    case "sessionLost": {
      return { ...state, session: null };
    }

    case "sessionRead": {
      return readSession(state, event.session);
    }

    case "tabSelected": {
      return { ...state, selection: selectTab(selection, event.tabId) };
    }

    case "zoomToggled": {
      return { ...state, selection: toggleZoom(selection, event.blockId) };
    }

    default: {
      return event satisfies never;
    }
  }
};

/** Returns the same state when the event changes nothing. */
export const update = (state: State, event: StateEvent) => {
  const next = change(state, event);

  return next === state
    ? state
    : ({
        ...next,
        selection: settle(next.selection, next.session),
      } satisfies State);
};
