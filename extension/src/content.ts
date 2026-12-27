import {
  type ParsedPuzzle,
  isNytJsonObject,
  parseNytJson,
} from "@crossword-lan/shared";
import { type ExtPort, getExtApi } from "./extApi.js";
import {
  NytWriteQueue,
  findCellsGroup,
  readDomCells,
  readDomInitialCells,
  scrapePuzzleFromDom,
  tryClickNytPlayButton,
} from "./nytDom.js";
import { resolveNytPuzzleApiUrls } from "./nytUrl.js";

const PAYLOAD_EVENT = "crossword-lan-nyt-payload";
const REQUEST_EVENT = "crossword-lan-request-payload";

let capturedNytPayload: { url: string; data: unknown; capturedAt: number } | null = null;
let mirrorEnabled = false;
let port: ExtPort | null = null;
let observer: MutationObserver | null = null;
let lastObservedValues = new Map<number, { value: string; pencil: boolean; status: string }>();
const writeQueue = new NytWriteQueue();

// Capture payloads published by pageHook.ts in the MAIN world
window.addEventListener(PAYLOAD_EVENT, (evt: Event) => {
  const custom = evt as CustomEvent<string>;
  if (typeof custom.detail !== "string") return;
  try {
    const parsed = JSON.parse(custom.detail) as {
      url: string;
      data: unknown;
      capturedAt: number;
    };
    if (isNytJsonObject(parsed.data)) {
      capturedNytPayload = parsed;
    }
  } catch {
    // ignore malformed payloads
  }
});

// Ask pageHook.ts to replay any payload captured before document_idle
window.dispatchEvent(new CustomEvent(REQUEST_EVENT));

async function fetchNytJsonSameOrigin(): Promise<unknown | null> {
  const candidates = resolveNytPuzzleApiUrls(window.location.href);
  for (const apiUrl of candidates) {
    try {
      const res = await fetch(apiUrl, { credentials: "include" });
      if (!res.ok) continue;
      const json = await res.json();
      if (isNytJsonObject(json)) {
        return json;
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function extractCurrentPuzzle(): Promise<{
  puzzle: ParsedPuzzle;
  method: "captured-json" | "api-fetch" | "dom-scrape";
}> {
  // Auto-dismiss NYT's Play/Continue/Resume overlay if present so manual click isn't required
  const beforeClickTs = Date.now();
  const clickedPlay = tryClickNytPlayButton();
  if (clickedPlay) {
    while (Date.now() - beforeClickTs < 2500) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (capturedNytPayload && capturedNytPayload.capturedAt >= beforeClickTs) {
        break;
      }
      if (Date.now() - beforeClickTs >= 700 && readDomCells().length >= 9) {
        break;
      }
    }
  }

  // Re-ping pageHook in case a puzzle loaded via SPA navigation
  window.dispatchEvent(new CustomEvent(REQUEST_EVENT));

  let rawJson: unknown | null = null;
  let method: "captured-json" | "api-fetch" | "dom-scrape" = "captured-json";

  // Tier 1: Prefer same-origin API fetch when URL matches cleanly (guarantees current puzzle on SPA nav),
  // otherwise use passively captured JSON from pageHook!
  rawJson = await fetchNytJsonSameOrigin();
  if (rawJson) {
    method = "api-fetch";
  } else if (capturedNytPayload && isNytJsonObject(capturedNytPayload.data)) {
    rawJson = capturedNytPayload.data;
    method = "captured-json";
  }

  if (rawJson) {
    const parsed = parseNytJson(rawJson, "NYT Crossword", "nyt-bridge");
    const initialCells = readDomInitialCells(parsed.meta.grid.length);
    if (initialCells) {
      parsed.initialCells = initialCells;
    }
    return { puzzle: parsed, method };
  }

  // Tier 3: Resilient DOM scraper fallback
  const scraped = scrapePuzzleFromDom();
  if (scraped) {
    return { puzzle: scraped, method: "dom-scrape" };
  }

  throw new Error(
    "Could not read an NYT puzzle on this page. Make sure the crossword grid is loaded and try again."
  );
}

// --- Outbound NYT DOM observer (when live mirror mode is active) ---

function snapshotObservedDom(): void {
  lastObservedValues.clear();
  for (const c of readDomCells()) {
    if (!c.isBlack) {
      lastObservedValues.set(c.index, {
        value: c.value,
        pencil: c.pencil,
        status: c.status,
      });
    }
  }
}

function startDomObserver(): void {
  stopDomObserver();
  const group = findCellsGroup();
  if (!group) return;
  snapshotObservedDom();

  let pendingScan = false;
  observer = new MutationObserver(() => {
    if (!mirrorEnabled || pendingScan) return;
    pendingScan = true;
    queueMicrotask(() => {
      pendingScan = false;
      if (!mirrorEnabled) return;
      for (const cell of readDomCells()) {
        if (cell.isBlack) continue;
        const prev = lastObservedValues.get(cell.index);
        if (
          prev &&
          prev.value === cell.value &&
          prev.pencil === cell.pencil &&
          prev.status === cell.status
        ) {
          continue;
        }
        lastObservedValues.set(cell.index, {
          value: cell.value,
          pencil: cell.pencil,
          status: cell.status,
        });

        if (writeQueue.isSuppressedEcho(cell.index, cell.value, cell.pencil)) {
          continue;
        }

        port?.postMessage({
          type: "CONTENT_CELL_CHANGED",
          cellIndex: cell.index,
          value: cell.value,
          pencil: cell.pencil,
          status: cell.status,
        });
      }
    });
  });

  observer.observe(group, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["class"],
  });
}

function stopDomObserver(): void {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  writeQueue.clear();
}

// --- Auto-reconnecting Port to Extension Background Worker ---

function connectPort(): void {
  const ext = getExtApi();
  try {
    const p = ext.runtime.connect({ name: "nyt-content" });
    port = p;

    p.onMessage.addListener((msg: Record<string, unknown>) => {
      if (msg.type === "BG_MIRROR_STATE") {
        const nextMirror = Boolean(msg.mirrorEnabled);
        mirrorEnabled = nextMirror;
        if (mirrorEnabled) {
          startDomObserver();
        } else {
          stopDomObserver();
        }
      } else if (msg.type === "BG_CELL_TO_NYT" && mirrorEnabled) {
        writeQueue.enqueue(
          Number(msg.cellIndex),
          String(msg.value ?? ""),
          Boolean(msg.pencil)
        );
      }
    });

    p.onDisconnect.addListener(() => {
      if (port === p) port = null;
      // Reconnect gently in case Chrome MV3 service worker restarted
      window.setTimeout(() => {
        if (!port) connectPort();
      }, 2500);
    });
  } catch {
    // Extension context invalidated (e.g. extension reloaded)
  }
}

connectPort();

// Handle direct request/response messages from the popup or background worker
const ext = getExtApi();
ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "CONTENT_EXTRACT_PUZZLE") {
    extractCurrentPuzzle()
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((err) =>
        sendResponse({ ok: false, error: (err as Error).message })
      );
    return true; // keep channel open for async response
  }

  if (msg?.type === "CONTENT_SYNC_FROM_ROOM") {
    const cells = Array.isArray(msg.cells)
      ? (msg.cells as Array<{ value: string; pencil: boolean }>)
      : [];
    writeQueue
      .syncCellsBatch(cells)
      .then((result) => sendResponse(result))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: (err as Error).message,
          totalDiffs: 0,
          verifiedCount: 0,
          failedCount: 0,
          alreadyMatched: 0,
          totalCells: cells.length,
        })
      );
    return true;
  }

  if (msg?.type === "CONTENT_PING_STATUS") {
    const hasGrid = Boolean(findCellsGroup());
    sendResponse({
      ok: true,
      hasGrid,
      mirrorEnabled,
      visibilityState: document.visibilityState,
    });
    return false;
  }
  return false;
});
