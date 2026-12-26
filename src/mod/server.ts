import type { EngineInterface } from "claude-code";
import { z } from "zod/mini";

const NODE_MAJOR = 22;
const REX_SOCKET = "Library/Application Support/rex/server.sock";

const greeting = z.object({ url: z.string() });
const nodeVersion = z.string().check(z.regex(/^v\d+\./u));

export interface PageServer {
  readonly origin: string;
  readonly url: string;
}

export const isRexRunning = async ($: EngineInterface) => {
  const home = await $.process.run(["printenv", "HOME"]);

  try {
    await $.http.fetch("http://localhost/", {
      socketPath: `${home.stdout.trim()}/${REX_SOCKET}`,
      timeoutMs: 2000,
    });

    return true;
  } catch {
    return false;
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

  throw new Error(`Node ${NODE_MAJOR} or newer was not found.`);
};

export const startServer = async ($: EngineInterface, onExit: () => void) => {
  const [environment, node] = await Promise.all([
    $.process.hookEnv(),
    findNode($),
  ]);

  const root = environment["CLAUDE_PLUGIN_ROOT"] ?? "";

  const { token } = await $.process.open({
    argv: [node, `${root}/server.js`, `${root}/page`],
  });

  const first = await $.process.read({ token });

  if (!("text" in first) || first.stream !== "stdout") {
    await $.process.close({ token }).catch(() => null);

    throw new Error(
      "The page server did not start. Run `pnpm build` in the mod's folder."
    );
  }

  const { url } = greeting.parse(JSON.parse(first.text));

  const waitForExit = async (): Promise<void> => {
    const piece = await $.process.read({ token });

    if (!("exit" in piece)) {
      await waitForExit();
    }
  };

  void waitForExit().finally(onExit);

  return { origin: new URL(url).origin, url } satisfies PageServer;
};
