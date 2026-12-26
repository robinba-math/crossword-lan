import {
  type CellBars,
  type Clue,
  type ClueRef,
  type Direction,
  type GridCellMeta,
  type ParsedPuzzle,
  normalizeCellValue,
} from "../protocol.js";
import { hashString } from "./helpers.js";

interface NytTextSegment {
  plain?: string;
  formatted?: string;
}

interface NytClue {
  cells: number[];
  direction: string;
  label: string;
  text: NytTextSegment[];
  relatives?: number[];
}

interface NytCell {
  answer?: string;
  clues?: number[];
  label?: string;
  type?: number; // 1=normal, 2=circled, 3=shaded, undefined/0=black
  moreAnswers?: { valid?: string[] };
  bars?: CellBars;
}

interface NytBoardBody {
  board?: string;
  dimensions: { width: number; height: number };
  cells: NytCell[];
  clues: NytClue[];
  notes?: Array<{ text?: string }>;
}

interface NytV6Payload {
  id?: number | string;
  title?: string;
  constructors?: string[];
  editor?: string;
  publicationDate?: string;
  notes?: Array<{ text?: string }>;
  body?: NytBoardBody[];
  gameData?: {
    body?: NytBoardBody[];
    constructors?: string[];
    editor?: string;
    publicationDate?: string;
    title?: string;
    notes?: Array<{ text?: string }>;
  };
}

export function isNytJsonObject(data: unknown): data is NytV6Payload {
  if (!data || typeof data !== "object") return false;
  const obj = data as NytV6Payload;
  const body = obj.body ?? obj.gameData?.body;
  return (
    Array.isArray(body) &&
    body.length > 0 &&
    typeof body[0]?.dimensions?.width === "number" &&
    Array.isArray(body[0]?.cells) &&
    Array.isArray(body[0]?.clues)
  );
}

/**
 * Parse an NYT Crossword v6 JSON payload (e.g. from `/svc/crosswords/v6/puzzle/*.json`).
 * Preserves circles, shading, bars, rebus answers, formatted clues, related clues, and notes.
 */
export function parseNytJson(
  data: unknown,
  fallbackTitle = "NYT Crossword",
  source: "nyt-json" | "nyt-bridge" = "nyt-json"
): ParsedPuzzle {
  if (!isNytJsonObject(data)) {
    throw new Error("Invalid NYT v6 puzzle JSON");
  }

  const root = data.body ? data : data.gameData!;
  const board = root.body![0]!;
  const { width, height } = board.dimensions;
  const total = width * height;

  if (board.cells.length < total) {
    throw new Error(`NYT JSON cell count mismatch: expected ${total}, got ${board.cells.length}`);
  }

  const grid: GridCellMeta[] = [];
  const solutions: Array<string | null> = [];
  let hasSolutions = false;

  for (let i = 0; i < total; i++) {
    const raw = board.cells[i] ?? {};
    const isBlack = !raw.answer && !raw.clues && !raw.type;

    if (isBlack) {
      grid.push({ isBlack: true });
      solutions.push(null);
      continue;
    }

    const cell: GridCellMeta = { isBlack: false };
    if (raw.label) {
      const parsedNum = Number.parseInt(raw.label, 10);
      if (!Number.isNaN(parsedNum)) cell.number = parsedNum;
    }
    if (raw.type === 2) cell.circled = true;
    if (raw.type === 3) cell.shaded = true;
    if (raw.bars) cell.bars = raw.bars;
    grid.push(cell);

    const ans = raw.answer ? normalizeCellValue(raw.answer) : "";
    solutions.push(ans || null);
    if (ans) hasSolutions = true;
  }

  // Build clue lookup by NYT's 0-based clue index so `relatives` resolve accurately
  const clueRefByIdx = new Map<number, ClueRef>();
  board.clues.forEach((rawClue, idx) => {
    const dir: Direction =
      rawClue.direction.toLowerCase() === "down" ? "down" : "across";
    const num = Number.parseInt(rawClue.label, 10);
    if (!Number.isNaN(num)) {
      clueRefByIdx.set(idx, { number: num, direction: dir });
    }
  });

  const across: Clue[] = [];
  const down: Clue[] = [];

  board.clues.forEach((rawClue) => {
    const dir: Direction =
      rawClue.direction.toLowerCase() === "down" ? "down" : "across";
    const num = Number.parseInt(rawClue.label, 10);
    if (Number.isNaN(num)) return;

    const text = (rawClue.text ?? [])
      .map((seg) => seg.formatted ?? seg.plain ?? "")
      .join(" ")
      .trim();

    const relatedClues = (rawClue.relatives ?? [])
      .map((relIdx) => clueRefByIdx.get(relIdx))
      .filter((ref): ref is ClueRef => Boolean(ref));

    const clue: Clue = {
      number: num,
      direction: dir,
      text,
      cells: rawClue.cells,
      ...(relatedClues.length > 0 ? { relatedClues } : {}),
    };

    if (dir === "across") across.push(clue);
    else down.push(clue);
  });

  across.sort((a, b) => a.number - b.number);
  down.sort((a, b) => a.number - b.number);

  const date = root.publicationDate;
  const sizeLabel = `${width}×${height}`;
  const title =
    (root.title ?? "").trim() ||
    (date ? `NYT ${sizeLabel} (${date})` : fallbackTitle);
  const author = root.constructors?.filter(Boolean).join(" & ") || undefined;
  const editor = root.editor?.trim() || undefined;
  const noteTexts = [...(root.notes ?? []), ...(board.notes ?? [])]
    .map((n) => n.text?.trim())
    .filter((t): t is string => Boolean(t));
  const note = noteTexts.length > 0 ? noteTexts.join("\n\n") : undefined;

  const rawId = data.id ?? (root as NytV6Payload).id;
  const id =
    rawId !== undefined && rawId !== null
      ? `nyt-${rawId}`
      : date
        ? `nyt-${date}-${hashString(`${title}|${width}x${height}|${across[0]?.text ?? ""}`)}`
        : `nyt-${hashString(`${title}|${width}x${height}|${across[0]?.text ?? ""}`)}`;

  return {
    meta: {
      id,
      title,
      ...(author ? { author } : {}),
      ...(editor ? { editor } : {}),
      ...(date ? { date } : {}),
      ...(note ? { note } : {}),
      width,
      height,
      source,
      hasSolutions,
      grid,
      clues: { across, down },
    },
    ...(hasSolutions ? { solutions } : {}),
  };
}
