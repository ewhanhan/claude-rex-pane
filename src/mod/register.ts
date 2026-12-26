import type { EngineInterface, Register } from "claude-code";

import { closeShownPage, reconnectPage, showPage } from "./browser.ts";
import { isRexRunning, startServer } from "./server.ts";
import type { PageServer } from "./server.ts";

const RECONNECT_TRIES = 5;
const RETRY_MS = 1000;
const NOT_RUNNING = "Rex isn't running. Open the Rex app, then try again.";

interface RexPane {
  reconnecting: Promise<void> | null;
  server: Promise<PageServer> | null;
}

const getServer = async ($: EngineInterface, pane: RexPane) => {
  pane.server ??= startServer($, () => {
    pane.server = null;
  });

  try {
    return await pane.server;
  } catch (error) {
    pane.server = null;

    throw error;
  }
};

const reconnect = async ($: EngineInterface, pane: RexPane, attempt = 0) => {
  pane.reconnecting = reconnectPage($, async () => await getServer($, pane));

  try {
    await pane.reconnecting;
  } catch (error) {
    $.ui.log(`rex-pane: ${String(error)}`, { to: "debug" });

    if (attempt < RECONNECT_TRIES) {
      $.clock.after(RETRY_MS * 2 ** attempt, () => {
        void reconnect($, pane, attempt + 1);
      });
    }
  }
};

const toggle = async ($: EngineInterface, pane: RexPane) => {
  await Promise.allSettled([pane.reconnecting]);

  try {
    if (await closeShownPage($)) {
      return "Rex is closed here. Its session keeps running in Rex.";
    }

    if (!(await isRexRunning($))) {
      return NOT_RUNNING;
    }

    await showPage($, await getServer($, pane));

    return "Rex is open.";
  } catch (error) {
    return `Rex could not be opened. ${String(error)}`;
  }
};

export const register: Register = (on) => {
  const pane: RexPane = { reconnecting: null, server: null };

  on("session.start", async ($, e, next) => {
    void reconnect($, pane);

    await $.command.register({
      description: "Open Rex, or close it again",
      immediate: true,
      name: "rex-pane",
    });

    return await next(e);
  });

  on("command.run", { command: "rex-pane" }, async ($) => ({
    text: await toggle($, pane),
  }));
};
