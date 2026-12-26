import type { RexResult } from "./api.ts";

export const PIECE_BYTES = 960 * 1024;
const HISTORY_BYTES = 2 * 1024 * 1024;

const CURSOR_HOME = "\u001B[H";
const LINE_END = "\r\n";

type Screen = RexResult<"com.superlogical.terminal.format">;

type ReadPiece = (range: {
  readonly id: number;
  readonly offset: number;
}) => Promise<RexResult<"com.superlogical.terminal.blob_read">>;

const encoder = new TextEncoder();

const byteLength = (text: string) => encoder.encode(text).length;

const stateBeforeText = (content: string) =>
  content.slice(0, content.indexOf(CURSOR_HOME) + CURSOR_HOME.length);

const fromNextLine = (text: string) =>
  text.slice(text.indexOf(LINE_END) + LINE_END.length);

export const readHistory = async (
  { content, id, total = 0 }: Screen,
  readPiece: ReadPiece
) => {
  if (id === undefined) {
    return content;
  }

  const readFrom = async (offset: number): Promise<string> => {
    const { data, eof } = await readPiece({ id, offset });

    if (eof || data === "") {
      return data;
    }

    return data + (await readFrom(offset + byteLength(data)));
  };

  const loaded = byteLength(content);
  const start = total - HISTORY_BYTES;

  return start <= loaded
    ? content + (await readFrom(loaded))
    : stateBeforeText(content) + fromNextLine(await readFrom(start));
};
