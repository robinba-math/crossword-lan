import {
  type ClueIndex,
  type PlayerPresence,
  getClueForCell,
  getClueLabel,
} from "@crossword-lan/shared";
import {
  Award,
  CheckCheck,
  Eye,
  EyeOff,
  FolderOpen,
  Info,
  Keyboard,
  Pause,
  Play,
  QrCode,
  Trophy,
  Type,
  User,
  Users,
  X,
} from "lucide-react";
import React, { useEffect } from "react";
import { formatTimer } from "../utils/storage";

interface MobilePlayersModalProps {
  open: boolean;
  players: PlayerPresence[];
  selfPlayerId: string | null;
  clueIndex: ClueIndex;
  followingPlayerId: string | null;
  onJumpToPlayer: (player: PlayerPresence) => void;
  onToggleFollow: (playerId: string) => void;
  onEditSelf: () => void;
  onClose: () => void;
}

export const MobilePlayersModal: React.FC<MobilePlayersModalProps> = ({
  open,
  players,
  selfPlayerId,
  clueIndex,
  followingPlayerId,
  onJumpToPlayer,
  onToggleFollow,
  onEditSelf,
  onClose,
}) => {
  if (!open) return null;

  const sorted = [...players].sort((a, b) => {
    if (a.id === selfPlayerId) return -1;
    if (b.id === selfPlayerId) return 1;
    if (a.connected !== b.connected) return a.connected ? -1 : 1;
    return b.lastActiveAt - a.lastActiveAt;
  });

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-stone-200 overflow-hidden max-h-[75dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-stone-700" />
            <h2 className="text-sm font-bold text-stone-900">
              Players ({players.filter((p) => p.connected).length} online)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-stone-400 hover:bg-stone-100"
            aria-label="Close players"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-2 overflow-y-auto flex flex-col gap-1">
          {sorted.map((p) => {
            const isSelf = p.id === selfPlayerId;
            const clue = getClueForCell(clueIndex, p.activeCell, p.direction);
            const clueLabel = getClueLabel(clue);
            const isFollowing = followingPlayerId === p.id;

            return (
              <div
                key={p.id}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                  isFollowing
                    ? "bg-sky-50 border-sky-300"
                    : p.connected
                      ? "bg-stone-50/70 border-stone-200/80"
                      : "bg-stone-50/40 border-stone-100 opacity-55"
                }`}
              >
                <button
                  type="button"
                  disabled={!isSelf && !p.connected}
                  onClick={() => {
                    if (isSelf) {
                      onClose();
                      onEditSelf();
                    } else {
                      onJumpToPlayer(p);
                      onClose();
                    }
                  }}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                >
                  <span
                    className="w-7 h-7 rounded-full text-xs font-bold text-white inline-flex items-center justify-center shrink-0"
                    style={{ backgroundColor: p.color }}
                  >
                    {p.initials.slice(0, 2)}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-stone-900 truncate">
                      {p.name}
                      {isSelf ? " (you)" : ""}
                    </div>
                    <div className="text-xs text-stone-500">
                      {p.connected
                        ? clueLabel
                          ? `On ${clueLabel}${isSelf ? " · Tap to edit" : " · Tap to jump"}`
                          : isSelf
                            ? "Tap to edit profile"
                            : "Connected"
                        : "Away"}
                    </div>
                  </div>
                </button>

                {!isSelf && p.connected && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleFollow(p.id);
                      onClose();
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0 ${
                      isFollowing
                        ? "bg-sky-600 text-white"
                        : "bg-white border border-stone-200 text-stone-700 hover:bg-stone-100"
                    }`}
                  >
                    {isFollowing ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Follow</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface MobileMoreMenuProps {
  open: boolean;
  onClose: () => void;
  puzzleTitle: string;
  puzzleDims: string;
  puzzleAuthor?: string;
  progressPct: number;
  timerSeconds: number;
  timerRunning: boolean;
  solved: boolean;
  hasActiveCell: boolean;
  hasPuzzleNote: boolean;
  hasSolutions: boolean;
  canCheckPuzzle: boolean;
  showVirtualKeyboard: boolean;
  onToggleTimer: () => void;
  onOpenPuzzles: () => void;
  onOpenShare: () => void;
  onOpenStats: () => void;
  onCheckPuzzle: () => void;
  onOpenRebus: () => void;
  onToggleNote: () => void;
  onEditProfile: () => void;
  onToggleKeyboard: () => void;
}

export const MobileMoreMenu: React.FC<MobileMoreMenuProps> = ({
  open,
  onClose,
  puzzleTitle,
  puzzleDims,
  puzzleAuthor,
  progressPct,
  timerSeconds,
  timerRunning,
  solved,
  hasActiveCell,
  hasPuzzleNote,
  hasSolutions,
  canCheckPuzzle,
  showVirtualKeyboard,
  onToggleTimer,
  onOpenPuzzles,
  onOpenShare,
  onOpenStats,
  onCheckPuzzle,
  onOpenRebus,
  onToggleNote,
  onEditProfile,
  onToggleKeyboard,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const itemCls =
    "w-full px-3.5 py-2.5 text-left text-sm font-medium text-stone-800 hover:bg-stone-100 active:bg-stone-100 disabled:opacity-40 flex items-center gap-2.5";

  return (
    <div className="fixed inset-0 z-40" onClick={onClose}>
      <div
        className="fixed top-12 right-2 z-50 w-64 rounded-2xl bg-white border border-stone-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Puzzle Summary & Timer */}
        <div className="px-3.5 py-3 bg-stone-50 border-b border-stone-200/80">
          <div className="text-sm font-bold text-stone-900 truncate">
            {puzzleTitle}
          </div>
          <div className="text-[11px] text-stone-500 truncate mt-0.5">
            {puzzleDims} · {progressPct}%
            {puzzleAuthor ? ` · ${puzzleAuthor}` : ""}
          </div>
          <button
            type="button"
            onClick={onToggleTimer}
            disabled={solved}
            className={`mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono font-semibold ${
              solved
                ? "bg-amber-100 border-amber-300 text-amber-900"
                : timerRunning
                  ? "bg-white border-stone-200 text-stone-800 hover:bg-stone-100"
                  : "bg-amber-50 border-amber-300 text-amber-900"
            }`}
          >
            {solved ? (
              <Trophy className="w-3.5 h-3.5 text-amber-700" />
            ) : timerRunning ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>{formatTimer(timerSeconds)}</span>
            {!solved && (
              <span className="font-sans font-normal text-stone-500 ml-1">
                {timerRunning ? "· Tap to pause" : "· Paused"}
              </span>
            )}
          </button>
        </div>

        {/* Actions */}
        <div className="py-1 divide-y divide-stone-100">
          <div>
            <button
              type="button"
              className={itemCls}
              onClick={() => {
                onClose();
                onOpenPuzzles();
              }}
            >
              <FolderOpen className="w-4 h-4 text-stone-500 shrink-0" />
              <span>Puzzles &amp; Import</span>
            </button>
            <button
              type="button"
              className={itemCls}
              onClick={() => {
                onClose();
                onOpenShare();
              }}
            >
              <QrCode className="w-4 h-4 text-stone-500 shrink-0" />
              <span>Invite / Join QR</span>
            </button>
          </div>

          <div>
            <button
              type="button"
              className={itemCls}
              onClick={() => {
                onClose();
                onOpenStats();
              }}
            >
              <Award className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{solved ? "Champions & Recap" : "Team Stats"}</span>
            </button>
            {hasSolutions && !solved && (
              <button
                type="button"
                className={itemCls}
                disabled={!canCheckPuzzle}
                onClick={() => {
                  onClose();
                  onCheckPuzzle();
                }}
              >
                <CheckCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Check Puzzle</span>
              </button>
            )}
            <button
              type="button"
              className={itemCls}
              disabled={!hasActiveCell}
              onClick={() => {
                onClose();
                onOpenRebus();
              }}
            >
              <Type className="w-4 h-4 text-stone-500 shrink-0" />
              <span>Enter Rebus Square</span>
            </button>
            {hasPuzzleNote && (
              <button
                type="button"
                className={itemCls}
                onClick={() => {
                  onClose();
                  onToggleNote();
                }}
              >
                <Info className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Puzzle Note</span>
              </button>
            )}
          </div>

          <div>
            <button
              type="button"
              className={itemCls}
              onClick={() => {
                onClose();
                onEditProfile();
              }}
            >
              <User className="w-4 h-4 text-stone-500 shrink-0" />
              <span>Edit My Profile</span>
            </button>
            <button
              type="button"
              className={itemCls}
              onClick={() => {
                onClose();
                onToggleKeyboard();
              }}
            >
              <Keyboard className="w-4 h-4 text-stone-500 shrink-0" />
              <span>
                {showVirtualKeyboard ? "Hide Keyboard" : "Show Keyboard"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
