import {
  type CellState,
  type ClientMessage,
  type CluePing,
  type Direction,
  type PlayerPresence,
  type PlayerStats,
  type RoomSnapshot,
  type ServerMessage,
  normalizeCellValue,
} from "@crossword-lan/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { type StoredProfile, saveStoredProfile } from "../utils/storage";

export type ConnectionStatus = "idle" | "connecting" | "connected" | "reconnecting";

export interface RecentEditPulse {
  cellIndex: number;
  color: string;
  key: number;
}

export interface RoomSocketState {
  status: ConnectionStatus;
  playerId: string | null;
  snapshot: RoomSnapshot | null;
  pings: CluePing[];
  recentPulses: RecentEditPulse[];
  solvedModalData: { elapsedSeconds: number; stats: PlayerStats[] } | null;
  dismissSolvedModal: () => void;
  dismissPing: (id: string) => void;
  sendCellEdit: (cellIndex: number, value: string, pencil: boolean) => void;
  sendCursor: (activeCell: number | null, direction: Direction) => void;
  sendFollowing: (followingPlayerId: string | null) => void;
  sendPingClue: (direction: Direction, clueNumber: number, cellIndex: number) => void;
  sendToggleTimer: (running: boolean) => void;
  sendCheckPuzzle: () => void;
  updateProfile: (profile: StoredProfile) => void;
  forceResync: () => void;
}

function getWsUrl(): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws`;
}

export function useRoomSocket(profile: StoredProfile | null): RoomSocketState {
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [playerId, setPlayerId] = useState<string | null>(profile?.playerId ?? null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [pings, setPings] = useState<CluePing[]>([]);
  const [recentPulses, setRecentPulses] = useState<RecentEditPulse[]>([]);
  const [solvedModalData, setSolvedModalData] = useState<{
    elapsedSeconds: number;
    stats: PlayerStats[];
  } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const profileRef = useRef<StoredProfile | null>(profile);
  const playerIdRef = useRef<string | null>(profile?.playerId ?? null);
  const clientSeqRef = useRef(0);
  // Track latest optimistic sequence per cell so stale echoes never overwrite newer local keystrokes
  const pendingSeqByCellRef = useRef<Map<number, number>>(new Map());
  const pulseCounterRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const disposedRef = useRef(false);

  profileRef.current = profile;

  const sendRaw = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const connect = useCallback(() => {
    const prof = profileRef.current;
    if (!prof || disposedRef.current) return;

    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    const existing = wsRef.current;
    if (
      existing &&
      (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)
    ) {
      existing.close();
    }

    setStatus(attemptRef.current === 0 ? "connecting" : "reconnecting");
    const ws = new WebSocket(getWsUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      if (wsRef.current !== ws) return;
      attemptRef.current = 0;
      setStatus("connected");
      const currentProf = profileRef.current!;
      sendRaw({
        type: "join",
        ...(playerIdRef.current ? { playerId: playerIdRef.current } : {}),
        name: currentProf.name,
        initials: currentProf.initials,
        ...(currentProf.color ? { color: currentProf.color } : {}),
      });
    };

    ws.onmessage = (event) => {
      if (wsRef.current !== ws) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case "welcome": {
          playerIdRef.current = msg.playerId;
          setPlayerId(msg.playerId);
          pendingSeqByCellRef.current.clear();
          const me = msg.snapshot.players.find((p) => p.id === msg.playerId);
          if (me && profileRef.current) {
            saveStoredProfile({
              playerId: msg.playerId,
              name: me.name,
              initials: me.initials,
              color: me.color,
            });
          }
          setSnapshot(msg.snapshot);
          break;
        }

        case "snapshot": {
          pendingSeqByCellRef.current.clear();
          setSnapshot(msg.snapshot);
          if (!msg.snapshot.solved) {
            setSolvedModalData(null);
          }
          break;
        }

        case "cell_updated": {
          const isOwn = msg.actorId === playerIdRef.current;
          const pendingSeq = pendingSeqByCellRef.current.get(msg.cellIndex);
          if (isOwn && pendingSeq !== undefined) {
            if (msg.clientSeq !== undefined && msg.clientSeq < pendingSeq) {
              // Ignore out-of-date echo of our own earlier keystroke
              return;
            }
            if (msg.clientSeq === pendingSeq) {
              pendingSeqByCellRef.current.delete(msg.cellIndex);
            }
          } else if (!isOwn) {
            // Remote player wrote to this cell; server wins
            pendingSeqByCellRef.current.delete(msg.cellIndex);
          }

          setSnapshot((prev) => {
            if (!prev) return prev;
            const nextCells = prev.cells.slice();
            nextCells[msg.cellIndex] = msg.cell;

            // Trigger subtle visual pulse for teammate edits
            if (!isOwn && msg.cell.value) {
              const author = prev.players.find((p) => p.id === msg.actorId);
              const color = author?.color ?? "#0284c7";
              const pulseKey = ++pulseCounterRef.current;
              setRecentPulses((old) => [
                ...old.slice(-8),
                { cellIndex: msg.cellIndex, color, key: pulseKey },
              ]);
              window.setTimeout(() => {
                setRecentPulses((old) => old.filter((p) => p.key !== pulseKey));
              }, 700);
            }

            return {
              ...prev,
              version: Math.max(prev.version, msg.version),
              cells: nextCells,
              solved: msg.solved,
              almostThere: msg.almostThere,
            };
          });
          break;
        }

        case "presence_updated": {
          setSnapshot((prev) => (prev ? { ...prev, players: msg.players } : prev));
          break;
        }

        case "timer_updated": {
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  timerSeconds: msg.timerSeconds,
                  timerRunning: msg.timerRunning,
                }
              : prev
          );
          break;
        }

        case "clue_pinged": {
          const ping = msg.ping;
          setPings((prev) => [ping, ...prev.filter((p) => p.id !== ping.id)].slice(0, 5));
          window.setTimeout(() => {
            setPings((prev) => prev.filter((p) => p.id !== ping.id));
          }, 18_000);
          break;
        }

        case "puzzle_solved": {
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  solved: true,
                  almostThere: false,
                  timerRunning: false,
                  timerSeconds: msg.elapsedSeconds,
                  stats: msg.stats,
                }
              : prev
          );
          setSolvedModalData({
            elapsedSeconds: msg.elapsedSeconds,
            stats: msg.stats,
          });
          break;
        }

        case "pong":
        case "error":
          break;
      }
    };

    ws.onclose = () => {
      if (wsRef.current !== ws || disposedRef.current) return;
      wsRef.current = null;
      setStatus("reconnecting");
      const delay = Math.min(4000, 300 * Math.pow(1.6, attemptRef.current++));
      reconnectTimerRef.current = window.setTimeout(() => {
        connect();
      }, delay);
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }, [sendRaw]);

  // Connect when profile becomes available
  const hasProfile = Boolean(profile?.name);
  useEffect(() => {
    disposedRef.current = false;
    if (!hasProfile) return;
    connect();

    // Cross-browser mobile wake / tab resume / network recovery
    const handleResume = () => {
      if (document.visibilityState === "hidden") return;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        attemptRef.current = 0;
        connect();
      } else {
        sendRaw({ type: "request_snapshot" });
      }
    };

    const handleOnline = () => {
      attemptRef.current = 0;
      connect();
    };

    // Lightweight client keepalive ping (detects silent mobile socket drops)
    const keepalive = window.setInterval(() => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        sendRaw({ type: "ping", ts: Date.now() });
      }
    }, 25_000);

    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("focus", handleResume);
    window.addEventListener("online", handleOnline);

    return () => {
      disposedRef.current = true;
      window.clearInterval(keepalive);
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("focus", handleResume);
      window.removeEventListener("online", handleOnline);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [hasProfile, connect, sendRaw]);

  const sendCellEdit = useCallback(
    (cellIndex: number, rawValue: string, pencil: boolean) => {
      const value = normalizeCellValue(rawValue);
      const seq = ++clientSeqRef.current;
      pendingSeqByCellRef.current.set(cellIndex, seq);

      // Optimistic local update for zero-latency feel on any Wi-Fi
      setSnapshot((prev) => {
        if (!prev) return prev;
        const curr = prev.cells[cellIndex];
        if (!curr || prev.puzzle.grid[cellIndex]?.isBlack) return prev;
        if (curr.status === "checked-ok" || curr.status === "revealed") return prev;
        const nextCells = prev.cells.slice();
        const nextCell: CellState = {
          ...curr,
          value,
          pencil: value ? pencil : false,
          status:
            curr.status === "checked-wrong" && value !== curr.value
              ? "none"
              : curr.status,
          authorId: playerIdRef.current ?? curr.authorId,
        };
        nextCells[cellIndex] = nextCell;
        return { ...prev, cells: nextCells };
      });

      sendRaw({
        type: "set_cell",
        cellIndex,
        value,
        pencil,
        clientSeq: seq,
      });
    },
    [sendRaw]
  );

  const sendCursor = useCallback(
    (activeCell: number | null, direction: Direction) => {
      // Optimistically update our own presence locally
      setSnapshot((prev) => {
        if (!prev || !playerIdRef.current) return prev;
        const nextPlayers: PlayerPresence[] = prev.players.map((p) =>
          p.id === playerIdRef.current
            ? { ...p, activeCell, direction, lastActiveAt: Date.now() }
            : p
        );
        return { ...prev, players: nextPlayers };
      });
      sendRaw({ type: "set_cursor", activeCell, direction });
    },
    [sendRaw]
  );

  const sendFollowing = useCallback(
    (followingPlayerId: string | null) => {
      sendRaw({ type: "set_following", followingPlayerId });
    },
    [sendRaw]
  );

  const sendPingClue = useCallback(
    (direction: Direction, clueNumber: number, cellIndex: number) => {
      sendRaw({ type: "ping_clue", direction, clueNumber, cellIndex });
    },
    [sendRaw]
  );

  const sendToggleTimer = useCallback(
    (running: boolean) => {
      sendRaw({ type: "toggle_timer", running });
    },
    [sendRaw]
  );

  const sendCheckPuzzle = useCallback(() => {
    sendRaw({ type: "check_puzzle" });
  }, [sendRaw]);

  const updateProfile = useCallback(
    (next: StoredProfile) => {
      profileRef.current = next;
      saveStoredProfile({ ...next, ...(playerIdRef.current ? { playerId: playerIdRef.current } : {}) });
      sendRaw({
        type: "update_profile",
        name: next.name,
        initials: next.initials,
        color: next.color,
      });
    },
    [sendRaw]
  );

  const forceResync = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      sendRaw({ type: "request_snapshot" });
    } else {
      attemptRef.current = 0;
      connect();
    }
  }, [connect, sendRaw]);

  const dismissSolvedModal = useCallback(() => setSolvedModalData(null), []);
  const dismissPing = useCallback(
    (id: string) => setPings((prev) => prev.filter((p) => p.id !== id)),
    []
  );

  return {
    status,
    playerId,
    snapshot,
    pings,
    recentPulses,
    solvedModalData,
    dismissSolvedModal,
    dismissPing,
    sendCellEdit,
    sendCursor,
    sendFollowing,
    sendPingClue,
    sendToggleTimer,
    sendCheckPuzzle,
    updateProfile,
    forceResync,
  };
}
