import type { Layer, LayoutNode, Rect, RexWindow } from "./api.ts";

const TERMINAL_CREATOR = "com.superlogical.terminal";
const FULL: Rect = [0, 0, 1, 1];
const TILED_Z = 1;
const FLOATING_Z = 10;
const ZOOMED_FLOATING_Z = 1000;

export interface Placement {
  readonly blockId: string;
  readonly floating: boolean;
  readonly label: string | undefined;
  readonly rect: Rect;
  readonly terminal: boolean;
  readonly z: number;
}

interface Leaf {
  readonly blockId: string;
  readonly rect: Rect;
}

const leaves = (root: LayoutNode) => {
  const found: Leaf[] = [];

  const walk = (node: LayoutNode) => {
    if (node.split !== undefined) {
      walk(node.split.before);
      walk(node.split.after);
    } else if (node.block_id !== undefined) {
      found.push({ blockId: node.block_id, rect: node.rect });
    }
  };

  walk(root);

  return found;
};

const placeLayer = (layer: Layer, depth: number, window: RexWindow) => {
  if (layer.state === "minimized" || !layer.layout) {
    return [];
  }

  const floating = layer.kind !== "tiled";
  const all = leaves(layer.layout);

  const zoomedId = floating
    ? window.zoomed_block_id
    : window.tiled_zoomed_block_id;

  const zoomed = all.find((leaf) => leaf.blockId === zoomedId);
  const covering = floating ? ZOOMED_FLOATING_Z : TILED_Z;
  const resting = floating ? FLOATING_Z + depth : TILED_Z;
  const shown = zoomed === undefined || floating ? all : [zoomed];

  return shown.map((leaf) => {
    const block = layer.blocks?.find((each) => each.block_id === leaf.blockId);
    const full = leaf.blockId === zoomed?.blockId;

    const placement: Placement = {
      blockId: leaf.blockId,
      floating: floating && !full,
      label: block?.label,
      rect: full ? FULL : leaf.rect,
      terminal:
        block?.creator_name === undefined ||
        block.creator_name === TERMINAL_CREATOR,
      z: full ? covering : resting,
    };

    return placement;
  });
};

export const placePanes = (window: RexWindow) =>
  (window.layers ?? []).flatMap((layer, depth) =>
    placeLayer(layer, depth, window)
  );

export const terminalsIn = (window: RexWindow) =>
  placePanes({ ...window, tiled_zoomed_block_id: null, zoomed_block_id: null })
    .filter((placement) => placement.terminal)
    .map((placement) => placement.blockId);
