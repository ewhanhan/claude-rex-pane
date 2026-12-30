import type { EngineInterface, Register } from "claude-code";

import {
  CLOSED,
  drawAnswer,
  NOT_IN_APP,
  NOT_OPENED,
  NOT_RUNNING,
  OPENED,
  OUT_OF_SIGHT,
} from "./answer.ts";
import type { WayOut } from "./answer.ts";
import {
  closeShownPage,
  findShownTab,
  reconnectPage,
  showPage,
} from "./browser.ts";
import { BROWSER_TOOLS, reachesRex, REFUSAL } from "./guard.ts";
import { isRexRunning, startRex, startServer } from "./server.ts";
import type { PageServer } from "./server.ts";

const RECONNECT_TRIES = 5;
const RETRY_MS = 1000;
const SHORT_LIFE_MS = 10_000;

const NOT_RECONNECTED = "Couldn’t reconnect. Type /rex-pane to try again.";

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

const open = async ($: EngineInterface, pane: RexPane) => {
  if (!(await isRexRunning($))) {
    return NOT_RUNNING;
  }

  const page = await getServer($, pane);
  await showPage($, page);

  const shownTab = await findShownTab($, page);

  return shownTab === null ? OUT_OF_SIGHT : OPENED;
};

const close = async ($: EngineInterface, pane: RexPane) => {
  const [server] = await Promise.allSettled([pane.server]);

  return (
    server.status === "fulfilled" &&
    server.value !== null &&
    (await closeShownPage($, server.value))
  );
};

const carryOut = async (
  $: EngineInterface,
  pane: RexPane,
  wish: WayOut | "toggle"
) => {
  if (wish === "toggle" && (await close($, pane))) {
    return CLOSED;
  }

  if (wish === "Open Rex") {
    await startRex($);
  }

  return await open($, pane);
};

const answer = async (
  $: EngineInterface,
  pane: RexPane,
  wish: WayOut | "toggle"
) => {
  if (!(await isDesktopApp($))) {
    return NOT_IN_APP;
  }

  await Promise.allSettled([pane.reconnecting]);

  try {
    return await carryOut($, pane, wish);
  } catch (error) {
    return `${NOT_OPENED} ${String(error)}`;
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
    const text = await answer($, pane, "toggle");

    if (text !== OPENED && text !== CLOSED) {
      return { text };
    }

    $.ui.toast(text);

    return {};
  });

  on(
    "ui.render",
    { component: "CommandOutput", props: { command: "rex-pane" } },
    async ($, row, draw) =>
      await drawAnswer(
        $,
        row,
        draw,
        async (wayOut) => await answer($, pane, wayOut)
      )
  );
};
