import type { Clue, Direction, PuzzleMeta } from "@crossword-lan/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type CameraMode = "fit" | "clue" | "free";
export type SectionAnchor = "nw" | "ne" | "center" | "sw" | "se";

export interface CameraTransform {
  zoom: number;
  tx: number;
  ty: number;
}

export interface GridViewportOptions {
  puzzle: PuzzleMeta | null;
  activeCell: number | null;
  activeClue: Clue | null;
  direction: Direction;
  isCompactViewport: boolean;
  isFollowing?: boolean;
  onSwipeDirection?: (dir: Direction) => void;
}

const STAGE_PAD = 8;

function sameCamera(a: CameraTransform, b: CameraTransform): boolean {
  return (
    Math.abs(a.zoom - b.zoom) < 0.001 &&
    Math.abs(a.tx - b.tx) < 0.5 &&
    Math.abs(a.ty - b.ty) < 0.5
  );
}

/**
 * Cross-browser (Android Chrome/Samsung/Firefox, iOS Safari, Desktop) camera engine
 * supporting Fit overview, Clue-Centered auto-framing, Pinch-to-Zoom, Pan,
 * Double-Tap section/corner zoom, and Quick Section Jump.
 */
export function useGridViewport({
  puzzle,
  activeCell,
  activeClue,
  direction,
  isCompactViewport,
  isFollowing = false,
  onSwipeDirection,
}: GridViewportOptions) {
  const stageElRef = useRef<HTMLDivElement | null>(null);
  const roRef = useRef<ResizeObserver | null>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [mode, setMode] = useState<CameraMode>("fit");
  const [camera, setCamera] = useState<CameraTransform>({ zoom: 1, tx: 0, ty: 0 });
  const [isInteracting, setIsInteracting] = useState(false);

  const setCameraSafe = useCallback((next: CameraTransform) => {
    setCamera((prev) => (sameCamera(prev, next) ? prev : next));
  }, []);

  const lastPuzzleIdRef = useRef<string | null>(null);

  // Callback ref attaches ResizeObserver the exact instant the Grid stage mounts (even after JoinModal / WS snapshot!)
  const stageRef = useCallback((el: HTMLDivElement | null) => {
    if (roRef.current) {
      roRef.current.disconnect();
      roRef.current = null;
    }
    stageElRef.current = el;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      setStageSize((prev) =>
        Math.abs(prev.width - rect.width) > 0.5 || Math.abs(prev.height - rect.height) > 0.5
          ? { width: rect.width, height: rect.height }
          : prev
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    roRef.current = ro;
  }, []);

  useEffect(() => {
    return () => {
      roRef.current?.disconnect();
      roRef.current = null;
    };
  }, []);

  // Compute base (scale=1) rendered pixel dimensions of the grid inside the stage
  const metrics = useMemo(() => {
    const cols = puzzle?.width ?? 15;
    const rows = puzzle?.height ?? 15;
    if (stageSize.width <= 0 || stageSize.height <= 0) {
      return {
        cols,
        rows,
        baseCellPx: 0,
        baseW: 0,
        baseH: 0,
        maxZoom: 3,
        idealFocusZoom: 1.5,
      };
    }
    const availW = Math.max(100, stageSize.width - STAGE_PAD * 2);
    const availH = Math.max(100, stageSize.height - STAGE_PAD * 2);
    const baseCellPx = Math.min(availW / cols, availH / rows);
    const baseW = baseCellPx * cols;
    const baseH = baseCellPx * rows;
    // Allow zooming until cells are generously ~64px wide (handles 21x21 on phones cleanly)
    const maxZoom = Math.max(2.6, Math.min(5.0, 64 / Math.max(10, baseCellPx)));
    // Ideal comfortable cell size for Clue-Centered & double-tap section zoom
    const targetCellPx = isCompactViewport ? 40 : 44;
    const idealFocusZoom = Math.min(
      maxZoom,
      Math.max(cols >= 15 ? 1.55 : 1.25, targetCellPx / Math.max(10, baseCellPx))
    );
    return {
      cols,
      rows,
      baseCellPx,
      baseW,
      baseH,
      maxZoom,
      idealFocusZoom,
    };
  }, [puzzle?.width, puzzle?.height, stageSize.width, stageSize.height, isCompactViewport]);

  const clampCamera = useCallback(
    (zoom: number, tx: number, ty: number): CameraTransform => {
      const z = Math.max(1, Math.min(metrics.maxZoom, zoom));
      const scaledW = metrics.baseW * z;
      const scaledH = metrics.baseH * z;

      let clampedX: number;
      if (scaledW <= stageSize.width - STAGE_PAD * 2) {
        clampedX = (stageSize.width - scaledW) / 2;
      } else {
        const minX = stageSize.width - scaledW - STAGE_PAD;
        const maxX = STAGE_PAD;
        clampedX = Math.max(minX, Math.min(maxX, tx));
      }

      let clampedY: number;
      if (scaledH <= stageSize.height - STAGE_PAD * 2) {
        clampedY = (stageSize.height - scaledH) / 2;
      } else {
        const minY = stageSize.height - scaledH - STAGE_PAD;
        const maxY = STAGE_PAD;
        clampedY = Math.max(minY, Math.min(maxY, ty));
      }

      return { zoom: z, tx: clampedX, ty: clampedY };
    },
    [metrics.baseW, metrics.baseH, metrics.maxZoom, stageSize.width, stageSize.height]
  );

  // Center the viewport on a point in base-grid pixel coordinates
  const focusGridPoint = useCallback(
    (gx: number, gy: number, zoom: number): CameraTransform => {
      const z = Math.max(1, Math.min(metrics.maxZoom, zoom));
      const tx = stageSize.width / 2 - gx * z;
      const ty = stageSize.height / 2 - gy * z;
      return clampCamera(z, tx, ty);
    },
    [clampCamera, metrics.maxZoom, stageSize.width, stageSize.height]
  );

  // Compute Clue-Centered camera transform at any zoom (frames full clue if it fits, else tracks active cell + lookahead)
  const computeClueCameraAtZoom = useCallback(
    (
      targetZoom: number,
      targetCell: number | null = activeCell,
      targetClue: Clue | null = activeClue,
      targetDir: Direction = direction
    ): CameraTransform => {
      if (!puzzle || stageSize.width === 0 || stageSize.height === 0) {
        return clampCamera(1, 0, 0);
      }

      const clueCells =
        targetClue && targetClue.cells.length > 0
          ? targetClue.cells
          : targetCell !== null
            ? [targetCell]
            : [];

      if (clueCells.length === 0) {
        return clampCamera(1, 0, 0);
      }

      let minCol = Infinity;
      let maxCol = -Infinity;
      let minRow = Infinity;
      let maxRow = -Infinity;
      for (const idx of clueCells) {
        const r = Math.floor(idx / puzzle.width);
        const c = idx % puzzle.width;
        if (c < minCol) minCol = c;
        if (c > maxCol) maxCol = c;
        if (r < minRow) minRow = r;
        if (r > maxRow) maxRow = r;
      }

      const spanCols = maxCol - minCol + 1;
      const spanRows = maxRow - minRow + 1;
      const availW = Math.max(100, stageSize.width - STAGE_PAD * 2);
      const availH = Math.max(100, stageSize.height - STAGE_PAD * 2);
      const cluePxW = (spanCols + 1.5) * metrics.baseCellPx * targetZoom;
      const cluePxH = (spanRows + 1.5) * metrics.baseCellPx * targetZoom;

      if (cluePxW <= availW && cluePxH <= availH) {
        const centerGx = ((minCol + maxCol + 1) / 2) * metrics.baseCellPx;
        const centerGy = ((minRow + maxRow + 1) / 2) * metrics.baseCellPx;
        return focusGridPoint(centerGx, centerGy, targetZoom);
      }

      // Long clue (e.g., 15- or 21-letter Sunday theme): stay at targetZoom and follow active cell with gentle lookahead
      const focusIdx = targetCell ?? clueCells[0]!;
      const ar = Math.floor(focusIdx / puzzle.width);
      const ac = focusIdx % puzzle.width;

      const lookaheadCol = targetDir === "across" ? Math.min(maxCol, ac + 1.5) : ac;
      const lookaheadRow = targetDir === "down" ? Math.min(maxRow, ar + 1.5) : ar;
      const gx = (lookaheadCol + 0.5) * metrics.baseCellPx;
      const gy = (lookaheadRow + 0.5) * metrics.baseCellPx;
      return focusGridPoint(gx, gy, targetZoom);
    },
    [
      puzzle,
      stageSize.width,
      stageSize.height,
      activeClue,
      activeCell,
      direction,
      metrics.baseCellPx,
      clampCamera,
      focusGridPoint,
    ]
  );

  const computeClueCamera = useCallback(
    (): CameraTransform => computeClueCameraAtZoom(metrics.idealFocusZoom),
    [computeClueCameraAtZoom, metrics.idealFocusZoom]
  );

  // Pick smart default mode whenever a new puzzle loads:
  // On compact phones with large grids (>=15 wide), start in Clue-Centered mode so cells are immediately readable!
  useEffect(() => {
    if (!puzzle) return;
    if (lastPuzzleIdRef.current !== puzzle.id) {
      lastPuzzleIdRef.current = puzzle.id;
      if (isCompactViewport && puzzle.width >= 15) {
        setMode("clue");
      } else {
        setMode("fit");
      }
    }
  }, [puzzle, isCompactViewport]);

  // Keep camera synced whenever mode, stage size, or active clue changes (unless user is mid-gesture)
  useEffect(() => {
    if (stageSize.width === 0 || stageSize.height === 0 || isInteracting) return;
    if (mode === "fit") {
      setCameraSafe(clampCamera(1, 0, 0));
    } else if (mode === "clue") {
      setCameraSafe(computeClueCamera());
    } else if (isFollowing) {
      // Keep tracking the followed player's clue smoothly at the user's chosen zoom level
      setCamera((prev) => {
        const next = computeClueCameraAtZoom(prev.zoom);
        return sameCamera(prev, next) ? prev : next;
      });
    } else {
      setCamera((prev) => {
        const next = clampCamera(prev.zoom, prev.tx, prev.ty);
        return sameCamera(prev, next) ? prev : next;
      });
    }
  }, [
    mode,
    isFollowing,
    stageSize.width,
    stageSize.height,
    isInteracting,
    clampCamera,
    computeClueCamera,
    computeClueCameraAtZoom,
    setCameraSafe,
  ]);

  // Explicit user actions
  const setFitMode = useCallback(() => {
    setMode("fit");
    setCameraSafe(clampCamera(1, 0, 0));
  }, [clampCamera, setCameraSafe]);

  const setClueMode = useCallback(() => {
    setMode("clue");
    setCameraSafe(computeClueCamera());
  }, [computeClueCamera, setCameraSafe]);

  // Switches mode to "clue" without immediately computing against a stale cursor (batches cleanly with setActiveCell/setDirection)
  const enterClueMode = useCallback(() => {
    setMode("clue");
  }, []);

  const toggleClueMode = useCallback(() => {
    setMode((prev) => {
      if (prev === "clue") {
        setCameraSafe(clampCamera(1, 0, 0));
        return "fit";
      }
      setCameraSafe(computeClueCamera());
      return "clue";
    });
  }, [clampCamera, computeClueCamera, setCameraSafe]);

  const zoomStep = useCallback(
    (factor: number) => {
      setCamera((prev) => {
        const nextZoom = Math.max(1, Math.min(metrics.maxZoom, prev.zoom * factor));
        if (nextZoom <= 1.02) {
          setMode("fit");
          return clampCamera(1, 0, 0);
        }
        setMode("free");
        // Zoom around the active cell if available, else viewport center
        const cx = stageSize.width / 2;
        const cy = stageSize.height / 2;
        const gx = (cx - prev.tx) / prev.zoom;
        const gy = (cy - prev.ty) / prev.zoom;
        return clampCamera(nextZoom, cx - gx * nextZoom, cy - gy * nextZoom);
      });
    },
    [clampCamera, metrics.maxZoom, stageSize.width, stageSize.height]
  );

  // Double-tap / double-click on a cell or region: zoom & center there (or reset to fit if already zoomed in)
  const handleDoubleTapAtCell = useCallback(
    (cellIndex: number) => {
      if (!puzzle) return;
      if (camera.zoom >= 1.35) {
        setFitMode();
        return;
      }
      const r = Math.floor(cellIndex / puzzle.width);
      const c = cellIndex % puzzle.width;
      const gx = (c + 0.5) * metrics.baseCellPx;
      const gy = (r + 0.5) * metrics.baseCellPx;
      const targetZoom = Math.max(metrics.idealFocusZoom, puzzle.width >= 19 ? 2.4 : 1.9);
      setMode("free");
      setCamera(focusGridPoint(gx, gy, targetZoom));
    },
    [puzzle, camera.zoom, setFitMode, metrics.baseCellPx, metrics.idealFocusZoom, focusGridPoint]
  );

  // Quick Jump to a section/corner (NW, NE, Center, SW, SE) — super helpful on 21x21 Sundays!
  const focusSection = useCallback(
    (section: SectionAnchor) => {
      const fx =
        section === "nw" || section === "sw"
          ? 0.18
          : section === "ne" || section === "se"
            ? 0.82
            : 0.5;
      const fy =
        section === "nw" || section === "ne"
          ? 0.18
          : section === "sw" || section === "se"
            ? 0.82
            : 0.5;
      const gx = fx * metrics.baseW;
      const gy = fy * metrics.baseH;
      const targetZoom = Math.max(metrics.idealFocusZoom, metrics.cols >= 19 ? 2.3 : 1.85);
      setMode("free");
      setCamera(focusGridPoint(gx, gy, targetZoom));
    },
    [metrics.baseW, metrics.baseH, metrics.idealFocusZoom, metrics.cols, focusGridPoint]
  );

  // Pointer-event pinch & pan state (cross-browser: Android Chrome, Samsung, Firefox, iOS Safari, Desktop)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    type: "none" | "drag" | "pinch";
    startX: number;
    startY: number;
    startTx: number;
    startTy: number;
    startZoom: number;
    startDist: number;
    anchorGx: number;
    anchorGy: number;
    didMove: boolean;
    startTime: number;
    startMode: CameraMode;
    lastX: number;
    lastY: number;
    pathLen: number;
    wasMultiTouch: boolean;
  }>({
    type: "none",
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
    startZoom: 1,
    startDist: 0,
    anchorGx: 0,
    anchorGy: 0,
    didMove: false,
    startTime: 0,
    startMode: "fit",
    lastX: 0,
    lastY: 0,
    pathLen: 0,
    wasMultiTouch: false,
  });

  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const directionRef = useRef(direction);
  directionRef.current = direction;
  const onSwipeDirectionRef = useRef(onSwipeDirection);
  onSwipeDirectionRef.current = onSwipeDirection;

  const getStageCoords = (clientX: number, clientY: number) => {
    const rect = stageElRef.current?.getBoundingClientRect();
    if (!rect) return { x: clientX, y: clientY };
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const onStagePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // Only handle primary mouse button or touch/pen
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const pt = getStageCoords(e.clientX, e.clientY);
    pointersRef.current.set(e.pointerId, pt);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic event
    }

    const cam = cameraRef.current;
    if (pointersRef.current.size === 1) {
      gestureRef.current = {
        type: "drag",
        startX: pt.x,
        startY: pt.y,
        startTx: cam.tx,
        startTy: cam.ty,
        startZoom: cam.zoom,
        startDist: 0,
        anchorGx: 0,
        anchorGy: 0,
        didMove: false,
        startTime: performance.now(),
        startMode: modeRef.current,
        lastX: pt.x,
        lastY: pt.y,
        pathLen: 0,
        wasMultiTouch: false,
      };
    } else if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values()) as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      gestureRef.current = {
        type: "pinch",
        startX: midX,
        startY: midY,
        startTx: cam.tx,
        startTy: cam.ty,
        startZoom: cam.zoom,
        startDist: Math.max(10, dist),
        anchorGx: (midX - cam.tx) / cam.zoom,
        anchorGy: (midY - cam.ty) / cam.zoom,
        didMove: true,
        startTime: performance.now(),
        startMode: "free",
        lastX: midX,
        lastY: midY,
        pathLen: 0,
        wasMultiTouch: true,
      };
      setIsInteracting(true);
      setMode("free");
    }
  }, []);

  const onStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!pointersRef.current.has(e.pointerId)) return;
      const pt = getStageCoords(e.clientX, e.clientY);
      pointersRef.current.set(e.pointerId, pt);
      const g = gestureRef.current;

      if (g.type === "pinch" && pointersRef.current.size >= 2) {
        const [p1, p2] = Array.from(pointersRef.current.values()) as [
          { x: number; y: number },
          { x: number; y: number },
        ];
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const rawZoom = g.startZoom * (dist / g.startDist);
        const clampedZoom = Math.max(1, Math.min(metrics.maxZoom, rawZoom));
        const nextTx = midX - g.anchorGx * clampedZoom;
        const nextTy = midY - g.anchorGy * clampedZoom;
        setCamera(clampCamera(clampedZoom, nextTx, nextTy));
        return;
      }

      if (g.type === "drag" && pointersRef.current.size === 1) {
        g.pathLen += Math.hypot(pt.x - g.lastX, pt.y - g.lastY);
        g.lastX = pt.x;
        g.lastY = pt.y;

        const dx = pt.x - g.startX;
        const dy = pt.y - g.startY;
        const dist = Math.hypot(dx, dy);
        if (g.startZoom > 1.02) {
          // Only start panning if already zoomed in and moved beyond tap threshold
          if (dist > 7) {
            if (!g.didMove) {
              g.didMove = true;
              setIsInteracting(true);
              setMode("free");
            }
            setCamera(clampCamera(g.startZoom, g.startTx + dx, g.startTy + dy));
          }
        } else if (dist > 14) {
          // Prevent a swipe in Fit mode from triggering cell tap-selection
          g.didMove = true;
        }
      }
    },
    [clampCamera, metrics.maxZoom]
  );

  const endPointer = useCallback(
    (e: React.PointerEvent<HTMLDivElement>): boolean => {
      const g = gestureRef.current;
      let wasDragOrPinch = g.didMove;
      let didTriggerSwipe = false;

      pointersRef.current.delete(e.pointerId);

      if (pointersRef.current.size === 1) {
        // Transition smoothly from 2-finger pinch back to 1-finger drag
        const remaining = Array.from(pointersRef.current.values())[0]!;
        const cam = cameraRef.current;
        gestureRef.current = {
          type: "drag",
          startX: remaining.x,
          startY: remaining.y,
          startTx: cam.tx,
          startTy: cam.ty,
          startZoom: cam.zoom,
          startDist: 0,
          anchorGx: 0,
          anchorGy: 0,
          didMove: true,
          startTime: performance.now(),
          startMode: modeRef.current,
          lastX: remaining.x,
          lastY: remaining.y,
          pathLen: 0,
          wasMultiTouch: true,
        };
      } else if (pointersRef.current.size === 0) {
        if (g.type === "drag" && !g.wasMultiTouch) {
          const pt = getStageCoords(e.clientX, e.clientY);
          const dx = pt.x - g.startX;
          const dy = pt.y - g.startY;
          const absX = Math.abs(dx);
          const absY = Math.abs(dy);
          const dist = Math.hypot(dx, dy);
          const elapsed = performance.now() - g.startTime;
          const straightness = dist / Math.max(g.pathLen, dist, 1);
          const swipedDir: Direction = absX > absY ? "across" : "down";

          if (g.startZoom <= 1.02) {
            if (
              dist >= 30 &&
              elapsed <= 650 &&
              straightness >= 0.72 &&
              Math.max(absX, absY) >= Math.min(absX, absY) * 1.4
            ) {
              wasDragOrPinch = true;
              didTriggerSwipe = true;
              onSwipeDirectionRef.current?.(swipedDir);
            }
          } else if (
            elapsed <= 280 &&
            dist >= 36 &&
            dist <= 260 &&
            straightness >= 0.8 &&
            Math.max(absX, absY) >= Math.min(absX, absY) * 1.6 &&
            swipedDir !== directionRef.current
          ) {
            wasDragOrPinch = true;
            didTriggerSwipe = true;
            if (g.startMode === "clue") {
              setMode("clue");
            } else {
              setCameraSafe(clampCamera(g.startZoom, g.startTx, g.startTy));
            }
            onSwipeDirectionRef.current?.(swipedDir);
          }
        }

        gestureRef.current.type = "none";
        gestureRef.current.didMove = false;
        gestureRef.current.wasMultiTouch = false;
        setIsInteracting(false);
        if (!didTriggerSwipe && cameraRef.current.zoom <= 1.03 && modeRef.current === "free") {
          setMode("fit");
          setCamera(clampCamera(1, 0, 0));
        }
      }
      return wasDragOrPinch;
    },
    [clampCamera, setCameraSafe]
  );

  const onStagePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      pointersRef.current.delete(e.pointerId);
      if (pointersRef.current.size === 0) {
        gestureRef.current.type = "none";
        gestureRef.current.didMove = false;
        gestureRef.current.wasMultiTouch = false;
        setIsInteracting(false);
      }
    },
    []
  );

  // Trackpad pinch (ctrlKey + wheel) or mouse wheel zoom on desktop
  const onStageWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      // Allow ctrl/meta trackpad pinch, or wheel zoom when already zoomed
      if (!e.ctrlKey && !e.metaKey && cameraRef.current.zoom <= 1.02) {
        return;
      }
      e.preventDefault();
      const pt = getStageCoords(e.clientX, e.clientY);
      const cam = cameraRef.current;

      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * 0.008);
        const nextZoom = Math.max(1, Math.min(metrics.maxZoom, cam.zoom * factor));
        if (nextZoom <= 1.02) {
          setMode("fit");
          setCamera(clampCamera(1, 0, 0));
          return;
        }
        const gx = (pt.x - cam.tx) / cam.zoom;
        const gy = (pt.y - cam.ty) / cam.zoom;
        setMode("free");
        setCamera(clampCamera(nextZoom, pt.x - gx * nextZoom, pt.y - gy * nextZoom));
      } else {
        // Two-finger trackpad scroll pans while zoomed in
        setMode("free");
        setCamera(clampCamera(cam.zoom, cam.tx - e.deltaX, cam.ty - e.deltaY));
      }
    },
    [clampCamera, metrics.maxZoom]
  );

  // Convert a stage client point (clientX, clientY) to a cell index (returns null if outside)
  const hitTestCell = useCallback(
    (clientX: number, clientY: number): number | null => {
      if (!puzzle || metrics.baseCellPx <= 0) return null;
      const pt = getStageCoords(clientX, clientY);
      const cam = cameraRef.current;
      const gx = (pt.x - cam.tx) / cam.zoom;
      const gy = (pt.y - cam.ty) / cam.zoom;
      const col = Math.floor(gx / metrics.baseCellPx);
      const row = Math.floor(gy / metrics.baseCellPx);
      if (col < 0 || col >= puzzle.width || row < 0 || row >= puzzle.height) {
        return null;
      }
      return row * puzzle.width + col;
    },
    [puzzle, metrics.baseCellPx]
  );

  // When currently zoomed in ("free" mode), pan smoothly to center on a jumped-to cell/clue
  const panToCell = useCallback(
    (cellIndex: number, targetClue: Clue | null, targetDir: Direction) => {
      if (mode !== "free") return;
      const next = computeClueCameraAtZoom(
        cameraRef.current.zoom,
        cellIndex,
        targetClue,
        targetDir
      );
      setCameraSafe(next);
    },
    [mode, computeClueCameraAtZoom, setCameraSafe]
  );

  // Keep the active cell comfortably visible while typing/arrowing in zoomed-in ("free") mode
  const ensureCellVisible = useCallback(
    (cellIndex: number) => {
      if (
        mode !== "free" ||
        !puzzle ||
        metrics.baseCellPx <= 0 ||
        stageSize.width <= 0 ||
        stageSize.height <= 0
      ) {
        return;
      }
      const cam = cameraRef.current;
      const r = Math.floor(cellIndex / puzzle.width);
      const c = cellIndex % puzzle.width;
      const cellPx = metrics.baseCellPx * cam.zoom;
      const sx = cam.tx + (c + 0.5) * cellPx;
      const sy = cam.ty + (r + 0.5) * cellPx;
      const marginX = Math.min(stageSize.width * 0.25, Math.max(cellPx * 1.4, 36));
      const marginY = Math.min(stageSize.height * 0.25, Math.max(cellPx * 1.4, 36));

      let dx = 0;
      let dy = 0;
      if (sx < marginX) dx = marginX - sx;
      else if (sx > stageSize.width - marginX) dx = stageSize.width - marginX - sx;
      if (sy < marginY) dy = marginY - sy;
      else if (sy > stageSize.height - marginY) dy = stageSize.height - marginY - sy;

      if (dx !== 0 || dy !== 0) {
        setCameraSafe(clampCamera(cam.zoom, cam.tx + dx, cam.ty + dy));
      }
    },
    [mode, puzzle, metrics.baseCellPx, stageSize.width, stageSize.height, clampCamera, setCameraSafe]
  );

  return {
    stageRef,
    stageSize,
    metrics,
    mode,
    camera,
    isInteracting,
    setFitMode,
    setClueMode,
    enterClueMode,
    panToCell,
    ensureCellVisible,
    toggleClueMode,
    zoomStep,
    focusSection,
    handleDoubleTapAtCell,
    hitTestCell,
    onStagePointerDown,
    onStagePointerMove,
    endPointer,
    onStagePointerCancel,
    onStageWheel,
  };
}
