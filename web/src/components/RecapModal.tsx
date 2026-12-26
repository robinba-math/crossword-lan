import type { PlayerStats } from "@crossword-lan/shared";
import { Award, Clock, Crown, Sparkles, X } from "lucide-react";
import React, { useMemo } from "react";
import { formatTimer } from "../utils/storage";
import { FireworksCanvas } from "./FireworksCanvas";

interface RecapModalProps {
  open: boolean;
  solved?: boolean;
  selfPlayerId?: string | null;
  puzzleTitle: string;
  elapsedSeconds: number;
  stats: PlayerStats[];
  onClose: () => void;
}

interface SuperlativeBadge {
  label: string;
  tone: string;
}

export const RecapModal: React.FC<RecapModalProps> = ({
  open,
  solved = true,
  selfPlayerId = null,
  puzzleTitle,
  elapsedSeconds,
  stats,
  onClose,
}) => {
  const { sorted, champions, badgesByPlayer } = useMemo(() => {
    const ordered = [...stats].sort(
      (a, b) =>
        (b.score ?? 0) - (a.score ?? 0) ||
        (b.finalSquaresOwned ?? 0) - (a.finalSquaresOwned ?? 0) ||
        (b.wordsCompleted ?? 0) - (a.wordsCompleted ?? 0) ||
        (b.cellsFilled ?? 0) - (a.cellsFilled ?? 0)
    );

    const topScore = ordered[0]?.score ?? 0;
    const champs =
      topScore > 0 ? ordered.filter((p) => (p.score ?? 0) === topScore) : [];

    const badges = new Map<string, SuperlativeBadge[]>();
    const addBadge = (playerId: string, badge: SuperlativeBadge) => {
      const list = badges.get(playerId) ?? [];
      list.push(badge);
      badges.set(playerId, list);
    };

    const maxOf = (
      fn: (p: PlayerStats) => number,
      minThreshold: number
    ): PlayerStats[] => {
      let best = minThreshold - 1;
      for (const p of ordered) {
        const v = fn(p);
        if (v > best) best = v;
      }
      if (best < minThreshold) return [];
      return ordered.filter((p) => fn(p) === best);
    };

    for (const p of ordered) {
      if (p.solvedFinalCell) {
        addBadge(p.playerId, {
          label: "Closer",
          tone: "bg-emerald-100 text-emerald-800 border-emerald-200",
        });
      }
    }
    for (const p of maxOf((x) => x.wordsCompleted ?? 0, 2)) {
      addBadge(p.playerId, {
        label: "Word Finisher",
        tone: "bg-sky-100 text-sky-800 border-sky-200",
      });
    }
    for (const p of maxOf((x) => x.assists ?? 0, 2)) {
      addBadge(p.playerId, {
        label: "Top Wingman",
        tone: "bg-violet-100 text-violet-800 border-violet-200",
      });
    }
    for (const p of maxOf((x) => x.teammateOverwrites ?? 0, 2)) {
      addBadge(p.playerId, {
        label: "Fact Checker",
        tone: "bg-amber-100 text-amber-900 border-amber-200",
      });
    }
    for (const p of maxOf((x) => x.erases ?? 0, 3)) {
      addBadge(p.playerId, {
        label: "Serial Eraser",
        tone: "bg-rose-100 text-rose-800 border-rose-200",
      });
    }
    for (const p of maxOf((x) => x.pingsSent ?? 0, 2)) {
      addBadge(p.playerId, {
        label: "Town Crier",
        tone: "bg-orange-100 text-orange-800 border-orange-200",
      });
    }

    return { sorted: ordered, champions: champs, badgesByPlayer: badges };
  }, [stats]);

  if (!open) return null;

  const champIds = new Set(champions.map((c) => c.playerId));
  const isSelfChampion = solved && Boolean(selfPlayerId && champIds.has(selfPlayerId));
  const isTie = champions.length > 1;
  const isSolo = sorted.length === 1;
  const selfIndex = selfPlayerId
    ? sorted.findIndex((p) => p.playerId === selfPlayerId)
    : -1;
  const selfStats = selfIndex >= 0 ? sorted[selfIndex]! : null;
  const selfBadges = selfStats
    ? (badgesByPlayer.get(selfStats.playerId) ?? [])
    : [];
  const coChampions = champions.filter((c) => c.playerId !== selfPlayerId);
  const winnerBadges =
    champions.length === 1
      ? (badgesByPlayer.get(champions[0]!.playerId) ?? [])
      : [];

  const champHeading =
    !solved
      ? isTie
        ? "Co-Leaders"
        : "Current Leader"
      : isTie
        ? "Co-Champions"
        : isSolo
          ? "Solo Champion"
          : "Crossword Champion";

  return (
    <>
      <FireworksCanvas active={isSelfChampion} />
      <div
        className="fixed inset-0 z-50 bg-stone-950/55 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={onClose}
      >
        <div
          className={`w-full max-w-md bg-white rounded-2xl border overflow-hidden max-h-[90dvh] flex flex-col ${
            isSelfChampion
              ? "border-amber-400/90 ring-2 ring-amber-400/90 shadow-[0_0_50px_rgba(251,191,36,0.4)] animate-champion-pop"
              : "border-stone-200 shadow-2xl"
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {isSelfChampion ? (
            <div className="px-5 py-6 text-center relative shrink-0 bg-gradient-to-br from-stone-950 via-amber-950 to-stone-900 text-white">
              <button
                type="button"
                onClick={onClose}
                className="absolute top-3 right-3 p-1.5 rounded-full bg-white/15 text-amber-100 hover:bg-white/25"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-300 via-yellow-400 to-amber-500 text-amber-950 shadow-lg flex items-center justify-center mx-auto mb-3 animate-crown-float">
                <Crown className="w-8 h-8" />
              </div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                Puzzle Solved!
              </div>
              <h2 className="text-2xl font-black text-white mt-0.5 leading-tight">
                {isSolo
                  ? "Solo Champion!"
                  : isTie
                    ? "You're Co-Champion!"
                    : "You're the Champion!"}
              </h2>
              <p className="text-xs font-medium text-amber-100/90 mt-1">
                {isTie
                  ? `Tied for #1 with ${coChampions.map((c) => c.name).join(" & ")} · ${selfStats?.score ?? 0} pts`
                  : `You topped the board with ${selfStats?.score ?? 0} pts — take a bow!`}
              </p>
              <p className="text-xs text-stone-300 mt-1.5 truncate">
                {puzzleTitle}
              </p>
              <div className="inline-flex items-center gap-1.5 mt-2.5 px-3 py-1 rounded-full bg-amber-400 text-stone-950 text-xs font-mono font-bold shadow-xs">
                <Clock className="w-3.5 h-3.5" />
                <span>{formatTimer(elapsedSeconds)}</span>
              </div>
              {selfBadges.length > 0 && (
                <div className="flex flex-wrap justify-center gap-1.5 mt-3">
                  {selfBadges.map((b) => (
                    <span
                      key={b.label}
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border leading-none ${b.tone}`}
                    >
                      {b.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div
              className={`px-5 py-5 text-center relative shrink-0 ${
                solved
                  ? "bg-gradient-to-br from-amber-400 via-yellow-300 to-amber-200"
                  : "bg-gradient-to-br from-sky-100 via-sky-50 to-stone-100 border-b border-stone-200"
              }`}
            >
              <button
                type="button"
                onClick={onClose}
                className="absolute top-3 right-3 p-1.5 rounded-full bg-white/70 text-stone-700 hover:bg-white"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>

              {solved ? (
                <Sparkles className="w-8 h-8 text-amber-900 mx-auto mb-1.5" />
              ) : (
                <Award className="w-8 h-8 text-sky-700 mx-auto mb-1.5" />
              )}
              <h2 className="text-xl font-extrabold text-stone-900">
                {solved ? "Puzzle Solved!" : "Team Stats"}
              </h2>
              <p className="text-sm font-medium text-stone-700 mt-0.5 truncate">
                {puzzleTitle}
              </p>
              <div className="inline-flex items-center gap-1.5 mt-2.5 px-3 py-1 rounded-full bg-stone-900 text-amber-300 text-xs font-mono font-bold">
                <Clock className="w-3.5 h-3.5" />
                <span>{formatTimer(elapsedSeconds)}</span>
              </div>
            </div>
          )}

          <div className="p-4 overflow-y-auto flex flex-col gap-3">
            {/* Winner Announcement Banner (for non-champions when solved) */}
            {solved && !isSelfChampion && champions.length > 0 && (
              <div className="rounded-xl bg-amber-50 border border-amber-300/90 px-3.5 py-3 flex flex-col gap-2.5">
                <div className="flex items-center gap-3">
                  <div className="relative flex -space-x-2 shrink-0">
                    {champions.slice(0, 3).map((c) => (
                      <span
                        key={c.playerId}
                        className="w-10 h-10 rounded-full text-sm font-bold text-white inline-flex items-center justify-center ring-2 ring-amber-300 shadow-xs"
                        style={{ backgroundColor: c.color }}
                      >
                        {c.initials}
                      </span>
                    ))}
                    <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-amber-400 text-amber-950 flex items-center justify-center ring-2 ring-amber-50 shadow-xs">
                      <Crown className="w-3 h-3" />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                      {champHeading}
                    </div>
                    <div className="text-sm font-extrabold text-stone-900 leading-snug">
                      {isTie
                        ? `${champions.map((c) => c.name).join(" & ")} are Co-Champions!`
                        : `${champions[0]!.name} is the Crossword Champion!`}
                    </div>
                    {winnerBadges.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {winnerBadges.slice(0, 3).map((b) => (
                          <span
                            key={b.label}
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border leading-none ${b.tone}`}
                          >
                            {b.label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-extrabold text-amber-900 leading-none">
                      {champions[0]!.score ?? 0}
                    </div>
                    <div className="text-[10px] font-semibold uppercase text-amber-700 mt-0.5">
                      pts
                    </div>
                  </div>
                </div>

                {selfStats && (
                  <div className="pt-2 border-t border-amber-200/80 flex flex-wrap items-center justify-between gap-1.5 text-xs text-stone-700">
                    <span>
                      You finished{" "}
                      <strong className="text-stone-900">
                        #{selfIndex + 1}
                      </strong>{" "}
                      ({selfStats.score ?? 0} pts)
                    </span>
                    {selfBadges.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {selfBadges.slice(0, 2).map((b) => (
                          <span
                            key={b.label}
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border leading-none ${b.tone}`}
                          >
                            {b.label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Mid-puzzle Current Leader Spotlight */}
            {!solved && champions.length > 0 && (
              <div className="rounded-xl bg-amber-50 border border-amber-300/90 px-3.5 py-3 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-400 text-amber-950 flex items-center justify-center shrink-0 shadow-xs">
                  <Crown className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                    {champHeading}
                  </div>
                  <div className="text-base font-extrabold text-stone-900 truncate">
                    {champions.map((c) => c.name).join(" & ")}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-lg font-extrabold text-amber-900 leading-none">
                    {champions[0]!.score ?? 0}
                  </div>
                  <div className="text-[10px] font-semibold uppercase text-amber-700 mt-0.5">
                    pts
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-stone-500 px-0.5">
              <span>Leaderboard</span>
              <span className="font-normal normal-case text-stone-400">
                Owned×2 · Words×5 · Assists×4 · Fixes×1 − Erased×0.5
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {sorted.map((s, idx) => {
                const isChamp = champIds.has(s.playerId);
                const isSelf = Boolean(selfPlayerId && s.playerId === selfPlayerId);
                const pBadges = badgesByPlayer.get(s.playerId) ?? [];

                return (
                  <div
                    key={s.playerId}
                    className={`rounded-xl border px-3 py-2.5 flex flex-col gap-2 ${
                      isChamp
                        ? "bg-amber-50/40 border-amber-300/80"
                        : "bg-stone-50/80 border-stone-200/80"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 text-xs font-bold text-stone-400 text-center shrink-0">
                        {isChamp ? (
                          <Crown className="w-3.5 h-3.5 text-amber-600 mx-auto" />
                        ) : (
                          idx + 1
                        )}
                      </span>
                      <span
                        className="w-7 h-7 rounded-full text-xs font-bold text-white inline-flex items-center justify-center shrink-0"
                        style={{ backgroundColor: s.color }}
                      >
                        {s.initials}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-sm text-stone-900 truncate leading-tight">
                            {s.name}
                          </span>
                          {isSelf && (
                            <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200 leading-none shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        {pBadges.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {pBadges.slice(0, 3).map((b) => (
                              <span
                                key={b.label}
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border leading-none ${b.tone}`}
                              >
                                {b.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-sm font-extrabold text-stone-900">
                          {s.score ?? 0}
                        </span>
                        <span className="text-[10px] text-stone-400 ml-0.5">
                          pts
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-6 gap-1 pt-1.5 border-t border-stone-200/70 text-center">
                      <div>
                        <div className="text-xs font-bold text-stone-900">
                          {s.finalSquaresOwned ?? 0}
                        </div>
                        <div className="text-[9px] text-stone-400">owned</div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-stone-900">
                          {s.wordsCompleted ?? 0}
                        </div>
                        <div className="text-[9px] text-stone-400">words</div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-stone-900">
                          {s.assists ?? 0}
                        </div>
                        <div className="text-[9px] text-stone-400">assists</div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-stone-900">
                          {s.erases ?? 0}
                        </div>
                        <div className="text-[9px] text-stone-400">erased</div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-stone-900">
                          {s.overwrites ?? 0}
                        </div>
                        <div className="text-[9px] text-stone-400">edited</div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-stone-900">
                          {s.pingsSent ?? 0}
                        </div>
                        <div className="text-[9px] text-stone-400">pings</div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {sorted.length === 0 && (
                <p className="text-xs text-stone-400 text-center py-4">
                  Start filling squares to build the leaderboard.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full mt-1 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-semibold hover:bg-stone-800 shrink-0"
            >
              {solved ? "Admire the Grid" : "Back to Puzzle"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
