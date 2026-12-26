import {
  type CellBars,
  type CellState,
  type Clue,
  type GridCellMeta,
  type ParsedPuzzle,
  type PuzzleMeta,
  normalizeCellValue,
} from "../protocol.js";

/**
 * Assign standard crossword numbers and build Across/Down clue lists from a grid geometry.
 * Respects both black squares and internal bars (walls between white cells).
 */
export function numberGrid(
  width: number,
  height: number,
  grid: GridCellMeta[]
): {
  acrossStarts: Array<{ number: number; cells: number[] }>;
  downStarts: Array<{ number: number; cells: number[] }>;
} {
  const isBlockedLeft = (r: number, c: number): boolean => {
    if (c === 0) return true;
    const curr = grid[r * width + c]!;
    const left = grid[r * width + (c - 1)]!;
    if (left.isBlack) return true;
    return Boolean(curr.bars?.left || left.bars?.right);
  };

  const isBlockedRight = (r: number, c: number): boolean => {
    if (c >= width - 1) return true;
    const curr = grid[r * width + c]!;
    const right = grid[r * width + (c + 1)]!;
    if (right.isBlack) return true;
    return Boolean(curr.bars?.right || right.bars?.left);
  };

  const isBlockedUp = (r: number, c: number): boolean => {
    if (r === 0) return true;
    const curr = grid[r * width + c]!;
    const up = grid[(r - 1) * width + c]!;
    if (up.isBlack) return true;
    return Boolean(curr.bars?.top || up.bars?.bottom);
  };

  const isBlockedDown = (r: number, c: number): boolean => {
    if (r >= height - 1) return true;
    const curr = grid[r * width + c]!;
    const down = grid[(r + 1) * width + c]!;
    if (down.isBlack) return true;
    return Boolean(curr.bars?.bottom || down.bars?.top);
  };

  const acrossStarts: Array<{ number: number; cells: number[] }> = [];
  const downStarts: Array<{ number: number; cells: number[] }> = [];
  let nextNum = 1;

  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const idx = r * width + c;
      const cell = grid[idx]!;
      if (cell.isBlack) {
        delete cell.number;
        continue;
      }

      const startsAcross = isBlockedLeft(r, c) && !isBlockedRight(r, c);
      const startsDown = isBlockedUp(r, c) && !isBlockedDown(r, c);

      if (startsAcross || startsDown) {
        const num = nextNum++;
        cell.number = num;

        if (startsAcross) {
          const cells: number[] = [idx];
          let cc = c;
          while (!isBlockedRight(r, cc)) {
            cc++;
            cells.push(r * width + cc);
          }
          acrossStarts.push({ number: num, cells });
        }

        if (startsDown) {
          const cells: number[] = [idx];
          let rr = r;
          while (!isBlockedDown(rr, c)) {
            rr++;
            cells.push(rr * width + c);
          }
          downStarts.push({ number: num, cells });
        }
      } else {
        delete cell.number;
      }
    }
  }

  return { acrossStarts, downStarts };
}

/**
 * Build a complete ParsedPuzzle from a string-row answer grid + clue maps.
 * Supports `.` or `#` for black squares, and `{REBUS}` syntax inside rows for rebus squares.
 */
export function buildPuzzleFromSpec(spec: {
  id: string;
  title: string;
  author?: string;
  editor?: string;
  date?: string;
  note?: string;
  source: PuzzleMeta["source"];
  rows: string[];
  circled?: number[];
  shaded?: number[];
  bars?: Record<number, CellBars>;
  acrossClues: Record<number, string>;
  downClues: Record<number, string>;
  relatedClues?: Record<string, Array<{ number: number; direction: "across" | "down" }>>;
  initialCells?: Array<Partial<CellState> | null>;
}): ParsedPuzzle {
  // Parse each row into cell tokens (single char or {MULTI})
  const parsedRows: string[][] = spec.rows.map((row) => {
    const tokens: string[] = [];
    for (let i = 0; i < row.length; i++) {
      const ch = row[i]!;
      if (ch === "{") {
        const end = row.indexOf("}", i + 1);
        if (end === -1) throw new Error(`Unclosed rebus brace in row: ${row}`);
        tokens.push(row.slice(i + 1, end));
        i = end;
      } else if (ch !== " ") {
        tokens.push(ch);
      }
    }
    return tokens;
  });

  const height = parsedRows.length;
  const width = parsedRows[0]?.length ?? 0;
  if (height === 0 || width === 0) {
    throw new Error("Puzzle spec has empty grid");
  }
  for (let r = 0; r < height; r++) {
    if (parsedRows[r]!.length !== width) {
      throw new Error(
        `Inconsistent row width at row ${r}: expected ${width}, got ${parsedRows[r]!.length}`
      );
    }
  }

  const circledSet = new Set(spec.circled ?? []);
  const shadedSet = new Set(spec.shaded ?? []);
  const grid: GridCellMeta[] = [];
  const solutions: Array<string | null> = [];

  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const idx = r * width + c;
      const tok = parsedRows[r]![c]!;
      const isBlack = tok === "#" || tok === ".";
      const cell: GridCellMeta = { isBlack };
      if (!isBlack) {
        if (circledSet.has(idx)) cell.circled = true;
        if (shadedSet.has(idx)) cell.shaded = true;
        if (spec.bars?.[idx]) cell.bars = spec.bars[idx];
        solutions.push(normalizeCellValue(tok));
      } else {
        solutions.push(null);
      }
      grid.push(cell);
    }
  }

  const { acrossStarts, downStarts } = numberGrid(width, height, grid);

  const across: Clue[] = acrossStarts.map(({ number, cells }) => {
    const text = spec.acrossClues[number];
    if (!text) {
      const answer = cells.map((i) => solutions[i] ?? "?").join("");
      throw new Error(`Missing Across clue #${number} (answer: ${answer}) in ${spec.id}`);
    }
    const related = spec.relatedClues?.[`across:${number}`];
    return {
      number,
      direction: "across",
      text,
      cells,
      ...(related ? { relatedClues: related } : {}),
    };
  });

  const down: Clue[] = downStarts.map(({ number, cells }) => {
    const text = spec.downClues[number];
    if (!text) {
      const answer = cells.map((i) => solutions[i] ?? "?").join("");
      throw new Error(`Missing Down clue #${number} (answer: ${answer}) in ${spec.id}`);
    }
    const related = spec.relatedClues?.[`down:${number}`];
    return {
      number,
      direction: "down",
      text,
      cells,
      ...(related ? { relatedClues: related } : {}),
    };
  });

  const meta: PuzzleMeta = {
    id: spec.id,
    title: spec.title,
    ...(spec.author ? { author: spec.author } : {}),
    ...(spec.editor ? { editor: spec.editor } : {}),
    ...(spec.date ? { date: spec.date } : {}),
    ...(spec.note ? { note: spec.note } : {}),
    width,
    height,
    source: spec.source,
    hasSolutions: true,
    grid,
    clues: { across, down },
  };

  return {
    meta,
    solutions,
    ...(spec.initialCells ? { initialCells: spec.initialCells } : {}),
  };
}

export function hashString(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
