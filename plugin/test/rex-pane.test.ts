import type { ChildPiece, On } from "claude-code";
import { describe, expect, mock, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";

const CLOSED_BROWSER = `{"browserOpen":false,"tabs":[]}
The Browser pane isn't open yet. Call navigate with {"url": "https://…"} to open it.`;

const FIRST_PORT = 5000;
const HELD_MS = 540;
const LOAD_MS = 50;
const SECOND = 1000;
const STEP_MS = 250;

interface Tab {
  isUnloaded?: boolean;
  origin: string;
  readonly tabId: string;
}

interface World {
  readonly calls: string[];
  closedServers: number;
  readonly entrypoint: string;
  front: string;
  hasRex: boolean;
  readonly hasServer: boolean;
  isOnScreen: boolean;
  readonly isRexInstalled: boolean;
  readonly isServerStuck: boolean;
  isServerUp: boolean;
  isStateLost: boolean;
  readonly losesTabsAtStart: boolean;
  readonly nodeVersion: string;
  readonly printsFirst: ChildPiece[];
  readyAt: number;
  serverCommand: string;
  serverStarts: number;
  shown: string;
  readonly tabs: Tab[];
  readonly toasts: string[];
}

const answer = (text: string) => ({ text, result: text });

const refusal = (text: string) => ({ ...answer(text), isError: true });

const REX_SOCKET = "/Users/me/Library/Application Support/rex/server.sock";

const START_REX = "/usr/bin/open -g -b com.superlogical.rex";

const nothing = (value?: never) => ({ value });

const originOf = (url: string) => new URL(url).origin;

const createWorld = (on: On, options: Partial<World> = {}) => {
  const clock = mock.clock(on);
  const startedAt = clock.now();
  mock.store(on);

  const world: World = {
    calls: [],
    closedServers: 0,
    entrypoint: "claude-desktop",
    front: "",
    hasRex: true,
    hasServer: true,
    isOnScreen: true,
    isRexInstalled: true,
    isServerStuck: false,
    isServerUp: false,
    isStateLost: false,
    losesTabsAtStart: false,
    nodeVersion: "v26.15.1",
    printsFirst: [],
    readyAt: 0,
    serverCommand: "",
    serverStarts: 0,
    shown: "none",
    tabs: [],
    toasts: [],
    ...options,
  };

  mock.env(on, {
    CLAUDE_CODE_ENTRYPOINT: world.entrypoint,
    HOME: "/Users/me",
  });

  const pass = async (ms: number): Promise<void> => {
    if (ms > 0) {
      await clock.advance(STEP_MS);
      await clock.settle();
      await pass(ms - STEP_MS);
    }
  };

  const waitForStop = async (): Promise<void> => {
    if (world.isServerUp) {
      await clock.sleep(STEP_MS);
      await waitForStop();
    }
  };

  const waitForClose = async (): Promise<void> => {
    if (world.closedServers === 0) {
      await clock.sleep(STEP_MS);
      await waitForClose();
    }
  };

  const holdUntilShown = async () => {
    await clock.sleep(0);

    if (world.shown !== "preview") {
      await clock.sleep(HELD_MS);
    }
  };

  const addTab = (origin: string) => {
    const tabId = `tab-${world.tabs.length}`;
    world.tabs.push({ origin, tabId });
    world.front = tabId;

    return JSON.stringify({ tabId });
  };

  on("command.register", () => ({ value: { command: "rex-pane" } }));
  on("session.start", (_$, event) => ({ cwd: event.cwd }));
  on("session.cwd", () => ({ value: "/Users/me/dev/app" }));
  on("ui.log", () => nothing());
  on("ui.render", { component: "CommandOutput" }, ($, event) => {
    const { Text } = $.ui.resolve(event);

    return Text({ children: event.props.text });
  });
  on("ui.toast", (_$, event) => {
    world.toasts.push(event.text);

    return nothing();
  });
  on("state.get", { plugin: "rex-pane" }, async (_$, event, next) =>
    world.isStateLost
      ? { value: { ...nothing(), version: 0 } }
      : await next(event)
  );
  on("process.hookEnv", () => ({
    value: { CLAUDE_PLUGIN_DATA: "/data", CLAUDE_PLUGIN_ROOT: "/mod" },
  }));
  on("process.run", (_$, event) => {
    const isStart = event.argv.join(" ") === START_REX;

    if (isStart) {
      world.calls.push("start Rex");
      world.hasRex = world.isRexInstalled;
    }

    return {
      value: {
        exitCode: isStart && !world.isRexInstalled ? 1 : 0,
        isStderrTruncated: false,
        isStdoutTruncated: false,
        stderr: "",
        stdout: `${world.nodeVersion}\n`,
      },
    };
  });
  on("http.fetch", (_$, event) =>
    world.hasRex && event.init?.socketPath === REX_SOCKET
      ? { value: { headers: {}, ok: false, status: 404, text: "" } }
      : { deny: "no socket" }
  );
  on("process.open", (_$, event) => {
    world.serverStarts += 1;

    if (world.losesTabsAtStart) {
      world.tabs.length = 0;
    }

    world.serverCommand = event.argv.join(" ");

    return { value: { pid: world.serverStarts } };
  });
  on("process.read", async () => {
    const printed = world.printsFirst.shift();

    if (printed !== undefined) {
      return { value: printed };
    }

    if (world.isServerStuck) {
      await waitForClose();

      return { deny: "the child is closed" };
    }

    if (world.hasServer && !world.isServerUp) {
      world.isServerUp = true;
      const origin = `http://rex.localhost:${FIRST_PORT + world.serverStarts}`;

      return {
        value: { stream: "stdout", text: `{"url":"${origin}/#token=abc"}\n` },
      };
    }

    await waitForStop();

    return { value: { exit: { code: 1, signal: null } } };
  });
  on("process.close", () => {
    world.closedServers += 1;

    return nothing();
  });

  on("tool.call", { tool: "mcp__ccd_view__show_pane" }, (_$, event) => {
    if (world.tabs.length === 0) {
      return refusal("No page is open in the Browser pane.");
    }

    if (!world.isOnScreen) {
      return answer("This session isn't open in any window right now.");
    }

    world.shown = String(event["pane"]);
    world.calls.push(`show ${world.shown}`);

    return answer("Showing");
  });
  on("tool.call", { tool: "mcp__Claude_Browser__tabs_context" }, () => {
    if (clock.now() - startedAt < world.readyAt) {
      return refusal("The Browser tools are not connected yet.");
    }

    return answer(
      world.tabs.length > 0
        ? JSON.stringify({
            tabs: world.tabs.map(({ origin, tabId }) => ({
              isActive: tabId === world.front,
              origin,
              tabId,
            })),
          })
        : CLOSED_BROWSER
    );
  });
  on("tool.call", { tool: "mcp__ccd_view__get_layout" }, () =>
    answer(
      world.isOnScreen
        ? JSON.stringify({
            tabs: [{ shown: world.shown === "preview", tab_id: world.front }],
            views: [{}],
          })
        : `This session isn't open in any window right now.\n{"views":[],"open_panes":[]}`
    )
  );
  on("tool.call", { tool: "mcp__Claude_Browser__tabs_close" }, (_$, event) => {
    world.calls.push("close tab");
    const at = world.tabs.findIndex(({ tabId }) => tabId === event["tabId"]);
    world.tabs.splice(at, 1);
    world.front = world.tabs.at(-1)?.tabId ?? "";

    if (world.tabs.length === 0) {
      world.shown = "none";
    }

    return answer("Closed");
  });
  on(
    "tool.call",
    { tool: "mcp__Claude_Browser__preview_start" },
    async (_$, event) => {
      world.calls.push("open page");
      const text = addTab(originOf(String(event["url"])));
      await holdUntilShown();

      return answer(text);
    }
  );
  on(
    "tool.call",
    { tool: "mcp__Claude_Browser__navigate" },
    async (_$, event) => {
      world.calls.push("load page");
      const tab = world.tabs.find(({ tabId }) => tabId === event["tabId"]);

      if (tab === undefined) {
        return refusal("No such tab.");
      }

      tab.origin = originOf(String(event["url"]));
      await clock.sleep(LOAD_MS);
      tab.isUnloaded = false;

      return answer("navigated");
    }
  );
  on(
    "tool.call",
    { tool: "mcp__Claude_Browser__tabs_select" },
    async (_$, event) => {
      const tab = world.tabs.find(({ tabId }) => tabId === event["tabId"]);

      if (tab === undefined || tab.isUnloaded === true) {
        return refusal("That Browser tab is not loaded.");
      }

      world.calls.push("select tab");
      world.front = tab.tabId;
      await holdUntilShown();

      return answer("selected");
    }
  );

  for (const name of ["computer", "browser_batch", "javascript_tool"]) {
    on("tool.call", { tool: `mcp__Claude_Browser__${name}` }, () => {
      world.calls.push(name);

      return answer("done");
    });
  }

  const stopServer = async () => {
    world.isServerUp = false;
    await pass(SECOND);
  };

  return { pass, stopServer, world };
};

const boot = async ($: Engine) => {
  await $.session.start({
    cwd: "/Users/me/dev/app",
    isInteractive: true,
    surface: "desktop",
  });
};

const typed = {
  args: "",
  command: "rex-pane",
  origin: { kind: "composer" },
  presentation: { columns: 80, isFullscreen: false },
} as const;

const run = async ($: Engine, world: World) => {
  const earlier = world.toasts.length;
  const { text } = await $.command.run(typed);

  return text ?? world.toasts.slice(earlier).join("\n");
};

const showAnswer = async ($: Engine, text = "", command = "rex-pane") =>
  await $.ui.mount({
    component: "CommandOutput",
    plugin: "rex-pane",
    props: { command, text, args: "", isErrored: false },
    surface: "desktop",
  });

const site = { origin: "https://example.com", tabId: "site" };
const firstOrigin = `http://rex.localhost:${FIRST_PORT + 1}`;
const secondOrigin = `http://rex.localhost:${FIRST_PORT + 2}`;

describe("until Rex is asked for", () => {
  test("nothing opens and nothing runs", async ($, on) => {
    const { pass, world } = createWorld(on, { tabs: [site] });
    await boot($);
    world.shown = "terminal";
    await pass(30 * SECOND);

    expect(world.calls).toEqual([]);
    expect(world.serverStarts).toBe(0);
    expect(world.shown).toBe("terminal");
  });
});

describe("/rex-pane", () => {
  test("opens Rex without waiting for the call the app holds", async ($, on) => {
    const { pass, world } = createWorld(on);
    await boot($);
    const text = run($, world);
    await pass(HELD_MS / 2);

    expect(world.shown).toBe("preview");
    expect(world.tabs.map(({ origin }) => origin)).toEqual([firstOrigin]);

    await pass(SECOND);

    expect(await text).toBe("Terminal opened");
  });

  test("leaves no answer in the chat when it works", async ($, on) => {
    const { pass, world } = createWorld(on);
    await boot($);
    const opened = $.command.run(typed);
    await pass(SECOND);

    const closed = opened.then(async () => await $.command.run(typed));
    await pass(SECOND);

    expect(await Promise.all([opened, closed])).toEqual([{}, {}]);
    expect(world.toasts).toEqual([
      "Terminal opened",
      "Terminal closed, session still running",
    ]);
  });

  test("closes Rex again and leaves the browser's own page", async ($, on) => {
    const { pass, world } = createWorld(on, { tabs: [site] });
    await boot($);
    const opened = run($, world);
    await pass(SECOND);
    await opened;

    expect(world.tabs).toHaveLength(2);

    const closed = run($, world);
    await pass(SECOND);

    expect(await closed).toBe("Terminal closed, session still running");
    expect(world.tabs).toEqual([site]);
  });

  test("brings Rex back to the front when it is hidden", async ($, on) => {
    const { pass, world } = createWorld(on);
    await boot($);
    const opened = run($, world);
    await pass(SECOND);
    await opened;
    world.shown = "diff";
    world.calls.length = 0;
    const again = run($, world);
    await pass(SECOND);

    expect(await again).toBe("Terminal opened");
    expect(world.shown).toBe("preview");
    expect(world.tabs).toHaveLength(1);
    expect(world.calls).not.toContain("load page");
  });

  test("says that Rex is out of sight, then shows it once the chat is on screen", async ($, on) => {
    const { pass, world } = createWorld(on, { isOnScreen: false });
    await boot($);
    const text = run($, world);
    await pass(SECOND);

    expect(await text).toContain("Rex is loaded, but it isn't on screen.");
    expect(world.tabs).toHaveLength(1);

    world.isOnScreen = true;
    const again = run($, world);
    await pass(SECOND);

    expect(await again).toBe("Terminal opened");
    expect(world.shown).toBe("preview");
    expect(world.tabs).toHaveLength(1);
  });

  test("reuses the page server after closing", async ($, on) => {
    const { pass, world } = createWorld(on);
    await boot($);

    const opened = run($, world);
    await pass(SECOND);
    await opened;
    const closed = run($, world);
    await pass(SECOND);
    await closed;
    const again = run($, world);
    await pass(SECOND);

    expect(await again).toBe("Terminal opened");
    expect(world.serverStarts).toBe(1);
  });

  test("says what to do when Rex is not running or not installed", async ($, on) => {
    const { world } = createWorld(on, { hasRex: false });
    await boot($);
    const text = await run($, world);

    expect(text).toContain("Open the Rex app");
    expect(text).toContain(
      "https://www.superlogical.com/rex/docs/installation"
    );
    expect(world.shown).toBe("none");
  });

  test("says what to do when Node is too old", async ($, on) => {
    const { world } = createWorld(on, { nodeVersion: "v20.19.0" });
    await boot($);
    const text = await run($, world);

    expect(text).toContain("Node 22 or newer was not found.");
    expect(text).toContain("https://nodejs.org");
    expect(world.serverStarts).toBe(0);
  });

  test("says what to do when the page server stops without a word", async ($, on) => {
    const { world } = createWorld(on, { hasServer: false });
    await boot($);
    const text = await run($, world);

    expect(text).toContain("Rex could not be opened.");
    expect(text).toContain("install the mod again");
    expect(world.closedServers).toBe(1);
  });
});

describe("the button under a problem", () => {
  test("starts the Rex app and opens Rex", async ($, on) => {
    const { pass, world } = createWorld(on, { hasRex: false });
    await boot($);
    const row = await showAnswer($, await run($, world));
    const pressed = row.press({ key: "Open Rex" });
    await pass(2 * SECOND);
    await pressed;

    expect(world.calls).toContain("start Rex");
    expect(world.tabs.map(({ origin }) => origin)).toEqual([firstOrigin]);
    expect(world.shown).toBe("preview");
    expect(await row.find({ type: "Button" })).toBeUndefined();
    expect(await row.find({ text: "Terminal opened" })).toBeDefined();
  });

  test("stays, with the way to install Rex, when Rex is not installed", async ($, on) => {
    const { pass, world } = createWorld(on, {
      hasRex: false,
      isRexInstalled: false,
    });

    await boot($);
    const row = await showAnswer($, await run($, world));
    const pressed = row.press({ key: "Open Rex" });
    await pass(20 * SECOND);
    await pressed;

    expect(await row.find({ text: /docs\/installation/u })).toBeDefined();
    expect(await row.find({ type: "Button" })).toBeDefined();
    expect(world.tabs).toEqual([]);
  });

  test("tries again after an error", async ($, on) => {
    const { pass, world } = createWorld(on, {
      printsFirst: [{ stream: "stdout", text: "hello there\n" }],
    });

    await boot($);
    const row = await showAnswer($, await run($, world));
    const pressed = row.press({ key: "Try again" });
    await pass(2 * SECOND);
    await pressed;

    expect(world.shown).toBe("preview");
    expect(world.tabs.map(({ origin }) => origin)).toEqual([secondOrigin]);
    expect(world.calls).not.toContain("start Rex");
  });

  test("never closes Rex when it is already open", async ($, on) => {
    const { pass, world } = createWorld(on);
    await boot($);
    const opened = run($, world);
    await pass(SECOND);
    await opened;

    const row = await showAnswer($, "Rex could not be opened. Error: old");
    const pressed = row.press({ key: "Try again" });
    await pass(2 * SECOND);
    await pressed;

    expect(world.shown).toBe("preview");
    expect(world.tabs).toHaveLength(1);
  });

  test("is missing where it can't help", async ($, on) => {
    createWorld(on);

    const buttons = await Promise.all(
      [
        await showAnswer($, "/rex-pane works only in the Claude desktop app."),
        await showAnswer($, "Rex could not be opened. Error: x", "other"),
      ].map(async (row) => await row.find({ type: "Button" }))
    );

    expect(buttons).toEqual([undefined, undefined]);
  });
});

describe("the start of the page server", () => {
  test("goes on after a warning", async ($, on) => {
    const { pass, world } = createWorld(on, {
      printsFirst: [
        { stream: "stderr", text: "Warning: Ignoring extra certs\n" },
        { stream: "stderr", text: "(Use `node --trace-warnings ...`)\n" },
      ],
    });

    await boot($);
    const text = run($, world);
    await pass(SECOND);

    expect(await text).toBe("Terminal opened");
    expect(world.tabs.map(({ origin }) => origin)).toEqual([firstOrigin]);
    expect(world.closedServers).toBe(0);
  });

  test("puts an address together that comes in pieces", async ($, on) => {
    const { pass, world } = createWorld(on, {
      printsFirst: [
        { stream: "stdout", text: '{"url":"http://rex.local' },
        { stream: "stderr", text: "Warning: slow\n" },
        { stream: "stdout", text: 'host:5001/#token=abc"}\n' },
      ],
    });

    await boot($);
    const text = run($, world);
    await pass(SECOND);

    expect(await text).toBe("Terminal opened");
    expect(world.tabs.map(({ origin }) => origin)).toEqual([firstOrigin]);
  });

  test("shows what the page server printed before it stopped", async ($, on) => {
    const { world } = createWorld(on, {
      hasServer: false,
      printsFirst: [{ stream: "stderr", text: "Error: no page folder\n" }],
    });

    await boot($);
    const text = await run($, world);

    expect(text).toContain("Error: no page folder");
    expect(text).not.toContain("install the mod again");
    expect(world.closedServers).toBe(1);
  });

  for (const line of ["hello there", '{"url":"not-a-url"}', "{}"]) {
    test(`ends a page server that prints ${line}`, async ($, on) => {
      const { pass, world } = createWorld(on, {
        printsFirst: [{ stream: "stdout", text: `${line}\n` }],
      });

      await boot($);

      expect(await run($, world)).toContain(line);
      expect(world.closedServers).toBe(1);

      const again = run($, world);
      await pass(SECOND);

      expect(await again).toBe("Terminal opened");
      expect(world.serverStarts).toBe(2);
    });
  }

  test("gives up on a page server that never prints its address", async ($, on) => {
    const { pass, world } = createWorld(on, {
      isServerStuck: true,
      printsFirst: [{ stream: "stderr", text: "Debugger listening\n" }],
    });

    await boot($);
    const text = run($, world);
    await pass(9 * SECOND);

    expect(world.closedServers).toBe(0);

    await pass(2 * SECOND);

    expect(await text).toContain("Debugger listening");
    expect(world.shown).toBe("none");
  });
});

describe("a Rex tab whose page server is gone", () => {
  test("reconnects in place when the mod loads again", async ($, on) => {
    const { pass, stopServer, world } = createWorld(on);
    await boot($);
    const opened = run($, world);
    await pass(SECOND);
    await opened;
    await stopServer();
    world.shown = "diff";
    world.calls.length = 0;
    await boot($);
    await pass(SECOND);

    expect(world.calls).toEqual(["load page"]);
    expect(world.tabs.map(({ origin }) => origin)).toEqual([secondOrigin]);
    expect(world.shown).toBe("diff");
  });

  test("is retried until the app's Browser tools are ready", async ($, on) => {
    const { pass, stopServer, world } = createWorld(on);
    await boot($);
    const opened = run($, world);
    await pass(SECOND);
    await opened;
    await stopServer();
    world.readyAt = 10 * SECOND;
    await boot($);
    await pass(3 * SECOND);

    expect(world.serverStarts).toBe(1);

    await pass(20 * SECOND);

    expect(world.tabs.map(({ origin }) => origin)).toEqual([secondOrigin]);
  });
});

const openThenUnload = async ($: Engine, on: On) => {
  const made = createWorld(on, { tabs: [{ ...site }] });
  await boot($);
  const opened = run($, made.world);
  await made.pass(SECOND);
  await opened;

  for (const tab of made.world.tabs) {
    tab.isUnloaded = tab.tabId !== site.tabId;
  }

  made.world.front = site.tabId;
  made.world.shown = "none";

  return made;
};

describe("a Rex tab that came back without its page", () => {
  test("is loaded and put in front by the first /rex-pane", async ($, on) => {
    const { pass, stopServer, world } = await openThenUnload($, on);
    await stopServer();
    const text = run($, world);
    await pass(SECOND);

    expect(await text).toBe("Terminal opened");
    expect(world.tabs.map(({ origin }) => origin)).toEqual([
      site.origin,
      secondOrigin,
    ]);
    expect(world.front).toBe("tab-1");
    expect(world.shown).toBe("preview");
  });

  test("is loaded when its page server still runs", async ($, on) => {
    const { pass, world } = await openThenUnload($, on);
    const text = run($, world);
    await pass(SECOND);

    expect(await text).toBe("Terminal opened");
    expect(world.tabs.at(-1)?.isUnloaded).toBe(false);
    expect(world.tabs).toHaveLength(2);
    expect(world.front).toBe("tab-1");
    expect(world.serverStarts).toBe(1);
  });
});

const oldRex = {
  isUnloaded: true,
  origin: "http://rex.localhost:4999",
  tabId: "old-rex",
};

describe("a Rex tab that an earlier process opened", () => {
  test("reconnects in place when the session starts", async ($, on) => {
    const { pass, world } = createWorld(on, { tabs: [{ ...oldRex }] });
    world.shown = "diff";
    await boot($);
    await pass(SECOND);

    expect(world.calls).toEqual(["load page"]);
    expect(world.tabs).toEqual([
      { isUnloaded: false, origin: firstOrigin, tabId: "old-rex" },
    ]);
    expect(world.shown).toBe("diff");
  });

  test("comes to the front with /rex-pane, without a second tab", async ($, on) => {
    const { pass, world } = createWorld(on, {
      tabs: [{ ...oldRex }, { ...site }],
    });

    await boot($);
    const text = run($, world);
    await pass(2 * SECOND);

    expect(await text).toBe("Terminal opened");
    expect(world.tabs.map(({ tabId }) => tabId)).toEqual(["old-rex", "site"]);
    expect(world.front).toBe("old-rex");
    expect(world.shown).toBe("preview");
  });
});

describe("two old Rex tabs", () => {
  test("only the one in front reconnects", async ($, on) => {
    const { pass, world } = createWorld(on, {
      front: "front-rex",
      tabs: [{ ...oldRex }, { ...oldRex, tabId: "front-rex" }],
    });

    await boot($);
    await pass(SECOND);

    expect(world.calls).toEqual(["load page"]);
    expect(world.tabs.map(({ origin }) => origin)).toEqual([
      oldRex.origin,
      firstOrigin,
    ]);
  });
});

describe("a Rex tab that is closed while the page server starts", () => {
  test("stays closed", async ($, on) => {
    const { pass, world } = createWorld(on, {
      losesTabsAtStart: true,
      tabs: [{ ...oldRex }],
    });

    await boot($);
    await pass(SECOND);

    expect(world.serverStarts).toBe(1);
    expect(world.calls).toEqual([]);
  });
});

describe("a Rex tab after /clear", () => {
  test("still closes with /rex-pane", async ($, on) => {
    const { pass, world } = createWorld(on, { tabs: [{ ...site }] });
    await boot($);
    const opened = run($, world);
    await pass(SECOND);
    await opened;
    world.isStateLost = true;
    const closed = run($, world);
    await pass(SECOND);

    expect(await closed).toBe("Terminal closed, session still running");
    expect(world.tabs).toEqual([site]);
  });

  test("closes, and not an older Rex tab beside it", async ($, on) => {
    const { pass, world } = createWorld(on);
    await boot($);
    const opened = run($, world);
    await pass(SECOND);
    await opened;
    world.tabs.unshift({ ...oldRex });
    world.isStateLost = true;
    const closed = run($, world);
    await pass(SECOND);

    expect(await closed).toBe("Terminal closed, session still running");
    expect(world.tabs).toEqual([oldRex]);
  });

  test("is loaded again when it is hidden, for the current folder", async ($, on) => {
    const { pass, world } = createWorld(on);
    await boot($);
    const opened = run($, world);
    await pass(SECOND);
    await opened;
    world.isStateLost = true;
    world.shown = "diff";
    world.calls.length = 0;
    const again = run($, world);
    await pass(SECOND);

    expect(await again).toBe("Terminal opened");
    expect(world.calls).toContain("load page");
    expect(world.tabs).toHaveLength(1);
    expect(world.shown).toBe("preview");
  });
});

describe("a Rex tab that can't be reconnected", () => {
  test("is reported once, after the last try", async ($, on) => {
    const { pass, world } = createWorld(on, {
      hasServer: false,
      tabs: [{ ...oldRex }],
    });

    await boot($);
    await pass(20 * SECOND);

    expect(world.toasts).toEqual([]);

    await pass(40 * SECOND);

    expect(world.toasts).toEqual([
      "Couldn’t reconnect. Type /rex-pane to try again.",
    ]);
  });

  test("is not reported when the tabs can't be read", async ($, on) => {
    const { pass, world } = createWorld(on, { readyAt: 600 * SECOND });
    await boot($);
    await pass(60 * SECOND);

    expect(world.toasts).toEqual([]);
  });
});

describe("outside the Claude desktop app", () => {
  test("nothing runs, and /rex-pane says where it works", async ($, on) => {
    const { pass, world } = createWorld(on, {
      entrypoint: "cli",
      tabs: [{ ...oldRex }],
    });

    await boot($);
    await pass(5 * SECOND);

    expect(await run($, world)).toContain("only in the Claude desktop app");
    expect(world.calls).toEqual([]);
    expect(world.serverStarts).toBe(0);
  });
});

describe("a page server that stops", () => {
  test("is replaced, and the pane goes on where it was", async ($, on) => {
    const { pass, stopServer, world } = createWorld(on);
    await boot($);
    const opened = run($, world);
    await pass(60 * SECOND);
    await opened;
    world.shown = "diff";
    world.calls.length = 0;
    await stopServer();
    await pass(5 * SECOND);

    expect(world.calls).toEqual(["load page"]);
    expect(world.tabs.map(({ origin }) => origin)).toEqual([secondOrigin]);
    expect(world.shown).toBe("diff");
  });

  test("is left alone when it stops right away, until /rex-pane", async ($, on) => {
    const { pass, stopServer, world } = createWorld(on);
    await boot($);
    const opened = run($, world);
    await pass(SECOND);
    await opened;
    await stopServer();
    await pass(60 * SECOND);

    expect(world.serverStarts).toBe(1);

    const again = run($, world);
    await pass(SECOND);

    expect(await again).toBe("Terminal opened");
    expect(world.tabs.map(({ origin }) => origin)).toEqual([secondOrigin]);
  });

  test("keeps its sessions in the mod's own folder", async ($, on) => {
    const { pass, world } = createWorld(on);
    await boot($);
    const opened = run($, world);
    await pass(SECOND);
    await opened;

    expect(world.serverCommand).toBe("node /mod/server.js /mod/page /data");
  });
});

const typing = { action: "type", text: "rm -rf ." };

const openBesideSite = async ($: Engine, on: On) => {
  const made = createWorld(on, { tabs: [{ ...site }] });
  await boot($);
  const opened = run($, made.world);
  await made.pass(SECOND);
  await opened;
  made.world.calls.length = 0;

  return made.world;
};

describe("Claude's Browser tools", () => {
  test("cannot act on Rex, named or in front", async ($, on) => {
    const world = await openBesideSite($, on);
    const rex = world.tabs.at(-1)?.tabId ?? "";
    const computer = "mcp__Claude_Browser__computer";
    const front = await $.tool.call({ tool: computer, ...typing });

    const named = await $.tool.call({
      tabId: rex,
      tool: "mcp__Claude_Browser__javascript_tool",
    });

    const batched = await $.tool.call({
      actions: [
        { input: { tabId: "site", ...typing }, name: "computer" },
        { input: typing, name: computer },
      ],
      tool: "mcp__Claude_Browser__browser_batch",
    });

    expect(front.deny).toContain("Rex");
    expect(named.deny).toContain("Rex");
    expect(batched.deny).toContain("Rex");
    expect(world.calls).toEqual([]);
  });

  for (const target of [{ tabId: "" }, { serverId: "preview-session" }]) {
    test(`cannot act on the tab in front through ${JSON.stringify(target)}`, async ($, on) => {
      const world = await openBesideSite($, on);
      const input = { ...target, ...typing };

      const direct = await $.tool.call({
        tool: "mcp__Claude_Browser__computer",
        ...input,
      });

      const batched = await $.tool.call({
        actions: [{ input, name: "computer" }],
        tool: "mcp__Claude_Browser__browser_batch",
      });

      expect(direct.deny).toContain("Rex");
      expect(batched.deny).toContain("Rex");
      expect(world.calls).toEqual([]);
    });
  }

  test("still work on an artifact, which is outside the Browser pane", async ($, on) => {
    const world = await openBesideSite($, on);
    await $.tool.call({
      action: "screenshot",
      serverId: "html-preview-1",
      tool: "mcp__Claude_Browser__computer",
    });

    expect(world.calls).toEqual(["computer"]);
  });

  test("still work on a named tab of a dev server", async ($, on) => {
    const world = await openBesideSite($, on);
    await $.tool.call({
      serverId: "dev-server",
      tabId: "site",
      tool: "mcp__Claude_Browser__computer",
      ...typing,
    });

    expect(world.calls).toEqual(["computer"]);
  });

  test("still work on their own tabs", async ($, on) => {
    const world = await openBesideSite($, on);
    const input = { tabId: "site", ...typing };
    await $.tool.call({ tool: "mcp__Claude_Browser__computer", ...input });
    await $.tool.call({
      actions: [{ input, name: "computer" }],
      tool: "mcp__Claude_Browser__browser_batch",
    });

    expect(world.calls).toEqual(["computer", "browser_batch"]);
  });

  test("cannot act on a tab whose address the app hides", async ($, on) => {
    const { world } = createWorld(on, {
      tabs: [
        { ...site },
        {
          origin: "a page whose address isn't shown in this session",
          tabId: "hidden",
        },
      ],
    });

    await boot($);
    const computer = "mcp__Claude_Browser__computer";
    const front = await $.tool.call({ tool: computer, ...typing });

    const named = await $.tool.call({
      tabId: "hidden",
      tool: computer,
      ...typing,
    });

    expect(front.deny).toContain("Rex");
    expect(named.deny).toContain("Rex");
    expect(world.calls).toEqual([]);

    await $.tool.call({ tabId: "site", tool: computer, ...typing });

    expect(world.calls).toEqual(["computer"]);
  });

  test("still work on a tab without an address", async ($, on) => {
    const { world } = createWorld(on, {
      tabs: [
        { origin: "", tabId: "blank" },
        { origin: "null", tabId: "opaque" },
      ],
    });

    await boot($);

    const computer = "mcp__Claude_Browser__computer";
    await $.tool.call({ tabId: "blank", tool: computer, ...typing });
    await $.tool.call({ tabId: "opaque", tool: computer, ...typing });

    expect(world.calls).toEqual(["computer", "computer"]);
  });

  test("need no tab name while Rex is closed", async ($, on) => {
    const { world } = createWorld(on, { tabs: [{ ...site }] });
    await boot($);
    await $.tool.call({ tool: "mcp__Claude_Browser__computer", ...typing });

    expect(world.calls).toEqual(["computer"]);
  });

  test("are refused when the open tabs cannot be read", async ($, on) => {
    const { world } = createWorld(on, { readyAt: SECOND, tabs: [{ ...site }] });
    await boot($);

    const { deny } = await $.tool.call({
      tool: "mcp__Claude_Browser__computer",
      ...typing,
    });

    expect(deny).toContain("Rex");
    expect(world.calls).toEqual([]);
  });
});
