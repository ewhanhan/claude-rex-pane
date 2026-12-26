import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { Terminal } from "@xterm/xterm";
import type { ITheme } from "@xterm/xterm";

import "@xterm/xterm/css/xterm.css";
import type { Appearance, Theme } from "../shared/appearance.ts";
import type { ThemeMessage } from "./api.ts";
import { blinkCursor } from "./blink.ts";
import { watchTerminal } from "./probe.ts";
import { onPromptRedraw } from "./prompt.ts";
import { silenceReplies } from "./replies.ts";
import { cssColor, toRexTheme } from "./theme.ts";

const INPUT_WINDOW_MS = 100;

const INPUT_EVENTS = [
  "beforeinput",
  "compositionend",
  "focusin",
  "focusout",
  "input",
  "keydown",
  "keypress",
  "mousedown",
  "mouseup",
  "paste",
  "wheel",
];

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
    scrollback: 10_000,
    theme: ownTheme,
  });

  silenceReplies(xterm);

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
  xterm.loadAddon(new Unicode11Addon());
  xterm.unicode.activeVersion = "11";

  let lastInput = Number.NEGATIVE_INFINITY;

  const markInput = () => {
    lastInput = performance.now();
  };

  for (const type of INPUT_EVENTS) {
    container.addEventListener(type, markInput, true);
  }

  container.addEventListener(
    "mousemove",
    (event) => {
      if (event.buttons) {
        markInput();
      }
    },
    true
  );
  xterm.open(container);
  const stopBlinking = blinkCursor(container);

  if (copyOnSelect) {
    container.addEventListener("mouseup", () => {
      if (xterm.hasSelection()) {
        void navigator.clipboard.writeText(xterm.getSelection());
      }
    });
  }

  return {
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
    onFocus: (listener: () => void) => {
      container.addEventListener("focusin", listener);
    },
    onInput: (listener: (data: string) => void) => {
      const forward = (data: string) => {
        if (performance.now() - lastInput < INPUT_WINDOW_MS) {
          listener(data);
        }
      };

      xterm.onData(forward);
      xterm.onBinary(forward);
    },
    onPromptRedraw: (listener: () => void) => {
      onPromptRedraw(xterm, listener);
    },
    replace: (content: string) => {
      const { baseY, viewportY } = xterm.buffer.active;

      xterm.write(content, () => {
        xterm.scrollLines(viewportY - baseY);
      });
    },
    resize: (columns: number, rows: number) => {
      xterm.resize(columns, rows);
    },
    setTheme: (message: ThemeMessage) => {
      xterm.options.theme = { ...ownTheme, ...themeFrom(message) };
    },
    write: (data: Uint8Array | string, done?: () => void) => {
      xterm.write(data, done);
    },
  };
};
