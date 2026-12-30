import type { EngineInterface } from "claude-code";

import { REX_HOST } from "../shared/host.ts";
import { addressFor } from "../shared/page-protocol.ts";
import { isTabShown, readBrowserTabs } from "./panes.ts";
import type { PageServer } from "./server.ts";

const SHOW_RETRY_MS = 25;
const SHOW_TRIES = 10;

const BLANK_OR_OPAQUE = new Set<unknown>(["", "null"]);

const pageRef = { key: "page", plugin: "rex-pane" } as const;

type AppCall = Parameters<EngineInterface["tool"]["call"]>[0];

interface Tab {
  readonly tabId: string;
  readonly url: string;
}

const callApp = async ($: EngineInterface, input: AppCall) => {
  const answer = await $.tool.call(input);

  if (answer.deny !== undefined || answer.isError === true) {
    throw new Error(answer.deny ?? answer.text ?? `${input.tool} failed`);
  }

  return answer.text ?? "";
};

const folderLabel = (folder: string) =>
  `Claude · ${folder.split("/").slice(-2).join("/")}`;

const bringForward = async (
  $: EngineInterface,
  triesLeft = SHOW_TRIES
): Promise<void> => {
  try {
    await callApp($, { pane: "preview", tool: "mcp__ccd_view__show_pane" });
  } catch (error) {
    if (triesLeft === 0) {
      throw error;
    }

    await $.clock.sleep(SHOW_RETRY_MS);
    await bringForward($, triesLeft - 1);
  }
};

const inFront = async ($: EngineInterface, shown: Promise<unknown>) => {
  await Promise.all([shown, Promise.allSettled([bringForward($)])]);
};

const selectTab = async ($: EngineInterface, tabId: string) => {
  await callApp($, { tabId, tool: "mcp__Claude_Browser__tabs_select" });
};

const loadThenSelect = async ($: EngineInterface, { tabId, url }: Tab) => {
  await callApp($, { tabId, url, tool: "mcp__Claude_Browser__navigate" });
  await selectTab($, tabId);
};

const selectOrLoad = async ($: EngineInterface, tab: Tab) => {
  try {
    await selectTab($, tab.tabId);
  } catch {
    await loadThenSelect($, tab);
  }
};

const isReadable = (origin: string | null | undefined) =>
  BLANK_OR_OPAQUE.has(origin) || URL.canParse(origin ?? "");

export const listTabs = async ($: EngineInterface) => {
  const text = await callApp($, { tool: "mcp__Claude_Browser__tabs_context" });

  return readBrowserTabs(text).map(({ isActive, origin, tabId }) => ({
    isActive: isActive === true,
    isHidden: !isReadable(origin),
    isRex: origin?.startsWith(`http://${REX_HOST}:`) ?? false,
    origin,
    tabId,
  }));
};

const findPage = async ($: EngineInterface, running?: PageServer) => {
  const { value: saved } = await $.state.get(pageRef);
  const tabs = await listTabs($);
  const rexTabs = tabs.filter(({ isRex }) => isRex);

  const tab =
    rexTabs.find(({ origin }) => origin === running?.origin) ??
    rexTabs.find(({ isActive }) => isActive) ??
    rexTabs.at(0);

  return tab === undefined
    ? null
    : {
        cwd: tab.origin === saved?.origin ? saved?.cwd : undefined,
        origin: tab.origin,
        tabId: tab.tabId,
      };
};

const addressOf = (page: PageServer, cwd: string) =>
  addressFor(page, { cwd, label: folderLabel(cwd) });

export const showPage = async ($: EngineInterface, page: PageServer) => {
  const cwd = await $.session.cwd();
  const url = addressOf(page, cwd);
  const open = await findPage($, page);

  if (open === null) {
    await inFront(
      $,
      callApp($, { url, tool: "mcp__Claude_Browser__preview_start" })
    );
  } else {
    const tab = { tabId: open.tabId, url };
    const isCurrent = open.origin === page.origin && open.cwd === cwd;

    await inFront($, isCurrent ? selectOrLoad($, tab) : loadThenSelect($, tab));
  }

  await $.state.set(pageRef, { cwd, origin: page.origin });
};

export const findShownTab = async ($: EngineInterface, page: PageServer) => {
  const open = await findPage($, page);

  if (open === null || open.origin !== page.origin) {
    return null;
  }

  const layout = await callApp($, { tool: "mcp__ccd_view__get_layout" });

  return isTabShown(layout, open.tabId) ? open.tabId : null;
};

export const closeShownPage = async ($: EngineInterface, page: PageServer) => {
  const tabId = await findShownTab($, page);

  if (tabId === null) {
    return false;
  }

  await callApp($, { tabId, tool: "mcp__Claude_Browser__tabs_close" });

  return true;
};

export const reconnectPage = async (
  $: EngineInterface,
  getPage: () => Promise<PageServer>
) => {
  if ((await findPage($)) === null) {
    return;
  }

  const page = await getPage();
  const open = await findPage($, page);

  if (open !== null && page.origin !== open.origin) {
    const { cwd = await $.session.cwd(), tabId } = open;
    const url = addressOf(page, cwd);
    await callApp($, { tabId, url, tool: "mcp__Claude_Browser__navigate" });
    await $.state.set(pageRef, { cwd, origin: page.origin });
  }
};
