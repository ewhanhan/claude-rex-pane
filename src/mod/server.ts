import type { Child, EngineInterface } from "claude-code";
import { z } from "zod/mini";

import { greetingSchema } from "../shared/page-protocol.ts";
import type { Greeting } from "../shared/page-protocol.ts";
import { REX_SOCKET } from "../shared/rex-socket.ts";

const NODE_MAJOR = 22;
const REX_APP = "com.superlogical.rex";
const REX_START_TRIES = 20;
const REX_START_MS = 500;
const START_MS = 10_000;

const NO_OUTPUT =
  "It printed nothing. Try again. If this keeps happening, install the mod again.";

const folders = z.object({
  CLAUDE_PLUGIN_DATA: z.string(),
  CLAUDE_PLUGIN_ROOT: z.string(),
});

const nodeVersion = z.string().check(z.regex(/^v\d+\./u));

export interface PageServer {
  readonly origin: string;
  readonly url: string;
}

export const isRexRunning = async ($: EngineInterface) => {
  const home = (await $.env.get("HOME")) ?? "";

  try {
    await $.http.fetch("http://localhost/", {
      socketPath: `${home}/${REX_SOCKET}`,
      timeoutMs: 2000,
    });

    return true;
  } catch {
    return false;
  }
};

const waitForRex = async (
  $: EngineInterface,
  triesLeft = REX_START_TRIES
): Promise<void> => {
  if (triesLeft > 0 && !(await isRexRunning($))) {
    await $.clock.sleep(REX_START_MS);
    await waitForRex($, triesLeft - 1);
  }
};

export const startRex = async ($: EngineInterface) => {
  const { exitCode } = await $.process.run([
    "/usr/bin/open",
    "-g",
    "-b",
    REX_APP,
  ]);

  if (exitCode === 0) {
    await waitForRex($);
  }
};

const isRecentNode = async ($: EngineInterface, node: string) => {
  try {
    const { stdout } = await $.process.run([node, "--version"]);
    const version = nodeVersion.parse(stdout.trim());

    return Number(version.slice(1).split(".")[0]) >= NODE_MAJOR;
  } catch {
    return false;
  }
};

const findNode = async ($: EngineInterface) => {
  if (await isRecentNode($, "node")) {
    return "node";
  }

  const shell = await $.process.run(["/bin/zsh", "-lic", "command -v node"]);
  const node = shell.stdout.trim().split("\n").at(-1) ?? "";

  if (await isRecentNode($, node)) {
    return node;
  }

  throw new Error(
    `Node ${NODE_MAJOR} or newer was not found. Install it from https://nodejs.org, then try again.`
  );
};

interface Output {
  stderr: string;
  stdout: string;
}

const readGreeting = async (
  $: EngineInterface,
  token: Child,
  output: Output
): Promise<Greeting> => {
  const piece = await $.process.read({ token });

  if ("exit" in piece) {
    throw new Error("The page server stopped before it printed its address.");
  }

  if ("text" in piece) {
    output[piece.stream] += piece.text;
  }

  const lineEnd = output.stdout.indexOf("\n");

  return lineEnd === -1
    ? await readGreeting($, token, output)
    : greetingSchema.parse(JSON.parse(output.stdout.slice(0, lineEnd)));
};

const waitForGreeting = async ($: EngineInterface, token: Child) => {
  const output: Output = { stderr: "", stdout: "" };

  const close = async () => {
    await Promise.allSettled([$.process.close({ token })]);
  };

  const limit = $.clock.after(START_MS, () => {
    void close();
  });

  try {
    return await readGreeting($, token, output);
  } catch (error) {
    await close();
    const printed = `${output.stderr}${output.stdout}`.trim();

    throw new Error(
      `The page server did not start. ${printed === "" ? NO_OUTPUT : printed}`,
      { cause: error }
    );
  } finally {
    limit.cancel();
  }
};

export const startServer = async (
  $: EngineInterface,
  onExit: () => Promise<void>
) => {
  const [environment, node] = await Promise.all([
    $.process.hookEnv(),
    findNode($),
  ]);

  const { CLAUDE_PLUGIN_DATA: data, CLAUDE_PLUGIN_ROOT: root } =
    folders.parse(environment);

  const { token } = await $.process.open({
    argv: [node, `${root}/server.js`, `${root}/page`, data],
  });

  const { url } = await waitForGreeting($, token);

  const waitForExit = async (): Promise<void> => {
    const piece = await $.process.read({ token });

    if (!("exit" in piece)) {
      await waitForExit();
    }
  };

  const reportExitUnlessUnloaded = async () => {
    await Promise.allSettled([waitForExit()]);
    await Promise.allSettled([onExit()]);
  };

  void reportExitUnlessUnloaded();

  return { origin: new URL(url).origin, url } satisfies PageServer;
};
