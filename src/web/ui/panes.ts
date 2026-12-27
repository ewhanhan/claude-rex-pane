import type { Title } from "../core/state.ts";
import type { PaneView, View } from "../core/view.ts";
import { find } from "./dom.ts";

interface Pane {
  readonly dispose: () => void;
  readonly element: HTMLElement;
  readonly focus: () => void;
  readonly resumeInput: () => void;
  readonly setActive: (isActive: boolean) => void;
  readonly setAlone: (isAlone: boolean) => void;
  readonly setConnected: (isConnected: boolean) => void;
  readonly setTitle: (title: Title) => void;
}

interface PanesOptions {
  readonly create: (address: Pick<PaneView, "blockId" | "sessionId">) => Pane;
  readonly onNew: () => void;
}

const percent = (fraction: number) => `${fraction * 100}%`;

const place = (
  { style }: HTMLElement,
  { rect: [left, top, width, height], z }: PaneView
) => {
  style.setProperty("--height", percent(height));
  style.setProperty("--left", percent(left));
  style.setProperty("--top", percent(top));
  style.setProperty("--width", percent(width));
  style.zIndex = String(z);
};

/**
 * Creates the area below the bar, which has the panes or the empty message. A
 * terminal reads its output only while the page is seen. `focus` leaves the
 * keyboard on a button or link that the person moved it to.
 */
export const createPanes = ({ create, onNew }: PanesOptions) => {
  const stage = find("#panes", HTMLElement);
  const empty = find("#empty", HTMLDivElement);
  const emptyNew = find("#empty-new", HTMLButtonElement);
  const panes = new Map<string, Pane>();

  emptyNew.addEventListener("click", onNew);

  const paneFor = ({ blockId, sessionId }: PaneView) => {
    const existing = panes.get(blockId);

    if (existing !== undefined) {
      return existing;
    }

    const pane = create({ blockId, sessionId });
    panes.set(blockId, pane);
    stage.append(pane.element);

    return pane;
  };

  const putAway = ({ blockIds, panes: shown }: View) => {
    for (const [id, pane] of panes) {
      if (!blockIds.has(id)) {
        pane.dispose();
        panes.delete(id);
      } else if (!shown.some((each) => each.blockId === id)) {
        pane.element.hidden = true;
        pane.element.classList.remove("focused");
        pane.setActive(false);
      }
    }
  };

  return {
    focus: (blockId: string) => {
      const pane = panes.get(blockId);
      const holder = document.activeElement;

      const isOnControl =
        holder?.matches("button:focus-visible, a:focus-visible") ?? false;

      if (pane && !isOnControl && !pane.element.contains(holder)) {
        pane.focus();
      }
    },
    render: (view: View, isSeen: boolean) => {
      putAway(view);

      for (const shown of view.panes) {
        const pane = paneFor(shown);
        const { element } = pane;
        place(element, shown);

        if (shown.title !== null) {
          pane.setTitle(shown.title);
        }

        pane.setAlone(view.isAlone);
        element.hidden = false;
        element.classList.toggle("floating", shown.isFloating);
        element.classList.toggle("focused", shown.isFocused);
        element.setAttribute("aria-label", shown.name);
        pane.setActive(isSeen);
      }

      for (const pane of panes.values()) {
        pane.setConnected(view.isConnected);
      }

      empty.hidden = !view.isEmpty;
      emptyNew.disabled = !view.isConnected;
    },
    resumeInput: () => {
      for (const pane of panes.values()) {
        pane.resumeInput();
      }
    },
  };
};
