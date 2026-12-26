import type { Terminal } from "@xterm/xterm";

const CSI_QUESTIONS = [
  { final: "c" },
  { final: "c", prefix: ">" },
  { final: "n" },
  { final: "n", prefix: "?" },
  { final: "p", intermediates: "$" },
  { final: "p", intermediates: "$", prefix: "?" },
] as const;

const COLOR_COMMANDS = [4, 10, 11, 12] as const;

export const silenceReplies = ({ parser }: Pick<Terminal, "parser">) => {
  for (const question of CSI_QUESTIONS) {
    parser.registerCsiHandler(question, () => true);
  }

  for (const command of COLOR_COMMANDS) {
    parser.registerOscHandler(command, (data) => data.split(";").includes("?"));
  }

  parser.registerDcsHandler({ final: "q", intermediates: "$" }, () => true);
};
