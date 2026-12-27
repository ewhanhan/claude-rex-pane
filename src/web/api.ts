import { z } from "zod";

export const jsonText = z.string().transform((text, context) => {
  try {
    const value: unknown = JSON.parse(text);

    return value;
  } catch {
    context.addIssue("not JSON");

    return z.NEVER;
  }
});

const rectSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);

const layoutNode = z.object({
  block_id: z.string().optional(),
  rect: rectSchema,
  get split() {
    return z.object({ after: layoutNode, before: layoutNode }).optional();
  },
});

export type LayoutNode = z.infer<typeof layoutNode>;

const block = z.object({
  block_id: z.string(),
  creator_name: z.string().optional(),
  label: z.string().optional(),
});

const layer = z.object({
  blocks: z.array(block).nullish(),
  kind: z.string(),
  layout: layoutNode.nullish(),
  state: z.string().optional(),
});

export type Layer = z.infer<typeof layer>;

const rexWindow = z.object({
  focused_block_id: z.string().nullish(),
  label: z.string().optional(),
  layers: z.array(layer).nullish(),
  tiled_zoomed_block_id: z.string().nullish(),
  window_id: z.string(),
  zoomed_block_id: z.string().nullish(),
});

export type RexWindow = z.infer<typeof rexWindow>;

const sessionView = z.object({
  active_window_id: z.string().nullish(),
  label: z.string().optional(),
  revision: z.number(),
  session_id: z.string(),
  windows: z.array(rexWindow).nullish(),
});

export type SessionView = z.infer<typeof sessionView>;

const processInfo = z.object({
  argv0: z.string().optional(),
  cwd: z.string().optional(),
  name: z.string(),
  script: z.string().optional(),
});

export const processState = z.object({
  child: processInfo.nullish(),
  foreground: processInfo.nullish(),
  home: z.string().optional(),
});

export type ProcessState = z.infer<typeof processState>;

export const results = {
  "block.close": z.object({ block_id: z.string() }),
  "block.event": z.unknown(),
  "client.reply": z.unknown(),
  "client.undo_close": z.object({ session_id: z.string().optional() }),
  "com.superlogical.terminal.blob_read": z.object({
    data: z.string(),
    eof: z.boolean(),
  }),
  "com.superlogical.terminal.format": z.object({
    content: z.string(),
    id: z.number().optional(),
    total: z.number().optional(),
  }),
  "com.superlogical.terminal.process": processState,
  "com.superlogical.terminal.resize": z.unknown(),
  "com.superlogical.terminal.set_theme": z.unknown(),
  "com.superlogical.terminal.title": z.object({ title: z.string() }),
  "com.superlogical.terminal.write": z.unknown(),
  "data.connect": z.object({ ticket: z.string() }),
  "session.attach": z.object({ view: sessionView }),
  "session.close_window": z.object({ revision: z.number() }),
  "session.create": z.object({ session_id: z.string() }),
  "session.list": z.object({
    sessions: z
      .array(z.object({ label: z.string().optional(), session_id: z.string() }))
      .nullish(),
  }),
  "session.new_split": z.object({ block_ids: z.array(z.string()).nullish() }),
  "session.new_window": z.object({ window_id: z.string().nullish() }),
  "session.own_block": z.unknown(),
  "session.view": sessionView,
} as const;

export type RexMethod = keyof typeof results;

export type RexResult<Method extends RexMethod> = z.infer<
  (typeof results)[Method]
>;

type ResultSchemas = {
  readonly [Method in RexMethod]: z.ZodType<RexResult<Method>>;
};

export const resultSchemas: ResultSchemas = results;

interface InSession {
  readonly session_id: string;
}

interface InBlock extends InSession {
  readonly block_id: string;
}

interface WithArgs<Args> extends InBlock {
  readonly args: Args;
}

interface Layout {
  readonly block: {
    readonly flavor: string;
    readonly options: { readonly cwd: string };
  };
}

interface InCell {
  readonly mods: string;
  readonly x: number;
  readonly y: number;
}

interface MouseInput {
  readonly payload: InCell & {
    readonly action: "motion" | "press" | "release";
    readonly button: string;
  };
  readonly type: "mouse";
}

interface WheelInput {
  readonly payload: InCell & {
    readonly delta_mode: "line";
    readonly delta_y: number;
  };
  readonly type: "wheel";
}

type PointerInput = MouseInput | WheelInput;

interface FocusInput {
  readonly payload: { readonly action: "in" | "out" };
  readonly type: "focus";
}

interface NoArgs {
  readonly [key: string]: never;
}

export interface RexParams {
  "block.close": InBlock;
  "block.event": InBlock & { readonly event: FocusInput | PointerInput };
  "client.reply": {
    readonly call_id: string;
    readonly error?: { readonly code: string; readonly message: string };
    readonly result?: null;
  };
  "client.undo_close": NoArgs;
  "com.superlogical.terminal.blob_read": WithArgs<{
    readonly id: number;
    readonly max_bytes: number;
    readonly offset: number;
  }>;
  "com.superlogical.terminal.format": WithArgs<{
    readonly area?: {
      readonly from: { readonly tag: "active"; readonly x: 0; readonly y: 0 };
    };
    readonly extra_charsets: boolean;
    readonly extra_cursor: boolean;
    readonly extra_keyboard: boolean;
    readonly extra_modes: boolean;
    readonly extra_scrolling_region: boolean;
    readonly extra_style: boolean;
    readonly extra_tabstops: boolean;
    readonly format: "vt";
    readonly max_bytes: number;
  }>;
  "com.superlogical.terminal.process": WithArgs<NoArgs>;
  "com.superlogical.terminal.resize": WithArgs<{
    readonly columns: number;
    readonly rows: number;
  }>;
  "com.superlogical.terminal.set_theme": WithArgs<{
    readonly background: string;
    readonly cursor: string;
    readonly foreground: string;
    readonly palette: string[];
    readonly scheme: "dark" | "light";
  }>;
  "com.superlogical.terminal.title": WithArgs<NoArgs>;
  "com.superlogical.terminal.write": WithArgs<{ readonly data: string }>;
  "data.connect": InBlock & {
    readonly data_ref_id: string;
    readonly subprotocol: string;
  };
  "session.attach": InSession;
  "session.close_window": InSession & { readonly window_id: string };
  "session.create": {
    readonly idempotency_key?: string;
    readonly initial_windows: readonly { readonly layout: Layout }[];
    readonly label: string;
  };
  "session.list": NoArgs;
  "session.new_split": InSession & {
    readonly anchor_id?: string;
    readonly direction: "horizontal" | "vertical";
    readonly focus: boolean;
    readonly layout: Layout;
    readonly side: "after" | "before";
  };
  "session.new_window": InSession & {
    readonly focus: boolean;
    readonly layout: Layout;
  };
  "session.own_block": InSession & {
    readonly block_ids: readonly string[];
    readonly mode: "request" | "take";
  };
  "session.view": InSession;
}

const SHELL_FLAVOR = "com.superlogical.terminal.shell";

export const shellLayout = (cwd: string) =>
  ({ block: { flavor: SHELL_FLAVOR, options: { cwd } } }) satisfies Layout;

interface NewSession {
  readonly cwd: string;
  readonly key: string | null;
  readonly label: string;
}

/** Rex answers a request that repeats a key with the session it made before. */
export const newSession = ({ cwd, key, label }: NewSession) =>
  ({
    initial_windows: [{ layout: shellLayout(cwd) }],
    label,
    ...(key !== null && { idempotency_key: `rex-pane:${key}` }),
  }) satisfies RexParams["session.create"];

const blockEvent = z.object({
  block_id: z.string(),
  name: z.string(),
  payload: z.unknown().optional(),
});

export const serverEvent = z.object({
  payload: z.unknown().optional(),
  type: z.string(),
});

export type ServerEvent = z.infer<typeof serverEvent>;

export const sessionEvent = z.object({
  event: z.object({ payload: blockEvent, type: z.literal("block_event") }),
  session_id: z.string(),
});

export const sessionScope = z.object({
  event: z.object({ type: z.string() }).optional(),
  session_id: z.string(),
});

export const performRequest = z.object({
  action: z.string(),
  args: z.unknown().optional(),
  call_id: z.string(),
});

export const openUrlArgs = z.object({
  url: z.url({ protocol: /^https?$/u }),
});

export const UNREADABLE = {
  code: "unreadable",
  message: "The answer from Rex could not be read",
};

export const controlMessage = z.discriminatedUnion("type", [
  z.object({
    client: z
      .object({
        reconnect_token: z.string().optional(),
        resumed: z.boolean().optional(),
      })
      .optional(),
    type: z.literal("welcome"),
  }),
  z.object({
    error: z
      .object({ code: z.string(), message: z.string() })
      .optional()
      .catch(UNREADABLE),
    id: z.string(),
    payload: z.unknown().optional(),
    type: z.literal("response"),
  }),
  z.object({ payload: serverEvent, type: z.literal("event") }),
]);

/** One text message from the control socket. */
export const controlFrame = jsonText.pipe(controlMessage);

export const streamMessage = z.discriminatedUnion("type", [
  z.object({ cols: z.number(), rows: z.number(), type: z.literal("resize") }),
  z.object({
    background: z.string().optional(),
    cursor: z.string().optional(),
    foreground: z.string().optional(),
    palette: z.array(z.string()).nullish(),
    type: z.literal("theme"),
  }),
  z.object({ exit_code: z.number(), type: z.literal("child_exited") }),
]);

export type StreamMessage = z.infer<typeof streamMessage>;

export type ThemeMessage = Extract<StreamMessage, { type: "theme" }>;
