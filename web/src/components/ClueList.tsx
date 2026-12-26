import {
  type CellState,
  type Clue,
  type ClueIndex,
  type CluePing,
  type Direction,
  type PlayerPresence,
  type PuzzleMeta,
  clueKey,
  getClueForCell,
  isClueFilled,
} from "@crossword-lan/shared";
import { X } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { renderFormattedClue } from "../utils/sanitize";

interface ClueColumnProps {
  title: string;
  direction: Direction;
  clues: Clue[];
  cells: CellState[];
  activeClueKey: string | null;
  relatedClueKeys: Set<string>;
  pingedClueKeys: Set<string>;
  playersByClueKey: Map<string, PlayerPresence[]>;
  onSelectClue: (clue: Clue) => void;
}

const ClueColumn: React.FC<ClueColumnProps> = ({
  title,
  clues,
  cells,
  activeClueKey,
  relatedClueKeys,
  pingedClueKeys,
  playersByClueKey,
  onSelectClue,
}) => {
  const activeItemRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (activeItemRef.current) {
      activeItemRef.current.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, [activeClueKey]);

  return (
    <div className="flex flex-col min-h-0 flex-1 bg-white border border-stone-200/90 rounded-xl overflow-hidden shadow-xs">
      <div className="px-3.5 py-2.5 border-b border-stone-200 bg-stone-50/90 flex items-center justify-between shrink-0">
        <h2 className="text-sm font-bold uppercase tracking-wider text-stone-700">
          {title}
        </h2>
        <span className="text-xs text-stone-400 font-medium">
          {clues.filter((c) => isClueFilled(c, cells)).length}/{clues.length}
        </span>
      </div>
      <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
        {clues.map((clue) => {
          const key = clueKey(clue.direction, clue.number);
          const isActive = activeClueKey === key;
          const isRelated = relatedClueKeys.has(key);
          const isPinged = pingedClueKeys.has(key);
          const filled = isClueFilled(clue, cells);
          const teammates = playersByClueKey.get(key) ?? [];

          return (
            <button
              key={key}
              ref={isActive ? activeItemRef : undefined}
              type="button"
              onClick={() => onSelectClue(clue)}
              className={`w-full text-left px-3.5 py-2.5 text-[15px] xl:text-base flex items-start gap-2.5 transition-colors ${
                isActive
                  ? "bg-sky-100/90 border-l-4 border-l-sky-600 pl-2.5"
                  : isRelated
                    ? "bg-amber-50/90 border-l-4 border-l-amber-400 pl-2.5"
                    : "hover:bg-stone-50"
              }`}
            >
              <span
                className={`font-bold text-sm w-7 shrink-0 pt-0.5 text-right ${
                  filled && !isActive ? "text-stone-400" : "text-stone-700"
                }`}
              >
                {clue.number}
              </span>
              <span
                className={`flex-1 leading-snug ${
                  filled && !isActive
                    ? "text-stone-400 line-through decoration-stone-300"
                    : "text-stone-800"
                }`}
              >
                {renderFormattedClue(clue.text)}
              </span>

              <div className="flex items-center gap-1 shrink-0 pt-0.5">
                {isPinged && (
                  <span
                    className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-amber-500 text-white text-[10px] font-bold animate-ping-beacon"
                    title="Teammate pinged this clue"
                  >
                    ?
                  </span>
                )}
                {teammates.map((p) => (
                  <span
                    key={p.id}
                    className="w-2.5 h-2.5 rounded-full ring-1 ring-white"
                    style={{ backgroundColor: p.color }}
                    title={`${p.name} is on this clue`}
                  />
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface ClueListProps {
  puzzle: PuzzleMeta;
  cells: CellState[];
  clueIndex: ClueIndex;
  activeClue: Clue | null;
  players: PlayerPresence[];
  selfPlayerId: string | null;
  pings: CluePing[];
  onSelectClue: (clue: Clue) => void;
}

export const DesktopClueColumns: React.FC<ClueListProps> = ({
  puzzle,
  cells,
  clueIndex,
  activeClue,
  players,
  selfPlayerId,
  pings,
  onSelectClue,
}) => {
  const activeClueKey = activeClue
    ? clueKey(activeClue.direction, activeClue.number)
    : null;

  const relatedClueKeys = useMemo(() => {
    const set = new Set<string>();
    for (const ref of activeClue?.relatedClues ?? []) {
      set.add(clueKey(ref.direction, ref.number));
    }
    return set;
  }, [activeClue]);

  const pingedClueKeys = useMemo(() => {
    const set = new Set<string>();
    for (const ping of pings) {
      set.add(clueKey(ping.direction, ping.clueNumber));
    }
    return set;
  }, [pings]);

  const playersByClueKey = useMemo(() => {
    const map = new Map<string, PlayerPresence[]>();
    for (const p of players) {
      if (p.id === selfPlayerId || !p.connected || p.activeCell === null) continue;
      const c = getClueForCell(clueIndex, p.activeCell, p.direction);
      if (!c) continue;
      const key = clueKey(c.direction, c.number);
      const list = map.get(key) ?? [];
      list.push(p);
      map.set(key, list);
    }
    return map;
  }, [players, selfPlayerId, clueIndex]);

  return (
    <div className="flex gap-2.5 h-full min-h-0">
      <ClueColumn
        title="Across"
        direction="across"
        clues={puzzle.clues.across}
        cells={cells}
        activeClueKey={activeClueKey}
        relatedClueKeys={relatedClueKeys}
        pingedClueKeys={pingedClueKeys}
        playersByClueKey={playersByClueKey}
        onSelectClue={onSelectClue}
      />
      <ClueColumn
        title="Down"
        direction="down"
        clues={puzzle.clues.down}
        cells={cells}
        activeClueKey={activeClueKey}
        relatedClueKeys={relatedClueKeys}
        pingedClueKeys={pingedClueKeys}
        playersByClueKey={playersByClueKey}
        onSelectClue={onSelectClue}
      />
    </div>
  );
};

interface MobileClueDrawerProps extends ClueListProps {
  open: boolean;
  onClose: () => void;
}

export const MobileClueDrawer: React.FC<MobileClueDrawerProps> = ({
  open,
  onClose,
  puzzle,
  cells,
  clueIndex,
  activeClue,
  players,
  selfPlayerId,
  pings,
  onSelectClue,
}) => {
  const [tab, setTab] = useState<Direction>(activeClue?.direction ?? "across");
  const activeItemRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open && activeClue) {
      setTab(activeClue.direction);
    }
  }, [open, activeClue]);

  const activeClueKey = activeClue
    ? clueKey(activeClue.direction, activeClue.number)
    : null;

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      activeItemRef.current?.scrollIntoView({
        block: "center",
        behavior: "auto",
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [open, tab, activeClueKey]);

  const relatedClueKeys = useMemo(() => {
    const set = new Set<string>();
    for (const ref of activeClue?.relatedClues ?? []) {
      set.add(clueKey(ref.direction, ref.number));
    }
    return set;
  }, [activeClue]);

  const pingedClueKeys = useMemo(() => {
    const set = new Set<string>();
    for (const ping of pings) {
      set.add(clueKey(ping.direction, ping.clueNumber));
    }
    return set;
  }, [pings]);

  const playersByClueKey = useMemo(() => {
    const map = new Map<string, PlayerPresence[]>();
    for (const p of players) {
      if (p.id === selfPlayerId || !p.connected || p.activeCell === null) continue;
      const c = getClueForCell(clueIndex, p.activeCell, p.direction);
      if (!c) continue;
      const key = clueKey(c.direction, c.number);
      const list = map.get(key) ?? [];
      list.push(p);
      map.set(key, list);
    }
    return map;
  }, [players, selfPlayerId, clueIndex]);

  if (!open) return null;

  const list = tab === "across" ? puzzle.clues.across : puzzle.clues.down;

  return (
    <div className="fixed inset-0 z-40 flex flex-col justify-end bg-black/40 backdrop-blur-[1px]">
      <div className="flex-1" onClick={onClose} />
      <div className="h-[72dvh] bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200">
          <div className="flex items-center gap-1 bg-stone-100 rounded-lg p-1">
            <button
              type="button"
              onClick={() => setTab("across")}
              className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
                tab === "across"
                  ? "bg-white text-stone-900 shadow-xs"
                  : "text-stone-500"
              }`}
            >
              Across ({puzzle.clues.across.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("down")}
              className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
                tab === "down"
                  ? "bg-white text-stone-900 shadow-xs"
                  : "text-stone-500"
              }`}
            >
              Down ({puzzle.clues.down.length})
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-stone-500 hover:bg-stone-100"
            aria-label="Close clue list"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
          {list.map((clue) => {
            const key = clueKey(clue.direction, clue.number);
            const isActive = activeClueKey === key;
            const isRelated = relatedClueKeys.has(key);
            const isPinged = pingedClueKeys.has(key);
            const filled = isClueFilled(clue, cells);
            const teammates = playersByClueKey.get(key) ?? [];

            return (
              <button
                key={key}
                ref={isActive ? activeItemRef : undefined}
                type="button"
                onClick={() => {
                  onSelectClue(clue);
                  onClose();
                }}
                className={`w-full text-left px-4 py-3 text-sm flex items-start gap-3 ${
                  isActive
                    ? "bg-sky-50 border-l-4 border-l-sky-600 pl-3"
                    : isRelated
                      ? "bg-amber-50/80"
                      : "active:bg-stone-100"
                }`}
              >
                <span
                  className={`font-bold text-xs w-6 shrink-0 pt-0.5 text-right ${
                    filled && !isActive ? "text-stone-400" : "text-stone-700"
                  }`}
                >
                  {clue.number}
                </span>
                <span
                  className={`flex-1 leading-snug ${
                    filled && !isActive
                      ? "text-stone-400 line-through"
                      : "text-stone-900"
                  }`}
                >
                  {renderFormattedClue(clue.text)}
                </span>
                <div className="flex items-center gap-1 shrink-0 pt-0.5">
                  {isPinged && (
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-amber-500 text-white text-[10px] font-bold animate-ping-beacon">
                      ?
                    </span>
                  )}
                  {teammates.map((p) => (
                    <span
                      key={p.id}
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: p.color }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
