import type { z } from "zod";

import { ROUTES } from "../shared/page-protocol.ts";
import type { AddressField } from "../shared/page-protocol.ts";
import { reloadOnNewAddress, takeAddress } from "./address.ts";
import {
  newSession,
  openUrlArgs,
  performRequest,
  sessionEvent,
  sessionScope,
  processState,
  shellLayout,
} from "./api.ts";
import type { RexWindow, ServerEvent, SessionView } from "./api.ts";
import { themeFor } from "./core/color-scheme.ts";
import { createSessionFinder } from "./core/session-finder.ts";
import { find, nextEvent } from "./dom.ts";
import { placePanes } from "./layout.ts";
import type { Placement } from "./layout.ts";
import { loadAppearance } from "./look.ts";
import { createMemory } from "./memory.ts";
import { createPane } from "./pane.ts";
import type { Pane, PaneAction } from "./pane.ts";
import { createRex, openControlSocket, retryLater, RexError } from "./rex.ts";
import type { ConnectionStatus } from "./rex.ts";
import { createAttachment } from "./rex/attachment.ts";
import { createSelection } from "./selection.ts";
import { newerView } from "./session.ts";
import { listenForShortcuts } from "./shortcuts.ts";
import type { ShortcutAction } from "./shortcuts.ts";
import { applyTheme } from "./theme.ts";
import { titleFrom } from "./title.ts";
import type { Title } from "./title.ts";

type PerformRequest = z.infer<typeof performRequest>;

type SessionEvent = z.infer<typeof sessionEvent>;

const DEFAULT_LABEL_ID_LENGTH = 8;

const CONNECTION_TEXT: Record<ConnectionStatus, string> = {
  connected: "",
  connecting: "Connecting to Rex…",
  reconnecting: "Lost the connection to Rex. Reconnecting…",
};

const ui = {
  bar: find("#bar", HTMLElement),
  connection: find("#connection", HTMLParagraphElement),
  empty: find("#empty", HTMLDivElement),
  emptyNew: find("#empty-new", HTMLButtonElement),
  newTab: find("#new-tab", HTMLButtonElement),
  notice: find("#notice", HTMLDivElement),
  noticeClose: find("#notice-close", HTMLButtonElement),
  noticeText: find("#notice-text", HTMLParagraphElement),
  panes: find("#panes", HTMLElement),
  splitDown: find("#split-down", HTMLButtonElement),
  splitRight: find("#split-right", HTMLButtonElement),
  tabs: find("#tabs", HTMLUListElement),
};

const fragment = takeAddress();

reloadOnNewAddress();

const required = (name: AddressField) => {
  const value = fragment.get(name) ?? "";

  if (value !== "") {
    return value;
  }

  ui.connection.hidden = false;
  ui.connection.textContent = `This address has no ${name}. Open the pane again from Claude.`;
  throw new Error(`Missing ${name}`);
};

const token = required("token");
const label = required("label");
const cwd = required("cwd");

const socketUrl = (path: string) =>
  `ws://${location.host}${path}?token=${encodeURIComponent(token)}`;

const showNotice = (...content: (Node | string)[]) => {
  ui.noticeText.replaceChildren(...content);
  ui.notice.hidden = false;
};

ui.noticeClose.addEventListener("click", () => {
  ui.notice.hidden = true;
});

const appearance = loadAppearance();
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const look = { appearance, theme: themeFor(appearance, systemDark.matches) };
const root = document.documentElement;

root.classList.toggle("compact", appearance.panes.isCompact);

root.classList.toggle("fades-inactive", appearance.panes.fadesInactive);

root.classList.toggle("has-active-border", appearance.panes.hasActiveBorder);

root.classList.toggle("has-headers", appearance.panes.hasHeaders);

if (look.theme !== null) {
  applyTheme(root, look.theme);
}

if (appearance.scheme === "system") {
  systemDark.addEventListener("change", () => {
    location.reload();
  });
}

const panes = new Map<string, Pane>();
const titles = new Map<string, Title>();
let home = "";
const tabs = new Map<string, ReturnType<typeof createTab>>();
const selection = createSelection();
let view: SessionView | null = null;

const activeWindow = () => selection.windowOf(view);

const focusedBlock = (window: RexWindow) =>
  window.focused_block_id ?? window.layers?.[0]?.blocks?.[0]?.block_id;

const tabName = (window: RexWindow) => {
  const fallback = `Window ${window.window_id.slice(-DEFAULT_LABEL_ID_LENGTH)}`;

  const given = window.label ?? "";

  if (given !== "" && given !== fallback) {
    return given;
  }

  return titles.get(focusedBlock(window) ?? "")?.program ?? "Terminal";
};

const report = (error: Error) => {
  if (!(error instanceof RexError && error.code === "disconnected")) {
    showNotice(error.message);
  }
};

const act = async <Result>(action: () => Promise<Result>) => {
  try {
    await action();
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }

    report(error);
  }
};

const rex = createRex({
  connect: openControlSocket(socketUrl(ROUTES.control)),
  retry: retryLater,
});

const { call } = rex;
const isSeen = () => document.visibilityState === "visible";

const untilSeen = async (): Promise<void> => {
  if (!isSeen()) {
    await nextEvent(document, "visibilitychange");
    await untilSeen();
  }
};

const memory = createMemory(cwd, token);

const findSession = createSessionFinder({
  untilSeen,
  create: async (key) => {
    const made = await call("session.create", newSession({ cwd, key, label }));

    return made.session_id;
  },
  list: async () => {
    const { sessions } = await call("session.list", {});

    return sessions?.map((each) => each.session_id) ?? [];
  },
  memory: {
    ...memory,
    remember: async (id) => {
      await act(async () => {
        await memory.remember(id);
      });
    },
  },
});

let isOpening = true;

const inSession = <Result>(run: (sessionId: string) => Promise<Result>) => {
  if (view !== null && activeWindow() !== undefined) {
    const sessionId = view.session_id;
    void act(async () => await run(sessionId));
  }
};

const moveTo = (move: () => void) => {
  move();
  render();
  followFocus();
};

const split = (direction: "horizontal" | "vertical", blockId?: string) => {
  const window = activeWindow();
  const anchor = blockId ?? (window && focusedBlock(window));

  inSession(async (sessionId) => {
    const { block_ids: added } = await call("session.new_split", {
      direction,
      focus: false,
      layout: shellLayout(cwd),
      session_id: sessionId,
      side: "after",
      ...(anchor !== undefined && { anchor_id: anchor }),
    });

    const [first] = added ?? [];

    if (first !== undefined) {
      moveTo(() => {
        selection.focus(first);
      });
    }
  });
};

const step = (offset: number) => {
  const current = view;

  if (current !== null) {
    moveTo(() => {
      selection.step(current, offset);
    });
  }
};

const toggleZoom = (blockId: string | undefined) => {
  if (blockId !== undefined) {
    moveTo(() => {
      selection.toggleZoom(blockId);
    });
  }
};

const SHORTCUT_RUNNERS: Record<ShortcutAction, () => void> = {
  nextPane: () => {
    step(1);
  },
  previousPane: () => {
    step(-1);
  },
  splitDown: () => {
    split("vertical");
  },
  splitRight: () => {
    split("horizontal");
  },
  toggleZoom: () => {
    const window = activeWindow();
    toggleZoom(window && focusedBlock(window));
  },
};

const createTab = (windowId: string) => {
  const item = document.createElement("li");
  const select = document.createElement("button");
  const close = document.createElement("button");
  item.className = "tab";
  select.type = "button";
  select.className = "tab-select";
  close.type = "button";
  close.className = "tab-close";
  close.textContent = "×";
  item.append(select, close);

  select.addEventListener("click", () => {
    moveTo(() => {
      selection.select(windowId);
    });
  });
  close.addEventListener("click", () => {
    inSession(
      async (sessionId) =>
        await call("session.close_window", {
          session_id: sessionId,
          window_id: windowId,
        })
    );
  });

  return { close, item, select };
};

const renderTabs = () => {
  const windows = (view?.windows ?? []).map((each) => selection.own(each));
  const hasTabs = windows.length > 1;
  ui.bar.hidden = !hasTabs && appearance.panes.hasHeaders;
  root.classList.toggle("has-tabs", hasTabs);
  const active = activeWindow()?.window_id;

  for (const [id, tab] of tabs) {
    if (!windows.some((window) => window.window_id === id)) {
      tab.item.remove();
      tabs.delete(id);
    }
  }

  for (const [index, window] of windows.entries()) {
    const tab = tabs.get(window.window_id) ?? createTab(window.window_id);
    const name = tabName(window);
    tabs.set(window.window_id, tab);
    tab.select.textContent = name;
    tab.select.title = name;
    tab.close.setAttribute("aria-label", `Close tab ${name}`);

    if (window.window_id === active) {
      tab.select.setAttribute("aria-current", "page");
    } else {
      tab.select.removeAttribute("aria-current");
    }

    if (ui.tabs.children[index] !== tab.item) {
      ui.tabs.insertBefore(tab.item, ui.tabs.children[index] ?? null);
    }
  }
};

const runPaneAction = (action: PaneAction, blockId: string) => {
  const runners: Record<PaneAction, () => void> = {
    closePane: () => {
      inSession(
        async (sessionId) =>
          await call("block.close", {
            block_id: blockId,
            session_id: sessionId,
          })
      );
    },
    newTab: newTerminal,
    splitDown: () => {
      split("vertical", blockId);
    },
    splitRight: () => {
      split("horizontal", blockId);
    },
    toggleZoom: () => {
      toggleZoom(blockId);
    },
  };

  runners[action]();
};

const paneFor = (sessionId: string, { blockId }: Placement) => {
  const existing = panes.get(blockId);

  if (existing !== undefined) {
    return existing;
  }

  const pane = createPane({
    blockId,
    call,
    look,
    sessionId,
    canWrite: () => attachment.isAttached() && rex.isConnected(),
    dataUrl: socketUrl(ROUTES.data),
    onAction: (action) => {
      runPaneAction(action, blockId);
    },
    onFocus: () => {
      if (activeWindow()?.focused_block_id !== blockId) {
        selection.focus(blockId);
        render();
      }
    },
    onInputLost: () => {
      showNotice(
        "Some of your input didn't reach Rex, and the rest was discarded. Check the command line before you go on."
      );
    },
  });

  panes.set(blockId, pane);
  ui.panes.append(pane.element);

  return pane;
};

const blockCount = (window: RexWindow | undefined) =>
  (window?.layers ?? []).reduce(
    (count, layer) => count + (layer.blocks?.length ?? 0),
    0
  );

const percent = (fraction: number) => `${fraction * 100}%`;

const renderPanes = () => {
  const window = activeWindow();

  const placed =
    view !== null && window !== undefined ? placePanes(window) : [];

  const terminals = placed.filter((placement) => placement.terminal);
  const shown = new Set(terminals.map((placement) => placement.blockId));

  const alive = new Set(
    view?.windows?.flatMap((each) =>
      (each.layers ?? []).flatMap((layer) =>
        (layer.blocks ?? []).map((block) => block.block_id)
      )
    )
  );

  for (const [id, pane] of panes) {
    if (!alive.has(id)) {
      pane.dispose();
      panes.delete(id);
    } else if (!shown.has(id)) {
      pane.element.hidden = true;
      pane.element.classList.remove("focused");
      pane.setActive(false);
    }
  }

  if (view !== null) {
    for (const placement of terminals) {
      const pane = paneFor(view.session_id, placement);
      const [x, y, width, height] = placement.rect;
      const title = titles.get(placement.blockId);
      const { style } = pane.element;
      style.setProperty("--height", percent(height));
      style.setProperty("--left", percent(x));
      style.setProperty("--top", percent(y));
      style.setProperty("--width", percent(width));
      style.zIndex = String(placement.z);

      if (title !== undefined) {
        pane.setTitle(title);
      }

      pane.setAlone(blockCount(window) < 2);
      pane.element.hidden = false;
      pane.element.classList.toggle("floating", placement.floating);
      pane.element.classList.toggle(
        "focused",
        terminals.length > 1 && placement.blockId === window?.focused_block_id
      );
      pane.element.setAttribute(
        "aria-label",
        placement.label ?? title?.program ?? "Terminal"
      );
      pane.setActive(isSeen());
    }
  }

  ui.empty.hidden = window !== undefined || isOpening;
  ui.splitRight.disabled = window === undefined;
  ui.splitDown.disabled = window === undefined;
};

const followFocus = () => {
  const window = activeWindow();
  const pane = panes.get(window?.focused_block_id ?? "");
  const holder = document.activeElement;

  const keyboardOnControl =
    holder?.matches("button:focus-visible, a:focus-visible") ?? false;

  if (pane && !keyboardOnControl && !pane.element.contains(holder)) {
    pane.focus();
  }
};

const render = () => {
  renderTabs();
  renderPanes();
};

const lookUpPrograms = async (sessionId: string) => {
  const unknown = (view?.windows ?? [])
    .flatMap((window) => window.layers ?? [])
    .flatMap((layer) => layer.blocks ?? [])
    .map((block) => block.block_id)
    .filter((id) => id !== "" && !titles.has(id));

  await Promise.allSettled(
    unknown.map(async (blockId) => {
      const state = await call("com.superlogical.terminal.process", {
        args: {},
        block_id: blockId,
        session_id: sessionId,
      });

      home = state.home ?? home;
      titles.set(blockId, titleFrom(state, home));
    })
  );
  render();
};

const show = (next: SessionView) => {
  const held = view;
  view = newerView(view, next);

  if (view === held) {
    return;
  }

  render();
  followFocus();
  void act(async () => {
    await lookUpPrograms(next.session_id);
  });
};

const forget = () => {
  view = null;
  render();
};

const addTab = async (sessionId: string) => {
  const { window_id: added } = await call("session.new_window", {
    focus: false,
    layout: shellLayout(cwd),
    session_id: sessionId,
  });

  if (added !== undefined && added !== null) {
    moveTo(() => {
      selection.select(added);
    });
  }
};

const attach = async () => {
  const sessionId = await findSession();

  if (view !== null && view.session_id !== sessionId) {
    forget();
  }

  const { view: attached } = await call("session.attach", {
    session_id: sessionId,
  });

  show(attached);

  if (isOpening) {
    isOpening = false;

    if ((attached.windows ?? []).length === 0) {
      void act(async () => {
        await addTab(sessionId);
      });
    }
  }
};

const attachment = createAttachment({
  attach,
  onAttached: () => {
    for (const pane of panes.values()) {
      pane.resumeInput();
    }
  },
  onError: report,
  retry: retryLater,
});

const newTerminal = () => {
  if (view === null) {
    attachment.start();

    return;
  }

  const sessionId = view.session_id;
  void act(async () => {
    await addTab(sessionId);
  });
};

let refreshing = false;
let stale = false;

const fetchView = async () => {
  if (!stale || view === null) {
    refreshing = false;

    return;
  }

  stale = false;

  try {
    show(await call("session.view", { session_id: view.session_id }));
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }

    if (error instanceof RexError && error.code === "session_not_found") {
      forget();
    } else {
      report(error);
    }
  }

  await fetchView();
};

const refresh = () => {
  stale = true;

  if (!refreshing) {
    refreshing = true;
    void fetchView();
  }
};

const perform = async ({ action, args, call_id }: PerformRequest) => {
  const link =
    action === "client.url.open"
      ? openUrlArgs.safeParse(args).data?.url
      : undefined;

  if (link === undefined) {
    await call("client.reply", {
      call_id,
      error: {
        code: "not_supported",
        message: "This pane only opens http and https links",
      },
    });

    return;
  }

  const anchor = document.createElement("a");
  anchor.href = link;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  anchor.textContent = link;
  anchor.addEventListener("click", () => {
    ui.notice.hidden = true;
  });
  showNotice("Open ", anchor);
  await call("client.reply", { call_id, result: null });
};

const updateProgram = ({ event }: SessionEvent) => {
  if (event.payload.name !== "process_changed") {
    return;
  }

  const state = processState.safeParse(event.payload.payload).data;

  if (state !== undefined) {
    titles.set(event.payload.block_id, titleFrom(state, home));
    render();
  }
};

const handleEvent = ({ payload, type }: ServerEvent) => {
  if (type === "client_perform_requested") {
    const { data: request } = performRequest.safeParse(payload);

    if (request !== undefined) {
      void act(async () => {
        await perform(request);
      });
    }

    return;
  }

  const scope = sessionScope.safeParse(payload).data;

  if (scope === undefined || scope.session_id !== view?.session_id) {
    return;
  }

  if (scope.event?.type === "block_event") {
    const { data } = sessionEvent.safeParse(payload);

    if (data !== undefined) {
      updateProgram(data);
    }
  } else {
    refresh();
  }
};

listenForShortcuts((action) => {
  SHORTCUT_RUNNERS[action]();
});

ui.newTab.addEventListener("click", newTerminal);

ui.emptyNew.addEventListener("click", newTerminal);

ui.splitRight.addEventListener("click", () => {
  split("horizontal");
});

ui.splitDown.addEventListener("click", () => {
  split("vertical");
});

document.addEventListener("visibilitychange", renderPanes);

rex.start({
  onEvent: handleEvent,
  onStatus: (status) => {
    ui.connection.hidden = status === "connected";
    ui.connection.textContent = CONNECTION_TEXT[status];

    if (status !== "connected") {
      attachment.stop();
    }
  },
  onWelcome: attachment.start,
});
