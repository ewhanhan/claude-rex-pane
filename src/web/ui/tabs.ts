import type { Direction } from "../core/state.ts";
import type { View } from "../core/view.ts";
import { find } from "./dom.ts";

interface TabsOptions {
  readonly onClose: (tabId: string) => void;
  readonly onNew: () => void;
  readonly onSelect: (tabId: string) => void;
  readonly onSplit: (direction: Direction) => void;
  readonly panesHaveHeaders: boolean;
}

/**
 * Creates the bar at the top. The panes' headers have the same buttons, so the
 * bar then shows only when there is more than one tab.
 */
export const createTabs = ({
  onClose,
  onNew,
  onSelect,
  onSplit,
  panesHaveHeaders,
}: TabsOptions) => {
  const bar = find("#bar", HTMLElement);
  const list = find("#tabs", HTMLUListElement);
  const newTab = find("#new-tab", HTMLButtonElement);
  const splitDown = find("#split-down", HTMLButtonElement);
  const splitRight = find("#split-right", HTMLButtonElement);
  const items = new Map<string, ReturnType<typeof createItem>>();

  newTab.addEventListener("click", onNew);
  splitDown.addEventListener("click", () => {
    onSplit("vertical");
  });
  splitRight.addEventListener("click", () => {
    onSplit("horizontal");
  });

  const createItem = (tabId: string) => {
    const element = document.createElement("li");
    const select = document.createElement("button");
    const close = document.createElement("button");
    element.className = "tab";
    select.type = "button";
    select.className = "tab-select";
    close.type = "button";
    close.className = "tab-close";
    close.textContent = "×";
    element.append(select, close);

    select.addEventListener("click", () => {
      onSelect(tabId);
    });
    close.addEventListener("click", () => {
      onClose(tabId);
    });

    return { close, element, select };
  };

  return {
    render: ({ canSplit, isConnected, tabs }: View) => {
      const hasTabs = tabs.length > 1;
      bar.hidden = !hasTabs && panesHaveHeaders;
      document.documentElement.classList.toggle("has-tabs", hasTabs);
      newTab.disabled = !isConnected;
      splitDown.disabled = !canSplit;
      splitRight.disabled = !canSplit;

      for (const [id, { element }] of items) {
        if (!tabs.some((tab) => tab.id === id)) {
          element.remove();
          items.delete(id);
        }
      }

      for (const [index, { id, isCurrent, name }] of tabs.entries()) {
        const item = items.get(id) ?? createItem(id);
        const { close, element, select } = item;
        items.set(id, item);
        select.textContent = name;
        select.title = name;
        close.disabled = !isConnected;
        close.setAttribute("aria-label", `Close tab ${name}`);

        if (isCurrent) {
          select.setAttribute("aria-current", "page");
        } else {
          select.removeAttribute("aria-current");
        }

        const occupant = list.children[index];

        if (occupant === undefined) {
          list.append(element);
        } else if (occupant !== element) {
          occupant.before(element);
        }
      }
    },
  };
};
