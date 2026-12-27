import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import type { ITheme } from "@xterm/xterm";

import "@xterm/xterm/css/xterm.css";
import type { Appearance, Theme } from "../shared/appearance.ts";
import type { ThemeMessage } from "./api.ts";
import { blinkCursor } from "./blink.ts";
import { cssColor } from "./core/color-scheme.ts";
import { readMouseReport } from "./mouse.ts";
import type { MouseReport } from "./mouse.ts";
import { watchTerminal } from "./probe.ts";
import { onPromptRedraw } from "./prompt.ts";
import { onTyped } from "./replies.ts";
import { createResize } from "./resize.ts";
import { toRexTheme } from "./theme.ts";
import { rexWidths } from "./widths.ts";

const KEY_EVENTS = [
  "beforeinput",
  "compositionend",
  "input",
  "keydown",
  "keypress",
  "paste",
];

const POINTER_EVENTS = ["mousedown", "mousemove", "wheel"];

const PRIMARY_BUTTON = 0;

const ANSI = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const;

const EXTENDED_END = 256;

const themeFrom = (message: Omit<ThemeMessage, "type">) => {
  const theme: ITheme = {};
  const extended: string[] = [];

  for (const key of ["background", "cursor", "foreground"] as const) {
    const color = message[key] ?? "";

    if (color !== "") {
      theme[key] = cssColor(color);
    }
  }

  for (const entry of message.palette ?? []) {
    const [position, color = ""] = entry.split("=");
    const index = Number(position);
    const name = ANSI[index];

    if (color !== "" && name !== undefined) {
      theme[name] = cssColor(color);
    } else if (color !== "" && index >= ANSI.length && index < EXTENDED_END) {
      extended[index - ANSI.length] = cssColor(color);
    }
  }

  if (extended.length > 0) {
    theme.extendedAnsi = extended;
  }

  return theme;
};

const startingTheme = (theme: Theme | null) => {
  if (theme === null) {
    return {};
  }

  return {
    ...themeFrom(toRexTheme(theme)),
    cursorAccent: theme.cursorText,
    selectionBackground: theme.selectionBackground,
    selectionForeground: theme.selectionForeground,
  } satisfies ITheme;
};

interface InputListeners {
  readonly onKeys: (data: string) => void;
  readonly onMouse: (report: MouseReport) => void;
  readonly onPointer: (data: string) => void;
}

export interface Look {
  readonly appearance: Appearance;
  readonly theme: Theme | null;
}

export const createTerminal = (
  container: HTMLElement,
  { appearance, theme }: Look
) => {
  const { copyOnSelect, cursor, font } = appearance;
  const ownTheme = startingTheme(theme);

  const xterm = new Terminal({
    allowProposedApi: true,
    cursorBlink: true,
    cursorStyle: cursor.style,
    fontFamily: `${JSON.stringify(font.family)}, Menlo, monospace`,
    fontSize: font.size,
    lineHeight: font.lineHeight,
    reflowCursorLine: true,
    scrollback: 10_000,
    theme: ownTheme,
  });

  if (import.meta.env.MODE === "bench") {
    watchTerminal(xterm);
  }

  if (cursor.isForced) {
    xterm.parser.registerCsiHandler(
      { final: "q", intermediates: " " },
      () => true
    );
  }

  const fit = new FitAddon();
  xterm.loadAddon(fit);
  xterm.unicode.register(rexWidths);
  xterm.unicode.activeVersion = rexWidths.version;

  let isPointer = false;

  const mark = (types: readonly string[], isFromPointer: boolean) => {
    const listener = () => {
      isPointer = isFromPointer;
    };

    for (const type of types) {
      container.addEventListener(type, listener, true);
    }
  };

  mark(KEY_EVENTS, false);
  mark(POINTER_EVENTS, true);

  const copySelection = () => {
    if (xterm.hasSelection()) {
      void navigator.clipboard.writeText(xterm.getSelection());
    }
  };

  container.addEventListener(
    "mousedown",
    ({ button }) => {
      if (copyOnSelect && button === PRIMARY_BUTTON) {
        document.addEventListener("mouseup", copySelection, { once: true });
      }
    },
    true
  );
  xterm.open(container);
  const stopBlinking = blinkCursor(container);
  const { inOrder, resize } = createResize(xterm);

  return {
    resize,
    dispose: () => {
      stopBlinking();
      xterm.dispose();
    },
    focus: () => {
      xterm.focus();
    },
    measure: () => {
      const size =
        container.offsetWidth > 0 ? fit.proposeDimensions() : undefined;

      const columns = size?.cols ?? 0;
      const rows = size?.rows ?? 0;

      return columns > 0 && rows > 0 ? { columns, rows } : null;
    },
    onBlur: (listener: () => void) => {
      container.addEventListener("focusout", listener);
    },
    onFocus: (listener: () => void) => {
      container.addEventListener("focusin", listener);
    },
    onInput: ({ onKeys, onMouse, onPointer }: InputListeners) => {
      onTyped(xterm, (data) => {
        if (isPointer) {
          onPointer(data);
        } else {
          onKeys(data);
        }
      });
      xterm.onBinary((report) => {
        onMouse(readMouseReport(report));
      });
    },
    onPromptRedraw: (listener: () => void) => {
      onPromptRedraw(xterm, listener);
    },
    replace: (content: string) => {
      inOrder(() => {
        const { baseY, viewportY } = xterm.buffer.active;

        xterm.write(content, () => {
          xterm.scrollLines(viewportY - baseY);
        });
      });
    },
    setTheme: (message: ThemeMessage) => {
      xterm.options.theme = { ...ownTheme, ...themeFrom(message) };
    },
    write: (data: Uint8Array | string, done?: () => void) => {
      inOrder(() => {
        xterm.write(data, done);
      });
    },
  };
};
