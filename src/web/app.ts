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
import type { ServerEvent } from "./api.ts";
import { themeFor } from "./core/color-scheme.ts";
import { blocksIn, focusedBlock, placePanes } from "./core/layout.ts";
import type { Placement } from "./core/layout.ts";
import { createSelection } from "./core/selection.ts";
import { createSessionFinder } from "./core/session-finder.ts";
import { newerSession } from "./core/state.ts";
import type { Session } from "./core/state.ts";
import { paneName, tabName, titleFrom } from "./core/title.ts";
import type { Title } from "./core/title.ts";
import { find, nextEvent } from "./dom.ts";
import { loadAppearance } from "./look.ts";
import { createMemory } from "./memory.ts";
import { createPane } from "./pane.ts";
import type { Pane, PaneAction } from "./pane.ts";
import { createRex, openControlSocket, retryLater, RexError } from "./rex.ts";
import type { ConnectionStatus } from "./rex.ts";
import { createAttachment } from "./rex/attachment.ts";
import { processFrom, sessionFrom } from "./rex/from-protocol.ts";
import { listenForShortcuts } from "./shortcuts.ts";
import type { ShortcutAction } from "./shortcuts.ts";
import { applyTheme } from "./theme.ts";

type PerformRequest = z.infer<typeof performRequest>;

type SessionEvent = z.infer<typeof sessionEvent>;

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
const tabItems = new Map<string, ReturnType<typeof createTab>>();
const selection = createSelection();
let session: Session | null = null;

const activeTab = () => selection.tabOf(session);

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
  if (session !== null && activeTab() !== null) {
    const { id } = session;
    void act(async () => await run(id));
  }
};

const moveTo = (move: () => void) => {
  move();
  render();
  followFocus();
};

const split = (direction: "horizontal" | "vertical", blockId?: string) => {
  const tab = activeTab();
  const anchor = blockId ?? (tab && focusedBlock(tab));

  inSession(async (sessionId) => {
    const { block_ids: added } = await call("session.new_split", {
      direction,
      focus: false,
      layout: shellLayout(cwd),
      session_id: sessionId,
      side: "after",
      ...(anchor !== null && { anchor_id: anchor }),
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
  const current = session;

  if (current !== null) {
    moveTo(() => {
      selection.step(current, offset);
    });
  }
};

const toggleZoom = (blockId: string | null) => {
  if (blockId !== null) {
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
    const tab = activeTab();
    toggleZoom(tab && focusedBlock(tab));
  },
};

const createTab = (tabId: string) => {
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
      selection.select(tabId);
    });
  });
  close.addEventListener("click", () => {
    inSession(
      async (sessionId) =>
        await call("session.close_window", {
          session_id: sessionId,
          window_id: tabId,
        })
    );
  });

  return { close, item, select };
};

const renderTabs = () => {
  const tabs = (session?.tabs ?? []).map((each) => selection.own(each));
  const hasTabs = tabs.length > 1;
  ui.bar.hidden = !hasTabs && appearance.panes.hasHeaders;
  root.classList.toggle("has-tabs", hasTabs);
  const activeId = activeTab()?.id;

  for (const [id, { item }] of tabItems) {
    if (!tabs.some((tab) => tab.id === id)) {
      item.remove();
      tabItems.delete(id);
    }
  }

  for (const [index, tab] of tabs.entries()) {
    const created = tabItems.get(tab.id) ?? createTab(tab.id);
    const { close, item, select } = created;
    const name = tabName(tab, titles);
    tabItems.set(tab.id, created);
    select.textContent = name;
    select.title = name;
    close.setAttribute("aria-label", `Close tab ${name}`);

    if (tab.id === activeId) {
      select.setAttribute("aria-current", "page");
    } else {
      select.removeAttribute("aria-current");
    }

    if (ui.tabs.children[index] !== item) {
      ui.tabs.insertBefore(item, ui.tabs.children[index] ?? null);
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
      if (activeTab()?.focusedId !== blockId) {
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

const percent = (fraction: number) => `${fraction * 100}%`;

const renderPanes = () => {
  const tab = activeTab();
  const placed = tab === null ? [] : placePanes(tab);
  const terminals = placed.filter((placement) => placement.isTerminal);
  const shown = new Set(terminals.map((placement) => placement.blockId));
  const alive = new Set(session?.tabs.flatMap(blocksIn));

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

  if (session !== null && tab !== null) {
    const isAlone = blocksIn(tab).length < 2;

    for (const placement of terminals) {
      const pane = paneFor(session.id, placement);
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

      pane.setAlone(isAlone);
      pane.element.hidden = false;
      pane.element.classList.toggle("floating", placement.isFloating);
      pane.element.classList.toggle(
        "focused",
        terminals.length > 1 && placement.blockId === tab.focusedId
      );
      pane.element.setAttribute("aria-label", paneName(placement.label, title));
      pane.setActive(isSeen());
    }
  }

  ui.empty.hidden = tab !== null || isOpening;
  ui.splitRight.disabled = tab === null;
  ui.splitDown.disabled = tab === null;
};

const followFocus = () => {
  const pane = panes.get(activeTab()?.focusedId ?? "");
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
  const unknown = (session?.tabs ?? [])
    .flatMap(blocksIn)
    .filter((id) => id !== "" && !titles.has(id));

  await Promise.allSettled(
    unknown.map(async (blockId) => {
      const process = processFrom(
        await call("com.superlogical.terminal.process", {
          args: {},
          block_id: blockId,
          session_id: sessionId,
        })
      );

      home = process.home ?? home;
      titles.set(blockId, titleFrom(process, home));
    })
  );
  render();
};

const show = (next: Session) => {
  const held = session;
  session = newerSession(session, next);

  if (session === held) {
    return;
  }

  render();
  followFocus();
  void act(async () => {
    await lookUpPrograms(next.id);
  });
};

const forget = () => {
  session = null;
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

  if (session !== null && session.id !== sessionId) {
    forget();
  }

  const { view } = await call("session.attach", { session_id: sessionId });
  const attached = sessionFrom(view);
  show(attached);

  if (isOpening) {
    isOpening = false;

    if (attached.tabs.length === 0) {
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
  if (session === null) {
    attachment.start();

    return;
  }

  const { id } = session;
  void act(async () => {
    await addTab(id);
  });
};

let refreshing = false;
let stale = false;

const fetchView = async () => {
  if (!stale || session === null) {
    refreshing = false;

    return;
  }

  stale = false;

  try {
    const view = await call("session.view", { session_id: session.id });
    show(sessionFrom(view));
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
    titles.set(event.payload.block_id, titleFrom(processFrom(state), home));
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

  if (scope === undefined || scope.session_id !== session?.id) {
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
