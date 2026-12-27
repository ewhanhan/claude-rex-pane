import type { IBuffer, IMarker, Terminal } from "@xterm/xterm";

interface Place {
  readonly cells: number;
  readonly start: IMarker;
}

const lineAt = (buffer: IBuffer, row: number) =>
  row < buffer.length ? buffer.getLine(row) : undefined;

const isWrapped = (buffer: IBuffer, row: number) =>
  lineAt(buffer, row)?.isWrapped === true;

const lengthOf = (buffer: IBuffer, row: number, columns: number) => {
  const last = lineAt(buffer, row)?.getCell(columns - 1);
  const next = lineAt(buffer, row + 1)?.getCell(0);

  const isWideCharacterMoved =
    last?.getChars() === "" && last.getWidth() === 1 && next?.getWidth() === 2;

  return isWideCharacterMoved ? columns - 1 : columns;
};

const findPlace = (xterm: Terminal) => {
  const { active } = xterm.buffer;
  const row = active.baseY + active.cursorY;
  let above = 0;
  let cells = active.cursorX;

  while (above < row && isWrapped(active, row - above)) {
    above += 1;
    cells += lengthOf(active, row - above, xterm.cols);
  }

  const place: Place = { cells, start: xterm.registerMarker(-above) };

  return place;
};

const moveTo = (xterm: Terminal, { cells, start }: Place) => {
  const { active } = xterm.buffer;
  const { cols } = xterm;
  let row = start.line;
  let left = cells;

  start.dispose();

  if (row < 0) {
    return "";
  }

  while (left >= lengthOf(active, row, cols) && isWrapped(active, row + 1)) {
    left -= lengthOf(active, row, cols);
    row += 1;
  }

  const line = lineAt(active, row);
  const isSecondHalf = line?.getCell(cols - 1)?.getWidth() === 0;
  const lastColumn = left === cols && isSecondHalf ? cols - 2 : cols - 1;
  const column = Math.min(left, lastColumn);

  const lastCharacter =
    left === cols ? (line?.getCell(column)?.getChars() ?? "") : "";

  return `\u001B[${row - active.baseY + 1};${column + 1}H${lastCharacter}`;
};

/**
 * Creates `resize` for a terminal, and `inOrder` for everything that writes to
 * it. xterm.js wraps the cursor's line again but leaves the cursor in its old
 * column, so `resize` moves the cursor along with its text. If the text now
 * fills the row, it prints the last character again, because only that makes
 * the next one wrap.
 *
 * A resize waits for the output before it. Output after it waits until the
 * cursor has moved.
 */
export const createResize = (xterm: Terminal) => {
  const waiting: (() => void)[] = [];
  let isResizing = false;

  const inOrder = (step: () => void) => {
    if (isResizing) {
      waiting.push(step);
    } else {
      step();
    }
  };

  const finish = () => {
    isResizing = false;

    for (const step of waiting.splice(0)) {
      inOrder(step);
    }
  };

  return {
    inOrder,
    resize: (columns: number, rows: number) => {
      inOrder(() => {
        isResizing = true;
        xterm.write("", () => {
          const isNormal = xterm.buffer.active.type === "normal";
          const place = isNormal ? findPlace(xterm) : null;

          xterm.resize(columns, rows);
          xterm.write(place === null ? "" : moveTo(xterm, place), finish);
        });
      });
    },
  };
};
