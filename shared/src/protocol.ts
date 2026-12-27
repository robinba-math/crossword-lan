export type Direction = "across" | "down";

export type CellStatus = "none" | "checked-ok" | "checked-wrong" | "revealed";

export type PuzzleSource = "nyt-bridge" | "nyt-json" | "puz" | "ipuz" | "sample";

export interface CellBars {
  top?: boolean;
  right?: boolean;
  bottom?: boolean;
  left?: boolean;
}

export interface ClueRef {
  number: number;
  direction: Direction;
}

export interface Clue {
  number: number;
  direction: Direction;
  /** Plain text or minimal safe inline markup (<em>, <i>, <sup>, <sub>). */
  text: string;
  /** Ordered flat cell indices (row * width + col). Supports split/non-contiguous clues. */
  cells: number[];
  relatedClues?: ClueRef[];
}

export interface GridCellMeta {
  isBlack: boolean;
  number?: number;
  circled?: boolean;
  shaded?: boolean;
  bars?: CellBars;
}

/** Public puzzle metadata safe to broadcast to all connected browsers (no solutions). */
export interface PuzzleMeta {
  id: string;
  title: string;
  author?: string;
  editor?: string;
  date?: string;
  note?: string;
  width: number;
  height: number;
  source: PuzzleSource;
  hasSolutions: boolean;
  grid: GridCellMeta[];
  clues: {
    across: Clue[];
    down: Clue[];
  };
}

/** Server-only puzzle payload that keeps answers off the wire. */
export interface ParsedPuzzle {
  meta: PuzzleMeta;
  /** Per-cell expected answer (normalized uppercase string, may be multi-char rebus) or null for black/unknown. */
  solutions?: Array<string | null>;
  /** Optional pre-filled state imported from a saved puzzle or NYT tab. */
  initialCells?: Array<Partial<CellState> | null>;
}

export interface CellState {
  value: string; // "" | "A".."Z" | multi-char uppercase rebus
  pencil: boolean;
  status: CellStatus;
  authorId?: string;
  updatedAt: number; // server monotonic version when last edited
}

export interface PlayerPresence {
  id: string;
  name: string;
  color: string;
  initials: string;
  activeCell: number | null;
  direction: Direction;
  followingPlayerId: string | null;
  connected: boolean;
  lastActiveAt: number;
}

export interface PlayerStats {
  playerId: string;
  name: string;
  color: string;
  initials: string;
  cellsFilled: number;
  wordsCompleted: number;
  assists: number;
  erases: number;
  overwrites: number;
  teammateOverwrites: number;
  pingsSent: number;
  finalSquaresOwned: number;
  solvedFinalCell: boolean;
  score: number;
}

export function computePlayerScore(
  stats: Pick<
    PlayerStats,
    | "finalSquaresOwned"
    | "wordsCompleted"
    | "assists"
    | "teammateOverwrites"
    | "erases"
  >
): number {
  return Math.max(
    0,
    stats.finalSquaresOwned * 2 +
      stats.wordsCompleted * 5 +
      stats.assists * 4 +
      stats.teammateOverwrites -
      Math.floor(stats.erases * 0.5)
  );
}

export function normalizePlayerStats(
  raw: Partial<PlayerStats> &
    Pick<PlayerStats, "playerId" | "name" | "color" | "initials">
): PlayerStats {
  const base = {
    playerId: raw.playerId,
    name: raw.name,
    color: raw.color,
    initials: raw.initials,
    cellsFilled: raw.cellsFilled ?? 0,
    wordsCompleted: raw.wordsCompleted ?? 0,
    assists: raw.assists ?? 0,
    erases: raw.erases ?? 0,
    overwrites: raw.overwrites ?? 0,
    teammateOverwrites: raw.teammateOverwrites ?? 0,
    pingsSent: raw.pingsSent ?? 0,
    finalSquaresOwned: raw.finalSquaresOwned ?? 0,
    solvedFinalCell: Boolean(raw.solvedFinalCell),
  };
  return {
    ...base,
    score: raw.score ?? computePlayerScore(base),
  };
}

export interface CluePing {
  id: string;
  fromPlayerId: string;
  fromName: string;
  fromColor: string;
  direction: Direction;
  clueNumber: number;
  cellIndex: number;
  timestamp: number;
}

export interface RoomSnapshot {
  version: number;
  puzzle: PuzzleMeta;
  cells: CellState[];
  players: PlayerPresence[];
  timerSeconds: number;
  timerRunning: boolean;
  solved: boolean;
  almostThere: boolean;
  stats: PlayerStats[];
  bridgeConnected: boolean;
}

// High-contrast, accessible palette avoiding collision with active-cell yellow & active-word sky blue.
export const PLAYER_COLORS = [
  "#e11d48", // rose
  "#7c3aed", // violet
  "#059669", // emerald
  "#ea580c", // orange
  "#0891b2", // cyan
  "#c026d3", // fuchsia
  "#4f46e5", // indigo
  "#65a30d", // lime
] as const;

export const MAX_REBUS_LENGTH = 16;

// --- Client -> Server messages (/ws) ---

export type ClientMessage =
  | {
      type: "join";
      playerId?: string;
      name: string;
      initials: string;
      color?: string;
    }
  | {
      type: "update_profile";
      name: string;
      initials: string;
      color?: string;
    }
  | {
      type: "set_cell";
      cellIndex: number;
      value: string;
      pencil: boolean;
      clientSeq?: number;
    }
  | {
      type: "set_cursor";
      activeCell: number | null;
      direction: Direction;
    }
  | {
      type: "set_following";
      followingPlayerId: string | null;
    }
  | {
      type: "ping_clue";
      direction: Direction;
      clueNumber: number;
      cellIndex: number;
    }
  | {
      type: "toggle_timer";
      running: boolean;
    }
  | {
      type: "check_puzzle";
    }
  | {
      type: "request_snapshot";
    }
  | {
      type: "ping";
      ts: number;
    };

// --- Server -> Client messages (/ws) ---

export type ServerMessage =
  | {
      type: "welcome";
      playerId: string;
      snapshot: RoomSnapshot;
    }
  | {
      type: "snapshot";
      snapshot: RoomSnapshot;
    }
  | {
      type: "cell_updated";
      version: number;
      cellIndex: number;
      cell: CellState;
      solved: boolean;
      almostThere: boolean;
      clientSeq?: number;
      actorId?: string;
    }
  | {
      type: "presence_updated";
      players: PlayerPresence[];
    }
  | {
      type: "clue_pinged";
      ping: CluePing;
    }
  | {
      type: "timer_updated";
      timerSeconds: number;
      timerRunning: boolean;
    }
  | {
      type: "puzzle_solved";
      elapsedSeconds: number;
      stats: PlayerStats[];
    }
  | {
      type: "error";
      message: string;
    }
  | {
      type: "pong";
      ts: number;
    };

// --- Bridge <-> Server messages (/bridge, loopback-only) ---

export type BridgeToServerMessage =
  | {
      type: "bridge_load_puzzle";
      puzzle: ParsedPuzzle;
    }
  | {
      type: "bridge_cell_from_nyt";
      cellIndex: number;
      value: string;
      pencil: boolean;
      status?: CellStatus;
    }
  | {
      type: "bridge_timer_sync";
      timerSeconds: number;
      timerRunning: boolean;
    }
  | {
      type: "bridge_solved";
    }
  | {
      type: "bridge_ping";
      ts: number;
    };

export type ServerToBridgeMessage =
  | {
      type: "bridge_ready";
      puzzleId: string;
    }
  | {
      type: "server_cell_to_nyt";
      cellIndex: number;
      value: string;
      pencil: boolean;
    }
  | {
      type: "bridge_pong";
      ts: number;
    };

export function createEmptyCell(): CellState {
  return {
    value: "",
    pencil: false,
    status: "none",
    updatedAt: 0,
  };
}

export function normalizeCellValue(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9$&#@!?\-+*/]/g, "");
  return cleaned.slice(0, MAX_REBUS_LENGTH);
}

export function deriveInitials(name: string, provided?: string): string {
  const trimmedProvided = (provided ?? "").trim();
  if (trimmedProvided) {
    return Array.from(trimmedProvided).slice(0, 2).join("").toUpperCase();
  }
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) {
    return Array.from(parts[0]!).slice(0, 2).join("").toUpperCase();
  }
  return (
    Array.from(parts[0]!)[0]! + Array.from(parts[parts.length - 1]!)[0]!
  ).toUpperCase();
}
