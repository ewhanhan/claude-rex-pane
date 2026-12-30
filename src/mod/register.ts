import type { EngineInterface, Register } from "claude-code";

import {
  closeShownPage,
  findShownTab,
  reconnectPage,
  showPage,
} from "./browser.ts";
import { BROWSER_TOOLS, reachesRex, REFUSAL } from "./guard.ts";
import { isRexRunning, startServer } from "./server.ts";
import type { PageServer } from "./server.ts";

const RECONNECT_TRIES = 5;
const RETRY_MS = 1000;
const SHORT_LIFE_MS = 10_000;

const OPENED = "Terminal opened";

const CLOSED = "Terminal closed, session still running";

const NOT_RUNNING =
  "Rex isn't running. Open the Rex app, then try again. To install Rex, see https://www.superlogical.com/rex/docs/installation";

const NOT_IN_APP = "/rex-pane works only in the Claude desktop app.";

const NOT_RECONNECTED = "Couldn’t reconnect. Type /rex-pane to try again.";

const OUT_OF_SIGHT =
  "Rex is loaded, but it isn't on screen. Open this chat in the Claude app on the computer it runs on, then type /rex-pane again.";

interface RexPane {
  reconnecting: Promise<void> | null;
  server: Promise<PageServer> | null;
}

const isDesktopApp = async ($: EngineInterface) => {
  const entrypoint = await $.env.get("CLAUDE_CODE_ENTRYPOINT");

  return entrypoint?.startsWith("claude-desktop") ?? false;
};

const getServer = async ($: EngineInterface, pane: RexPane) => {
  const startedAt = await $.clock.now();

  pane.server ??= startServer($, async () => {
    pane.server = null;

    if ((await $.clock.now()) - startedAt > SHORT_LIFE_MS) {
      await reconnect($, pane);
    }
  });

  try {
    return await pane.server;
  } catch (error) {
    pane.server = null;

    throw error;
  }
};

const reconnect = async ($: EngineInterface, pane: RexPane, attempt = 0) => {
  const tab = { isOpen: false };

  pane.reconnecting = reconnectPage($, async () => {
    tab.isOpen = true;

    return await getServer($, pane);
  });

  try {
    await pane.reconnecting;
  } catch (error) {
    $.ui.log(`rex-pane: ${String(error)}`, { to: "debug" });

    if (attempt < RECONNECT_TRIES) {
      $.clock.after(RETRY_MS * 2 ** attempt, () => {
        void reconnect($, pane, attempt + 1);
      });
    } else if (tab.isOpen) {
      $.ui.toast(NOT_RECONNECTED);
    }
  }
};

const toggle = async ($: EngineInterface, pane: RexPane) => {
  if (!(await isDesktopApp($))) {
    return NOT_IN_APP;
  }

  await Promise.allSettled([pane.reconnecting]);

  try {
    const [server] = await Promise.allSettled([pane.server]);

    if (
      server.status === "fulfilled" &&
      server.value !== null &&
      (await closeShownPage($, server.value))
    ) {
      return CLOSED;
    }

    if (!(await isRexRunning($))) {
      return NOT_RUNNING;
    }

    const page = await getServer($, pane);
    await showPage($, page);

    const shownTab = await findShownTab($, page);

    return shownTab === null ? OUT_OF_SIGHT : OPENED;
  } catch (error) {
    return `Rex could not be opened. ${String(error)}`;
  }
};

export const register: Register = (on) => {
  const pane: RexPane = { reconnecting: null, server: null };

  on("session.start", async ($, e, next) => {
    if (await isDesktopApp($)) {
      void reconnect($, pane);
    }

    await $.command.register({
      description: "Open Rex, or close it again",
      immediate: true,
      name: "rex-pane",
    });

    return await next(e);
  });

  on("tool.call", { tool: BROWSER_TOOLS }, async ($, call, proceed) => {
    const isOwn = proceed.origin.plugin === "rex-pane";

    return !isOwn && (await reachesRex($, call))
      ? { deny: REFUSAL }
      : await proceed(call);
  }).catch(async (_, call, proceed) =>
    proceed.called ? await proceed(call) : { deny: REFUSAL }
  );

  on("command.run", { command: "rex-pane" }, async ($) => {
    const text = await toggle($, pane);

    if (text !== OPENED && text !== CLOSED) {
      return { text };
    }

    $.ui.toast(text);

    return {};
  });
};
