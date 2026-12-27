import type { Title } from "./core/state.ts";
import { createFeed } from "./feed.ts";
import type { ChannelHandlers } from "./feed.ts";
import { PIECE_BYTES, readHistory } from "./history.ts";
import type { MouseReport } from "./mouse.ts";
import type { Call } from "./rex/client.ts";
import { createInputQueue } from "./rex/input-queue.ts";
import { createTerminal } from "./terminal.ts";
import type { Look } from "./terminal.ts";
import { toRexTheme } from "./theme.ts";
import { find } from "./ui/dom.ts";
import { followTheme } from "./ui/page-theme.ts";
import { retryLater } from "./ui/retry.ts";

const SUBPROTOCOL = "rex.data.terminal.v1";
const RESIZE_DELAY_MS = 80;
const NORMAL_CLOSE = 1000;

const FORMAT_ARGS = {
  extra_charsets: true,
  extra_cursor: true,
  extra_keyboard: true,
  extra_modes: true,
  extra_scrolling_region: true,
  extra_style: true,
  extra_tabstops: true,
  format: "vt",
  max_bytes: PIECE_BYTES,
} as const;

const LIVE_SCREEN = { from: { tag: "active", x: 0, y: 0 } } as const;

const STATUS_TEXT = {
  closed: "Closed",
  connecting: "Connecting…",
  live: "",
  paused: "",
};

const openDataSocket = (url: string) => (handlers: ChannelHandlers) => {
  const socket = new WebSocket(url, SUBPROTOCOL);
  socket.binaryType = "arraybuffer";
  socket.addEventListener("open", () => {
    handlers.onOpen();
  });
  socket.addEventListener("message", (event) => {
    if (event.data instanceof ArrayBuffer) {
      handlers.onMessage(new Uint8Array(event.data));
    }
  });
  socket.addEventListener("close", (event) => {
    handlers.onClose(event.code);
  });

  return {
    close: () => {
      socket.close(NORMAL_CLOSE);
    },
    send: (bytes: Uint8Array) => {
      socket.send(new Uint8Array(bytes));
    },
  };
};

const fromBase64Url = (text: string) =>
  Uint8Array.from(
    atob(text.replaceAll("-", "+").replaceAll("_", "/")),
    (character) => character.codePointAt(0) ?? 0
  );

const REX_ACTIONS = ["closePane", "newTab", "splitDown", "splitRight"] as const;

const PANE_ACTIONS = [...REX_ACTIONS, "toggleZoom"] as const;

export type PaneAction = (typeof PANE_ACTIONS)[number];

const createFrame = () => {
  const template = find("#pane-template", HTMLTemplateElement);
  const copy = document.importNode(template.content, true);

  return {
    body: find(".pane-body", HTMLDivElement, copy),
    element: find(".pane", HTMLElement, copy),
    folder: find(".pane-folder", HTMLSpanElement, copy),
    header: find(".pane-header", HTMLElement, copy),
    program: find(".pane-program", HTMLSpanElement, copy),
    status: find(".pane-status", HTMLParagraphElement, copy),
  };
};

interface PaneOptions {
  readonly blockId: string;
  readonly call: Call;
  readonly canWrite: () => boolean;
  readonly dataUrl: string;
  readonly look: Look;
  readonly onAction: (action: PaneAction) => void;
  readonly onFocus: () => void;
  readonly onInputLost: () => void;
  readonly sessionId: string;
}

export const createPane = ({
  blockId,
  call,
  canWrite,
  dataUrl,
  look,
  onAction,
  onFocus,
  onInputLost,
  sessionId,
}: PaneOptions) => {
  const { body, element, folder, header, program, status } = createFrame();

  const address = { block_id: blockId, session_id: sessionId };
  const terminal = createTerminal(body, look);

  header.addEventListener("mousedown", (event) => {
    event.preventDefault();
    terminal.focus();
  });

  const buttonFor = (action: PaneAction) =>
    find(`[data-action="${action}"]`, HTMLButtonElement, header);

  const zoom = buttonFor("toggleZoom");
  const needRex = REX_ACTIONS.map(buttonFor);

  for (const action of PANE_ACTIONS) {
    buttonFor(action).addEventListener("click", () => {
      onAction(action);
    });
  }

  const own = async (mode: "request" | "take") => {
    await call("session.own_block", {
      mode,
      block_ids: [blockId],
      session_id: sessionId,
    });
  };

  const sendSize = async () => {
    const size = terminal.measure();

    if (size === null) {
      return;
    }

    await Promise.allSettled([
      call("com.superlogical.terminal.resize", {
        args: size,
        ...address,
      }),
    ]);
  };

  const sendTheme = async () => {
    if (look.theme === null) {
      return;
    }

    await Promise.allSettled([
      call("com.superlogical.terminal.set_theme", {
        args: toRexTheme(look.theme),
        ...address,
      }),
    ]);
  };

  const sendFocus = async (action: "in" | "out") => {
    await Promise.allSettled([
      call("block.event", {
        event: { payload: { action }, type: "focus" },
        ...address,
      }),
    ]);
  };

  let prepared = Promise.resolve();

  const prepare = async () => {
    if (document.hasFocus() && body.contains(document.activeElement)) {
      void sendFocus("in");
    }

    await Promise.allSettled([own("request")]);
    await Promise.all([sendSize(), sendTheme()]);
  };

  const claim = async () => {
    try {
      await own("take");
    } catch {
      return;
    }

    await sendSize();
  };

  terminal.onFocus(() => {
    onFocus();

    if (document.hasFocus()) {
      void claim();
      void sendFocus("in");
    }
  });
  terminal.onBlur(() => {
    void sendFocus("out");
  });

  const feed = createFeed({
    connect: openDataSocket(dataUrl),
    onStatus: (next) => {
      element.dataset["state"] = next;
      status.textContent = STATUS_TEXT[next];

      if (next === "live") {
        void sendSize();
      }
    },
    onTheme: (theme) => {
      terminal.setTheme(theme);
      followTheme(theme);
    },
    ready: async () => {
      await prepared;
    },
    readHistory: async () =>
      await readHistory(
        await call("com.superlogical.terminal.format", {
          args: FORMAT_ARGS,
          ...address,
        }),
        async (range) =>
          await call("com.superlogical.terminal.blob_read", {
            args: { ...range, max_bytes: PIECE_BYTES },
            ...address,
          })
      ),
    readScreen: async () => {
      const { content } = await call("com.superlogical.terminal.format", {
        args: { ...FORMAT_ARGS, area: LIVE_SCREEN },
        ...address,
      });

      return content;
    },
    retry: retryLater,
    screen: {
      replace: (content) => {
        terminal.replace(content);
      },
      resize: (columns, rows) => {
        terminal.resize(columns, rows);
      },
      write: (data, done) => {
        terminal.write(data, done);
      },
    },
    ticket: async () => {
      await call("session.attach", { session_id: sessionId });
      prepared = prepare();

      const { ticket } = await call("data.connect", {
        data_ref_id: "terminal",
        subprotocol: SUBPROTOCOL,
        ...address,
      });

      return fromBase64Url(ticket);
    },
  });

  const queue = createInputQueue<MouseReport>({
    canSend: canWrite,
    onLost: () => {
      if (feed.status() !== "closed") {
        onInputLost();
      }
    },
    send: async (input) => {
      await (input.kind === "text"
        ? call("com.superlogical.terminal.write", {
            args: { data: input.text },
            ...address,
          })
        : call("block.event", { event: input.report, ...address }));
    },
  });

  terminal.onInput({
    onKeys: queue.add,
    onMouse: queue.addMouse,
    onPointer: queue.addPointer,
  });
  terminal.onPromptRedraw(() => {
    feed.refresh();
  });

  let resizeTimer: ReturnType<typeof setTimeout> | null = null;

  const stopTimer = () => {
    if (resizeTimer !== null) {
      clearTimeout(resizeTimer);
    }
  };

  const observer = new ResizeObserver(() => {
    stopTimer();
    resizeTimer = setTimeout(() => {
      void sendSize();
    }, RESIZE_DELAY_MS);
  });

  observer.observe(body);

  return {
    element,
    dispose: () => {
      stopTimer();
      observer.disconnect();
      feed.dispose();
      terminal.dispose();
      element.remove();
    },
    focus: () => {
      terminal.focus();
    },
    resumeInput: () => {
      queue.resume();
    },
    setActive: (active: boolean) => {
      feed.setActive(active);
    },
    setAlone: (alone: boolean) => {
      zoom.disabled = alone;
    },
    setConnected: (isConnected: boolean) => {
      for (const button of needRex) {
        button.disabled = !isConnected;
      }
    },
    setTitle: (title: Title) => {
      program.textContent = title.program;
      folder.textContent = title.folder;
      folder.title = title.path;
    },
  };
};

export type Pane = ReturnType<typeof createPane>;
