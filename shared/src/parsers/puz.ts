import {
  type CellState,
  type Clue,
  type GridCellMeta,
  type ParsedPuzzle,
  normalizeCellValue,
} from "../protocol.js";
import { hashString, numberGrid } from "./helpers.js";

const win1252 = new TextDecoder("windows-1252");

function readNullTerminated(
  bytes: Uint8Array,
  offset: number
): { text: string; nextOffset: number } {
  let end = offset;
  while (end < bytes.length && bytes[end] !== 0) {
    end++;
  }
  const text = win1252.decode(bytes.subarray(offset, end));
  return { text, nextOffset: Math.min(end + 1, bytes.length) };
}

export function isPuzBuffer(bytes: Uint8Array): boolean {
  if (bytes.length < 0x34) return false;
  const magic = win1252.decode(bytes.subarray(2, 14));
  return magic === "ACROSS&DOWN\0";
}

/**
 * Parse an Across Lite binary `.puz` file (supports GEXT circles/pencil/status + GRBS/RTBL rebus + notes).
 */
export function parsePuz(bytes: Uint8Array, fallbackTitle = "Imported .puz"): ParsedPuzzle {
  if (!isPuzBuffer(bytes)) {
    throw new Error("Invalid .puz file: missing ACROSS&DOWN header");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = bytes[0x2c]!;
  const height = bytes[0x2d]!;
  const numClues = view.getUint16(0x2e, true);
  const scrambledTag = view.getUint16(0x32, true);
  const isScrambled = scrambledTag !== 0;

  if (width === 0 || height === 0 || width > 50 || height > 50) {
    throw new Error(`Invalid .puz dimensions: ${width}x${height}`);
  }

  const totalCells = width * height;
  const solutionStart = 0x34;
  const stateStart = solutionStart + totalCells;
  const stringsStart = stateStart + totalCells;

  if (bytes.length < stringsStart) {
    throw new Error("Truncated .puz file");
  }

  const solutionBytes = bytes.subarray(solutionStart, stateStart);
  const stateBytes = bytes.subarray(stateStart, stringsStart);

  let cursor = stringsStart;
  const titleRes = readNullTerminated(bytes, cursor);
  cursor = titleRes.nextOffset;
  const authorRes = readNullTerminated(bytes, cursor);
  cursor = authorRes.nextOffset;
  const copyrightRes = readNullTerminated(bytes, cursor);
  cursor = copyrightRes.nextOffset;

  const rawClues: string[] = [];
  for (let i = 0; i < numClues; i++) {
    const clueRes = readNullTerminated(bytes, cursor);
    rawClues.push(clueRes.text);
    cursor = clueRes.nextOffset;
  }

  const notesRes = readNullTerminated(bytes, cursor);
  cursor = notesRes.nextOffset;

  // Parse optional extra sections (GEXT, GRBS, RTBL, RUSR)
  let gext: Uint8Array | null = null;
  let grbs: Uint8Array | null = null;
  const rtbl = new Map<number, string>();
  let rusr: string[] | null = null;

  while (cursor + 8 <= bytes.length) {
    const sectionName = win1252.decode(bytes.subarray(cursor, cursor + 4));
    const sectionLen = view.getUint16(cursor + 4, true);
    const dataStart = cursor + 8;
    const dataEnd = dataStart + sectionLen;
    if (dataEnd > bytes.length) break;
    const sectionData = bytes.subarray(dataStart, dataEnd);

    if (sectionName === "GEXT" && sectionLen === totalCells) {
      gext = sectionData;
    } else if (sectionName === "GRBS" && sectionLen === totalCells) {
      grbs = sectionData;
    } else if (sectionName === "RTBL") {
      const tableStr = win1252.decode(sectionData);
      for (const entry of tableStr.split(";")) {
        const colon = entry.indexOf(":");
        if (colon !== -1) {
          const key = Number.parseInt(entry.slice(0, colon).trim(), 10);
          const val = entry.slice(colon + 1);
          if (!Number.isNaN(key)) {
            rtbl.set(key, val);
          }
        }
      }
    } else if (sectionName === "RUSR") {
      rusr = win1252.decode(sectionData).split("\0");
    }

    // Extra sections end with a trailing null terminator byte
    cursor = dataEnd + 1;
  }

  const grid: GridCellMeta[] = [];
  const solutions: Array<string | null> = [];
  const initialCells: Array<Partial<CellState> | null> = [];
  let hasAnySolutions = false;

  for (let i = 0; i < totalCells; i++) {
    const solChar = String.fromCharCode(solutionBytes[i]!);
    const stateChar = String.fromCharCode(stateBytes[i]!);
    const isBlack = solChar === "." || solChar === ":";
    const flags = gext ? gext[i]! : 0;

    const meta: GridCellMeta = { isBlack };
    if (!isBlack && (flags & 0x80) !== 0) {
      meta.circled = true;
    }
    grid.push(meta);

    if (isBlack) {
      solutions.push(null);
      initialCells.push(null);
      continue;
    }

    if (!isScrambled && solChar !== "-" && solChar !== " ") {
      const rebusCode = grbs ? grbs[i]! : 0;
      const rebusText = rebusCode > 0 ? rtbl.get(rebusCode - 1) : undefined;
      const ans = normalizeCellValue(rebusText ?? solChar);
      solutions.push(ans || null);
      if (ans) hasAnySolutions = true;
    } else {
      solutions.push(null);
    }

    const userRebus = rusr?.[i];
    const filled = userRebus
      ? normalizeCellValue(userRebus)
      : stateChar !== "-" && stateChar !== "." && stateChar !== " "
        ? normalizeCellValue(stateChar)
        : "";

    const pencil = (flags & 0x08) !== 0;
    let status: CellState["status"] = "none";
    if ((flags & 0x40) !== 0) status = "revealed";
    else if ((flags & 0x20) !== 0) status = "checked-wrong";

    if (filled || pencil || status !== "none") {
      initialCells.push({ value: filled, pencil, status });
    } else {
      initialCells.push(null);
    }
  }

  const { acrossStarts, downStarts } = numberGrid(width, height, grid);

  // Across Lite stores clues in numerical order: for each numbered cell, Across (if present) then Down (if present).
  const acrossByNum = new Map(acrossStarts.map((s) => [s.number, s]));
  const downByNum = new Map(downStarts.map((s) => [s.number, s]));
  const allNumbers = Array.from(
    new Set([...acrossStarts.map((s) => s.number), ...downStarts.map((s) => s.number)])
  ).sort((a, b) => a - b);

  const across: Clue[] = [];
  const down: Clue[] = [];
  let clueIdx = 0;

  for (const num of allNumbers) {
    const acrossStart = acrossByNum.get(num);
    if (acrossStart) {
      across.push({
        number: num,
        direction: "across",
        text: rawClues[clueIdx++] ?? `Clue ${num} Across`,
        cells: acrossStart.cells,
      });
    }
    const downStart = downByNum.get(num);
    if (downStart) {
      down.push({
        number: num,
        direction: "down",
        text: rawClues[clueIdx++] ?? `Clue ${num} Down`,
        cells: downStart.cells,
      });
    }
  }

  const title = titleRes.text.trim() || fallbackTitle;
  const author = authorRes.text.trim() || undefined;
  const note = notesRes.text.trim() || undefined;
  const id = `puz-${hashString(`${title}|${width}x${height}|${rawClues.slice(0, 5).join("|")}`)}`;

  return {
    meta: {
      id,
      title,
      ...(author ? { author } : {}),
      ...(note ? { note } : {}),
      width,
      height,
      source: "puz",
      hasSolutions: hasAnySolutions,
      grid,
      clues: { across, down },
    },
    ...(hasAnySolutions ? { solutions } : {}),
    ...(initialCells.some(Boolean) ? { initialCells } : {}),
  };
}
