import type { RexResult } from "./api.ts";

export const PIECE_BYTES = 960 * 1024;
const HISTORY_BYTES = 2 * 1024 * 1024;

const CURSOR_HOME = "\u001B[H";
const LINE_END = "\r\n";
const REPLACEMENTS_AT_START = /^\uFFFD*/u;

type Screen = RexResult<"com.superlogical.terminal.format">;

type Piece = RexResult<"com.superlogical.terminal.blob_read">;

type ReadPiece = (range: {
  readonly id: number;
  readonly offset: number;
}) => Promise<Piece>;

const encoder = new TextEncoder();

const byteLength = (text: string) => encoder.encode(text).length;

const replacementsAtStart = (text: string) =>
  REPLACEMENTS_AT_START.exec(text)?.[0].length ?? 0;

const stateBeforeText = (content: string) => {
  const home = content.indexOf(CURSOR_HOME);

  return home === -1 ? content : content.slice(0, home + CURSOR_HOME.length);
};

const fromNextLine = (text: string) => {
  const end = text.indexOf(LINE_END);

  return end === -1 ? text : text.slice(end + LINE_END.length);
};

/**
 * Reads the terminal's state and its newest output. Rex ends each piece at a
 * whole character, but the tail of a long history can start inside one. Rex
 * then returns one U+FFFD for each byte that is left of that character. Those
 * take more bytes than Rex read, so the next piece would start too late. The
 * tail is read again from the first whole character instead.
 */
export const readHistory = async (
  { content, id, total = 0 }: Screen,
  readPiece: ReadPiece
) => {
  if (id === undefined) {
    return content;
  }

  const readRest = async (
    { data, eof }: Piece,
    offset: number
  ): Promise<string> => {
    if (eof || data === "") {
      return data;
    }

    const next = offset + byteLength(data);

    return data + (await readRest(await readPiece({ id, offset: next }), next));
  };

  const readFrom = async (offset: number) =>
    await readRest(await readPiece({ id, offset }), offset);

  const readTail = async (offset: number): Promise<string> => {
    const piece = await readPiece({ id, offset });
    const broken = replacementsAtStart(piece.data);

    return broken === 0
      ? await readRest(piece, offset)
      : await readTail(offset + broken);
  };

  const loaded = byteLength(content);
  const start = total - HISTORY_BYTES;

  return start <= loaded
    ? content + (await readFrom(loaded))
    : stateBeforeText(content) + fromNextLine(await readTail(start));
};
