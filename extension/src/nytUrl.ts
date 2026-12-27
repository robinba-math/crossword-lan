/**
 * Map an NYT Crossword web page URL to candidate same-origin NYT v6 puzzle JSON API URLs.
 */
export function resolveNytPuzzleApiUrls(pageUrl: string): string[] {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return [];
  }

  if (!url.hostname.endsWith("nytimes.com")) return [];
  const path = url.pathname.replace(/\/+$/, "");

  // /crosswords/game/daily/YYYY/MM/DD
  const dailyDate = path.match(/^\/crosswords\/game\/daily\/(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (dailyDate) {
    const [, y, m, d] = dailyDate;
    const mm = m!.padStart(2, "0");
    const dd = d!.padStart(2, "0");
    return [`https://www.nytimes.com/svc/crosswords/v6/puzzle/daily/${y}-${mm}-${dd}.json`];
  }

  // /crosswords/game/daily (today's daily)
  if (path === "/crosswords/game/daily") {
    return ["https://www.nytimes.com/svc/crosswords/v6/puzzle/daily.json"];
  }

  // /crosswords/game/mini/YYYY/MM/DD
  const miniDate = path.match(/^\/crosswords\/game\/mini\/(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (miniDate) {
    const [, y, m, d] = miniDate;
    const mm = m!.padStart(2, "0");
    const dd = d!.padStart(2, "0");
    return [`https://www.nytimes.com/svc/crosswords/v6/puzzle/mini/${y}-${mm}-${dd}.json`];
  }

  // /crosswords/game/mini (today's mini)
  if (path === "/crosswords/game/mini") {
    return ["https://www.nytimes.com/svc/crosswords/v6/puzzle/mini.json"];
  }

  // /crosswords/game/midi/YYYY/MM/DD
  const midiDate = path.match(/^\/crosswords\/game\/midi\/(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (midiDate) {
    const [, y, m, d] = midiDate;
    const mm = m!.padStart(2, "0");
    const dd = d!.padStart(2, "0");
    return [`https://www.nytimes.com/svc/crosswords/v6/puzzle/midi/${y}-${mm}-${dd}.json`];
  }

  // /crosswords/game/midi (today's midi)
  if (path === "/crosswords/game/midi") {
    return ["https://www.nytimes.com/svc/crosswords/v6/puzzle/midi.json"];
  }

  // /crosswords/game/bonus/YYYY/MM
  const bonusDate = path.match(/^\/crosswords\/game\/bonus\/(\d{4})\/(\d{1,2})$/);
  if (bonusDate) {
    const [, y, m] = bonusDate;
    const mm = m!.padStart(2, "0");
    return [`https://www.nytimes.com/svc/crosswords/v6/puzzle/bonus/${y}-${mm}.json`];
  }

  // /crosswords/game/special/<slug>
  const special = path.match(/^\/crosswords\/game\/special\/([^/]+)$/);
  if (special) {
    return [
      `https://www.nytimes.com/svc/crosswords/v6/puzzle/special/${special[1]}.json`,
      `https://www.nytimes.com/svc/crosswords/v6/puzzle/${special[1]}.json`,
    ];
  }

  // /crosswords/game/<numericId> or /crosswords/game/<kind>/<numericId>
  const numericId = path.match(/^\/crosswords\/game\/(?:[^/]+\/)?(\d+)$/);
  if (numericId) {
    return [`https://www.nytimes.com/svc/crosswords/v6/puzzle/${numericId[1]}.json`];
  }

  return [];
}

export function isNytCrosswordUrl(pageUrl?: string): boolean {
  if (!pageUrl) return false;
  try {
    const u = new URL(pageUrl);
    return u.hostname.endsWith("nytimes.com") && u.pathname.startsWith("/crosswords/game/");
  } catch {
    return false;
  }
}
