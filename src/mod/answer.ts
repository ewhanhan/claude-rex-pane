import type { EngineInterface, RenderElement, RenderInput } from "claude-code";

export const OPENED = "Terminal opened";
export const CLOSED = "Terminal closed, session still running";
export const NOT_IN_APP = "/rex-pane works only in the Claude desktop app.";
export const NOT_OPENED = "Rex could not be opened.";

export const NOT_RUNNING =
  "Rex isn't running. Open the Rex app, then try again. To install Rex, see https://www.superlogical.com/rex/docs/installation";

export const OUT_OF_SIGHT =
  "Rex is loaded, but it isn't on screen. Open this chat in the Claude app on the computer it runs on, then type /rex-pane again.";

const WORKING = "Opening Rex…";

const WAYS_OUT = [
  { label: "Open Rex", problem: NOT_RUNNING },
  { label: "Try again", problem: NOT_OPENED },
] as const;

export type WayOut = (typeof WAYS_OUT)[number]["label"];

type AnswerRow = RenderInput<"CommandOutput">;

/**
 * Draws the command's answer as the app does, with a button under a problem
 * that the button can solve. The outcome of a press takes the answer's place.
 */
export const drawAnswer = async (
  $: EngineInterface,
  row: AnswerRow,
  draw: (row: AnswerRow) => Promise<RenderElement>,
  solve: (wayOut: WayOut) => Promise<string>
) => {
  const answerRef = {
    id: row.requestId,
    key: "answer",
    plugin: "rex-pane",
  } as const;

  const { value: text = row.props.text } = await $.state.get(answerRef);
  const answer = await draw({ ...row, props: { ...row.props, text } });
  const wayOut = WAYS_OUT.find(({ problem }) => text.includes(problem));

  if (wayOut === undefined) {
    return answer;
  }

  const { label } = wayOut;
  const { Box, Button } = $.ui.resolve(row);

  const onPress = async () => {
    await $.state.set(answerRef, WORKING);
    await $.state.set(answerRef, await solve(label));
  };

  return Box({
    alignItems: "flex-start",
    children: [answer, Button({ label, onPress, key: label })],
    flexDirection: "column",
    gap: 1,
  });
};
