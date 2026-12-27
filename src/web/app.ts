import { ROUTES } from "../shared/page-protocol.ts";
import type { AddressField } from "../shared/page-protocol.ts";
import { reloadOnNewAddress, takeAddress } from "./address.ts";
import { newSession, shellLayout } from "./api.ts";
import { themeFor } from "./core/color-scheme.ts";
import { blocksIn, focusedBlock } from "./core/layout.ts";
import { currentTab } from "./core/selection.ts";
import { createSessionFinder } from "./core/session-finder.ts";
import { START } from "./core/state.ts";
import type { Session } from "./core/state.ts";
import { update } from "./core/update.ts";
import type { StateEvent } from "./core/update.ts";
import { viewOf } from "./core/view.ts";
import type { View } from "./core/view.ts";
import { loadAppearance } from "./look.ts";
import { createMemory } from "./memory.ts";
import { createPane } from "./pane.ts";
import type { Pane, PaneAction } from "./pane.ts";
import { createAttachment } from "./rex/attachment.ts";
import { createRex, openControlSocket } from "./rex/client.ts";
import type { ConnectionStatus } from "./rex/client.ts";
import { RexError } from "./rex/errors.ts";
import { eventFrom, processFrom, sessionFrom } from "./rex/from-protocol.ts";
import type { RexEvent } from "./rex/from-protocol.ts";
import { applyTheme } from "./theme.ts";
import { find, nextEvent } from "./ui/dom.ts";
import { retryLater } from "./ui/retry.ts";
import { listenForShortcuts } from "./ui/shortcuts.ts";
import type { ShortcutAction } from "./ui/shortcuts.ts";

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
const tabItems = new Map<string, ReturnType<typeof createTab>>();
let state = START;

const activeTab = () => currentTab(state.selection, state.session);

const tell = (error: Error) => {
  showNotice(error.message);
};

const report = (error: Error) => {
  if (!(error instanceof RexError && error.code === "disconnected")) {
    tell(error);
  }
};

const tellUnlessFromRex = (error: Error) => {
  if (!(error instanceof RexError)) {
    tell(error);
  }
};

const act = async <Result>(
  action: () => Promise<Result>,
  onError: (error: Error) => void = report
) => {
  try {
    await action();
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }

    onError(error);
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

const inSession = <Result>(run: (sessionId: string) => Promise<Result>) => {
  if (state.session !== null && activeTab() !== null) {
    const { id } = state.session;
    void act(async () => await run(id), tell);
  }
};

const apply = (event: StateEvent) => {
  const before = state;
  state = update(state, event);

  if (state === before) {
    return false;
  }

  render();

  return true;
};

const applyAndFollow = (event: StateEvent) => {
  const isChanged = apply(event);

  if (isChanged) {
    followFocus();
  }

  return isChanged;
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
      applyAndFollow({ blockId: first, kind: "blockFocused" });
    }
  });
};

const step = (offset: number) => {
  applyAndFollow({ offset, kind: "focusStepped" });
};

const toggleZoom = (blockId: string | null) => {
  if (blockId !== null) {
    applyAndFollow({ blockId, kind: "zoomToggled" });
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
    applyAndFollow({ tabId, kind: "tabSelected" });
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

const renderTabs = ({ isConnected, tabs }: View) => {
  const hasTabs = tabs.length > 1;
  ui.bar.hidden = !hasTabs && appearance.panes.hasHeaders;
  root.classList.toggle("has-tabs", hasTabs);

  for (const [id, { item }] of tabItems) {
    if (!tabs.some((tab) => tab.id === id)) {
      item.remove();
      tabItems.delete(id);
    }
  }

  for (const [index, { id, isCurrent, name }] of tabs.entries()) {
    const created = tabItems.get(id) ?? createTab(id);
    const { close, item, select } = created;
    tabItems.set(id, created);
    select.textContent = name;
    select.title = name;
    close.disabled = !isConnected;
    close.setAttribute("aria-label", `Close tab ${name}`);

    if (isCurrent) {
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

const paneFor = (sessionId: string, blockId: string) => {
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
        apply({ blockId, kind: "blockFocused" });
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

const renderPanes = (view: View) => {
  const shown = new Set(view.panes.map((pane) => pane.blockId));

  for (const [id, pane] of panes) {
    if (!view.blockIds.has(id)) {
      pane.dispose();
      panes.delete(id);
    } else if (!shown.has(id)) {
      pane.element.hidden = true;
      pane.element.classList.remove("focused");
      pane.setActive(false);
    }
  }

  if (state.session !== null) {
    for (const {
      blockId,
      isFloating,
      isFocused,
      name,
      rect,
      title,
      z,
    } of view.panes) {
      const pane = paneFor(state.session.id, blockId);
      const [x, y, width, height] = rect;
      const { style } = pane.element;
      style.setProperty("--height", percent(height));
      style.setProperty("--left", percent(x));
      style.setProperty("--top", percent(y));
      style.setProperty("--width", percent(width));
      style.zIndex = String(z);

      if (title !== null) {
        pane.setTitle(title);
      }

      pane.setAlone(view.isAlone);
      pane.element.hidden = false;
      pane.element.classList.toggle("floating", isFloating);
      pane.element.classList.toggle("focused", isFocused);
      pane.element.setAttribute("aria-label", name);
      pane.setActive(isSeen());
    }
  }

  for (const pane of panes.values()) {
    pane.setConnected(view.isConnected);
  }

  ui.empty.hidden = !view.isEmpty;
  ui.emptyNew.disabled = !view.isConnected;
  ui.newTab.disabled = !view.isConnected;
  ui.splitDown.disabled = !view.canSplit;
  ui.splitRight.disabled = !view.canSplit;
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
  const view = viewOf(state);
  renderTabs(view);
  renderPanes(view);
};

const lookUpPrograms = (sessionId: string) => {
  const unknown = (state.session?.tabs ?? [])
    .flatMap(blocksIn)
    .filter((id) => id !== "" && !state.titles.has(id));

  for (const blockId of unknown) {
    void act(async () => {
      const answer = await call("com.superlogical.terminal.process", {
        args: {},
        block_id: blockId,
        session_id: sessionId,
      });

      apply({ blockId, kind: "programRead", process: processFrom(answer) });
    }, tellUnlessFromRex);
  }
};

const show = (session: Session) => {
  if (applyAndFollow({ session, kind: "sessionRead" })) {
    lookUpPrograms(session.id);
  }
};

const addTab = async (sessionId: string) => {
  const { window_id: added } = await call("session.new_window", {
    focus: false,
    layout: shellLayout(cwd),
    session_id: sessionId,
  });

  if (added !== undefined && added !== null) {
    applyAndFollow({ kind: "tabSelected", tabId: added });
  }
};

const attach = async () => {
  const sessionId = await findSession();

  if (state.session !== null && state.session.id !== sessionId) {
    apply({ kind: "sessionLost" });
  }

  const { view } = await call("session.attach", { session_id: sessionId });
  const attached = sessionFrom(view);
  const { isOpening } = state;
  show(attached);

  if (isOpening && attached.tabs.length === 0) {
    void act(async () => {
      await addTab(sessionId);
    });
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
  if (state.session === null) {
    attachment.start();

    return;
  }

  const { id } = state.session;
  void act(async () => {
    await addTab(id);
  }, tell);
};

let refreshing = false;
let stale = false;

const fetchView = async () => {
  const { session } = state;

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
      apply({ kind: "sessionLost" });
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

const perform = async ({
  callId,
  url,
}: Extract<RexEvent, { kind: "request" }>) => {
  if (url === null) {
    await call("client.reply", {
      call_id: callId,
      error: {
        code: "not_supported",
        message: "This pane only opens http and https links",
      },
    });

    return;
  }

  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  anchor.textContent = url;
  anchor.addEventListener("click", () => {
    ui.notice.hidden = true;
  });
  showNotice("Open ", anchor);
  await call("client.reply", { call_id: callId, result: null });
};

const handleEvent = (event: RexEvent) => {
  if (event.kind === "request") {
    void act(async () => {
      await perform(event);
    });

    return;
  }

  if (event.sessionId !== state.session?.id) {
    return;
  }

  if (event.kind === "program") {
    const { blockId, process } = event;
    apply({ blockId, process, kind: "programRead" });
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

document.addEventListener("visibilitychange", render);

rex.start({
  onEvent: (received) => {
    const event = eventFrom(received);

    if (event !== null) {
      handleEvent(event);
    }
  },
  onStatus: (status) => {
    ui.connection.hidden = status === "connected";
    ui.connection.textContent = CONNECTION_TEXT[status];
    apply({ isConnected: status === "connected", kind: "connectionChanged" });

    if (status !== "connected") {
      attachment.stop();
    }
  },
  onWelcome: attachment.start,
});
