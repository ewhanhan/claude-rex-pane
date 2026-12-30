import type { StreamMessage, ThemeMessage } from "./api.ts";
import { RexError } from "./rex/errors.ts";
import { readWelcome, resumeHello, ticketHello } from "./rex/handshake.ts";
import { programColors } from "./rex/snapshot.ts";
import { createStreamParser } from "./stream.ts";

const FLOOD_BYTES = 8 * 1024 * 1024;
const SCREEN_ATTEMPTS = 5;
const HISTORY_ATTEMPTS = 8;
const READ_PAUSE_MS = 50;
const LATE_OUTPUT_MS = 20;

const BLOCK_CLOSED = 4000;
const ENDED_CODES = new Set([1000, 1013]);
const GONE_ERRORS = new Set(["not_found", "session_not_found"]);
const RESET = "\u001Bc";
const HOLD_DRAWING = "\u001B[?2026h";
const RESUME_DRAWING = "\u001B[?2026l";
const UNAVAILABLE = "\u001B[2m[earlier output unavailable]\u001B[0m\r\n";

export interface Channel {
  readonly close: () => void;
  readonly send: (bytes: Uint8Array) => void;
}

export interface ChannelHandlers {
  readonly onClose: (code: number) => void;
  readonly onMessage: (bytes: Uint8Array) => void;
  readonly onOpen: () => void;
}

export interface Screen {
  readonly replace: (content: string) => void;
  readonly resize: (columns: number, rows: number) => void;
  readonly write: (data: Uint8Array | string, done?: () => void) => void;
}

export type FeedStatus = "closed" | "connecting" | "live" | "paused";

interface FeedOptions {
  readonly connect: (handlers: ChannelHandlers) => Channel;
  readonly onStatus: (status: FeedStatus) => void;
  readonly onTheme: (theme: ThemeMessage) => void;
  readonly readHistory: () => Promise<string>;
  readonly readScreen: () => Promise<string>;
  readonly ready: () => Promise<void>;
  readonly retry: (run: () => void, attempt: number) => () => void;
  readonly screen: Screen;
  readonly ticket: () => Promise<Uint8Array>;
}

interface Stream {
  changed: boolean;
  colors: string;
  dead: boolean;
  exitLine: string;
  paintScheduled: boolean;
  push: (bytes: Uint8Array) => void;
  queue: Uint8Array[] | null;
  queuedBytes: number;
  received: number;
  syncing: boolean;
  token: Uint8Array;
}

interface Paused {
  readonly kind: "paused";
  readonly until: "drained" | "shown";
}

interface Connecting {
  readonly attempt: number;
  cancel: (() => void) | null;
  channel: Channel | null;
  readonly kind: "connecting";
  readonly resume: Stream | null;
}

interface Live {
  readonly channel: Channel;
  readonly kind: "live";
  readonly stream: Stream;
}

type State = Connecting | Live | Paused | { readonly kind: "closed" };

const sleep = async (ms: number) => {
  const { promise, resolve } = Promise.withResolvers<null>();
  setTimeout(() => {
    resolve(null);
  }, ms);
  await promise;
};

const connecting = (attempt: number, resume: Stream | null) => {
  const state: Connecting = {
    attempt,
    resume,
    cancel: null,
    channel: null,
    kind: "connecting",
  };

  return state;
};

class Feed {
  private backlog = 0;
  private readonly options: FeedOptions;
  private state: State = { kind: "paused", until: "shown" };

  constructor(options: FeedOptions) {
    this.options = options;
  }

  status() {
    return this.state.kind;
  }

  dispose() {
    this.release();
    this.state = { kind: "closed" };
  }

  setActive(active: boolean) {
    if (this.state.kind === "closed") {
      return;
    }

    if (!active) {
      this.release();
      this.enter({ kind: "paused", until: "shown" });
    } else if (this.state.kind === "paused" && this.state.until === "shown") {
      if (this.backlog === 0) {
        this.connect(0, null);
      } else {
        this.enter({ kind: "paused", until: "drained" });
      }
    }
  }

  refresh() {
    if (this.state.kind === "live" && this.state.stream.queue === null) {
      void this.sync(this.state.stream);
    }
  }

  private restartIfDrained() {
    if (
      this.backlog === 0 &&
      this.state.kind === "paused" &&
      this.state.until === "drained"
    ) {
      this.connect(0, null);
    }
  }

  private enter(next: State) {
    this.state = next;
    this.options.onStatus(next.kind);
  }

  private release() {
    const { state } = this;

    if (state.kind === "connecting") {
      state.cancel?.();
      state.channel?.close();

      if (state.resume !== null) {
        state.resume.dead = true;
      }
    } else if (state.kind === "live") {
      state.stream.dead = true;
      state.channel.close();
    }
  }

  private connect(attempt: number, resume: Stream | null) {
    const pending = connecting(attempt, resume);
    this.enter(pending);

    if (resume === null) {
      void this.requestTicket(pending);
    } else {
      this.openChannel(pending, resumeHello(resume));
    }
  }

  private reconnect(attempt: number, resume: Stream | null) {
    const waiting = connecting(attempt + 1, resume);
    this.enter(waiting);
    waiting.cancel = this.options.retry(() => {
      if (this.state === waiting) {
        this.connect(waiting.attempt, resume);
      }
    }, attempt);
  }

  private async requestTicket(pending: Connecting) {
    try {
      const ticket = await this.options.ticket();

      if (this.state === pending) {
        this.openChannel(pending, ticketHello(ticket));
        void this.preview(pending);
      }
    } catch (error) {
      if (this.state !== pending) {
        return;
      }

      if (error instanceof RexError && GONE_ERRORS.has(error.code)) {
        this.enter({ kind: "closed" });
      } else {
        this.reconnect(pending.attempt, null);
      }
    }
  }

  private openChannel(pending: Connecting, hello: Uint8Array) {
    const channel: Channel = this.options.connect({
      onClose: (code) => {
        this.closed(channel, code);
      },
      onMessage: (bytes) => {
        if (this.state === pending) {
          this.welcome(pending, bytes);
        } else if (
          this.state.kind === "live" &&
          this.state.channel === channel
        ) {
          this.state.stream.received += bytes.length;
          this.state.stream.push(bytes);
        }
      },
      onOpen: () => {
        channel.send(hello);
      },
    });

    pending.channel = channel;
  }

  private welcome(pending: Connecting, bytes: Uint8Array) {
    const { channel, resume } = pending;

    if (channel === null) {
      return;
    }

    const welcome = readWelcome(bytes);

    if (welcome === null) {
      this.release();
      this.reconnect(pending.attempt, null);

      return;
    }

    const { nonce, token } = welcome;
    const stream = resume ?? this.createStream(nonce, token);

    stream.token = token;
    this.enter({ channel, stream, kind: "live" });
  }

  private closed(channel: Channel, code: number) {
    const { state } = this;

    if (
      (state.kind !== "live" && state.kind !== "connecting") ||
      state.channel !== channel
    ) {
      return;
    }

    if (code === BLOCK_CLOSED) {
      this.release();
      this.enter({ kind: "closed" });

      return;
    }

    const stream = state.kind === "live" ? state.stream : state.resume;

    const refused = ENDED_CODES.has(code);

    if (stream !== null && refused) {
      stream.dead = true;
    }

    this.reconnect(
      state.kind === "live" ? 0 : state.attempt,
      refused ? null : stream
    );
  }

  private createStream(nonce: string, token: Uint8Array) {
    const push = createStreamParser(nonce, {
      message: (message) => {
        this.receive(stream, message);
      },
      output: (bytes) => {
        this.accept(stream, bytes);
      },
      snapshot: (start) => {
        stream.colors = programColors(start);
      },
    });

    const stream: Stream = {
      push,
      token,
      changed: false,
      colors: "",
      dead: false,
      exitLine: "",
      paintScheduled: false,
      queue: [],
      queuedBytes: 0,
      received: 0,
      syncing: false,
    };

    return stream;
  }

  private receive(stream: Stream, message: StreamMessage) {
    if (stream.dead) {
      return;
    }

    if (message.type === "resize") {
      stream.changed = true;
      this.options.screen.resize(message.cols, message.rows);
    } else if (message.type === "theme") {
      this.options.onTheme(message);
    } else {
      stream.exitLine = `\r\n\u001B[2m[process exited with code ${message.exit_code}]\u001B[0m\r\n`;

      if (stream.queue === null) {
        this.options.screen.write(stream.exitLine);
      }
    }

    if (!stream.paintScheduled) {
      stream.paintScheduled = true;
      void this.paint(stream);
    }
  }

  private write(bytes: Uint8Array) {
    const size = bytes.length;
    this.backlog += size;
    this.options.screen.write(bytes, () => {
      this.backlog -= size;
      this.restartIfDrained();
    });
  }

  private accept(stream: Stream, bytes: Uint8Array) {
    if (stream.dead) {
      return;
    }

    if (stream.queue === null) {
      stream.changed = true;
      this.write(bytes);
    } else {
      stream.queue.push(bytes);
      stream.queuedBytes += bytes.length;
    }

    if (this.backlog + stream.queuedBytes > FLOOD_BYTES) {
      this.release();
      this.enter({ kind: "paused", until: "drained" });
      this.restartIfDrained();
    }
  }

  private async preview(pending: Connecting) {
    await this.options.ready();
    const [screen] = await Promise.allSettled([this.options.readScreen()]);
    const { state } = this;

    const isWaiting =
      state === pending ||
      (state.kind === "live" && state.stream.queue !== null);

    if (screen.status === "fulfilled" && isWaiting) {
      this.options.screen.write(`${RESET}${screen.value}`);
    }
  }

  private async readScreen(stream: Stream, attempts: number): Promise<string> {
    stream.queue = [];
    stream.queuedBytes = 0;
    const content = await this.options.readScreen();

    if (stream.dead || stream.queue.length === 0 || attempts === 1) {
      return content;
    }

    await sleep(READ_PAUSE_MS);

    return await this.readScreen(stream, attempts - 1);
  }

  private async paint(stream: Stream) {
    await this.options.ready();
    let content: string;

    try {
      content = await this.readScreen(stream, SCREEN_ATTEMPTS);
    } catch {
      content = UNAVAILABLE;
    }

    if (stream.dead) {
      return;
    }

    this.options.screen.write(`${RESET}${stream.colors}${content}`);
    const queued = stream.queue ?? [];
    stream.queue = null;
    stream.queuedBytes = 0;

    for (const bytes of queued) {
      this.accept(stream, bytes);
    }

    if (stream.exitLine !== "") {
      this.options.screen.write(stream.exitLine);
    }

    await this.sync(stream);
  }

  private async sync(stream: Stream) {
    if (stream.syncing) {
      return;
    }

    stream.syncing = true;

    try {
      await this.addHistory(stream, HISTORY_ATTEMPTS);
    } catch (error) {
      console.warn("Rex pane: earlier output could not be read.", error);
    } finally {
      stream.syncing = false;
    }
  }

  private async addHistory(stream: Stream, attempts: number): Promise<void> {
    stream.changed = false;
    const content = await this.options.readHistory();
    await sleep(LATE_OUTPUT_MS);

    if (stream.dead) {
      return;
    }

    if (!stream.changed) {
      this.options.screen.replace(
        `${RESET}${HOLD_DRAWING}${content}${stream.exitLine}${RESUME_DRAWING}`
      );
    } else if (attempts > 1) {
      await sleep(READ_PAUSE_MS * 2 ** (HISTORY_ATTEMPTS - attempts));
      await this.addHistory(stream, attempts - 1);
    }
  }
}

export const createFeed = (options: FeedOptions) => new Feed(options);
