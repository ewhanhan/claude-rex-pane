import type { Layer, Leaf, Rect, ShownTab, Tab } from "./state.ts";

const FULL: Rect = [0, 0, 1, 1];
const TILED_Z = 1;
const FLOATING_Z = 10;
const ZOOMED_FLOATING_Z = 1000;

export interface Placement extends Leaf {
  readonly isFloating: boolean;
  readonly z: number;
}

const placeLayer = (
  { isFloating, leaves }: Layer,
  depth: number,
  zoomedId: string | null
) => {
  const zoomed = leaves.find((leaf) => leaf.blockId === zoomedId);
  const covering = isFloating ? ZOOMED_FLOATING_Z : TILED_Z;
  const resting = isFloating ? FLOATING_Z + depth : TILED_Z;
  const shown = zoomed === undefined || isFloating ? leaves : [zoomed];

  return shown.map((leaf) => {
    const isFull = leaf.blockId === zoomed?.blockId;

    return {
      ...leaf,
      isFloating: isFloating && !isFull,
      rect: isFull ? FULL : leaf.rect,
      z: isFull ? covering : resting,
    } satisfies Placement;
  });
};

export const placePanes = ({
  layers,
  zoomedId,
}: Pick<ShownTab, "layers" | "zoomedId">) =>
  layers.flatMap((layer, depth) => placeLayer(layer, depth, zoomedId));

export const terminalsIn = ({ layers }: Tab) =>
  layers
    .flatMap((layer) => layer.leaves)
    .filter((leaf) => leaf.isTerminal)
    .map((leaf) => leaf.blockId);

export const blocksIn = ({ layers }: Tab) =>
  layers.flatMap((layer) => layer.blockIds);

export const focusedBlock = ({ focusedId, layers }: Tab) =>
  focusedId ?? layers[0]?.blockIds[0] ?? null;
