import type { EngineInterface } from "claude-code";

import { REX_HOST } from "../shared/host.ts";
import { isTabShown, readBrowserTabs } from "./panes.ts";
import type { PageServer } from "./server.ts";

const SHOW_RETRY_MS = 25;
const SHOW_TRIES = 10;

const pageRef = { key: "page", plugin: "rex-pane" } as const;

type AppCall = Parameters<EngineInterface["tool"]["call"]>[0];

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

const inFront = async ($: EngineInterface, steps: readonly AppCall[]) => {
  await Promise.all([
    ...steps.map(async (step) => await callApp($, step)),
    Promise.allSettled([bringForward($)]),
  ]);
};

export const listTabs = async ($: EngineInterface) => {
  const text = await callApp($, { tool: "mcp__Claude_Browser__tabs_context" });

  return readBrowserTabs(text).map(({ origin, tabId }) => ({
    isRex: origin?.startsWith(`http://${REX_HOST}:`) ?? false,
    origin,
    tabId,
  }));
};

const findPage = async ($: EngineInterface) => {
  const { value: previous } = await $.state.get(pageRef);

  if (previous === undefined) {
    return null;
  }

  const tabs = await listTabs($);
  const tab = tabs.find(({ origin }) => origin === previous.origin);

  return tab === undefined ? null : { ...previous, tabId: tab.tabId };
};

const addressOf = (page: PageServer, cwd: string) => {
  const place = new URLSearchParams({ cwd, label: folderLabel(cwd) });

  return `${page.url}&${place.toString()}`;
};

export const showPage = async ($: EngineInterface, page: PageServer) => {
  const cwd = await $.session.cwd();
  const url = addressOf(page, cwd);
  const open = await findPage($);

  if (open === null) {
    await inFront($, [{ url, tool: "mcp__Claude_Browser__preview_start" }]);
  } else {
    const { tabId } = open;
    const isCurrent = open.origin === page.origin && open.cwd === cwd;

    await inFront($, [
      { tabId, tool: "mcp__Claude_Browser__tabs_select" },
      ...(isCurrent
        ? []
        : [{ tabId, url, tool: "mcp__Claude_Browser__navigate" } as const]),
    ]);
  }

  await $.state.set(pageRef, { cwd, origin: page.origin });
};

export const closeShownPage = async ($: EngineInterface, page: PageServer) => {
  const open = await findPage($);

  if (open === null || open.origin !== page.origin) {
    return false;
  }

  const layout = await callApp($, { tool: "mcp__ccd_view__get_layout" });

  if (!isTabShown(layout, open.tabId)) {
    return false;
  }

  await callApp($, {
    tabId: open.tabId,
    tool: "mcp__Claude_Browser__tabs_close",
  });

  return true;
};

export const reconnectPage = async (
  $: EngineInterface,
  getPage: () => Promise<PageServer>
) => {
  const open = await findPage($);

  if (open === null) {
    return;
  }

  const page = await getPage();

  if (page.origin !== open.origin) {
    const { cwd, tabId } = open;
    const url = addressOf(page, cwd);
    await callApp($, { tabId, url, tool: "mcp__Claude_Browser__navigate" });
    await $.state.set(pageRef, { cwd, origin: page.origin });
  }
};
