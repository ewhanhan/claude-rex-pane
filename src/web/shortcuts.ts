export type ShortcutAction =
  | "nextPane"
  | "previousPane"
  | "splitDown"
  | "splitRight"
  | "toggleZoom";

interface Shortcut {
  readonly action: ShortcutAction;
  readonly code: string;
  readonly shift: boolean;
}

const SHORTCUTS: readonly Shortcut[] = [
  { action: "splitRight", code: "KeyD", shift: false },
  { action: "splitDown", code: "KeyD", shift: true },
  { action: "nextPane", code: "BracketRight", shift: false },
  { action: "previousPane", code: "BracketLeft", shift: false },
  { action: "toggleZoom", code: "Enter", shift: true },
];

export const listenForShortcuts = (run: (action: ShortcutAction) => void) => {
  document.addEventListener(
    "keydown",
    (event) => {
      const match = SHORTCUTS.find(
        (shortcut) =>
          shortcut.code === event.code && shortcut.shift === event.shiftKey
      );

      if (match && event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        run(match.action);
      }
    },
    { capture: true }
  );
};
