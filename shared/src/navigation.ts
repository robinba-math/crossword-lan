import type { CellState, Clue, Direction, PuzzleMeta } from "./protocol.js";

export interface ClueIndex {
  acrossByCell: Map<number, Clue>;
  downByCell: Map<number, Clue>;
  byKey: Map<string, Clue>;
}

export function clueKey(direction: Direction, number: number): string {
  return `${direction}:${number}`;
}

export function buildClueIndex(puzzle: PuzzleMeta): ClueIndex {
  const acrossByCell = new Map<number, Clue>();
  const downByCell = new Map<number, Clue>();
  const byKey = new Map<string, Clue>();

  for (const clue of puzzle.clues.across) {
    byKey.set(clueKey("across", clue.number), clue);
    for (const cellIdx of clue.cells) {
      if (!acrossByCell.has(cellIdx)) {
        acrossByCell.set(cellIdx, clue);
      }
    }
  }
  for (const clue of puzzle.clues.down) {
    byKey.set(clueKey("down", clue.number), clue);
    for (const cellIdx of clue.cells) {
      if (!downByCell.has(cellIdx)) {
        downByCell.set(cellIdx, clue);
      }
    }
  }

  return { acrossByCell, downByCell, byKey };
}

export function getClueForCell(
  index: ClueIndex,
  cellIndex: number | null,
  direction: Direction
): Clue | null {
  if (cellIndex === null) return null;
  const primary = direction === "across" ? index.acrossByCell : index.downByCell;
  const fallback = direction === "across" ? index.downByCell : index.acrossByCell;
  return primary.get(cellIndex) ?? fallback.get(cellIndex) ?? null;
}

export function getEffectiveDirection(
  index: ClueIndex,
  cellIndex: number | null,
  preferred: Direction
): Direction {
  if (cellIndex === null) return preferred;
  const hasPreferred =
    preferred === "across"
      ? index.acrossByCell.has(cellIndex)
      : index.downByCell.has(cellIndex);
  if (hasPreferred) return preferred;
  const other: Direction = preferred === "across" ? "down" : "across";
  const hasOther =
    other === "across"
      ? index.acrossByCell.has(cellIndex)
      : index.downByCell.has(cellIndex);
  return hasOther ? other : preferred;
}

export function findFirstWhiteCell(puzzle: PuzzleMeta): number | null {
  const firstClue = puzzle.clues.across[0] ?? puzzle.clues.down[0];
  if (firstClue && firstClue.cells.length > 0) {
    return firstClue.cells[0]!;
  }
  for (let i = 0; i < puzzle.grid.length; i++) {
    if (!puzzle.grid[i]?.isBlack) return i;
  }
  return null;
}

export function isCellLocked(cell: CellState | undefined): boolean {
  return cell?.status === "checked-ok" || cell?.status === "revealed";
}

export function isClueFilled(clue: Clue, cells: CellState[]): boolean {
  if (clue.cells.length === 0) return false;
  return clue.cells.every((idx) => (cells[idx]?.value ?? "").length > 0);
}

function findNextUnfilledClue(
  puzzle: PuzzleMeta,
  index: ClueIndex,
  cells: CellState[],
  currentCell: number,
  direction: Direction
): { cellIndex: number; direction: Direction; clue: Clue } | null {
  const allClues: Array<{ clue: Clue; direction: Direction }> = [
    ...puzzle.clues.across.map((clue) => ({ clue, direction: "across" as const })),
    ...puzzle.clues.down.map((clue) => ({ clue, direction: "down" as const })),
  ];
  if (allClues.length <= 1) return null;

  const currentClue = getClueForCell(index, currentCell, direction);
  let startIdx = 0;
  if (currentClue) {
    const found = allClues.findIndex(
      (entry) =>
        entry.direction === currentClue.direction &&
        entry.clue.number === currentClue.number
    );
    if (found !== -1) startIdx = found;
  }

  for (let step = 1; step < allClues.length; step++) {
    const idx = (startIdx + step) % allClues.length;
    const candidate = allClues[idx]!;
    const targetCell =
      candidate.clue.cells.find(
        (c) => !cells[c]?.value && !isCellLocked(cells[c])
      ) ?? candidate.clue.cells.find((c) => !cells[c]?.value);
    if (targetCell !== undefined) {
      return {
        cellIndex: targetCell,
        direction: candidate.direction,
        clue: candidate.clue,
      };
    }
  }
  return null;
}

/**
 * Standard crossword advance after typing a letter into `currentCell`:
 * - When overwriting an already-filled square (`wasCurrentEmpty === false`), advance sequentially
 *   so correcting a wrong word never jumps over remaining wrong letters; at the end of a filled
 *   clue, jump to the next unfilled clue if one exists.
 * - When filling an empty square (`wasCurrentEmpty === true`), skip ahead to the next empty
 *   unlocked cell in the same clue (wrapping to earlier empty cells in the same clue first), and
 *   once the clue is completely filled, jump to the first empty square of the next unfilled clue.
 */
export function getNextCellAfterType(
  puzzle: PuzzleMeta,
  index: ClueIndex,
  cells: CellState[],
  currentCell: number,
  direction: Direction,
  wasCurrentEmpty = true
): { cellIndex: number; direction: Direction; jumpedClue?: boolean; clue?: Clue } {
  const effDir = getEffectiveDirection(index, currentCell, direction);
  const clue = getClueForCell(index, currentCell, effDir);
  if (!clue) return { cellIndex: currentCell, direction: effDir };

  const pos = clue.cells.indexOf(currentCell);
  if (pos === -1) return { cellIndex: currentCell, direction: effDir };

  if (!wasCurrentEmpty) {
    if (pos + 1 < clue.cells.length) {
      return { cellIndex: clue.cells[pos + 1]!, direction: effDir };
    }
    for (let i = 0; i < pos; i++) {
      const candidate = clue.cells[i]!;
      if (!cells[candidate]?.value && !isCellLocked(cells[candidate])) {
        return { cellIndex: candidate, direction: effDir };
      }
    }
    if (isClueFilled(clue, cells)) {
      const nextClue = findNextUnfilledClue(puzzle, index, cells, currentCell, effDir);
      if (nextClue) {
        return {
          cellIndex: nextClue.cellIndex,
          direction: nextClue.direction,
          jumpedClue: true,
          clue: nextClue.clue,
        };
      }
    }
    return { cellIndex: currentCell, direction: effDir };
  }

  // 1. Find next empty, unlocked cell after current position in this clue
  for (let i = pos + 1; i < clue.cells.length; i++) {
    const candidate = clue.cells[i]!;
    if (!cells[candidate]?.value && !isCellLocked(cells[candidate])) {
      return { cellIndex: candidate, direction: effDir };
    }
  }

  // 2. If there's an unfilled cell earlier in this same clue, jump to it first
  for (let i = 0; i < pos; i++) {
    const candidate = clue.cells[i]!;
    if (!cells[candidate]?.value && !isCellLocked(cells[candidate])) {
      return { cellIndex: candidate, direction: effDir };
    }
  }

  // 3. Clue is now completely filled — jump to the next unfilled clue in the puzzle
  const nextClue = findNextUnfilledClue(puzzle, index, cells, currentCell, effDir);
  if (nextClue) {
    return {
      cellIndex: nextClue.cellIndex,
      direction: nextClue.direction,
      jumpedClue: true,
      clue: nextClue.clue,
    };
  }

  // 4. Entire puzzle is full — stay on the current square
  return { cellIndex: currentCell, direction: effDir };
}

/**
 * Standard NYT Backspace semantics:
 * - If current cell is non-empty and not locked: clear current cell and stay.
 * - If current cell is empty (or locked): move to previous cell in the clue; if that cell is
 *   unlocked and non-empty, clear it as well.
 */
export function computeBackspaceAction(
  index: ClueIndex,
  cells: CellState[],
  currentCell: number,
  direction: Direction
): { nextCell: number; clearCell: number | null; direction: Direction } {
  const effDir = getEffectiveDirection(index, currentCell, direction);
  const current = cells[currentCell];
  if (current && current.value.length > 0 && !isCellLocked(current)) {
    return { nextCell: currentCell, clearCell: currentCell, direction: effDir };
  }

  const clue = getClueForCell(index, currentCell, effDir);
  if (!clue) {
    return { nextCell: currentCell, clearCell: null, direction: effDir };
  }

  const pos = clue.cells.indexOf(currentCell);
  if (pos <= 0) {
    return { nextCell: currentCell, clearCell: null, direction: effDir };
  }

  const prevCell = clue.cells[pos - 1]!;
  const prevState = cells[prevCell];
  const canClearPrev = !!prevState && prevState.value.length > 0 && !isCellLocked(prevState);
  return {
    nextCell: prevCell,
    clearCell: canClearPrev ? prevCell : null,
    direction: effDir,
  };
}

/** Move to next/previous clue, optionally landing on the first empty square in that clue. */
export function getAdjacentClue(
  puzzle: PuzzleMeta,
  index: ClueIndex,
  cells: CellState[],
  currentCell: number | null,
  direction: Direction,
  delta: 1 | -1,
  skipFilledClues = false
): { cellIndex: number; direction: Direction; clue: Clue } | null {
  const allClues: Array<{ clue: Clue; direction: Direction }> = [
    ...puzzle.clues.across.map((clue) => ({ clue, direction: "across" as const })),
    ...puzzle.clues.down.map((clue) => ({ clue, direction: "down" as const })),
  ];
  if (allClues.length === 0) return null;

  const currentClue = getClueForCell(index, currentCell, direction);
  let startIdx = 0;
  if (currentClue) {
    const found = allClues.findIndex(
      (entry) =>
        entry.direction === currentClue.direction &&
        entry.clue.number === currentClue.number
    );
    if (found !== -1) startIdx = found;
  }

  for (let step = 1; step <= allClues.length; step++) {
    const idx = (startIdx + delta * step + allClues.length * 2) % allClues.length;
    const candidate = allClues[idx]!;
    if (!skipFilledClues || !isClueFilled(candidate.clue, cells)) {
      const targetCell =
        candidate.clue.cells.find((c) => !cells[c]?.value) ?? candidate.clue.cells[0];
      if (targetCell !== undefined) {
        return {
          cellIndex: targetCell,
          direction: candidate.direction,
          clue: candidate.clue,
        };
      }
    }
  }

  // If every clue in the puzzle is filled, advance cleanly to the immediate adjacent clue
  const fallbackIdx = (startIdx + delta + allClues.length) % allClues.length;
  const fallback = allClues[fallbackIdx]!;
  const fallbackCell = fallback.clue.cells[0];
  if (fallbackCell !== undefined) {
    return {
      cellIndex: fallbackCell,
      direction: fallback.direction,
      clue: fallback.clue,
    };
  }
  return null;
}

/** Arrow-key navigation: jumps over black squares and respects bars/direction switching. */
export function stepGridArrow(
  puzzle: PuzzleMeta,
  index: ClueIndex,
  currentCell: number,
  currentDirection: Direction,
  key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight"
): { cellIndex: number; direction: Direction } {
  const targetDir: Direction =
    key === "ArrowLeft" || key === "ArrowRight" ? "across" : "down";

  // If moving perpendicular to current direction and that perpendicular clue exists, flip first
  if (targetDir !== currentDirection) {
    const hasTarget =
      targetDir === "across"
        ? index.acrossByCell.has(currentCell)
        : index.downByCell.has(currentCell);
    if (hasTarget) {
      return { cellIndex: currentCell, direction: targetDir };
    }
  }

  const dRow = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
  const dCol = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;

  let row = Math.floor(currentCell / puzzle.width);
  let col = currentCell % puzzle.width;

  while (true) {
    row += dRow;
    col += dCol;
    if (row < 0 || row >= puzzle.height || col < 0 || col >= puzzle.width) {
      return { cellIndex: currentCell, direction: currentDirection };
    }
    const nextIdx = row * puzzle.width + col;
    if (!puzzle.grid[nextIdx]?.isBlack) {
      return {
        cellIndex: nextIdx,
        direction: getEffectiveDirection(index, nextIdx, targetDir),
      };
    }
  }
}

export function getClueLabel(clue: Clue | null): string {
  if (!clue) return "";
  return `${clue.number}${clue.direction === "across" ? "A" : "D"}`;
}

export function getClueFullLabel(clue: Clue | null): string {
  if (!clue) return "";
  return `${clue.number}-${clue.direction === "across" ? "Across" : "Down"}`;
}
