import type { Terminal } from "@xterm/xterm";

const PROMPT_MARKS = 133;
const PROMPT_START = "A";
const COMMAND_START = "C";
const COMMAND_END = "D";
const FULL_RESET = "c";

/**
 * Reports when the shell draws its prompt again because of a resize. xterm.js
 * wraps the old prompt while Rex clears it, so the two copies can now differ.
 * A full reset starts a fresh copy from Rex, which makes them the same again.
 */
export const onPromptRedraw = (
  { onResize, parser }: Pick<Terminal, "onResize" | "parser">,
  listener: () => void
) => {
  let isResized = false;

  onResize(() => {
    isResized = true;
  });

  parser.registerEscHandler({ final: FULL_RESET }, () => {
    isResized = false;

    return false;
  });

  parser.registerOscHandler(PROMPT_MARKS, (data) => {
    const [mark] = data.split(";");

    if (mark === PROMPT_START && isResized) {
      listener();
    }

    if (
      mark === PROMPT_START ||
      mark === COMMAND_START ||
      mark === COMMAND_END
    ) {
      isResized = false;
    }

    return false;
  });
};
