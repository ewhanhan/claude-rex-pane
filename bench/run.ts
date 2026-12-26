import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import { chromium } from "playwright-core";
import type { Page } from "playwright-core";

import type { probe } from "../src/web/probe.ts";
import { startBuild } from "./builds.ts";
import type { Build } from "./builds.ts";
import { endSession, interrupt, linesOf, readLines, runIn } from "./rex.ts";

declare global {
  const rexProbe: typeof probe;
}

const KEYS = 40;
const KEY_GAP_MS = 60;
const SETTLE_MS = 400;
const HISTORY_SETTLE_MS = 3000;
const OUTPUT_BYTES = 20 * 1024 * 1024;
const COLORS = 256;
const MIN_LINES = 5000;
const TIMEOUT_MS = 5000;
const PREFIX = "rex-pane-bench";

type Measure = (build: Build, round: number) => Promise<number[]>;

const inOrder = async <Item>(
  items: readonly Item[],
  run: (item: Item) => Promise<void>
): Promise<void> => {
  const [first, ...rest] = items;

  if (first !== undefined) {
    await run(first);
    await inOrder(rest, run);
  }
};

const count = (length: number) => Array.from({ length }, (_, index) => index);

const colorfulLine = (index: number) =>
  `\u001B[38;5;${index % COLORS}m${String(index).padStart(7)}\u001B[0m \u001B[1;3${1 + (index % 6)}mbuild\u001B[0m step \u001B[48;5;${(index * 3) % COLORS}m done \u001B[0m ${"=".repeat(index % 40)}\r\n`;

const colorfulText = () => {
  const sample = count(COLORS * 40)
    .map(colorfulLine)
    .join("");

  return sample.repeat(Math.ceil(OUTPUT_BYTES / sample.length));
};

const percentile = (sorted: readonly number[], share: number) =>
  Math.round(sorted[Math.ceil(share * sorted.length) - 1] ?? Number.NaN);

const summary = (values: readonly number[]) => {
  const sorted = values.toSorted((first, second) => first - second);

  return {
    median: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    runs: sorted.length,
  };
};

const drawnAt = async (page: Page) => {
  const drawn = await page.waitForFunction(
    () => "rexProbe" in globalThis && rexProbe.drawn
  );

  return Number(await drawn.jsonValue());
};

const open = async (page: Page, build: Build, session: string) => {
  const cwd = path.join(folder, session);
  await mkdir(cwd, { recursive: true });
  await page.goto("about:blank");
  await page.goto(build.addressOf(session, cwd), { waitUntil: "commit" });

  return await drawnAt(page);
};

const shownLines = async (page: Page) => {
  const text = await page.evaluate(() => {
    const buffer = rexProbe.xterm?.buffer.active;

    return Array.from({ length: buffer?.length ?? 0 }, (_, row) =>
      buffer?.getLine(row)?.translateToString(true)
    ).join("\n");
  });

  return linesOf(text);
};

const compareText = async (page: Page, session: string) => {
  const [shown, expected] = await Promise.all([
    shownLines(page),
    readLines(session),
  ]);

  const compared = Math.min(shown.length, expected.length);
  const newest = expected.slice(-compared);

  const wrong = shown
    .slice(-compared)
    .filter((line, row) => line !== newest[row]).length;

  return { compared, wrong };
};

const { positionals, values: flags } = parseArgs({
  allowPositionals: true,
  options: { only: { type: "string" } },
});

const builds = await Promise.all(
  (positionals.length > 0 ? positionals : ["bench/build"]).map(startBuild)
);

const folder = await mkdtemp(path.join(tmpdir(), "rex-pane-bench-"));
const outputFile = path.join(folder, "output.txt");

await writeFile(outputFile, colorfulText());

const browser = await chromium.launch();

const page = await browser.newPage({
  deviceScaleFactor: 2,
  viewport: { height: 1063, width: 849 },
});

const failures: string[] = [];

page.setDefaultTimeout(TIMEOUT_MS);

page.on("pageerror", (error) => {
  failures.push(error.message);
});

const checkText = async (name: string, session: string) => {
  const { compared, wrong } = await compareText(page, session);

  if (compared < MIN_LINES || wrong > 0) {
    failures.push(`${name}: ${wrong} of ${compared} lines differ from Rex`);
  }
};

const sessionFor = (name: string) => `${PREFIX}-${name}`;

const openExisting: Measure = async (build) => [
  await open(page, build, sessionFor("existing")),
];

const openNew: Measure = async (build, round) => {
  const session = sessionFor(`new-${build.name}-${round}`);
  const drawn = await open(page, build, session);
  await endSession(session);

  return [drawn];
};

const openLongHistory: Measure = async (build) => {
  const session = sessionFor("history");
  const drawn = await open(page, build, session);
  await sleep(2 * SETTLE_MS);
  await checkText(`${build.name}, long history`, session);

  return [drawn];
};

const typeKeys: Measure = async (build) => {
  const session = sessionFor("existing");
  await open(page, build, session);
  await sleep(SETTLE_MS);
  await page.locator(".xterm-helper-textarea").focus();
  await inOrder(count(KEYS), async () => {
    await page.keyboard.press("a");
    await sleep(KEY_GAP_MS);
  });
  await sleep(SETTLE_MS);

  const keys = await page.evaluate(() => rexProbe.keys);
  await interrupt(session);

  if (keys.length < KEYS) {
    failures.push(`${build.name}: ${KEYS - keys.length} keys never appeared`);
  }

  return keys;
};

const printOutput: Measure = async (build) => {
  const session = sessionFor("output");
  await open(page, build, session);
  await sleep(SETTLE_MS);

  const startedAt = await page.evaluate(() => performance.now());
  await runIn(session, `cat ${outputFile}; printf 'REX-BENCH-%s\\n' END`);
  const ended = await page.waitForFunction(() => rexProbe.ended);
  const took = Number(await ended.jsonValue()) - startedAt;
  await sleep(SETTLE_MS);
  await checkText(`${build.name}, 20 MB of output`, session);
  await runIn(session, "clear");
  await sleep(SETTLE_MS);

  return [took];
};

const measures = {
  existing: { measure: openExisting, rounds: 8, title: "open a session (ms)" },
  new: { measure: openNew, rounds: 8, title: "open a new session (ms)" },
  history: {
    measure: openLongHistory,
    rounds: 5,
    title: "open a long history (ms)",
  },
  typing: { measure: typeKeys, rounds: 2, title: "key to screen (ms)" },
  output: { measure: printOutput, rounds: 5, title: "print 20 MB (ms)" },
} as const;

const chosen = Object.entries(measures).filter(
  ([name]) => flags.only?.split(",").includes(name) ?? true
);

const attempt = async (measure: Measure, build: Build, round: number) => {
  try {
    return await measure(build, round);
  } catch (error) {
    failures.push(`${build.name}, ${measure.name}: ${String(error)}`);

    return [];
  }
};

const compare = async ({
  measure,
  rounds,
  title,
}: (typeof measures)[keyof typeof measures]) => {
  const results = new Map<string, number[]>();
  await inOrder(count(rounds + 1), async (round) => {
    const order = round % 2 === 0 ? builds : builds.toReversed();

    await inOrder(order, async (build) => {
      const values = await attempt(measure, build, round);

      if (round > 0) {
        results.set(build.name, [
          ...(results.get(build.name) ?? []),
          ...values,
        ]);
      }
    });
  });

  console.table(
    [...results].map(([build, values]) => ({
      build,
      name: title,
      ...summary(values),
    }))
  );
};

const [firstBuild] = builds;

const prepareHistory = async () => {
  if (firstBuild !== undefined) {
    const session = sessionFor("history");
    await open(page, firstBuild, session);
    await runIn(session, `cat ${outputFile}`);
    await sleep(HISTORY_SETTLE_MS);
  }
};

try {
  if (chosen.some(([name]) => name === "history")) {
    await prepareHistory();
  }

  await inOrder(chosen, async ([, each]) => {
    await compare(each);
  });
} finally {
  await Promise.all(
    ["existing", "history", "output"].map(async (name) => {
      await endSession(sessionFor(name));
    })
  );
  await browser.close();
  await rm(folder, { recursive: true });

  for (const build of builds) {
    build.stop();
  }
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
