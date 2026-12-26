import { MAX_REBUS_LENGTH, normalizeCellValue } from "@crossword-lan/shared";
import { X } from "lucide-react";
import React, { useEffect, useState } from "react";

interface RebusModalProps {
  open: boolean;
  initialValue: string;
  onConfirm: (value: string) => void;
  onClose: () => void;
}

export const RebusModal: React.FC<RebusModalProps> = ({
  open,
  initialValue,
  onConfirm,
  onClose,
}) => {
  const [text, setText] = useState(initialValue);

  useEffect(() => {
    if (open) setText(initialValue);
  }, [open, initialValue]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(normalizeCellValue(text));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xs bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-stone-900">Enter Rebus Square</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full text-stone-400 hover:bg-stone-100"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 flex flex-col gap-3">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value.toUpperCase())}
            maxLength={MAX_REBUS_LENGTH}
            autoFocus
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            placeholder="e.g. STAR, &, 100"
            className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-center text-lg font-bold tracking-wider uppercase focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-600 hover:bg-stone-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700"
            >
              Set Square
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
