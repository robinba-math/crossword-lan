import {
  type ClueIndex,
  type PlayerPresence,
  getClueForCell,
  getClueLabel,
} from "@crossword-lan/shared";
import { Eye, EyeOff } from "lucide-react";
import React from "react";

interface PlayerStripProps {
  players: PlayerPresence[];
  selfPlayerId: string | null;
  clueIndex: ClueIndex;
  followingPlayerId: string | null;
  onJumpToPlayer: (player: PlayerPresence) => void;
  onToggleFollow: (playerId: string) => void;
  onEditSelf: () => void;
}

export const PlayerStrip: React.FC<PlayerStripProps> = ({
  players,
  selfPlayerId,
  clueIndex,
  followingPlayerId,
  onJumpToPlayer,
  onToggleFollow,
  onEditSelf,
}) => {
  // Show self first, then connected teammates, then recently disconnected teammates
  const sorted = [...players].sort((a, b) => {
    if (a.id === selfPlayerId) return -1;
    if (b.id === selfPlayerId) return 1;
    if (a.connected !== b.connected) return a.connected ? -1 : 1;
    return b.lastActiveAt - a.lastActiveAt;
  });

  if (sorted.length === 0) {
    return <div className="w-full h-9 bg-white border-b border-stone-200 shrink-0" />;
  }

  return (
    <div className="w-full h-9 bg-white border-b border-stone-200 px-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
      {sorted.map((p) => {
        const isSelf = p.id === selfPlayerId;
        const clue = getClueForCell(clueIndex, p.activeCell, p.direction);
        const clueLabel = getClueLabel(clue);
        const isFollowing = followingPlayerId === p.id;

        return (
          <div
            key={p.id}
            className={`inline-flex items-center rounded-full border text-xs shrink-0 transition-all ${
              isFollowing
                ? "bg-sky-50 border-sky-400 shadow-xs"
                : isSelf
                  ? "bg-stone-100 border-stone-300"
                  : p.connected
                    ? "bg-white border-stone-200 hover:border-stone-300"
                    : "bg-stone-50 border-stone-200 opacity-50"
            }`}
          >
            <button
              type="button"
              onClick={() => (isSelf ? onEditSelf() : onJumpToPlayer(p))}
              disabled={!isSelf && !p.connected}
              className="flex items-center gap-1.5 pl-1.5 pr-2 py-1"
              title={
                isSelf
                  ? "Edit your name & color"
                  : p.connected
                    ? `Jump to ${p.name}${clueLabel ? ` (${clueLabel})` : ""}`
                    : `${p.name} is offline`
              }
            >
              <span
                className="w-4 h-4 rounded-full text-[9px] font-bold text-white inline-flex items-center justify-center shrink-0"
                style={{ backgroundColor: p.color }}
              >
                {p.initials.slice(0, 2)}
              </span>
              <span className="font-medium text-stone-800 max-w-[84px] truncate">
                {p.name}
                {isSelf ? " (you)" : ""}
              </span>
              {clueLabel && p.connected && (
                <span className="text-[11px] font-semibold text-stone-500">
                  · {clueLabel}
                </span>
              )}
              {!p.connected && (
                <span className="text-[10px] text-stone-400">away</span>
              )}
            </button>

            {!isSelf && p.connected && (
              <button
                type="button"
                onClick={() => onToggleFollow(p.id)}
                className={`pr-2 pl-1 py-1 border-l rounded-r-full transition-colors ${
                  isFollowing
                    ? "border-sky-300 text-sky-700 hover:bg-sky-100"
                    : "border-stone-200 text-stone-400 hover:text-stone-700 hover:bg-stone-50"
                }`}
                title={isFollowing ? `Stop following ${p.name}` : `Follow ${p.name}'s cursor`}
                aria-label={isFollowing ? `Stop following ${p.name}` : `Follow ${p.name}`}
              >
                {isFollowing ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
};
