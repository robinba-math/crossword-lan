import { Delete } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";

interface MobileKeyboardProps {
  onLetter: (letter: string) => void;
  onBackspace: () => void;
}

const ROW_1 = ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"];
const ROW_2 = ["A", "S", "D", "F", "G", "H", "J", "K", "L"];
const ROW_3 = ["Z", "X", "C", "V", "B", "N", "M"];

export const MobileKeyboard: React.FC<MobileKeyboardProps> = ({
  onLetter,
  onBackspace,
}) => {
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const repeatTimeoutRef = useRef<number | null>(null);
  const repeatIntervalRef = useRef<number | null>(null);

  const stopBackspaceRepeat = useCallback(() => {
    if (repeatTimeoutRef.current !== null) {
      window.clearTimeout(repeatTimeoutRef.current);
      repeatTimeoutRef.current = null;
    }
    if (repeatIntervalRef.current !== null) {
      window.clearInterval(repeatIntervalRef.current);
      repeatIntervalRef.current = null;
    }
    setPressedKey((curr) => (curr === "BACKSPACE" ? null : curr));
  }, []);

  useEffect(() => stopBackspaceRepeat, [stopBackspaceRepeat]);

  const handleLetterDown = (letter: string, e: React.PointerEvent) => {
    e.preventDefault();
    setPressedKey(letter);
    onLetter(letter);
  };

  const handleBackspaceDown = (e: React.PointerEvent) => {
    e.preventDefault();
    setPressedKey("BACKSPACE");
    onBackspace();
    stopBackspaceRepeat();
    setPressedKey("BACKSPACE");
    repeatTimeoutRef.current = window.setTimeout(() => {
      repeatIntervalRef.current = window.setInterval(() => {
        onBackspace();
      }, 95);
    }, 360);
  };

  const renderLetterKey = (letter: string) => {
    const isPressed = pressedKey === letter;
    return (
      <button
        key={letter}
        type="button"
        onPointerDown={(e) => handleLetterDown(letter, e)}
        onPointerUp={() => setPressedKey((c) => (c === letter ? null : c))}
        onPointerCancel={() => setPressedKey((c) => (c === letter ? null : c))}
        onPointerLeave={() => setPressedKey((c) => (c === letter ? null : c))}
        className={`flex-1 h-11 sm:h-12 rounded-lg font-semibold text-base sm:text-lg select-none flex items-center justify-center shadow-[0_1px_0_rgba(0,0,0,0.22)] transition-transform duration-75 ${
          isPressed
            ? "bg-sky-200 text-sky-950 scale-95"
            : "bg-white text-stone-900 active:bg-stone-200"
        }`}
        style={{ touchAction: "manipulation" }}
        aria-label={letter}
      >
        {letter}
      </button>
    );
  };

  return (
    <div
      data-mobile-keyboard="true"
      className="w-full bg-stone-200/95 border-t border-stone-300 px-1.5 pt-1.5 pb-2 select-none shrink-0"
      style={{ touchAction: "manipulation" }}
      role="group"
      aria-label="On-screen crossword keyboard"
    >
      <div className="max-w-xl mx-auto flex flex-col gap-1.5">
        {/* Row 1 */}
        <div className="flex gap-1">{ROW_1.map(renderLetterKey)}</div>

        {/* Row 2 */}
        <div className="flex gap-1 px-3">{ROW_2.map(renderLetterKey)}</div>

        {/* Row 3 */}
        <div className="flex gap-1 pl-6">
          {ROW_3.map(renderLetterKey)}

          <button
            type="button"
            onPointerDown={handleBackspaceDown}
            onPointerUp={stopBackspaceRepeat}
            onPointerCancel={stopBackspaceRepeat}
            onPointerLeave={stopBackspaceRepeat}
            className={`w-14 h-11 sm:h-12 rounded-lg flex items-center justify-center shadow-[0_1px_0_rgba(0,0,0,0.22)] shrink-0 ${
              pressedKey === "BACKSPACE"
                ? "bg-stone-400 text-stone-950 scale-95"
                : "bg-stone-300 text-stone-800"
            }`}
            title="Backspace"
            aria-label="Backspace"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
