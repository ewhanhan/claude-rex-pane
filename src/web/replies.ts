import type { Terminal } from "@xterm/xterm";

const CSI_QUESTIONS = [
  { final: "c" },
  { final: "c", prefix: ">" },
  { final: "n" },
  { final: "n", prefix: "?" },
  { final: "p", intermediates: "$" },
  { final: "p", intermediates: "$", prefix: "?" },
] as const;

const COMMAND_START = "\u001B]";
const COMMAND_END = "\u001B\\";
const COLOR = /^(?:4;\d+|1[012]);rgb:[\da-f]+\/[\da-f]+\/[\da-f]+$/u;

/**
 * Tells if xterm.js answers a question about a color. Rex answers it too, so
 * this answer must not be sent. The question itself can't be hidden from
 * xterm.js, because one command can ask for a color and set another.
 */
export const isColorAnswer = (data: string) =>
  data.startsWith(COMMAND_START) &&
  data.endsWith(COMMAND_END) &&
  COLOR.test(data.slice(COMMAND_START.length, -COMMAND_END.length));

export const silenceReplies = ({ parser }: Pick<Terminal, "parser">) => {
  for (const question of CSI_QUESTIONS) {
    parser.registerCsiHandler(question, () => true);
  }

  parser.registerDcsHandler({ final: "q", intermediates: "$" }, () => true);
};
