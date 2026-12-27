import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  type CellState,
  type CellStatus,
  type ClueIndex,
  type CluePing,
  type Direction,
  PLAYER_COLORS,
  type ParsedPuzzle,
  type PlayerPresence,
  type PlayerStats,
  type RoomSnapshot,
  buildClueIndex,
  clueKey,
  computePlayerScore,
  createEmptyCell,
  deriveInitials,
  findFirstWhiteCell,
  getClueForCell,
  isCellLocked,
  isClueFilled,
  normalizeCellValue,
  normalizePlayerStats,
} from "@crossword-lan/shared";

interface PersistedState {
  schemaVersion: 1;
  version: number;
  puzzle: ParsedPuzzle;
  cells: CellState[];
  timerSeconds: number;
  solved: boolean;
  almostThere: boolean;
  stats: PlayerStats[];
  completedClueKeys: string[];
}

export interface CellUpdateResult {
  changed: boolean;
  version: number;
  cellIndex: number;
  cell: CellState;
  solved: boolean;
  justSolved: boolean;
  almostThere: boolean;
  stats: PlayerStats[];
}

export class RoomManager {
  private version = 1;
  private puzzle: ParsedPuzzle;
  private clueIndex: ClueIndex;
  private cells: CellState[];
  private players = new Map<string, PlayerPresence>();
  private stats = new Map<string, PlayerStats>();
  private completedClueKeys = new Set<string>();
  private timerSeconds = 0;
  private timerRunning = true;
  private solved = false;
  private almostThere = false;
  private bridgeConnected = false;

  private persistPath: string | null;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(initialPuzzle: ParsedPuzzle, persistPath: string | null = null) {
    this.persistPath = persistPath;
    this.puzzle = initialPuzzle;
    this.clueIndex = buildClueIndex(initialPuzzle.meta);
    this.cells = this.initCells(initialPuzzle);

    if (persistPath && fs.existsSync(persistPath)) {
      try {
        this.loadFromDisk(persistPath);
      } catch (err) {
        console.warn("[room] Failed to restore persisted state, starting fresh:", (err as Error).message);
      }
    }
  }

  private initCells(parsed: ParsedPuzzle): CellState[] {
    const total = parsed.meta.grid.length;
    const cells: CellState[] = [];
    for (let i = 0; i < total; i++) {
      const base = createEmptyCell();
      const init = parsed.initialCells?.[i];
      if (init && !parsed.meta.grid[i]?.isBlack) {
        base.value = init.value ? normalizeCellValue(init.value) : "";
        base.pencil = Boolean(init.pencil);
        base.status = init.status ?? "none";
      }
      cells.push(base);
    }
    return cells;
  }

  private loadFromDisk(filePath: string): void {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as PersistedState;
    if (raw.schemaVersion !== 1 || !raw.puzzle?.meta || !Array.isArray(raw.cells)) {
      throw new Error("Invalid state schema");
    }
    if (raw.cells.length !== raw.puzzle.meta.grid.length) {
      throw new Error("Persisted cell array length mismatch");
    }
    this.version = Math.max(1, raw.version ?? 1);
    this.puzzle = raw.puzzle;
    this.clueIndex = buildClueIndex(raw.puzzle.meta);
    this.cells = raw.cells;
    this.timerSeconds = raw.timerSeconds ?? 0;
    this.solved = Boolean(raw.solved);
    this.almostThere = Boolean(raw.almostThere);
    this.timerRunning = !this.solved;
    this.stats.clear();
    for (const s of raw.stats ?? []) {
      this.stats.set(s.playerId, normalizePlayerStats(s));
    }
    this.completedClueKeys = new Set(raw.completedClueKeys ?? []);
  }

  private scheduleSave(): void {
    if (!this.persistPath) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 1200);
  }

  private getPuzzleStatePath(puzzleId: string): string | null {
    if (!this.persistPath) return null;
    const safeId = puzzleId.replace(/[^a-zA-Z0-9._-]/g, "_");
    return path.join(path.dirname(this.persistPath), "states", `${safeId}.json`);
  }

  private writeAtomicJson(filePath: string, data: PersistedState): void {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data), "utf8");
    fs.renameSync(tmpPath, filePath);
  }

  public saveNow(): void {
    if (!this.persistPath) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      const payload: PersistedState = {
        schemaVersion: 1,
        version: this.version,
        puzzle: this.puzzle,
        cells: this.cells,
        timerSeconds: this.timerSeconds,
        solved: this.solved,
        almostThere: this.almostThere,
        stats: Array.from(this.stats.values()),
        completedClueKeys: Array.from(this.completedClueKeys),
      };
      this.writeAtomicJson(this.persistPath, payload);
      const perPuzzlePath = this.getPuzzleStatePath(this.puzzle.meta.id);
      if (perPuzzlePath) {
        this.writeAtomicJson(perPuzzlePath, payload);
      }
    } catch (err) {
      console.error("[room] Failed to save state:", (err as Error).message);
    }
  }

  public getPuzzleId(): string {
    return this.puzzle.meta.id;
  }

  public getSnapshot(): RoomSnapshot {
    return {
      version: this.version,
      puzzle: this.puzzle.meta,
      cells: this.cells,
      players: Array.from(this.players.values()),
      timerSeconds: this.timerSeconds,
      timerRunning: this.timerRunning,
      solved: this.solved,
      almostThere: this.almostThere,
      stats: this.getSortedStats(),
      bridgeConnected: this.bridgeConnected,
    };
  }

  public getSortedStats(): PlayerStats[] {
    const ownedByPlayer = new Map<string, number>();
    for (let i = 0; i < this.cells.length; i++) {
      if (this.puzzle.meta.grid[i]?.isBlack) continue;
      const cell = this.cells[i];
      if (cell?.value && cell.authorId) {
        ownedByPlayer.set(
          cell.authorId,
          (ownedByPlayer.get(cell.authorId) ?? 0) + 1
        );
      }
    }

    return Array.from(this.stats.values())
      .map((raw) => {
        const s = normalizePlayerStats(raw);
        const finalSquaresOwned = ownedByPlayer.get(s.playerId) ?? 0;
        const next: PlayerStats = {
          ...s,
          finalSquaresOwned,
          score: computePlayerScore({ ...s, finalSquaresOwned }),
        };
        return next;
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.finalSquaresOwned - a.finalSquaresOwned ||
          b.wordsCompleted - a.wordsCompleted ||
          b.cellsFilled - a.cellsFilled
      );
  }

  public getPlayers(): PlayerPresence[] {
    return Array.from(this.players.values());
  }

  public hasConnectedPlayers(): boolean {
    for (const p of this.players.values()) {
      if (p.connected) return true;
    }
    return false;
  }

  public setBridgeConnected(connected: boolean): void {
    this.bridgeConnected = connected;
  }

  public loadPuzzle(parsed: ParsedPuzzle): RoomSnapshot {
    // Persist outgoing puzzle's latest progress before switching
    if (this.persistPath) {
      this.saveNow();
    }

    this.version++;
    this.puzzle = parsed;
    this.clueIndex = buildClueIndex(parsed.meta);

    let restored = false;
    const savedPath = this.getPuzzleStatePath(parsed.meta.id);
    if (savedPath && fs.existsSync(savedPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(savedPath, "utf8")) as PersistedState;
        if (
          raw.schemaVersion === 1 &&
          Array.isArray(raw.cells) &&
          raw.cells.length === parsed.meta.grid.length
        ) {
          this.cells = raw.cells.map((cell, i) => {
            if (parsed.meta.grid[i]?.isBlack) return createEmptyCell();
            if (!cell.value && parsed.initialCells?.[i]?.value) {
              const init = parsed.initialCells[i]!;
              return {
                ...cell,
                value: normalizeCellValue(init.value ?? ""),
                pencil: Boolean(init.pencil),
                status: init.status ?? cell.status,
              };
            }
            return cell;
          });
          this.timerSeconds = raw.timerSeconds ?? 0;
          this.solved = Boolean(raw.solved);
          this.almostThere = Boolean(raw.almostThere);
          this.timerRunning = !this.solved;
          this.stats.clear();
          for (const s of raw.stats ?? []) {
            this.stats.set(s.playerId, normalizePlayerStats(s));
          }
          this.completedClueKeys = new Set(raw.completedClueKeys ?? []);
          restored = true;
        }
      } catch (err) {
        console.warn("[room] Failed to restore per-puzzle state:", (err as Error).message);
      }
    }

    if (!restored) {
      this.cells = this.initCells(parsed);
      this.timerSeconds = 0;
      this.timerRunning = true;
      this.solved = false;
      this.almostThere = false;
      this.completedClueKeys.clear();
      this.stats.clear();
    }

    const firstCell = findFirstWhiteCell(parsed.meta);
    for (const player of this.players.values()) {
      player.activeCell = firstCell;
      player.direction = "across";
      player.followingPlayerId = null;
      this.ensurePlayerStat(player);
    }

    this.evaluateCompletion();
    this.saveNow();
    return this.getSnapshot();
  }

  public resetCurrentPuzzle(): RoomSnapshot {
    this.version++;
    this.cells = this.puzzle.meta.grid.map(() => createEmptyCell());
    this.timerSeconds = 0;
    this.timerRunning = true;
    this.solved = false;
    this.almostThere = false;
    this.completedClueKeys.clear();
    this.stats.clear();
    for (const player of this.players.values()) {
      this.ensurePlayerStat(player);
    }
    this.saveNow();
    return this.getSnapshot();
  }

  private pickColor(preferred?: string, existingId?: string): string {
    if (preferred && /^#[0-9a-fA-F]{6}$/.test(preferred)) {
      return preferred;
    }
    const used = new Set<string>();
    for (const p of this.players.values()) {
      if (p.id !== existingId && p.connected) {
        used.add(p.color.toLowerCase());
      }
    }
    for (const color of PLAYER_COLORS) {
      if (!used.has(color.toLowerCase())) return color;
    }
    return PLAYER_COLORS[this.players.size % PLAYER_COLORS.length]!;
  }

  private ensurePlayerStat(player: PlayerPresence): PlayerStats {
    let entry = this.stats.get(player.id);
    if (!entry) {
      entry = normalizePlayerStats({
        playerId: player.id,
        name: player.name,
        color: player.color,
        initials: player.initials,
      });
      this.stats.set(player.id, entry);
    } else {
      entry = normalizePlayerStats(entry);
      entry.name = player.name;
      entry.color = player.color;
      entry.initials = player.initials;
      this.stats.set(player.id, entry);
    }
    return entry;
  }

  public joinPlayer(input: {
    playerId?: string;
    name: string;
    initials?: string;
    color?: string;
  }): PlayerPresence {
    const cleanName = input.name.trim().slice(0, 24) || "Player";
    const id =
      input.playerId && /^[a-zA-Z0-9_-]{4,64}$/.test(input.playerId)
        ? input.playerId
        : crypto.randomUUID().slice(0, 12);

    const existing = this.players.get(id);
    const color = this.pickColor(input.color ?? existing?.color, id);
    const initials = deriveInitials(cleanName, input.initials);
    const firstWhite = findFirstWhiteCell(this.puzzle.meta);

    const player: PlayerPresence = {
      id,
      name: cleanName,
      color,
      initials,
      activeCell:
        existing?.activeCell !== undefined &&
        existing.activeCell !== null &&
        existing.activeCell < this.puzzle.meta.grid.length &&
        !this.puzzle.meta.grid[existing.activeCell]?.isBlack
          ? existing.activeCell
          : firstWhite,
      direction: existing?.direction ?? "across",
      followingPlayerId: null,
      connected: true,
      lastActiveAt: Date.now(),
    };

    this.players.set(id, player);
    this.ensurePlayerStat(player);
    this.scheduleSave();
    return player;
  }

  public updatePlayerProfile(
    playerId: string,
    input: { name: string; initials?: string; color?: string }
  ): PlayerPresence | null {
    const player = this.players.get(playerId);
    if (!player) return null;
    player.name = input.name.trim().slice(0, 24) || player.name;
    player.initials = deriveInitials(player.name, input.initials);
    if (input.color && /^#[0-9a-fA-F]{6}$/.test(input.color)) {
      player.color = input.color;
    }
    player.lastActiveAt = Date.now();
    this.ensurePlayerStat(player);
    this.scheduleSave();
    return player;
  }

  public disconnectPlayer(playerId: string): boolean {
    const player = this.players.get(playerId);
    if (!player) return false;
    player.connected = false;
    player.followingPlayerId = null;
    player.lastActiveAt = Date.now();
    // Clear anyone following this disconnected player
    for (const other of this.players.values()) {
      if (other.followingPlayerId === playerId) {
        other.followingPlayerId = null;
      }
    }
    return true;
  }

  public setCursor(
    playerId: string,
    activeCell: number | null,
    direction: Direction
  ): boolean {
    const player = this.players.get(playerId);
    if (!player) return false;
    if (activeCell !== null) {
      if (
        activeCell < 0 ||
        activeCell >= this.puzzle.meta.grid.length ||
        this.puzzle.meta.grid[activeCell]?.isBlack
      ) {
        return false;
      }
    }
    player.activeCell = activeCell;
    player.direction = direction;
    player.lastActiveAt = Date.now();
    return true;
  }

  public setFollowing(playerId: string, targetId: string | null): boolean {
    const player = this.players.get(playerId);
    if (!player) return false;
    if (targetId === playerId || (targetId && !this.players.has(targetId))) {
      player.followingPlayerId = null;
    } else {
      player.followingPlayerId = targetId;
    }
    player.lastActiveAt = Date.now();
    return true;
  }

  public createCluePing(
    playerId: string,
    direction: Direction,
    clueNumber: number,
    cellIndex: number
  ): CluePing | null {
    const player = this.players.get(playerId);
    if (!player) return null;
    if (
      cellIndex < 0 ||
      cellIndex >= this.puzzle.meta.grid.length ||
      this.puzzle.meta.grid[cellIndex]?.isBlack
    ) {
      return null;
    }
    player.lastActiveAt = Date.now();
    this.ensurePlayerStat(player).pingsSent++;
    this.scheduleSave();
    return {
      id: crypto.randomUUID().slice(0, 8),
      fromPlayerId: player.id,
      fromName: player.name,
      fromColor: player.color,
      direction,
      clueNumber,
      cellIndex,
      timestamp: Date.now(),
    };
  }

  public setCell(
    cellIndex: number,
    rawValue: string,
    pencil: boolean,
    authorId?: string,
    overrideStatus?: CellStatus
  ): CellUpdateResult | null {
    if (cellIndex < 0 || cellIndex >= this.cells.length) return null;
    if (this.puzzle.meta.grid[cellIndex]?.isBlack) return null;

    const current = this.cells[cellIndex]!;
    // Lock verified/revealed squares against accidental player overwrite (bridge may still override)
    if (overrideStatus === undefined && isCellLocked(current)) {
      return {
        changed: false,
        version: this.version,
        cellIndex,
        cell: current,
        solved: this.solved,
        justSolved: false,
        almostThere: this.almostThere,
        stats: this.getSortedStats(),
      };
    }

    const value = normalizeCellValue(rawValue);
    const nextPencil = value.length > 0 ? Boolean(pencil) : false;
    const nextStatus: CellStatus =
      overrideStatus ?? (current.status === "checked-wrong" && value !== current.value ? "none" : current.status);

    if (
      current.value === value &&
      current.pencil === nextPencil &&
      current.status === nextStatus
    ) {
      return {
        changed: false,
        version: this.version,
        cellIndex,
        cell: current,
        solved: this.solved,
        justSolved: false,
        almostThere: this.almostThere,
        stats: this.getSortedStats(),
      };
    }

    const wasEmpty = current.value.length === 0;
    const isNowFilled = value.length > 0;
    const prevValue = current.value;
    const prevAuthorId = current.authorId;

    this.version++;
    const nextCell: CellState = {
      value,
      pencil: nextPencil,
      status: nextStatus,
      ...(authorId ? { authorId } : current.authorId ? { authorId: current.authorId } : {}),
      updatedAt: this.version,
    };
    this.cells[cellIndex] = nextCell;

    // Update collaborative stats
    if (authorId) {
      const player = this.players.get(authorId);
      if (player) {
        player.lastActiveAt = Date.now();
        const st = this.ensurePlayerStat(player);

        if (wasEmpty && isNowFilled) {
          st.cellsFilled++;

          // Check if this cell completed an Across and/or Down clue
          const acrossClue = this.clueIndex.acrossByCell.get(cellIndex);
          if (acrossClue) {
            const key = clueKey("across", acrossClue.number);
            if (!this.completedClueKeys.has(key) && isClueFilled(acrossClue, this.cells)) {
              this.completedClueKeys.add(key);
              st.wordsCompleted++;
            }
          }
          const downClue = this.clueIndex.downByCell.get(cellIndex);
          if (downClue) {
            const key = clueKey("down", downClue.number);
            if (!this.completedClueKeys.has(key) && isClueFilled(downClue, this.cells)) {
              this.completedClueKeys.add(key);
              st.wordsCompleted++;
            }
          }

          // Check for an "assist": cell is inside another connected player's active word
          for (const other of this.players.values()) {
            if (other.id === authorId || !other.connected || other.activeCell === null) continue;
            const otherClue = getClueForCell(this.clueIndex, other.activeCell, other.direction);
            if (otherClue && otherClue.cells.includes(cellIndex)) {
              st.assists++;
              break;
            }
          }
        } else if (!wasEmpty && !isNowFilled) {
          st.erases++;
        } else if (!wasEmpty && isNowFilled && prevValue !== value) {
          st.overwrites++;
          if (prevAuthorId && prevAuthorId !== authorId) {
            st.teammateOverwrites++;
          }
        }
      }
    }

    const wasSolved = this.solved;
    this.evaluateCompletion();
    const justSolved = !wasSolved && this.solved;

    if (justSolved && authorId) {
      const winner = this.players.get(authorId);
      if (winner) {
        for (const s of this.stats.values()) {
          s.solvedFinalCell = false;
        }
        this.ensurePlayerStat(winner).solvedFinalCell = true;
      }
    }

    // Auto-resume timer if someone starts typing while paused (unless solved)
    if (!this.solved && isNowFilled && !this.timerRunning) {
      this.timerRunning = true;
    }

    this.scheduleSave();
    return {
      changed: true,
      version: this.version,
      cellIndex,
      cell: nextCell,
      solved: this.solved,
      justSolved,
      almostThere: this.almostThere,
      stats: this.getSortedStats(),
    };
  }

  private evaluateCompletion(): void {
    const solutions = this.puzzle.solutions;
    if (!solutions || !this.puzzle.meta.hasSolutions) {
      this.almostThere = false;
      return;
    }

    let allFilled = true;
    let allCorrect = true;

    for (let i = 0; i < this.cells.length; i++) {
      if (this.puzzle.meta.grid[i]?.isBlack) continue;
      const val = this.cells[i]?.value ?? "";
      if (!val) {
        allFilled = false;
        allCorrect = false;
        break;
      }
      const expected = solutions[i];
      if (expected && val !== expected) {
        allCorrect = false;
      }
    }

    if (allFilled && allCorrect) {
      this.solved = true;
      this.almostThere = false;
      this.timerRunning = false;
    } else if (allFilled && !allCorrect) {
      this.solved = false;
      this.almostThere = true;
    } else {
      this.solved = false;
      this.almostThere = false;
    }
  }

  public markSolvedFromBridge(): { elapsedSeconds: number; stats: PlayerStats[] } {
    this.solved = true;
    this.almostThere = false;
    this.timerRunning = false;
    this.scheduleSave();
    return { elapsedSeconds: this.timerSeconds, stats: this.getSortedStats() };
  }

  public checkPuzzle(): {
    checked: boolean;
    correctCount: number;
    wrongCount: number;
  } {
    const solutions = this.puzzle.solutions;
    if (!solutions || !this.puzzle.meta.hasSolutions) {
      return { checked: false, correctCount: 0, wrongCount: 0 };
    }

    let correctCount = 0;
    let wrongCount = 0;
    let changed = false;
    const nextVersion = this.version + 1;

    for (let i = 0; i < this.cells.length; i++) {
      if (this.puzzle.meta.grid[i]?.isBlack) continue;
      const cell = this.cells[i];
      if (!cell || !cell.value) continue;

      if (cell.status === "checked-ok" || cell.status === "revealed") {
        correctCount++;
        continue;
      }

      const expected = solutions[i];
      if (!expected) continue;

      if (cell.value === expected) {
        this.cells[i] = {
          ...cell,
          pencil: false,
          status: "checked-ok",
          updatedAt: nextVersion,
        };
        correctCount++;
        changed = true;
      } else {
        if (cell.status !== "checked-wrong") {
          this.cells[i] = {
            ...cell,
            status: "checked-wrong",
            updatedAt: nextVersion,
          };
          changed = true;
        }
        wrongCount++;
      }
    }

    if (changed) {
      this.version = nextVersion;
      this.scheduleSave();
    }

    return { checked: true, correctCount, wrongCount };
  }

  public setTimerRunning(running: boolean): { timerSeconds: number; timerRunning: boolean } {
    this.timerRunning = this.solved ? false : Boolean(running);
    this.scheduleSave();
    return { timerSeconds: this.timerSeconds, timerRunning: this.timerRunning };
  }

  public syncTimerFromBridge(
    timerSeconds: number,
    timerRunning: boolean
  ): { timerSeconds: number; timerRunning: boolean } {
    this.timerSeconds = Math.max(0, Math.floor(timerSeconds));
    this.timerRunning = this.solved ? false : Boolean(timerRunning);
    return { timerSeconds: this.timerSeconds, timerRunning: this.timerRunning };
  }

  public tickSecond(): { timerSeconds: number; timerRunning: boolean } | null {
    if (!this.timerRunning || this.solved || !this.hasConnectedPlayers()) {
      return null;
    }
    this.timerSeconds++;
    if (this.timerSeconds % 15 === 0) {
      this.scheduleSave();
    }
    return { timerSeconds: this.timerSeconds, timerRunning: this.timerRunning };
  }
}
