import {
  type CellBars,
  type CellState,
  type Clue,
  type GridCellMeta,
  type ParsedPuzzle,
  normalizeCellValue,
} from "../protocol.js";
import { hashString, numberGrid } from "./helpers.js";

interface IpuzCellStyle {
  shapebg?: string;
  color?: string;
  barred?: string;
}

interface IpuzCellObject {
  cell?: number | string | null;
  value?: string | null;
  style?: IpuzCellStyle;
}

type IpuzCellEntry = number | string | null | IpuzCellObject;

interface IpuzClueObject {
  number?: number | string;
  label?: string;
  clue?: string;
  cells?: Array<[number, number]>;
}

interface IpuzDocument {
  version?: string;
  kind?: string[];
  title?: string;
  author?: string;
  editor?: string;
  date?: string;
  notes?: string;
  block?: string;
  empty?: string;
  dimensions?: { width: number; height: number };
  puzzle?: IpuzCellEntry[][];
  solution?: Array<Array<string | null | { value?: string; cell?: string }>>;
  saved?: Array<Array<string | null | { value?: string }>>;
  clues?: {
    Across?: Array<[number | string, string] | IpuzClueObject>;
    Down?: Array<[number | string, string] | IpuzClueObject>;
    across?: Array<[number | string, string] | IpuzClueObject>;
    down?: Array<[number | string, string] | IpuzClueObject>;
  };
}

function parseBars(barred?: string): CellBars | undefined {
  if (!barred) return undefined;
  const upper = barred.toUpperCase();
  const bars: CellBars = {};
  if (upper.includes("T")) bars.top = true;
  if (upper.includes("R")) bars.right = true;
  if (upper.includes("B")) bars.bottom = true;
  if (upper.includes("L")) bars.left = true;
  return Object.keys(bars).length > 0 ? bars : undefined;
}

export function isIpuzObject(data: unknown): data is IpuzDocument {
  if (!data || typeof data !== "object") return false;
  const obj = data as Record<string, unknown>;
  return (
    Array.isArray(obj.puzzle) &&
    typeof obj.dimensions === "object" &&
    obj.dimensions !== null &&
    (typeof obj.version === "string" || Array.isArray(obj.kind) || typeof obj.clues === "object")
  );
}

/**
 * Parse an `.ipuz` JSON crossword document.
 */
export function parseIpuz(data: unknown, fallbackTitle = "Imported .ipuz"): ParsedPuzzle {
  if (!isIpuzObject(data)) {
    throw new Error("Invalid .ipuz document");
  }

  const blockMarker = data.block ?? "#";
  const emptyMarker = data.empty ?? "0";
  const puzzleRows = data.puzzle!;
  const height = data.dimensions?.height ?? puzzleRows.length;
  const width = data.dimensions?.width ?? (puzzleRows[0]?.length ?? 0);

  if (width <= 0 || height <= 0 || puzzleRows.length < height) {
    throw new Error(`Invalid .ipuz dimensions: ${width}x${height}`);
  }

  const grid: GridCellMeta[] = [];
  const explicitNumbers = new Map<number, number>();
  const solutions: Array<string | null> = [];
  const initialCells: Array<Partial<CellState> | null> = [];
  let hasSolutions = false;

  for (let r = 0; r < height; r++) {
    const row = puzzleRows[r] ?? [];
    for (let c = 0; c < width; c++) {
      const idx = r * width + c;
      const entry = row[c];
      let rawCell: number | string | null | undefined;
      let style: IpuzCellStyle | undefined;

      if (entry !== null && typeof entry === "object") {
        rawCell = entry.cell ?? entry.value;
        style = entry.style;
      } else {
        rawCell = entry;
      }

      const isBlack = rawCell === null || rawCell === blockMarker || rawCell === ":";
      const cellMeta: GridCellMeta = { isBlack };

      if (!isBlack) {
        if (typeof rawCell === "number" && rawCell > 0) {
          explicitNumbers.set(idx, rawCell);
          cellMeta.number = rawCell;
        } else if (
          typeof rawCell === "string" &&
          rawCell !== emptyMarker &&
          /^\d+$/.test(rawCell)
        ) {
          const num = Number.parseInt(rawCell, 10);
          if (num > 0) {
            explicitNumbers.set(idx, num);
            cellMeta.number = num;
          }
        }

        if (style?.shapebg?.toLowerCase() === "circle") {
          cellMeta.circled = true;
        }
        if (style?.color && style.color.toLowerCase() !== "ffffff" && style.color.toLowerCase() !== "#ffffff") {
          cellMeta.shaded = true;
        }
        const bars = parseBars(style?.barred);
        if (bars) cellMeta.bars = bars;
      }

      grid.push(cellMeta);

      // Solution
      const solEntry = data.solution?.[r]?.[c];
      const solRaw =
        solEntry && typeof solEntry === "object"
          ? solEntry.value ?? solEntry.cell ?? null
          : solEntry ?? null;
      if (!isBlack && typeof solRaw === "string" && solRaw !== blockMarker && solRaw !== ":") {
        const normalized = normalizeCellValue(solRaw);
        solutions.push(normalized || null);
        if (normalized) hasSolutions = true;
      } else {
        solutions.push(null);
      }

      // Saved state
      const savedEntry = data.saved?.[r]?.[c];
      const savedRaw =
        savedEntry && typeof savedEntry === "object" ? savedEntry.value ?? null : savedEntry ?? null;
      if (!isBlack && typeof savedRaw === "string" && savedRaw !== blockMarker && savedRaw !== "0") {
        const val = normalizeCellValue(savedRaw);
        initialCells.push(val ? { value: val, pencil: false, status: "none" } : null);
      } else {
        initialCells.push(null);
      }
    }
  }

  // Compute geometric runs
  const numbered = numberGrid(width, height, grid);
  // Restore explicit numbers if they were provided in the ipuz file
  for (const [idx, num] of explicitNumbers.entries()) {
    grid[idx]!.number = num;
  }

  const acrossRunByNum = new Map<number, number[]>();
  for (const start of numbered.acrossStarts) {
    const firstIdx = start.cells[0]!;
    const num = explicitNumbers.get(firstIdx) ?? start.number;
    acrossRunByNum.set(num, start.cells);
  }
  const downRunByNum = new Map<number, number[]>();
  for (const start of numbered.downStarts) {
    const firstIdx = start.cells[0]!;
    const num = explicitNumbers.get(firstIdx) ?? start.number;
    downRunByNum.set(num, start.cells);
  }

  const parseClueList = (
    rawList: Array<[number | string, string] | IpuzClueObject> | undefined,
    direction: "across" | "down"
  ): Clue[] => {
    if (!rawList) return [];
    const runMap = direction === "across" ? acrossRunByNum : downRunByNum;
    const out: Clue[] = [];

    for (const item of rawList) {
      let num: number;
      let text: string;
      let cells: number[] | undefined;

      if (Array.isArray(item)) {
        num = Number.parseInt(String(item[0]), 10);
        text = String(item[1] ?? "");
      } else {
        num = Number.parseInt(String(item.number ?? item.label ?? "0"), 10);
        text = String(item.clue ?? "");
        if (Array.isArray(item.cells) && item.cells.length > 0) {
          // ipuz clue cells are 1-indexed [col, row]
          cells = item.cells.map(([col1, row1]) => (row1 - 1) * width + (col1 - 1));
        }
      }

      const resolvedCells = cells ?? runMap.get(num) ?? [];
      if (!Number.isNaN(num) && resolvedCells.length > 0) {
        out.push({ number: num, direction, text, cells: resolvedCells });
      }
    }
    return out;
  };

  const across = parseClueList(data.clues?.Across ?? data.clues?.across, "across");
  const down = parseClueList(data.clues?.Down ?? data.clues?.down, "down");

  const title = (data.title ?? "").trim() || fallbackTitle;
  const id = `ipuz-${hashString(`${title}|${width}x${height}|${across[0]?.text ?? ""}`)}`;

  return {
    meta: {
      id,
      title,
      ...(data.author ? { author: data.author } : {}),
      ...(data.editor ? { editor: data.editor } : {}),
      ...(data.date ? { date: data.date } : {}),
      ...(data.notes ? { note: data.notes } : {}),
      width,
      height,
      source: "ipuz",
      hasSolutions,
      grid,
      clues: { across, down },
    },
    ...(hasSolutions ? { solutions } : {}),
    ...(initialCells.some(Boolean) ? { initialCells } : {}),
  };
}
