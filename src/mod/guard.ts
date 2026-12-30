import type { EngineInterface } from "claude-code";
import { z } from "zod/mini";

import { listTabs } from "./browser.ts";

const BROWSER = "mcp__Claude_Browser__";
const BATCH = "browser_batch";
const ARTIFACT = "html-preview-";

const NEEDS_NO_TAB = new Set([
  "preview_list",
  "preview_logs",
  "preview_start",
  "preview_stop",
  "request_access",
  "tabs_context",
  "tabs_create",
  "tabs_select",
]);

export const BROWSER_TOOLS = /^mcp__Claude_Browser__/u;

export const REFUSAL =
  "The user's own Rex terminal is or may be open in the Browser pane, and Claude's Browser tools must not touch it. Pass the tabId of another tab, or open one with preview_start or tabs_create.";

const inputSchema = z.object({
  serverId: z.optional(z.string()),
  tabId: z.optional(z.string()),
});

const batchSchema = z.object({
  actions: z.array(z.object({ input: inputSchema, name: z.string() })),
});

interface ToolCall {
  readonly tool: string;
}

const actionsOf = (call: ToolCall) => {
  const name = call.tool.replace(BROWSER, "");

  const actions =
    name === BATCH
      ? batchSchema.parse(call).actions
      : [{ input: inputSchema.parse(call), name }];

  return actions.filter(
    (action) => !NEEDS_NO_TAB.has(action.name.replace(BROWSER, ""))
  );
};

/**
 * Without a tabId, or with an empty one, a Browser tool acts on the tab in
 * front, which the person can change at any moment, so while Rex is open every
 * call has to name its tab. A serverId doesn't name one, unless it is an
 * artifact's, which is outside the Browser pane. A tab whose address the app
 * hides could be Rex.
 */
export const reachesRex = async ($: EngineInterface, call: ToolCall) => {
  const actions = actionsOf(call);

  if (actions.length === 0) {
    return false;
  }

  const tabs = await listTabs($);

  const rexTabs = tabs
    .filter(({ isHidden, isRex }) => isHidden || isRex)
    .map(({ tabId }) => tabId);

  return (
    rexTabs.length > 0 &&
    actions.some(({ input: { serverId = "", tabId = "" } }) =>
      tabId === "" ? !serverId.startsWith(ARTIFACT) : rexTabs.includes(tabId)
    )
  );
};
