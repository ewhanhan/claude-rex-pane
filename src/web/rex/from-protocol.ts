import type {
  Layer as RexLayer,
  LayoutNode,
  ProcessState,
  RexWindow,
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
