import type { CluePing } from "@crossword-lan/shared";
import { BellRing, X } from "lucide-react";
import React from "react";

interface ToastStackProps {
  pings: CluePing[];
  onJumpToPing: (ping: CluePing) => void;
  onDismissPing: (id: string) => void;
}

export const ToastStack: React.FC<ToastStackProps> = ({
  pings,
  onJumpToPing,
  onDismissPing,
}) => {
  if (pings.length === 0) return null;

  return (
    <div className="fixed top-14 left-1/2 -translate-x-1/2 z-30 flex flex-col gap-1.5 w-[min(92vw,360px)] pointer-events-none">
      {pings.slice(0, 2).map((ping) => {
        const dirLabel = ping.direction === "across" ? "Across" : "Down";
        return (
          <div
            key={ping.id}
            className="pointer-events-auto flex items-center gap-2 bg-stone-900/95 text-white rounded-xl shadow-lg px-3 py-2 text-xs border border-stone-700"
          >
            <button
              type="button"
              onClick={() => {
                onJumpToPing(ping);
                onDismissPing(ping.id);
              }}
              className="flex-1 flex items-center gap-2 text-left min-w-0"
            >
              <span
                className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
                style={{ backgroundColor: ping.fromColor }}
              >
                <BellRing className="w-3 h-3 text-white" />
              </span>
              <span className="truncate">
                <strong>{ping.fromName}</strong> pinged{" "}
                <strong className="text-amber-300">
                  {ping.clueNumber}-{dirLabel}
                </strong>{" "}
                — tap to jump
              </span>
            </button>
            <button
              type="button"
              onClick={() => onDismissPing(ping.id)}
              className="p-1 text-stone-400 hover:text-white shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
