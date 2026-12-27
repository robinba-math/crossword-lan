import { type Clue, getClueLabel } from "@crossword-lan/shared";
import {
  BellRing,
  ChevronLeft,
  ChevronRight,
  List,
  MoreHorizontal,
  X,
} from "lucide-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { renderFormattedClue } from "../utils/sanitize";

interface ClueBarProps {
  clue: Clue | null;
  popoverPlacement: "above" | "below";
  showInlineActions?: boolean;
  rounded?: boolean;
  onPrevClue: () => void;
  onNextClue: () => void;
  onToggleDirection: () => void;
  onPingClue: () => void;
  onOpenClueDrawer?: () => void;
  showDrawerButton?: boolean;
  pingCooldown?: boolean;
}

export const ClueBar: React.FC<ClueBarProps> = ({
  clue,
  popoverPlacement,
  showInlineActions = true,
  rounded = false,
  onPrevClue,
  onNextClue,
  onToggleDirection,
  onPingClue,
  onOpenClueDrawer,
  showDrawerButton = false,
  pingCooldown = false,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef(false);

  const [isTruncated, setIsTruncated] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // Reset popover whenever the active clue changes
  useEffect(() => {
    setExpanded(false);
  }, [clue?.direction, clue?.number, clue?.text]);

  // Measure single-line horizontal overflow without affecting layout width
  useLayoutEffect(() => {
    const check = () => {
      const el = textRef.current;
      setIsTruncated(Boolean(el && el.scrollWidth > el.clientWidth + 1));
    };
    check();

    const bar = barRef.current;
    if (!bar) return;
    const ro = new ResizeObserver(check);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [clue?.direction, clue?.number, clue?.text]);

  // Close popover on outside tap/click or Escape
  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('[data-mobile-keyboard="true"]')) {
        return;
      }
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExpanded(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [expanded]);

  const handlePointerDown = (e: React.PointerEvent) => {
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
    swipedRef.current = false;
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      swipedRef.current = true;
      if (dx < 0) onNextClue();
      else onPrevClue();
    }
  };

  return (
    <div ref={rootRef} className="relative w-full h-12 shrink-0 select-none">
      <div
        ref={barRef}
        className={`w-full h-full bg-sky-50/95 px-0.5 sm:px-1 flex items-center gap-0.5 overflow-hidden ${
          rounded
            ? "rounded-xl border border-sky-200 shadow-xs"
            : "border-y border-sky-200/90"
        }`}
      >
        <button
          type="button"
          onClick={onPrevClue}
          className="h-full w-10 sm:w-9 flex items-center justify-center rounded-lg text-sky-900 hover:bg-sky-200/60 active:bg-sky-200 shrink-0"
          title="Previous clue (Shift+Tab)"
          aria-label="Previous clue"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {/* Dedicated full-height direction switch button (14A / 14D) */}
        {clue && (
          <button
            type="button"
            onClick={onToggleDirection}
            className="h-full px-1.5 flex items-center justify-center shrink-0 rounded-lg hover:bg-sky-100/80 active:bg-sky-200/70"
            title="Switch Across/Down (Space)"
            aria-label={`Switch direction (currently ${getClueLabel(clue)})`}
          >
            <span className="px-2 py-1 rounded-md bg-sky-700 text-white text-xs sm:text-[13px] font-bold leading-none shadow-xs">
              {getClueLabel(clue)}
            </span>
          </button>
        )}

        {/* Dedicated full-height clue text track (tap expands full clue when truncated; swipe steps prev/next) */}
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onClick={() => {
            if (swipedRef.current) {
              swipedRef.current = false;
              return;
            }
            if (clue && isTruncated) {
              setExpanded((v) => !v);
            }
          }}
          className={`relative flex-1 min-w-0 h-full text-left px-1.5 rounded-lg flex items-center overflow-hidden ${
            clue && isTruncated
              ? "hover:bg-sky-100/80 active:bg-sky-200/60 cursor-pointer"
              : "cursor-default"
          }`}
          aria-expanded={clue && isTruncated ? expanded : undefined}
          aria-label={clue && isTruncated ? "Show full clue" : undefined}
          title={
            clue && isTruncated
              ? "Tap to show full clue, or swipe for next/prev clue"
              : "Swipe for next/prev clue"
          }
        >
          {clue ? (
            <span
              ref={textRef}
              className="flex-1 min-w-0 whitespace-nowrap overflow-hidden text-[13.5px] sm:text-base font-medium text-stone-900 leading-normal py-0.5"
              style={
                isTruncated
                  ? {
                      maskImage:
                        "linear-gradient(to right, black calc(100% - 36px), transparent calc(100% - 24px))",
                      WebkitMaskImage:
                        "linear-gradient(to right, black calc(100% - 36px), transparent calc(100% - 24px))",
                    }
                  : undefined
              }
            >
              {renderFormattedClue(clue.text)}
            </span>
          ) : (
            <span className="text-sm text-stone-500 whitespace-nowrap overflow-hidden">
              Select a square to begin
            </span>
          )}

          {clue && isTruncated && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 px-1.5 py-1 rounded-md bg-sky-200/95 text-sky-950 shadow-xs flex items-center justify-center"
            >
              <MoreHorizontal className="w-4 h-4" />
            </span>
          )}
        </button>

        {/* Desktop/inline compact actions */}
        {showInlineActions && (
          <>
            {clue && (
              <button
                type="button"
                onClick={onPingClue}
                disabled={pingCooldown}
                className={`p-1.5 rounded-lg shrink-0 transition-colors ${
                  pingCooldown
                    ? "bg-amber-100 text-amber-700"
                    : "bg-white/90 text-amber-800 border border-amber-300 hover:bg-amber-50 active:bg-amber-100"
                }`}
                title="Ping teammates to look at this clue"
                aria-label="Ping teammates to this clue"
              >
                <BellRing className="w-3.5 h-3.5" />
              </button>
            )}

            {showDrawerButton && onOpenClueDrawer && (
              <button
                type="button"
                onClick={onOpenClueDrawer}
                className="lg:hidden p-1.5 rounded-lg bg-white/90 border border-sky-200 text-sky-900 hover:bg-sky-100 shrink-0"
                title="All clues"
                aria-label="Open full clue list"
              >
                <List className="w-4 h-4" />
              </button>
            )}
          </>
        )}

        <button
          type="button"
          onClick={onNextClue}
          className="h-full w-12 sm:w-9 flex items-center justify-center rounded-lg bg-sky-100/80 sm:bg-transparent text-sky-950 hover:bg-sky-200/70 active:bg-sky-300/70 shrink-0"
          title="Next clue (Tab)"
          aria-label="Next clue"
        >
          <ChevronRight className="w-6 h-6 sm:w-5 sm:h-5" />
        </button>
      </div>

      {/* Floating full-clue popover (never shifts vertical layout) */}
      {expanded && clue && (
        <div
          className={`absolute left-1.5 right-1.5 z-30 rounded-xl bg-white border border-sky-300 shadow-xl px-3 py-2.5 flex items-start gap-2 ${
            popoverPlacement === "above"
              ? "bottom-full mb-1.5"
              : "top-full mt-1.5"
          }`}
        >
          <span className="px-1.5 py-0.5 rounded bg-sky-700 text-white text-[11px] font-bold shrink-0 mt-0.5">
            {getClueLabel(clue)}
          </span>
          <p className="text-sm sm:text-base text-stone-900 leading-snug flex-1">
            {renderFormattedClue(clue.text)}
          </p>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="p-1 -m-1 rounded-md text-stone-400 hover:text-stone-700 hover:bg-stone-100 shrink-0"
            aria-label="Close full clue"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
