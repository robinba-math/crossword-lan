import { FileUp, FolderOpen, RotateCcw, X } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

interface CatalogItem {
  filename: string;
  id: string;
  title: string;
  author?: string;
  date?: string;
  width: number;
  height: number;
  source: string;
}

interface PuzzleModalProps {
  open: boolean;
  activePuzzleId: string;
  filledCount: number;
  onClose: () => void;
}

export const PuzzleModal: React.FC<PuzzleModalProps> = ({
  open,
  activePuzzleId,
  filledCount,
  onClose,
}) => {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmReset(false);
      setError(null);
      return;
    }
    fetch("/api/puzzles")
      .then((r) => r.json() as Promise<{ puzzles: CatalogItem[] }>)
      .then((data) => setItems(data.puzzles ?? []))
      .catch(() => setError("Could not load puzzle catalog"));
  }, [open]);

  if (!open) return null;

  const selectPuzzle = async (item: CatalogItem) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/puzzles/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: item.filename }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Failed to load puzzle");
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const uploadFile = async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const buf = await file.arrayBuffer();
      const res = await fetch("/api/puzzles/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Filename": encodeURIComponent(file.name),
        },
        body: buf,
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Failed to import puzzle");
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const resetRoom = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/room/reset", { method: "POST" });
      if (!res.ok) throw new Error("Failed to reset board");
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
      setConfirmReset(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden max-h-[88dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-stone-700" />
            <h2 className="text-base font-bold text-stone-900">
              Puzzles &amp; Import
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-stone-400 hover:bg-stone-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex flex-col gap-4">
          {error && (
            <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
              {error}
            </div>
          )}

          {/* Library puzzles in /puzzles */}
          <div>
            <div className="mb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                Local Library (puzzles/)
              </h3>
              <p className="text-[11px] text-stone-400 mt-0.5">
                Progress is saved automatically for each puzzle.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              {items.map((item) => {
                const isActive = item.id === activePuzzleId;
                return (
                  <button
                    key={item.filename}
                    type="button"
                    disabled={loading}
                    onClick={() => selectPuzzle(item)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                      isActive
                        ? "bg-sky-50 border-sky-400"
                        : "bg-white border-stone-200 hover:bg-stone-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-stone-900 truncate">
                          {item.title}
                        </span>
                        {isActive && (
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-sky-600 text-white shrink-0">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-500 truncate mt-0.5">
                        {item.width}×{item.height}
                        {item.author ? ` · By ${item.author}` : ""}
                        {item.date ? ` · ${item.date}` : ""}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-stone-400 shrink-0">
                      {item.filename}
                    </span>
                  </button>
                );
              })}
              {items.length === 0 && (
                <p className="text-xs text-stone-400 py-2">
                  No files found in puzzles/ directory.
                </p>
              )}
            </div>
          </div>

          {/* Drag & drop / upload */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2">
              Upload Puzzle File
            </h3>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) uploadFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
                isDragging
                  ? "border-sky-500 bg-sky-50"
                  : "border-stone-300 hover:border-stone-400 bg-stone-50/70"
              }`}
            >
              <FileUp className="w-6 h-6 text-stone-400 mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-stone-700">
                Tap to choose or drop a puzzle file
              </p>
              <p className="text-[11px] text-stone-500 mt-0.5">
                Supports NYT <code>.json</code>, <code>.puz</code>, and{" "}
                <code>.ipuz</code>
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".puz,.ipuz,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) uploadFile(file);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          {/* Reset current board */}
          <div className="pt-2 border-t border-stone-100 flex items-center justify-between">
            <span className="text-xs text-stone-500">Clear current board</span>
            {!confirmReset ? (
              <button
                type="button"
                disabled={loading || filledCount === 0}
                onClick={() => setConfirmReset(true)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-40 flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Board</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium text-stone-600 hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={resetRoom}
                  className="px-3 py-1 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700"
                >
                  Confirm Clear
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
