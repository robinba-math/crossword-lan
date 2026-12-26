import { PLAYER_COLORS, deriveInitials } from "@crossword-lan/shared";
import { X } from "lucide-react";
import React, { useState } from "react";
import type { StoredProfile } from "../utils/storage";

interface JoinModalProps {
  initialProfile: StoredProfile | null;
  dismissible: boolean;
  onSubmit: (profile: StoredProfile) => void;
  onClose?: () => void;
}

export const JoinModal: React.FC<JoinModalProps> = ({
  initialProfile,
  dismissible,
  onSubmit,
  onClose,
}) => {
  const [name, setName] = useState(initialProfile?.name ?? "");
  const [initials, setInitials] = useState(initialProfile?.initials ?? "");
  const [pickedColor, setPickedColor] = useState<string | null>(
    initialProfile?.color ?? null
  );
  const [showCustomize, setShowCustomize] = useState(dismissible);

  const previewInitials = deriveInitials(name || "Player", initials);
  const previewColor = pickedColor ?? PLAYER_COLORS[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    onSubmit({
      ...(initialProfile?.playerId ? { playerId: initialProfile.playerId } : {}),
      name: cleanName.slice(0, 24),
      initials: previewInitials,
      ...(pickedColor ? { color: pickedColor } : {}),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-stone-900">
              {dismissible ? "Edit Player Profile" : "Join Crossword Room"}
            </h2>
            <p className="text-xs text-stone-500">
              Pick a name and badge color so teammates spot your cursor.
            </p>
          </div>
          {dismissible && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-stone-400 hover:bg-stone-100"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-bold text-lg shadow-sm shrink-0"
              style={{ backgroundColor: previewColor }}
            >
              {previewInitials}
            </div>
            <div className="flex-1 min-w-0">
              <label className="block text-xs font-semibold text-stone-600 mb-1">
                Your Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Alex, Sam, Maya"
                maxLength={24}
                autoFocus
                required
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-stone-900 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          {!dismissible && (
            <button
              type="button"
              onClick={() => setShowCustomize((v) => !v)}
              className="self-start text-xs font-semibold text-sky-700 hover:text-sky-800"
            >
              {showCustomize ? "Hide badge & color" : "Customize badge & color"}
            </button>
          )}

          {showCustomize && (
            <>
              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">
                  Badge Initials or Emoji <span className="font-normal text-stone-400">(optional, 1–2 chars)</span>
                </label>
                <input
                  type="text"
                  value={initials}
                  onChange={(e) => setInitials(Array.from(e.target.value).slice(0, 2).join(""))}
                  placeholder={previewInitials}
                  className="w-28 px-3 py-1.5 rounded-xl border border-stone-300 text-stone-900 text-sm text-center focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-2">
                  Cursor Color
                </label>
                <div className="flex flex-wrap gap-2">
                  {PLAYER_COLORS.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => setPickedColor(swatch)}
                      className={`w-8 h-8 rounded-full transition-transform ${
                        previewColor === swatch
                          ? "ring-2 ring-offset-2 ring-stone-900 scale-110"
                          : "hover:scale-105"
                      }`}
                      style={{ backgroundColor: swatch }}
                      aria-label={`Color ${swatch}`}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={!name.trim()}
            className="w-full py-2.5 rounded-xl bg-stone-900 text-white font-semibold text-sm hover:bg-stone-800 disabled:opacity-40 transition-colors"
          >
            {dismissible ? "Save Changes" : "Start Solving"}
          </button>
        </form>
      </div>
    </div>
  );
};
