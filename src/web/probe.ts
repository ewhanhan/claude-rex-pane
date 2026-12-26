import type { Terminal } from "@xterm/xterm";

const PROMPT = /[➜❯%$] ?$/u;
const END = "REX-BENCH-END";

const lineText = ({ buffer }: Terminal, row: number) =>
  buffer.active.getLine(row)?.translateToString(true) ?? "";

const cursorRow = ({ buffer }: Terminal) =>
  buffer.active.baseY + buffer.active.cursorY;

const lastLines = (xterm: Terminal) => {
  const row = cursorRow(xterm);

  return [2, 1, 0].map((back) => lineText(xterm, row - back)).join("\n");
};

interface Key {
  readonly at: number;
  readonly column: number;
}

export interface ProbeState {
  drawn: number | null;
  ended: number | null;
  frames: number[];
  keys: number[];
  longTasks: number[];
  waiting: Key | null;
  xterm: Terminal | null;
}

export const probe: ProbeState = {
  drawn: null,
  ended: null,
  frames: [],
  keys: [],
  longTasks: [],
  waiting: null,
  xterm: null,
};

const channel = new MessageChannel();
const afterPaint: (() => void)[] = [];

channel.port1.addEventListener("message", () => {
  for (const run of afterPaint.splice(0)) {
    run();
  }
});

channel.port1.start();

const painted = (run: () => void) => {
  afterPaint.push(run);
  channel.port2.postMessage(null);
};

export const watchTerminal = (xterm: Terminal) => {
  Object.assign(globalThis, { rexProbe: probe });
  probe.xterm = xterm;
  new PerformanceObserver((list) => {
    probe.longTasks.push(...list.getEntries().map((entry) => entry.duration));
  }).observe({ entryTypes: ["longtask"] });

  addEventListener(
    "keydown",
    (event) => {
      probe.waiting = {
        at: event.timeStamp,
        column: xterm.buffer.active.cursorX,
      };
    },
    true
  );

  xterm.onRender(() => {
    painted(() => {
      const now = performance.now();
      probe.frames.push(now);

      if (probe.drawn === null && PROMPT.test(lastLines(xterm).trimEnd())) {
        probe.drawn = now;
      }

      if (probe.ended === null && lastLines(xterm).includes(END)) {
        probe.ended = now;
      }

      const { waiting } = probe;

      if (waiting !== null && xterm.buffer.active.cursorX !== waiting.column) {
        probe.keys.push(now - waiting.at);
        probe.waiting = null;
      }
    });
  });
};
