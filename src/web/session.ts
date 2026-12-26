import type { SessionView } from "./api.ts";
import type { Call } from "./rex.ts";

const SHELL_FLAVOR = "com.superlogical.terminal.shell";
const KEY_CHARACTERS = 32;

export const shellLayout = (cwd: string | undefined) => ({
  block: {
    flavor: SHELL_FLAVOR,
    options: cwd === undefined ? {} : { cwd },
  },
});

interface Target {
  readonly call: Call;
  readonly cwd: string | undefined;
  readonly label: string;
  readonly untilSeen: () => Promise<void>;
}

export const createSessionFinder = ({
  call,
  cwd,
  label,
  untilSeen,
}: Target) => {
  let finding: Promise<string> | null = null;

  const existing = async () => {
    const { sessions } = await call("session.list", {});

    return sessions?.find((session) => session.label === label)?.session_id;
  };

  const create = async (key?: string) => {
    const made = await call("session.create", {
      initial_windows: [{ layout: shellLayout(cwd) }],
      label,
      ...(key !== undefined && { idempotency_key: key }),
    });

    return made.session_id;
  };

  const findOrCreate = async () => {
    const found = await existing();

    if (found !== undefined) {
      return found;
    }

    await untilSeen();

    const appeared = await existing();

    if (appeared !== undefined) {
      return appeared;
    }

    await create(`rex-pane:${label.slice(0, KEY_CHARACTERS)}`);

    return (await existing()) ?? (await create());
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
