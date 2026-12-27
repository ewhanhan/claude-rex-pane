import { ROUTES } from "../shared/page-protocol.ts";
import type { AddressField } from "../shared/page-protocol.ts";
import { reloadOnNewAddress, takeAddress } from "./address.ts";
import { newSession, shellLayout } from "./api.ts";
import { blocksIn, focusedBlock } from "./core/layout.ts";
import { currentTab } from "./core/selection.ts";
import { createSessionFinder } from "./core/session-finder.ts";
import { START } from "./core/state.ts";
import type { Session } from "./core/state.ts";
import { update } from "./core/update.ts";
import type { StateEvent } from "./core/update.ts";
import { viewOf } from "./core/view.ts";
import { loadAppearance } from "./look.ts";
import { createMemory } from "./memory.ts";
import { createPane } from "./pane.ts";
import type { PaneAction } from "./pane.ts";
import { createAttachment } from "./rex/attachment.ts";
import { createRex, openControlSocket } from "./rex/client.ts";
import type { ConnectionStatus } from "./rex/client.ts";
import { RexError } from "./rex/errors.ts";
import { eventFrom, processFrom, sessionFrom } from "./rex/from-protocol.ts";
import type { RexEvent } from "./rex/from-protocol.ts";
import { nextEvent } from "./ui/dom.ts";
import { createNotices } from "./ui/notice.ts";
import { showAppearance } from "./ui/page-theme.ts";
import { createPanes } from "./ui/panes.ts";
import { retryLater } from "./ui/retry.ts";
import { listenForShortcuts } from "./ui/shortcuts.ts";
import type { ShortcutAction } from "./ui/shortcuts.ts";
import { createTabs } from "./ui/tabs.ts";

const CONNECTION_TEXT: Record<ConnectionStatus, string> = {
  connected: "",
  connecting: "Connecting to Rex…",
  reconnecting: "Lost the connection to Rex. Reconnecting…",
};

const notices = createNotices();

const fragment = takeAddress();

reloadOnNewAddress();

const required = (name: AddressField) => {
  const value = fragment.get(name) ?? "";

  if (value !== "") {
    return value;
  }

  notices.showConnection(
    `This address has no ${name}. Open the pane again from Claude.`
  );
  throw new Error(`Missing ${name}`);
};

const token = required("token");
const label = required("label");
const cwd = required("cwd");

const socketUrl = (path: string) =>
  `ws://${location.host}${path}?token=${encodeURIComponent(token)}`;

const appearance = loadAppearance();
const look = { appearance, theme: showAppearance(appearance) };
let state = START;

const activeTab = () => currentTab(state.selection, state.session);

const tell = (error: Error) => {
  notices.show(error.message);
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

const closeTab = (tabId: string) => {
  inSession(
    async (sessionId) =>
      await call("session.close_window", {
        session_id: sessionId,
        window_id: tabId,
      })
  );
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

const followFocus = () => {
  panes.focus(activeTab()?.focusedId ?? "");
};

const render = () => {
  const view = viewOf(state);
  tabs.render(view);
  panes.render(view, isSeen());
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
    panes.resumeInput();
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

  notices.offerLink(url);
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

const tabs = createTabs({
  onClose: closeTab,
  onNew: newTerminal,
  onSelect: (tabId) => {
    applyAndFollow({ tabId, kind: "tabSelected" });
  },
  onSplit: split,
  panesHaveHeaders: appearance.panes.hasHeaders,
});

const panes = createPanes({
  create: ({ blockId, sessionId }) =>
    createPane({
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
        notices.show(
          "Some of your input didn't reach Rex, and the rest was discarded. Check the command line before you go on."
        );
      },
    }),
  onNew: newTerminal,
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
    notices.showConnection(CONNECTION_TEXT[status]);
    apply({ isConnected: status === "connected", kind: "connectionChanged" });

    if (status !== "connected") {
      attachment.stop();
    }
  },
  onWelcome: attachment.start,
});
