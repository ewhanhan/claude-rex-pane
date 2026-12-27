import {
  openUrlArgs,
  performRequest,
  processState,
  sessionEvent,
  sessionScope,
} from "../api.ts";
import type {
  Layer as RexLayer,
  LayoutNode,
  ProcessState,
  RexWindow,
  ServerEvent,
  SessionView,
} from "../api.ts";
import type { Layer, Leaf, Session, Tab } from "../core/state.ts";

const TERMINAL_CREATOR = "com.superlogical.terminal";
const DEFAULT_LABEL_ID_LENGTH = 8;

const nodesWithBlock = (
  node: LayoutNode
): readonly Pick<Leaf, "blockId" | "rect">[] => {
  if (node.split !== undefined) {
    return [
      ...nodesWithBlock(node.split.before),
      ...nodesWithBlock(node.split.after),
    ];
  }

  return node.block_id === undefined
    ? []
    : [{ blockId: node.block_id, rect: node.rect }];
};

const layerFrom = ({ blocks, kind, layout, state }: RexLayer) => {
  const nodes = state === "minimized" || !layout ? [] : nodesWithBlock(layout);

  return {
    blockIds: (blocks ?? []).map((block) => block.block_id),
    isFloating: kind !== "tiled",
    leaves: nodes.map(({ blockId, rect }) => {
      const block = blocks?.find((each) => each.block_id === blockId);
      const creator = block?.creator_name ?? TERMINAL_CREATOR;

      return {
        blockId,
        rect,
        isTerminal: creator === TERMINAL_CREATOR,
        label: block?.label ?? null,
      };
    }),
  } satisfies Layer;
};

const labelFrom = ({ label = "", window_id: id }: RexWindow) => {
  const given = `Window ${id.slice(-DEFAULT_LABEL_ID_LENGTH)}`;

  return label === "" || label === given ? null : label;
};

const tabFrom = (window: RexWindow) =>
  ({
    focusedId: window.focused_block_id ?? null,
    id: window.window_id,
    label: labelFrom(window),
    layers: (window.layers ?? []).map(layerFrom),
  }) satisfies Tab;

/**
 * Leaves out Rex's own zoom, because the pane has its own. Rex names a window
 * after its ID until a person names it, and such a name becomes null.
 */
export const sessionFrom = (view: SessionView) =>
  ({
    activeTabId: view.active_window_id ?? null,
    id: view.session_id,
    revision: view.revision,
    tabs: (view.windows ?? []).map(tabFrom),
  }) satisfies Session;

/** Describes the program in front, or the shell when nothing else runs. */
export const processFrom = ({ child, foreground, home }: ProcessState) => {
  const running = foreground ?? child;

  const command = [running?.script, running?.argv0, running?.name].find(
    (candidate) => (candidate ?? "") !== ""
  );

  return {
    command: command ?? "",
    home: home ?? null,
    path: running?.cwd ?? "",
  };
};

const requestFrom = ({ payload }: ServerEvent) => {
  const request = performRequest.safeParse(payload).data;

  if (request === undefined) {
    return null;
  }

  const { action, args, call_id: callId } = request;

  const link =
    action === "client.url.open" ? openUrlArgs.safeParse(args).data : undefined;

  return { callId, kind: "request", url: link?.url ?? null } as const;
};

const programFrom = ({ payload }: ServerEvent) => {
  const change = sessionEvent.safeParse(payload).data;
  const event = change?.event.payload;

  if (change === undefined || event?.name !== "process_changed") {
    return null;
  }

  const state = processState.safeParse(event.payload).data;

  return state === undefined
    ? null
    : ({
        blockId: event.block_id,
        kind: "program",
        process: processFrom(state),
        sessionId: change.session_id,
      } as const);
};

/**
 * Returns null for an event that the page has no use for. A request has no URL
 * when Rex asks for anything but opening a web link.
 */
export const eventFrom = (event: ServerEvent) => {
  if (event.type === "client_perform_requested") {
    return requestFrom(event);
  }

  const scope = sessionScope.safeParse(event.payload).data;

  if (scope === undefined) {
    return null;
  }

  return scope.event?.type === "block_event"
    ? programFrom(event)
    : ({ kind: "session", sessionId: scope.session_id } as const);
};

export type RexEvent = NonNullable<ReturnType<typeof eventFrom>>;
