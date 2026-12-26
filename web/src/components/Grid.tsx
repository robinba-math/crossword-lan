import {
  type CellState,
  type Clue,
  type ClueIndex,
  type Direction,
  type GridCellMeta,
  type PlayerPresence,
  type PuzzleMeta,
  getClueForCell,
} from "@crossword-lan/shared";
import React, { memo, useCallback, useMemo, useRef } from "react";
import type { CameraTransform } from "../hooks/useGridViewport";
import type { RecentEditPulse } from "../hooks/useRoomSocket";

const CELL_UNIT = 44; // SVG logical units per cell
const OUTER_PAD = 2;

const EMPTY_PLAYERS: PlayerPresence[] = [];
const EMPTY_CELL_STATE: CellState = {
  value: "",
  pencil: false,
  status: "none",
  updatedAt: 0,
};

interface CellRenderProps {
  index: number;
  row: number;
  col: number;
  meta: GridCellMeta;
  state: CellState;
  isActiveCell: boolean;
  isActiveWord: boolean;
  isRelatedWord: boolean;
  remoteWordTint: string | null;
  remoteCursors: PlayerPresence[];
  showBadgeLabels: boolean;
  pulseColor: string | null;
}

const GridCellSvg = memo(function GridCellSvg({
  row,
  col,
  meta,
  state,
  isActiveCell,
  isActiveWord,
  isRelatedWord,
  remoteWordTint,
  remoteCursors,
  showBadgeLabels,
  pulseColor,
}: CellRenderProps) {
  const x = OUTER_PAD + col * CELL_UNIT;
  const y = OUTER_PAD + row * CELL_UNIT;

  if (meta.isBlack) {
    return (
      <rect
        x={x}
        y={y}
        width={CELL_UNIT}
        height={CELL_UNIT}
        fill="#141413"
        stroke="#141413"
        strokeWidth={0.8}
      />
    );
  }

  // Base fill priority: Active Cell > Active Word > Related Clue > Shaded > White
  let fill = meta.shaded ? "#e7e5e4" : "#ffffff";
  if (isRelatedWord) fill = "#fef3c7";
  if (isActiveWord) fill = "#bae6fd";
  if (isActiveCell) fill = "#fde047";

  const val = state.value;
  const len = val.length;
  const fontSize =
    len <= 1 ? 26 : len === 2 ? 18 : len === 3 ? 13.5 : len <= 5 ? 10.5 : 8.5;

  const textColor =
    state.status === "revealed"
      ? "#2563eb"
      : state.status === "checked-ok"
        ? "#047857"
        : state.pencil
          ? "#64748b"
          : "#0f172a";

  const primaryRemote = remoteCursors[0];

  return (
    <g>
      {/* Cell background */}
      <rect
        x={x}
        y={y}
        width={CELL_UNIT}
        height={CELL_UNIT}
        fill={fill}
        stroke="#78716c"
        strokeWidth={0.75}
      />

      {/* Subtle remote player active-word wash (12% opacity so multi-cursors stay clean) */}
      {remoteWordTint && !isActiveCell && (
        <rect
          x={x + 0.5}
          y={y + 0.5}
          width={CELL_UNIT - 1}
          height={CELL_UNIT - 1}
          fill={remoteWordTint}
          fillOpacity={0.12}
        />
      )}

      {/* Brief edit pulse when teammate fills a square */}
      {pulseColor && (
        <rect
          x={x + 1}
          y={y + 1}
          width={CELL_UNIT - 2}
          height={CELL_UNIT - 2}
          fill={pulseColor}
          className="animate-remote-pulse"
        />
      )}

      {/* Circled square (e.g. NYT type 2 / .puz GEXT 0x80) */}
      {meta.circled && (
        <circle
          cx={x + CELL_UNIT / 2}
          cy={y + CELL_UNIT / 2}
          r={CELL_UNIT / 2 - 2}
          fill="none"
          stroke="#57534e"
          strokeWidth={1.15}
        />
      )}

      {/* Internal bars (thick walls between white squares) */}
      {meta.bars?.top && (
        <line
          x1={x}
          y1={y + 1.5}
          x2={x + CELL_UNIT}
          y2={y + 1.5}
          stroke="#141413"
          strokeWidth={3.5}
        />
      )}
      {meta.bars?.bottom && (
        <line
          x1={x}
          y1={y + CELL_UNIT - 1.5}
          x2={x + CELL_UNIT}
          y2={y + CELL_UNIT - 1.5}
          stroke="#141413"
          strokeWidth={3.5}
        />
      )}
      {meta.bars?.left && (
        <line
          x1={x + 1.5}
          y1={y}
          x2={x + 1.5}
          y2={y + CELL_UNIT}
          stroke="#141413"
          strokeWidth={3.5}
        />
      )}
      {meta.bars?.right && (
        <line
          x1={x + CELL_UNIT - 1.5}
          y1={y}
          x2={x + CELL_UNIT - 1.5}
          y2={y + CELL_UNIT}
          stroke="#141413"
          strokeWidth={3.5}
        />
      )}

      {/* Clue number */}
      {meta.number !== undefined && (
        <text
          x={x + 2.6}
          y={y + 11.2}
          fontSize={10.2}
          fontWeight={600}
          fill="#292524"
          fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
          style={{ userSelect: "none", pointerEvents: "none" }}
        >
          {meta.number}
        </text>
      )}

      {/* Letter / Rebus */}
      {val && (
        <text
          x={x + CELL_UNIT / 2}
          y={y + CELL_UNIT * 0.67}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={fontSize}
          fontWeight={state.pencil ? 500 : 700}
          fontStyle={state.pencil ? "italic" : "normal"}
          fill={textColor}
          fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
          textLength={len > 3 ? CELL_UNIT - 6 : undefined}
          lengthAdjust={len > 3 ? "spacingAndGlyphs" : undefined}
          style={{ userSelect: "none", pointerEvents: "none" }}
        >
          {val}
        </text>
      )}

      {/* Checked-wrong slash */}
      {state.status === "checked-wrong" && (
        <line
          x1={x + 4}
          y1={y + CELL_UNIT - 4}
          x2={x + CELL_UNIT - 4}
          y2={y + 4}
          stroke="#dc2626"
          strokeWidth={2}
        />
      )}

      {/* Remote player cursor border(s) */}
      {primaryRemote && (
        <rect
          x={x + 1.8}
          y={y + 1.8}
          width={CELL_UNIT - 3.6}
          height={CELL_UNIT - 3.6}
          fill="none"
          stroke={primaryRemote.color}
          strokeWidth={2.8}
          rx={1.5}
        />
      )}

      {/* Local active cell crisp inner ring */}
      {isActiveCell && (
        <rect
          x={x + 1.4}
          y={y + 1.4}
          width={CELL_UNIT - 2.8}
          height={CELL_UNIT - 2.8}
          fill="none"
          stroke="#0284c7"
          strokeWidth={2.2}
        />
      )}

      {/* Corner badge for remote players: clean dot when zoomed out, single pill when readable */}
      {remoteCursors.length > 0 && primaryRemote && (
        <g style={{ pointerEvents: "none" }}>
          {!showBadgeLabels ? (
            <circle
              cx={x + CELL_UNIT - 5.5}
              cy={y + 5.5}
              r={4}
              fill={primaryRemote.color}
              stroke="#ffffff"
              strokeWidth={1.2}
            />
          ) : (() => {
            const label =
              remoteCursors.length > 1
                ? `+${remoteCursors.length}`
                : primaryRemote.initials.slice(0, 2);
            const pillW = Math.max(13, label.length * 6.2 + 4);
            const pillX = x + CELL_UNIT - pillW - 1;
            const pillY = y + 1;
            return (
              <g>
                <rect
                  x={pillX}
                  y={pillY}
                  width={pillW}
                  height={11}
                  rx={3}
                  fill={primaryRemote.color}
                  stroke="#ffffff"
                  strokeWidth={0.8}
                />
                <text
                  x={pillX + pillW / 2}
                  y={pillY + 6.2}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={7.2}
                  fontWeight={700}
                  fill="#ffffff"
                  fontFamily="ui-sans-serif, system-ui, sans-serif"
                >
                  {label}
                </text>
              </g>
            );
          })()}
        </g>
      )}
    </g>
  );
});

export interface GridProps {
  puzzle: PuzzleMeta;
  cells: CellState[];
  clueIndex: ClueIndex;
  activeCell: number | null;
  activeClue: Clue | null;
  direction: Direction;
  players: PlayerPresence[];
  selfPlayerId: string | null;
  recentPulses: RecentEditPulse[];
  stageRef: React.Ref<HTMLDivElement>;
  baseWidth: number;
  baseHeight: number;
  baseCellPx: number;
  camera: CameraTransform;
  isInteracting: boolean;
  onSelectCell: (cellIndex: number, isDoubleTap: boolean) => void;
  onDoubleTapCell: (cellIndex: number, isBlack: boolean) => void;
  hitTestCell: (clientX: number, clientY: number) => number | null;
  onStagePointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onStagePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  endPointer: (e: React.PointerEvent<HTMLDivElement>) => boolean;
  onStagePointerCancel: (e: React.PointerEvent<HTMLDivElement>) => void;
  onStageWheel: (e: React.WheelEvent<HTMLDivElement>) => void;
}

export const Grid: React.FC<GridProps> = ({
  puzzle,
  cells,
  clueIndex,
  activeCell,
  activeClue,
  players,
  selfPlayerId,
  recentPulses,
  stageRef,
  baseWidth,
  baseHeight,
  baseCellPx,
  camera,
  isInteracting,
  onSelectCell,
  onDoubleTapCell,
  hitTestCell,
  onStagePointerDown,
  onStagePointerMove,
  endPointer,
  onStagePointerCancel,
  onStageWheel,
}) => {
  const lastTapRef = useRef<{ cell: number; time: number } | null>(null);

  // Pre-compute active word, related word, remote cursors, and remote word tints
  const activeWordSet = useMemo(() => {
    const set = new Set<number>();
    if (activeClue) {
      for (const c of activeClue.cells) set.add(c);
    }
    return set;
  }, [activeClue]);

  const relatedWordSet = useMemo(() => {
    const set = new Set<number>();
    if (activeClue?.relatedClues) {
      for (const ref of activeClue.relatedClues) {
        const clue = clueIndex.byKey.get(`${ref.direction}:${ref.number}`);
        if (clue) {
          for (const c of clue.cells) set.add(c);
        }
      }
    }
    return set;
  }, [activeClue, clueIndex]);

  const { remoteCursorsByCell, remoteWordTintByCell } = useMemo(() => {
    const cursors = new Map<number, PlayerPresence[]>();
    const tints = new Map<number, string>();

    for (const p of players) {
      if (p.id === selfPlayerId || !p.connected || p.activeCell === null) continue;
      const list = cursors.get(p.activeCell) ?? [];
      list.push(p);
      cursors.set(p.activeCell, list);

      const pClue = getClueForCell(clueIndex, p.activeCell, p.direction);
      if (pClue) {
        for (const idx of pClue.cells) {
          if (!tints.has(idx)) {
            tints.set(idx, p.color);
          }
        }
      }
    }
    return { remoteCursorsByCell: cursors, remoteWordTintByCell: tints };
  }, [players, selfPlayerId, clueIndex]);

  const pulseByCell = useMemo(() => {
    const map = new Map<number, string>();
    for (const pulse of recentPulses) {
      map.set(pulse.cellIndex, pulse.color);
    }
    return map;
  }, [recentPulses]);

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const wasGesture = endPointer(e);
      if (wasGesture) {
        lastTapRef.current = null;
        return;
      }

      const cellIdx = hitTestCell(e.clientX, e.clientY);
      if (cellIdx === null) return;
      const isBlack = Boolean(puzzle.grid[cellIdx]?.isBlack);

      const now = Date.now();
      const prevTap = lastTapRef.current;
      const isDoubleTap =
        prevTap !== null && prevTap.cell === cellIdx && now - prevTap.time < 280;

      // Double-tap zooms into a section when cells are small & zoomed out,
      // or when double-tapping a black square (toggle section zoom <-> fit).
      const shouldDoubleTapZoom =
        isDoubleTap &&
        (isBlack || (camera.zoom < 1.25 && baseCellPx < 32));

      if (shouldDoubleTapZoom) {
        lastTapRef.current = null;
        if (!isBlack) {
          onSelectCell(cellIdx, true);
        }
        onDoubleTapCell(cellIdx, isBlack);
        return;
      }

      lastTapRef.current = { cell: cellIdx, time: now };
      if (!isBlack) {
        onSelectCell(cellIdx, false);
      }
    },
    [
      endPointer,
      hitTestCell,
      puzzle.grid,
      camera.zoom,
      baseCellPx,
      onSelectCell,
      onDoubleTapCell,
    ]
  );

  const svgViewW = puzzle.width * CELL_UNIT + OUTER_PAD * 2;
  const svgViewH = puzzle.height * CELL_UNIT + OUTER_PAD * 2;

  return (
    <div
      ref={stageRef}
      onPointerDown={onStagePointerDown}
      onPointerMove={onStagePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={onStagePointerCancel}
      onWheel={onStageWheel}
      className="relative w-full h-full overflow-hidden bg-stone-100/80 select-none"
      style={{
        touchAction: "none",
        cursor: camera.zoom > 1.02 ? (isInteracting ? "grabbing" : "grab") : "pointer",
      }}
      role="application"
      aria-label={`${puzzle.title} crossword grid`}
    >
      {baseWidth > 0 && baseHeight > 0 && (
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: baseWidth,
            height: baseHeight,
            transformOrigin: "0 0",
            transform: `translate3d(${camera.tx}px, ${camera.ty}px, 0) scale(${camera.zoom})`,
            transition: isInteracting
              ? "none"
              : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
            willChange: "transform",
          }}
        >
          <svg
            viewBox={`0 0 ${svgViewW} ${svgViewH}`}
            width="100%"
            height="100%"
            className="block shadow-md rounded-[2px] bg-stone-900"
          >
            {/* Outer crisp frame */}
            <rect
              x={1}
              y={1}
              width={svgViewW - 2}
              height={svgViewH - 2}
              fill="#141413"
              stroke="#141413"
              strokeWidth={2}
            />
            {puzzle.grid.map((meta, idx) => (
              <GridCellSvg
                key={idx}
                index={idx}
                row={Math.floor(idx / puzzle.width)}
                col={idx % puzzle.width}
                meta={meta}
                state={cells[idx] ?? EMPTY_CELL_STATE}
                isActiveCell={activeCell === idx}
                isActiveWord={activeWordSet.has(idx)}
                isRelatedWord={relatedWordSet.has(idx)}
                remoteWordTint={remoteWordTintByCell.get(idx) ?? null}
                remoteCursors={remoteCursorsByCell.get(idx) ?? EMPTY_PLAYERS}
                showBadgeLabels={baseCellPx * camera.zoom >= 26}
                pulseColor={pulseByCell.get(idx) ?? null}
              />
            ))}
          </svg>
        </div>
      )}
    </div>
  );
};
