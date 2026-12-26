import type { SessionView } from "./api.ts";
import type { Memory } from "./memory.ts";
import type { Call } from "./rex.ts";

const SHELL_FLAVOR = "com.superlogical.terminal.shell";

export const shellLayout = (cwd: string) => ({
  block: { flavor: SHELL_FLAVOR, options: { cwd } },
});

interface Target {
  readonly call: Call;
  readonly cwd: string;
  readonly label: string;
  readonly memory: Memory;
  readonly untilSeen: () => Promise<void>;
}

export const createSessionFinder = ({
  call,
  cwd,
  label,
  memory,
  untilSeen,
}: Target) => {
  let finding: Promise<string> | null = null;

  const look = async () => {
    const [{ id, key }, { sessions }] = await Promise.all([
      memory.recall(),
      call("session.list", {}),
    ]);

    const running = sessions?.map((each) => each.session_id) ?? [];

    return { key, running, own: running.find((each) => each === id) };
  };

  const create = async (key?: string) => {
    const made = await call("session.create", {
      initial_windows: [{ layout: shellLayout(cwd) }],
      label,
      ...(key !== undefined && { idempotency_key: `rex-pane:${key}` }),
    });

    return made.session_id;
  };

  const findOrCreate = async () => {
    const before = await look();

    if (before.own !== undefined) {
      return before.own;
    }

    await untilSeen();

    const seen = await look();

    if (seen.own !== undefined) {
      return seen.own;
    }

    const first = await create(seen.key);
    const { running } = await look();
    const id = running.includes(first) ? first : await create();
    await memory.remember(id);

    return id;
  };

  const release = async (pending: Promise<string>) => {
    try {
      await pending;
    } finally {
      finding = null;
    }
  };

  return async () => {
    if (finding === null) {
      finding = findOrCreate();
      void release(finding);
    }

    return await finding;
  };
};

export const newerView = (held: SessionView | null, next: SessionView) =>
  held === null ||
  held.session_id !== next.session_id ||
  next.revision >= held.revision
    ? next
    : held;
