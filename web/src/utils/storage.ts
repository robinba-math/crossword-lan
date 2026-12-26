import { PLAYER_COLORS } from "@crossword-lan/shared";

const STORAGE_KEY = "crossword_lan_profile_v1";

export interface StoredProfile {
  playerId?: string;
  name: string;
  initials: string;
  color?: string;
}

export function loadStoredProfile(): StoredProfile | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredProfile>;
    if (!parsed.name || typeof parsed.name !== "string") return null;
    return {
      ...(parsed.playerId ? { playerId: parsed.playerId } : {}),
      name: parsed.name,
      initials: parsed.initials ?? "",
      ...(parsed.color ? { color: parsed.color } : {}),
    };
  } catch {
    return null;
  }
}

export function saveStoredProfile(profile: StoredProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore private-mode storage restrictions
  }
}

/**
 * Copy text to clipboard with plain-HTTP fallback (since navigator.clipboard requires HTTPS on LAN IPs).
 */
export async function copyTextCrossBrowser(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand
    }
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function formatTimer(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}
