import { Crosshair, Grid2x2, Maximize2, Minus, Plus } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import type { CameraMode, SectionAnchor } from "../hooks/useGridViewport";

interface ViewportControlsProps {
  compact?: boolean;
  mode: CameraMode;
  zoom: number;
  maxZoom: number;
  showSectionJump: boolean;
  onFit: () => void;
  onClueFocus: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFocusSection: (section: SectionAnchor) => void;
}

export const ViewportControls: React.FC<ViewportControlsProps> = ({
  compact = false,
  mode,
  zoom,
  maxZoom,
  showSectionJump,
  onFit,
  onClueFocus,
  onZoomIn,
  onZoomOut,
  onFocusSection,
}) => {
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sectionsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setSectionsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSectionsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [sectionsOpen]);

  // Mobile compact mode: strictly a clean segmented Fit | Clue pill (rely on pinch + double-tap for zoom)
  if (compact) {
    return (
      <div className="inline-flex items-center gap-0.5 rounded-full bg-stone-100 border border-stone-200 p-0.5 text-xs shrink-0">
        <button
          type="button"
          onClick={onFit}
          className={`flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition-colors ${
            mode === "fit"
              ? "bg-stone-900 text-white shadow-xs"
              : "text-stone-600 hover:text-stone-900"
          }`}
          title="Fit full board"
          aria-pressed={mode === "fit"}
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span>Fit</span>
        </button>
        <button
          type="button"
          onClick={onClueFocus}
          className={`flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition-colors ${
            mode === "clue"
              ? "bg-sky-600 text-white shadow-xs"
              : "text-stone-600 hover:text-stone-900"
          }`}
          title="Clue-centered auto-zoom"
          aria-pressed={mode === "clue"}
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>Clue</span>
        </button>
      </div>
    );
  }

  // Desktop inline toolbar (never overlaid on top of the puzzle grid)
  return (
    <div ref={rootRef} className="relative inline-flex items-center shrink-0">
      <div className="flex items-center gap-0.5 rounded-full bg-stone-100 border border-stone-200 px-1 py-0.5 text-xs">
        <button
          type="button"
          onClick={onFit}
          className={`flex items-center gap-1 rounded-full px-2 py-1 font-medium transition-colors ${
            mode === "fit"
              ? "bg-stone-900 text-white"
              : "text-stone-600 hover:bg-stone-200/70"
          }`}
          title="Fit full board (Cmd/Ctrl+0)"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span>Fit</span>
        </button>

        <button
          type="button"
          onClick={onClueFocus}
          className={`flex items-center gap-1 rounded-full px-2 py-1 font-medium transition-colors ${
            mode === "clue"
              ? "bg-sky-600 text-white"
              : "text-stone-600 hover:bg-stone-200/70"
          }`}
          title="Clue-centered auto-zoom"
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>Clue</span>
        </button>

        {showSectionJump && (
          <button
            type="button"
            onClick={() => setSectionsOpen((v) => !v)}
            className={`flex items-center justify-center rounded-full p-1 transition-colors ${
              sectionsOpen
                ? "bg-amber-200 text-amber-950"
                : "text-stone-600 hover:bg-stone-200/70"
            }`}
            title="Jump to board corner / section"
            aria-label="Jump to board section"
          >
            <Grid2x2 className="w-3.5 h-3.5" />
          </button>
        )}

        <div className="w-px h-3.5 bg-stone-300 mx-0.5" />

        <button
          type="button"
          onClick={onZoomOut}
          disabled={zoom <= 1.01}
          className="rounded-full p-1 text-stone-600 hover:bg-stone-200/70 disabled:opacity-35"
          title="Zoom out"
          aria-label="Zoom out"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onZoomIn}
          disabled={zoom >= maxZoom - 0.05}
          className="rounded-full p-1 text-stone-600 hover:bg-stone-200/70 disabled:opacity-35"
          title="Zoom in"
          aria-label="Zoom in"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {showSectionJump && sectionsOpen && (
        <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 z-40 grid grid-cols-3 gap-1 rounded-xl bg-white border border-stone-200 shadow-lg p-1.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => {
              onFocusSection("nw");
              setSectionsOpen(false);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-sky-100 text-stone-700"
          >
            NW
          </button>
          <button
            type="button"
            onClick={() => {
              onFocusSection("center");
              setSectionsOpen(false);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-sky-100 text-stone-700"
          >
            Mid
          </button>
          <button
            type="button"
            onClick={() => {
              onFocusSection("ne");
              setSectionsOpen(false);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-sky-100 text-stone-700"
          >
            NE
          </button>
          <button
            type="button"
            onClick={() => {
              onFocusSection("sw");
              setSectionsOpen(false);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-sky-100 text-stone-700"
          >
            SW
          </button>
          <button
            type="button"
            onClick={() => {
              onFit();
              setSectionsOpen(false);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-stone-900 text-white"
          >
            All
          </button>
          <button
            type="button"
            onClick={() => {
              onFocusSection("se");
              setSectionsOpen(false);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-sky-100 text-stone-700"
          >
            SE
          </button>
        </div>
      )}
    </div>
  );
};
