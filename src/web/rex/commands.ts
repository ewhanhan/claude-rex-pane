import { newSession, shellLayout } from "../api.ts";
import type { Direction } from "../core/state.ts";
import type { Call } from "./client.ts";
import { processFrom, sessionFrom } from "./from-protocol.ts";

interface CommandsOptions {
  readonly call: Call;
  readonly cwd: string;
  readonly label: string;
}

interface Split {
  readonly anchorId: string | null;
  readonly direction: Direction;
  readonly sessionId: string;
}

/**
 * Creates what the page asks of Rex, in the page's own words. New tabs and
 * splits never take the focus in Rex, because that would also move the person's
 * Rex app. They return null when Rex doesn't say what it added.
 */
export const createCommands = ({ call, cwd, label }: CommandsOptions) => ({
  addTab: async (sessionId: string) => {
    const { window_id: added } = await call("session.new_window", {
      focus: false,
      layout: shellLayout(cwd),
      session_id: sessionId,
    });

    return added ?? null;
  },
  attach: async (sessionId: string) => {
    const { view } = await call("session.attach", { session_id: sessionId });

    return sessionFrom(view);
  },
  closeBlock: async (sessionId: string, blockId: string) => {
    await call("block.close", { block_id: blockId, session_id: sessionId });
  },
  closeTab: async (sessionId: string, tabId: string) => {
    await call("session.close_window", {
      session_id: sessionId,
      window_id: tabId,
    });
  },
  createSession: async (key: string | null) => {
    const made = await call("session.create", newSession({ cwd, key, label }));

    return made.session_id;
  },
  finishRequest: async (callId: string) => {
    await call("client.reply", { call_id: callId, result: null });
  },
  listSessions: async () => {
    const { sessions } = await call("session.list", {});

    return sessions?.map((each) => each.session_id) ?? [];
  },
  readProgram: async (sessionId: string, blockId: string) =>
    processFrom(
      await call("com.superlogical.terminal.process", {
        args: {},
        block_id: blockId,
        session_id: sessionId,
      })
    ),
  readSession: async (sessionId: string) =>
    sessionFrom(await call("session.view", { session_id: sessionId })),
  refuseRequest: async (callId: string) => {
    await call("client.reply", {
      call_id: callId,
      error: {
        code: "not_supported",
        message: "This pane only opens http and https links",
      },
    });
  },
  split: async ({ anchorId, direction, sessionId }: Split) => {
    const { block_ids: added } = await call("session.new_split", {
      direction,
      focus: false,
      layout: shellLayout(cwd),
      session_id: sessionId,
      side: "after",
      ...(anchorId !== null && { anchor_id: anchorId }),
    });

    return added?.[0] ?? null;
  },
});
