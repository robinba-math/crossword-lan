import {
  type Clue,
  type CluePing,
  type Direction,
  type PlayerPresence,
  buildClueIndex,
  computeBackspaceAction,
  findFirstWhiteCell,
  getAdjacentClue,
  getClueForCell,
  getEffectiveDirection,
  getNextCellAfterType,
  isCellLocked,
  stepGridArrow,
} from "@crossword-lan/shared";
import {
  AlertCircle,
  Award,
  BellRing,
  CheckCheck,
  Eye,
  FolderOpen,
  Info,
  Keyboard,
  List,
  MoreVertical,
  Pause,
  Pencil,
  Play,
  QrCode,
  RefreshCw,
  Trophy,
  WifiOff,
  X,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGridViewport } from "../hooks/useGridViewport";
import { useInputMode } from "../hooks/useInputMode";
import { useRoomSocket } from "../hooks/useRoomSocket";
import {
  type StoredProfile,
  formatTimer,
  loadStoredProfile,
  saveStoredProfile,
} from "../utils/storage";
import { ClueBar } from "./ClueBar";
import { DesktopClueColumns, MobileClueDrawer } from "./ClueList";
import { Grid } from "./Grid";
import { JoinModal } from "./JoinModal";
import { MobileKeyboard } from "./MobileKeyboard";
import { MobileMoreMenu, MobilePlayersModal } from "./MobileMenus";
import { PlayerStrip } from "./PlayerStrip";
import { PuzzleModal } from "./PuzzleModal";
import { RebusModal } from "./RebusModal";
import { RecapModal } from "./RecapModal";
import { ShareModal } from "./ShareModal";
import { ToastStack } from "./ToastStack";
import { ViewportControls } from "./ViewportControls";

export const PlayView: React.FC = () => {
  const [profile, setProfile] = useState<StoredProfile | null>(() =>
    loadStoredProfile()
  );
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [puzzleModalOpen, setPuzzleModalOpen] = useState(false);
  const [clueDrawerOpen, setClueDrawerOpen] = useState(false);
  const [rebusOpen, setRebusOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [mobilePlayersOpen, setMobilePlayersOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [almostThereDismissed, setAlmostThereDismissed] = useState(false);

  const [activeCell, setActiveCell] = useState<number | null>(null);
  const [direction, setDirection] = useState<Direction>("across");
  const [pencilMode, setPencilMode] = useState(false);
  const [followingPlayerId, setFollowingPlayerId] = useState<string | null>(null);
  const [pingCooldown, setPingCooldown] = useState(false);
  const [swipeIndicator, setSwipeIndicator] = useState<{
    dir: Direction;
    key: number;
  } | null>(null);
  const swipeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (swipeTimerRef.current !== null) {
        window.clearTimeout(swipeTimerRef.current);
      }
    };
  }, []);

  const { isCoarseDevice, showVirtualKeyboard, toggleVirtualKeyboard } =
    useInputMode();
  const isMobileUi = isCoarseDevice;

  const room = useRoomSocket(profile);
  const { snapshot, playerId } = room;
  const puzzle = snapshot?.puzzle ?? null;
  const cells = snapshot?.cells ?? [];
  const players = snapshot?.players ?? [];

  useEffect(() => {
    if (!snapshot?.almostThere) {
      setAlmostThereDismissed(false);
    }
  }, [snapshot?.almostThere, puzzle?.id]);

  const clueIndex = useMemo(
    () => (puzzle ? buildClueIndex(puzzle) : null),
    [puzzle]
  );

  // Initialize cursor whenever a new puzzle arrives
  const lastPuzzleIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!puzzle) return;
    if (lastPuzzleIdRef.current !== puzzle.id) {
      lastPuzzleIdRef.current = puzzle.id;
      const first = findFirstWhiteCell(puzzle);
      setActiveCell(first);
      setDirection("across");
      setFollowingPlayerId(null);
      if (first !== null) {
        room.sendCursor(first, "across");
      }
    }
  }, [puzzle, room.sendCursor]);

  const moveCursor = useCallback(
    (cellIdx: number | null, dir: Direction, stopFollow = true) => {
      if (!puzzle || !clueIndex) return;
      if (cellIdx !== null && puzzle.grid[cellIdx]?.isBlack) return;
      const effDir = getEffectiveDirection(clueIndex, cellIdx, dir);
      setActiveCell(cellIdx);
      setDirection(effDir);
      if (stopFollow && followingPlayerId) {
        setFollowingPlayerId(null);
        room.sendFollowing(null);
      }
      room.sendCursor(cellIdx, effDir);
    },
    [puzzle, clueIndex, followingPlayerId, room]
  );

  // Follow teammate's cursor when Follow mode is enabled
  const followedPlayer = useMemo(
    () =>
      followingPlayerId
        ? players.find((p) => p.id === followingPlayerId) ?? null
        : null,
    [followingPlayerId, players]
  );

  useEffect(() => {
    if (!followedPlayer) return;
    if (!followedPlayer.connected) {
      setFollowingPlayerId(null);
      room.sendFollowing(null);
      return;
    }
    if (
      followedPlayer.activeCell !== null &&
      (followedPlayer.activeCell !== activeCell ||
        followedPlayer.direction !== direction)
    ) {
      setActiveCell(followedPlayer.activeCell);
      setDirection(followedPlayer.direction);
    }
  }, [
    followedPlayer,
    activeCell,
    direction,
    room.sendFollowing,
  ]);

  const activeClue: Clue | null = useMemo(() => {
    if (!clueIndex || activeCell === null) return null;
    return getClueForCell(clueIndex, activeCell, direction);
  }, [clueIndex, activeCell, direction]);

  const handleSwipeDirection = useCallback(
    (dir: Direction) => {
      if (!clueIndex || activeCell === null) return;
      const eff = getEffectiveDirection(clueIndex, activeCell, dir);
      if (eff === direction) return;
      moveCursor(activeCell, eff);
      setSwipeIndicator({ dir: eff, key: Date.now() });
      if (swipeTimerRef.current !== null) {
        window.clearTimeout(swipeTimerRef.current);
      }
      swipeTimerRef.current = window.setTimeout(() => {
        setSwipeIndicator(null);
      }, 680);
    },
    [clueIndex, activeCell, direction, moveCursor]
  );

  const viewport = useGridViewport({
    puzzle,
    activeCell,
    activeClue,
    direction,
    isCompactViewport: isCoarseDevice,
    isFollowing: Boolean(followedPlayer),
    onSwipeDirection: handleSwipeDirection,
  });

  // Progress computation
  const { filledCount, totalWhiteCount } = useMemo(() => {
    if (!puzzle) return { filledCount: 0, totalWhiteCount: 0 };
    let filled = 0;
    let total = 0;
    for (let i = 0; i < puzzle.grid.length; i++) {
      if (puzzle.grid[i]?.isBlack) continue;
      total++;
      if (cells[i]?.value) filled++;
    }
    return { filledCount: filled, totalWhiteCount: total };
  }, [puzzle, cells]);

  const progressPct =
    totalWhiteCount > 0 ? Math.round((filledCount / totalWhiteCount) * 100) : 0;

  // --- Core crossword actions ---

  const handleToggleDirection = useCallback(() => {
    if (!clueIndex || activeCell === null) return;
    const other: Direction = direction === "across" ? "down" : "across";
    const eff = getEffectiveDirection(clueIndex, activeCell, other);
    moveCursor(activeCell, eff);
  }, [clueIndex, activeCell, direction, moveCursor]);

  const handleSelectCell = useCallback(
    (cellIndex: number, isDoubleTap: boolean) => {
      if (!clueIndex) return;
      if (isDoubleTap) {
        // Double-tap zoom selects the cell without flipping direction
        moveCursor(cellIndex, direction);
        return;
      }
      if (cellIndex === activeCell) {
        handleToggleDirection();
      } else {
        moveCursor(cellIndex, direction);
      }
    },
    [clueIndex, activeCell, direction, handleToggleDirection, moveCursor]
  );

  const handleSelectClue = useCallback(
    (clue: Clue) => {
      const target =
        clue.cells.find((c) => !cells[c]?.value) ?? clue.cells[0] ?? null;
      if (target !== null) {
        moveCursor(target, clue.direction);
        viewport.panToCell(target, clue, clue.direction);
      }
    },
    [cells, moveCursor, viewport.panToCell]
  );

  const handleStepClue = useCallback(
    (delta: 1 | -1) => {
      if (!puzzle || !clueIndex) return;
      const next = getAdjacentClue(
        puzzle,
        clueIndex,
        cells,
        activeCell,
        direction,
        delta,
        true
      );
      if (next) {
        moveCursor(next.cellIndex, next.direction);
        viewport.panToCell(next.cellIndex, next.clue, next.direction);
      }
    },
    [puzzle, clueIndex, cells, activeCell, direction, moveCursor, viewport.panToCell]
  );

  const handleTypeLetter = useCallback(
    (letter: string) => {
      if (!puzzle || !clueIndex || activeCell === null) return;
      const usePencil = isMobileUi ? false : pencilMode;
      const currentCellState = cells[activeCell];
      const wasEmpty = !(currentCellState?.value);
      if (!isCellLocked(currentCellState)) {
        room.sendCellEdit(activeCell, letter, usePencil);
      }
      // Compute optimistic cells snapshot for accurate skip-filled advancement
      const nextCells = cells.slice();
      if (nextCells[activeCell] && !isCellLocked(nextCells[activeCell])) {
        nextCells[activeCell] = {
          ...nextCells[activeCell]!,
          value: letter,
          pencil: usePencil,
        };
      }
      const next = getNextCellAfterType(
        puzzle,
        clueIndex,
        nextCells,
        activeCell,
        direction,
        wasEmpty
      );
      if (next.cellIndex !== activeCell || next.direction !== direction) {
        moveCursor(next.cellIndex, next.direction);
        if (next.jumpedClue && next.clue) {
          viewport.panToCell(next.cellIndex, next.clue, next.direction);
        } else {
          viewport.ensureCellVisible(next.cellIndex);
        }
      }
    },
    [puzzle, clueIndex, activeCell, cells, isMobileUi, pencilMode, direction, room, moveCursor, viewport.ensureCellVisible, viewport.panToCell]
  );

  const handleBackspace = useCallback(() => {
    if (!clueIndex || activeCell === null) return;
    const action = computeBackspaceAction(clueIndex, cells, activeCell, direction);
    if (action.clearCell !== null) {
      room.sendCellEdit(action.clearCell, "", false);
    }
    if (action.nextCell !== activeCell || action.direction !== direction) {
      moveCursor(action.nextCell, action.direction);
      viewport.ensureCellVisible(action.nextCell);
    }
  }, [clueIndex, cells, activeCell, direction, room, moveCursor, viewport.ensureCellVisible]);

  const handleRebusConfirm = useCallback(
    (value: string) => {
      if (!puzzle || !clueIndex || activeCell === null) return;
      const usePencil = isMobileUi ? false : pencilMode;
      const wasEmpty = !(cells[activeCell]?.value);
      if (!isCellLocked(cells[activeCell])) {
        room.sendCellEdit(activeCell, value, usePencil);
      }
      if (value) {
        const nextCells = cells.slice();
        if (nextCells[activeCell]) {
          nextCells[activeCell] = { ...nextCells[activeCell]!, value };
        }
        const next = getNextCellAfterType(
          puzzle,
          clueIndex,
          nextCells,
          activeCell,
          direction,
          wasEmpty
        );
        moveCursor(next.cellIndex, next.direction);
        if (next.jumpedClue && next.clue) {
          viewport.panToCell(next.cellIndex, next.clue, next.direction);
        } else {
          viewport.ensureCellVisible(next.cellIndex);
        }
      }
    },
    [puzzle, clueIndex, activeCell, cells, isMobileUi, pencilMode, direction, room, moveCursor, viewport.ensureCellVisible, viewport.panToCell]
  );

  const handlePingClue = useCallback(() => {
    if (!activeClue || activeCell === null || pingCooldown) return;
    room.sendPingClue(
      activeClue.direction,
      activeClue.number,
      activeClue.cells[0] ?? activeCell
    );
    setPingCooldown(true);
    window.setTimeout(() => setPingCooldown(false), 2500);
  }, [activeClue, activeCell, pingCooldown, room]);

  const handleJumpToPlayer = useCallback(
    (player: PlayerPresence) => {
      if (player.activeCell === null) return;
      moveCursor(player.activeCell, player.direction);
      if (clueIndex) {
        const targetClue = getClueForCell(clueIndex, player.activeCell, player.direction);
        viewport.panToCell(player.activeCell, targetClue, player.direction);
      }
    },
    [moveCursor, clueIndex, viewport.panToCell]
  );

  const handleToggleFollow = useCallback(
    (targetId: string) => {
      if (followingPlayerId === targetId) {
        setFollowingPlayerId(null);
        room.sendFollowing(null);
      } else {
        setFollowingPlayerId(targetId);
        room.sendFollowing(targetId);
        const target = players.find((p) => p.id === targetId);
        if (target && target.activeCell !== null) {
          setActiveCell(target.activeCell);
          setDirection(target.direction);
        }
        viewport.enterClueMode();
      }
    },
    [followingPlayerId, players, room, viewport.enterClueMode]
  );

  const handleJumpToPing = useCallback(
    (ping: CluePing) => {
      moveCursor(ping.cellIndex, ping.direction);
      if (clueIndex) {
        const targetClue = getClueForCell(clueIndex, ping.cellIndex, ping.direction);
        viewport.panToCell(ping.cellIndex, targetClue, ping.direction);
      }
    },
    [moveCursor, clueIndex, viewport.panToCell]
  );

  // --- Desktop physical keyboard bindings ---
  useEffect(() => {
    const anyModalOpen =
      !profile ||
      editProfileOpen ||
      shareOpen ||
      puzzleModalOpen ||
      rebusOpen ||
      clueDrawerOpen ||
      mobilePlayersOpen ||
      mobileMenuOpen ||
      statsOpen ||
      Boolean(room.solvedModalData);
    if (anyModalOpen || !puzzle || !clueIndex) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.metaKey || e.ctrlKey) {
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          viewport.zoomStep(1.25);
        } else if (e.key === "-") {
          e.preventDefault();
          viewport.zoomStep(0.8);
        } else if (e.key === "0") {
          e.preventDefault();
          viewport.setFitMode();
        }
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        if (activeCell !== null) setRebusOpen(true);
        return;
      }

      if (e.key === ".") {
        e.preventDefault();
        setPencilMode((p) => !p);
        return;
      }

      if (e.key === "Tab" || e.key === "Enter") {
        e.preventDefault();
        handleStepClue(e.shiftKey ? -1 : 1);
        return;
      }

      if (e.key === " ") {
        e.preventDefault();
        handleToggleDirection();
        return;
      }

      if (
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight"
      ) {
        e.preventDefault();
        if (activeCell === null) return;
        const next = stepGridArrow(puzzle, clueIndex, activeCell, direction, e.key);
        moveCursor(next.cellIndex, next.direction);
        viewport.ensureCellVisible(next.cellIndex);
        return;
      }

      if (e.key === "Backspace") {
        e.preventDefault();
        handleBackspace();
        return;
      }

      if (e.key === "Delete") {
        e.preventDefault();
        if (activeCell !== null && !isCellLocked(cells[activeCell])) {
          room.sendCellEdit(activeCell, "", false);
        }
        return;
      }

      if (/^[a-zA-Z0-9]$/.test(e.key)) {
        e.preventDefault();
        handleTypeLetter(e.key.toUpperCase());
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    profile,
    editProfileOpen,
    shareOpen,
    puzzleModalOpen,
    rebusOpen,
    clueDrawerOpen,
    mobilePlayersOpen,
    mobileMenuOpen,
    statsOpen,
    room.solvedModalData,
    puzzle,
    clueIndex,
    activeCell,
    direction,
    cells,
    handleStepClue,
    handleToggleDirection,
    handleBackspace,
    handleTypeLetter,
    moveCursor,
    room,
    viewport,
  ]);

  const handleProfileSubmit = (next: StoredProfile) => {
    saveStoredProfile(next);
    if (profile) {
      setProfile(next);
      room.updateProfile(next);
      setEditProfileOpen(false);
    } else {
      setProfile(next);
    }
  };

  const connectedPlayers = useMemo(
    () => players.filter((p) => p.connected),
    [players]
  );

  return (
    <div className="app-shell flex flex-col bg-stone-50 text-stone-900">
      {/* Top Header Bar (never overlays the puzzle grid) */}
      {isMobileUi ? (
        <header className="bg-white border-b border-stone-200 px-2 h-11 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <ViewportControls
              compact={true}
              mode={viewport.mode}
              zoom={viewport.camera.zoom}
              maxZoom={viewport.metrics.maxZoom}
              showSectionJump={false}
              onFit={viewport.setFitMode}
              onClueFocus={viewport.setClueMode}
              onZoomIn={() => viewport.zoomStep(1.3)}
              onZoomOut={() => viewport.zoomStep(1 / 1.3)}
              onFocusSection={viewport.focusSection}
            />

            {room.status !== "connected" && profile && (
              <button
                type="button"
                onClick={room.forceResync}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold shrink-0"
                title="Tap to reconnect"
                aria-label="Reconnect"
              >
                <WifiOff className="w-3 h-3" />
                <RefreshCw className="w-3 h-3 animate-spin" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Direct Ping button on mobile title bar */}
            <button
              type="button"
              onClick={handlePingClue}
              disabled={!activeClue || pingCooldown}
              className={`p-1.5 rounded-lg border transition-colors ${
                pingCooldown
                  ? "bg-amber-100 border-amber-300 text-amber-700"
                  : "bg-amber-50 border-amber-300/90 text-amber-800 hover:bg-amber-100 active:bg-amber-200 disabled:opacity-40"
              }`}
              title={pingCooldown ? "Clue pinged" : "Ping teammates to this clue"}
              aria-label="Ping current clue"
            >
              <BellRing className="w-4 h-4" />
            </button>

            {/* Compact Players Pill */}
            <button
              type="button"
              onClick={() => setMobilePlayersOpen(true)}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-stone-100 hover:bg-stone-200/70 border border-stone-200 text-xs font-semibold text-stone-800"
              aria-label={`Players (${connectedPlayers.length} online)`}
            >
              <span className="flex -space-x-1.5">
                {connectedPlayers.slice(0, 3).map((p) => (
                  <span
                    key={p.id}
                    className="w-3.5 h-3.5 rounded-full ring-1 ring-white"
                    style={{ backgroundColor: p.color }}
                  />
                ))}
              </span>
              <span>{connectedPlayers.length}</span>
            </button>

            {/* Full Clue List Drawer */}
            <button
              type="button"
              onClick={() => setClueDrawerOpen(true)}
              className="p-1.5 rounded-lg text-stone-700 hover:bg-stone-100 active:bg-stone-200/70"
              title="All clues"
              aria-label="Open clue list"
            >
              <List className="w-5 h-5" />
            </button>

            {/* 3-Dot Overflow Menu (Title, Timer, Puzzles, QR, Ping, Rebus, Note, Profile, Keyboard) */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className={`p-1.5 rounded-lg transition-colors ${
                mobileMenuOpen
                  ? "bg-stone-200 text-stone-900"
                  : "text-stone-700 hover:bg-stone-100 active:bg-stone-200/70"
              }`}
              title="More options"
              aria-label="More options"
              aria-expanded={mobileMenuOpen}
            >
              <MoreVertical className="w-5 h-5" />
            </button>
          </div>
        </header>
      ) : (
        <header className="bg-white border-b border-stone-200 px-3 sm:px-4 h-12 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setPuzzleModalOpen(true)}
              className="flex items-center gap-1.5 px-2 py-1 -ml-1 rounded-lg hover:bg-stone-100 min-w-0 text-left"
              title="Switch or upload puzzle"
            >
              <FolderOpen className="w-4 h-4 text-stone-600 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-bold text-stone-900 truncate leading-tight">
                  {puzzle?.title ?? "Crossword LAN"}
                </div>
                {puzzle && (
                  <div className="text-[10px] text-stone-500 truncate leading-tight">
                    {puzzle.width}×{puzzle.height} · {progressPct}%
                    {puzzle.author ? ` · ${puzzle.author}` : ""}
                  </div>
                )}
              </div>
            </button>

            {puzzle?.note && (
              <button
                type="button"
                onClick={() => setNoteOpen((v) => !v)}
                className="p-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 shrink-0"
                title="Puzzle note"
                aria-label="Puzzle note"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Inline desktop viewport controls (never overlaid on top of the grid) */}
          <div className="flex items-center shrink-0">
            <ViewportControls
              compact={false}
              mode={viewport.mode}
              zoom={viewport.camera.zoom}
              maxZoom={viewport.metrics.maxZoom}
              showSectionJump={Boolean(puzzle && (puzzle.width >= 15 || puzzle.height >= 15))}
              onFit={viewport.setFitMode}
              onClueFocus={viewport.setClueMode}
              onZoomIn={() => viewport.zoomStep(1.3)}
              onZoomOut={() => viewport.zoomStep(1 / 1.3)}
              onFocusSection={viewport.focusSection}
            />
          </div>

          {/* Right utility controls */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Connection status badge when not connected */}
            {room.status !== "connected" && profile && (
              <button
                type="button"
                onClick={room.forceResync}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold"
                title="Tap to reconnect"
              >
                <WifiOff className="w-3 h-3" />
                <span className="hidden sm:inline">Reconnecting…</span>
                <RefreshCw className="w-3 h-3 animate-spin" />
              </button>
            )}

            {/* NYT Bridge indicator when host extension is connected */}
            {snapshot?.bridgeConnected && (
              <span
                className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold"
                title="Connected to host NYT Bridge extension"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>NYT Bridge</span>
              </span>
            )}

            {/* Timer pill (click Trophy when solved to re-open Champion recap) */}
            {snapshot && (
              <button
                type="button"
                onClick={() => {
                  if (snapshot.solved) {
                    room.forceResync();
                    setStatsOpen(true);
                  } else {
                    room.sendToggleTimer(!snapshot.timerRunning);
                  }
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-mono font-semibold ${
                  snapshot.solved
                    ? "bg-amber-100 border-amber-300 text-amber-900 hover:bg-amber-200/80"
                    : snapshot.timerRunning
                      ? "bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100"
                      : "bg-amber-50 border-amber-300 text-amber-800"
                }`}
                title={
                  snapshot.solved
                    ? "View Champions & Recap"
                    : snapshot.timerRunning
                      ? "Pause timer"
                      : "Resume timer"
                }
              >
                {snapshot.solved ? (
                  <Trophy className="w-3.5 h-3.5 text-amber-700" />
                ) : snapshot.timerRunning ? (
                  <Pause className="w-3 h-3" />
                ) : (
                  <Play className="w-3 h-3" />
                )}
                <span>{formatTimer(snapshot.timerSeconds)}</span>
              </button>
            )}

            {/* Desktop Stats / Champions button */}
            {snapshot && (
              <button
                type="button"
                onClick={() => {
                  room.forceResync();
                  setStatsOpen(true);
                }}
                className="p-1.5 rounded-lg border border-stone-200 bg-white text-amber-700 hover:bg-amber-50"
                title={snapshot.solved ? "Champions & Recap" : "Team Stats"}
                aria-label="Team Stats"
              >
                <Award className="w-4 h-4" />
              </button>
            )}

            {/* Desktop Check Puzzle button */}
            {puzzle?.hasSolutions && snapshot && !snapshot.solved && (
              <button
                type="button"
                onClick={room.sendCheckPuzzle}
                disabled={filledCount === 0}
                className="px-2 py-1 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1"
                title="Check Puzzle"
                aria-label="Check Puzzle"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Check</span>
              </button>
            )}

            {/* Desktop pencil & rebus quick buttons */}
            {!showVirtualKeyboard && (
              <>
                <button
                  type="button"
                  onClick={() => setPencilMode((p) => !p)}
                  className={`p-1.5 sm:px-2 sm:py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 ${
                    pencilMode
                      ? "bg-amber-300 border-amber-400 text-stone-950"
                      : "bg-white border-stone-200 text-stone-600 hover:bg-stone-50"
                  }`}
                  title="Pencil mode (shortcut: .)"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Pencil</span>
                </button>
                <button
                  type="button"
                  onClick={() => activeCell !== null && setRebusOpen(true)}
                  className="px-2 py-1 rounded-lg border border-stone-200 bg-white text-stone-600 hover:bg-stone-50 text-xs font-semibold hidden sm:inline-flex"
                  title="Rebus square (shortcut: Esc)"
                >
                  Rebus
                </button>
              </>
            )}

            {/* Toggle virtual keyboard */}
            <button
              type="button"
              onClick={toggleVirtualKeyboard}
              className={`p-1.5 rounded-lg border text-xs ${
                showVirtualKeyboard
                  ? "bg-sky-50 border-sky-300 text-sky-800"
                  : "bg-white border-stone-200 text-stone-500 hover:bg-stone-50"
              }`}
              title={
                showVirtualKeyboard
                  ? "Hide on-screen keyboard"
                  : "Show on-screen keyboard"
              }
              aria-label="Toggle on-screen keyboard"
            >
              <Keyboard className="w-4 h-4" />
            </button>

            {/* Share QR code */}
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800"
              title="Show Wi-Fi join QR code"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Join QR</span>
            </button>
          </div>
        </header>
      )}

      {/* Thin progress line */}
      <div className="h-0.5 w-full bg-stone-200 shrink-0">
        <div
          className={`h-full transition-all duration-300 ${
            snapshot?.solved ? "bg-amber-500" : "bg-sky-600"
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Top Player Strip (desktop only — mobile uses compact header pill) */}
      {!isMobileUi && clueIndex && (
        <PlayerStrip
          players={players}
          selfPlayerId={playerId}
          clueIndex={clueIndex}
          followingPlayerId={followingPlayerId}
          onJumpToPlayer={handleJumpToPlayer}
          onToggleFollow={handleToggleFollow}
          onEditSelf={() => setEditProfileOpen(true)}
        />
      )}

      {/* Main Workspace */}
      {puzzle && clueIndex ? (
        <main className="flex-1 min-h-0 flex flex-col lg:flex-row lg:gap-3 lg:p-3 overflow-hidden">
          {/* Grid Column */}
          <section className="flex-1 min-h-0 flex flex-col lg:max-w-[56%] xl:max-w-[54%]">
            {/* Desktop active clue bar sits above grid */}
            {!showVirtualKeyboard && (
              <div className="mb-2 shrink-0">
                <ClueBar
                  clue={activeClue}
                  popoverPlacement="below"
                  rounded={true}
                  showInlineActions={true}
                  onPrevClue={() => handleStepClue(-1)}
                  onNextClue={() => handleStepClue(1)}
                  onToggleDirection={handleToggleDirection}
                  onPingClue={handlePingClue}
                  onOpenClueDrawer={() => setClueDrawerOpen(true)}
                  showDrawerButton={true}
                  pingCooldown={pingCooldown}
                />
              </div>
            )}

            {/* Interactive Zoom/Pan Grid Stage */}
            <div className="relative flex-1 min-h-0 lg:rounded-xl lg:border lg:border-stone-200 overflow-hidden shadow-xs">
              {/* Floating non-shifting overlays (never change grid stage height) */}
              {followedPlayer && (
                <div className="absolute bottom-2 left-2 z-20 inline-flex items-center gap-2 rounded-full bg-sky-600/95 backdrop-blur text-white px-3 py-1 text-xs font-medium shadow-md">
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[140px]">
                    Following <strong>{followedPlayer.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFollowingPlayerId(null);
                      room.sendFollowing(null);
                    }}
                    className="px-1.5 py-0.5 rounded-full bg-white/20 hover:bg-white/30 text-[11px] font-semibold"
                  >
                    Stop
                  </button>
                </div>
              )}

              {noteOpen && puzzle.note && (
                <div className="absolute top-2 left-2 right-2 sm:right-auto sm:max-w-md z-30 rounded-xl bg-amber-50/95 backdrop-blur border border-amber-300 shadow-lg px-3 py-2 text-xs text-amber-950 flex items-start justify-between gap-2">
                  <p className="leading-relaxed whitespace-pre-line">{puzzle.note}</p>
                  <button
                    type="button"
                    onClick={() => setNoteOpen(false)}
                    className="p-0.5 text-amber-700 hover:bg-amber-100 rounded shrink-0"
                    aria-label="Close puzzle note"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {snapshot?.almostThere && !snapshot.solved && !almostThereDismissed && (
                <div
                  className={`absolute left-1/2 -translate-x-1/2 z-20 max-w-[95%] inline-flex items-center gap-1.5 rounded-full bg-amber-100/95 backdrop-blur border border-amber-300 pl-3 pr-1.5 py-1 text-xs font-semibold text-amber-950 shadow-md ${
                    followedPlayer ? "bottom-11" : "bottom-2"
                  }`}
                >
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span className="truncate sm:hidden">
                    Almost there! Something&apos;s off.
                  </span>
                  <span className="truncate hidden sm:inline">
                    Almost there! At least one letter doesn&apos;t match.
                  </span>
                  {puzzle.hasSolutions && (
                    <button
                      type="button"
                      onClick={() => {
                        room.sendCheckPuzzle();
                        setAlmostThereDismissed(true);
                      }}
                      className="px-2 py-0.5 rounded-full bg-amber-700 text-white hover:bg-amber-800 text-[11px] font-bold shrink-0"
                    >
                      Check
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAlmostThereDismissed(true)}
                    className="p-0.5 rounded-full text-amber-800 hover:bg-amber-200/80 shrink-0"
                    aria-label="Dismiss"
                    title="Dismiss"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {swipeIndicator && (
                <div
                  key={swipeIndicator.key}
                  className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 pointer-events-none rounded-full bg-stone-900/85 backdrop-blur-xs text-white px-3 py-1 text-xs font-bold tracking-wide shadow-md animate-swipe-pill"
                >
                  {swipeIndicator.dir === "across" ? "↔ Across" : "↕ Down"}
                </div>
              )}

              <Grid
                puzzle={puzzle}
                cells={cells}
                clueIndex={clueIndex}
                activeCell={activeCell}
                activeClue={activeClue}
                direction={direction}
                players={players}
                selfPlayerId={playerId}
                recentPulses={room.recentPulses}
                stageRef={viewport.stageRef}
                baseWidth={viewport.metrics.baseW}
                baseHeight={viewport.metrics.baseH}
                baseCellPx={viewport.metrics.baseCellPx}
                camera={viewport.camera}
                isInteracting={viewport.isInteracting}
                onSelectCell={handleSelectCell}
                onDoubleTapCell={(cellIdx) =>
                  viewport.handleDoubleTapAtCell(cellIdx)
                }
                hitTestCell={viewport.hitTestCell}
                onStagePointerDown={viewport.onStagePointerDown}
                onStagePointerMove={viewport.onStagePointerMove}
                endPointer={viewport.endPointer}
                onStagePointerCancel={viewport.onStagePointerCancel}
                onStageWheel={viewport.onStageWheel}
              />
            </div>

            {/* Mobile active clue bar sits directly above custom keyboard */}
            {showVirtualKeyboard && (
              <ClueBar
                clue={activeClue}
                popoverPlacement="above"
                rounded={false}
                showInlineActions={false}
                onPrevClue={() => handleStepClue(-1)}
                onNextClue={() => handleStepClue(1)}
                onToggleDirection={handleToggleDirection}
                onPingClue={handlePingClue}
                onOpenClueDrawer={() => setClueDrawerOpen(true)}
                showDrawerButton={false}
                pingCooldown={pingCooldown}
              />
            )}

            {/* Custom Mobile QWERTY Keyboard (pure letters + Backspace) */}
            {showVirtualKeyboard && (
              <MobileKeyboard
                onLetter={handleTypeLetter}
                onBackspace={handleBackspace}
              />
            )}
          </section>

          {/* Desktop Across / Down Clue Columns */}
          <aside className="hidden lg:flex flex-1 min-h-0 min-w-0">
            <DesktopClueColumns
              puzzle={puzzle}
              cells={cells}
              clueIndex={clueIndex}
              activeClue={activeClue}
              players={players}
              selfPlayerId={playerId}
              pings={room.pings}
              onSelectClue={handleSelectClue}
            />
          </aside>
        </main>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-stone-500 p-6">
          <div className="w-8 h-8 border-3 border-stone-300 border-t-sky-600 rounded-full animate-spin" />
          <p className="text-sm font-medium">
            {profile ? "Connecting to room…" : "Ready to join"}
          </p>
        </div>
      )}

      {/* Clue Ping Toast Stack */}
      <ToastStack
        pings={room.pings}
        onJumpToPing={handleJumpToPing}
        onDismissPing={room.dismissPing}
      />

      {/* Modals */}
      {(!profile || editProfileOpen) && (
        <JoinModal
          initialProfile={profile}
          dismissible={Boolean(profile)}
          onSubmit={handleProfileSubmit}
          onClose={() => setEditProfileOpen(false)}
        />
      )}

      <ShareModal open={shareOpen} onClose={() => setShareOpen(false)} />

      <PuzzleModal
        open={puzzleModalOpen}
        activePuzzleId={puzzle?.id ?? ""}
        filledCount={filledCount}
        onClose={() => setPuzzleModalOpen(false)}
      />

      <RebusModal
        open={rebusOpen}
        initialValue={activeCell !== null ? cells[activeCell]?.value ?? "" : ""}
        onConfirm={handleRebusConfirm}
        onClose={() => setRebusOpen(false)}
      />

      {puzzle && clueIndex && (
        <MobileClueDrawer
          open={clueDrawerOpen}
          onClose={() => setClueDrawerOpen(false)}
          puzzle={puzzle}
          cells={cells}
          clueIndex={clueIndex}
          activeClue={activeClue}
          players={players}
          selfPlayerId={playerId}
          pings={room.pings}
          onSelectClue={handleSelectClue}
        />
      )}

      {clueIndex && (
        <MobilePlayersModal
          open={mobilePlayersOpen}
          players={players}
          selfPlayerId={playerId}
          clueIndex={clueIndex}
          followingPlayerId={followingPlayerId}
          onJumpToPlayer={handleJumpToPlayer}
          onToggleFollow={handleToggleFollow}
          onEditSelf={() => setEditProfileOpen(true)}
          onClose={() => setMobilePlayersOpen(false)}
        />
      )}

      {puzzle && snapshot && (
        <MobileMoreMenu
          open={mobileMenuOpen}
          onClose={() => setMobileMenuOpen(false)}
          puzzleTitle={puzzle.title}
          puzzleDims={`${puzzle.width}×${puzzle.height}`}
          puzzleAuthor={puzzle.author}
          progressPct={progressPct}
          timerSeconds={snapshot.timerSeconds}
          timerRunning={snapshot.timerRunning}
          solved={snapshot.solved}
          hasActiveCell={activeCell !== null}
          hasPuzzleNote={Boolean(puzzle.note)}
          hasSolutions={Boolean(puzzle.hasSolutions)}
          canCheckPuzzle={filledCount > 0}
          showVirtualKeyboard={showVirtualKeyboard}
          onToggleTimer={() => room.sendToggleTimer(!snapshot.timerRunning)}
          onOpenPuzzles={() => setPuzzleModalOpen(true)}
          onOpenShare={() => setShareOpen(true)}
          onOpenStats={() => {
            room.forceResync();
            setStatsOpen(true);
          }}
          onCheckPuzzle={room.sendCheckPuzzle}
          onOpenRebus={() => activeCell !== null && setRebusOpen(true)}
          onToggleNote={() => setNoteOpen((v) => !v)}
          onEditProfile={() => setEditProfileOpen(true)}
          onToggleKeyboard={toggleVirtualKeyboard}
        />
      )}

      <RecapModal
        open={Boolean(room.solvedModalData) || statsOpen}
        solved={Boolean(room.solvedModalData || snapshot?.solved)}
        selfPlayerId={playerId}
        puzzleTitle={puzzle?.title ?? "Crossword"}
        elapsedSeconds={room.solvedModalData?.elapsedSeconds ?? snapshot?.timerSeconds ?? 0}
        stats={room.solvedModalData?.stats ?? snapshot?.stats ?? []}
        onClose={() => {
          room.dismissSolvedModal();
          setStatsOpen(false);
        }}
      />
    </div>
  );
};
