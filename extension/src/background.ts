import type {
  BridgeToServerMessage,
  ParsedPuzzle,
  ServerToBridgeMessage,
} from "@crossword-lan/shared";
import {
  type BridgeSettings,
  DEFAULT_SERVER_PORT,
  type ExtPort,
  getExtApi,
  loadSettings,
  saveSettings,
} from "./extApi.js";
import { isNytCrosswordUrl } from "./nytUrl.js";

const KEEPALIVE_ALARM = "crossword-lan-ws-keepalive";
const ext = getExtApi();

let settings: BridgeSettings = {
  port: DEFAULT_SERVER_PORT,
  mirrorEnabled: false,
};

let ws: WebSocket | null = null;
let wsConnected = false;
let pingTimer: ReturnType<typeof setInterval> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

const contentPorts = new Map<number, ExtPort>();
let syncedTabId: number | null = null;
let lastSyncedSummary: {
  title: string;
  width: number;
  height: number;
  method: string;
  syncedAt: number;
} | null = null;

function broadcastMirrorState(): void {
  for (const [tabId, p] of contentPorts.entries()) {
    const enabledForTab =
      settings.mirrorEnabled && (syncedTabId === null || syncedTabId === tabId);
    try {
      p.postMessage({ type: "BG_MIRROR_STATE", mirrorEnabled: enabledForTab });
    } catch {
      // ignore closed port
    }
  }
}

function sendBridge(msg: BridgeToServerMessage): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(msg));
  return true;
}

function stopPingTimer(): void {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
}

function closeBridgeSocket(): void {
  stopPingTimer();
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    try {
      ws.close();
    } catch {
      // ignore
    }
    ws = null;
  }
  wsConnected = false;
}

function connectBridge(): Promise<boolean> {
  if (ws && ws.readyState === WebSocket.OPEN) {
    return Promise.resolve(true);
  }

  closeBridgeSocket();
  const url = `ws://127.0.0.1:${settings.port}/bridge`;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (!settled) {
        settled = true;
        resolve(ok);
      }
    };

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      finish(false);
      return;
    }

    ws = socket;
    const timeout = setTimeout(() => finish(false), 2000);

    socket.onopen = () => {
      if (ws !== socket) return;
      clearTimeout(timeout);
      wsConnected = true;
      stopPingTimer();
      // 20s heartbeat keeps Chrome MV3 service worker alive while connected
      pingTimer = setInterval(() => {
        sendBridge({ type: "bridge_ping", ts: Date.now() });
      }, 20_000);
      finish(true);
    };

    socket.onmessage = (event) => {
      if (ws !== socket) return;
      let msg: ServerToBridgeMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerToBridgeMessage;
      } catch {
        return;
      }

      if (msg.type === "server_cell_to_nyt" && settings.mirrorEnabled) {
        const targetPort =
          (syncedTabId !== null ? contentPorts.get(syncedTabId) : undefined) ??
          contentPorts.values().next().value;
        if (targetPort) {
          try {
            targetPort.postMessage({
              type: "BG_CELL_TO_NYT",
              cellIndex: msg.cellIndex,
              value: msg.value,
              pencil: msg.pencil,
            });
          } catch {
            // ignore stale port
          }
        }
      }
    };

    socket.onclose = () => {
      clearTimeout(timeout);
      if (ws === socket) {
        ws = null;
        wsConnected = false;
        stopPingTimer();
      }
      finish(false);
      // Auto-reconnect while mirror mode is on or an NYT tab is attached
      if ((settings.mirrorEnabled || contentPorts.size > 0) && !reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          void connectBridge();
        }, 3000);
      }
    };

    socket.onerror = () => {
      // onclose handles cleanup/reconnect
    };
  });
}

async function syncKeepaliveAlarm(): Promise<void> {
  if (settings.mirrorEnabled) {
    ext.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
  } else {
    await ext.alarms.clear(KEEPALIVE_ALARM);
  }
}

ext.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM && settings.mirrorEnabled) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      void connectBridge();
    } else {
      sendBridge({ type: "bridge_ping", ts: Date.now() });
    }
  }
});

// Content script connections from NYT crossword tabs
ext.runtime.onConnect.addListener((port) => {
  if (port.name !== "nyt-content") return;
  const tabId = port.sender?.tab?.id;
  if (tabId === undefined) return;

  contentPorts.set(tabId, port);
  const enabledForTab =
    settings.mirrorEnabled && (syncedTabId === null || syncedTabId === tabId);
  port.postMessage({ type: "BG_MIRROR_STATE", mirrorEnabled: enabledForTab });

  if (settings.mirrorEnabled) {
    void connectBridge();
  }

  port.onMessage.addListener((msg: Record<string, unknown>) => {
    if (msg.type === "CONTENT_CELL_CHANGED" && settings.mirrorEnabled) {
      if (syncedTabId !== null && syncedTabId !== tabId) return;
      sendBridge({
        type: "bridge_cell_from_nyt",
        cellIndex: Number(msg.cellIndex),
        value: String(msg.value ?? ""),
        pencil: Boolean(msg.pencil),
        ...(typeof msg.status === "string"
          ? { status: msg.status as "none" | "checked-ok" | "checked-wrong" | "revealed" }
          : {}),
      });
    }
  });

  port.onDisconnect.addListener(() => {
    if (contentPorts.get(tabId) === port) {
      contentPorts.delete(tabId);
    }
  });
});

async function checkServerInfo(portNum: number): Promise<{
  reachable: boolean;
  lanUrl?: string;
  localUrl?: string;
  roomPuzzleTitle?: string;
  roomDims?: string;
}> {
  try {
    const res = await fetch(`http://127.0.0.1:${portNum}/api/info`, {
      cache: "no-store",
    });
    if (!res.ok) return { reachable: false };
    const data = (await res.json()) as { lanUrl?: string; localUrl?: string };
    let roomPuzzleTitle: string | undefined;
    let roomDims: string | undefined;
    try {
      const stateRes = await fetch(`http://127.0.0.1:${portNum}/api/bridge/state`, {
        cache: "no-store",
      });
      if (stateRes.ok) {
        const stateData = (await stateRes.json()) as {
          title?: string;
          width?: number;
          height?: number;
        };
        if (stateData.title) roomPuzzleTitle = stateData.title;
        if (stateData.width && stateData.height) {
          roomDims = `${stateData.width}×${stateData.height}`;
        }
      }
    } catch {
      // Non-fatal if bridge state endpoint is unavailable
    }
    return {
      reachable: true,
      ...(data.lanUrl ? { lanUrl: data.lanUrl } : {}),
      ...(data.localUrl ? { localUrl: data.localUrl } : {}),
      ...(roomPuzzleTitle ? { roomPuzzleTitle } : {}),
      ...(roomDims ? { roomDims } : {}),
    };
  } catch {
    return { reachable: false };
  }
}

async function handleSyncRoomToNyt(): Promise<{
  ok: boolean;
  error?: string;
  roomTitle?: string;
  totalDiffs: number;
  verifiedCount: number;
  failedCount: number;
  alreadyMatched: number;
  totalCells: number;
}> {
  const emptyFail = (error: string) => ({
    ok: false,
    error,
    totalDiffs: 0,
    verifiedCount: 0,
    failedCount: 0,
    alreadyMatched: 0,
    totalCells: 0,
  });

  const tabs = await ext.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs[0];
  if (!activeTab?.id || !isNytCrosswordUrl(activeTab.url)) {
    return emptyFail(
      "Open an NYT Crossword tab (nytimes.com/crosswords/game/...) first."
    );
  }

  let state: {
    puzzleId: string;
    title: string;
    width: number;
    height: number;
    solved: boolean;
    cells: Array<{ value: string; pencil: boolean }>;
  };
  try {
    const res = await fetch(`http://127.0.0.1:${settings.port}/api/bridge/state`, {
      cache: "no-store",
    });
    if (!res.ok) {
      return emptyFail(
        `Could not read room state from localhost:${settings.port} (HTTP ${res.status}). Restart crossword-lan if it was started before this update.`
      );
    }
    state = await res.json();
  } catch {
    return emptyFail(
      `Cannot reach local server on 127.0.0.1:${settings.port}. Make sure crossword-lan is running.`
    );
  }

  try {
    const result = (await ext.tabs.sendMessage(activeTab.id, {
      type: "CONTENT_SYNC_FROM_ROOM",
      cells: state.cells,
    })) as {
      ok: boolean;
      error?: string;
      totalDiffs: number;
      verifiedCount: number;
      failedCount: number;
      alreadyMatched: number;
      totalCells: number;
    };
    return { ...result, roomTitle: state.title };
  } catch {
    return emptyFail(
      "Extension script isn't active on this tab yet. Refresh the NYT crossword tab once and try Sync again."
    );
  }
}

async function handleSendActivePuzzle(): Promise<{
  ok: boolean;
  error?: string;
  summary?: typeof lastSyncedSummary;
}> {
  const tabs = await ext.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs[0];
  if (!activeTab?.id || !isNytCrosswordUrl(activeTab.url)) {
    return {
      ok: false,
      error: "Open an NYT Crossword tab (nytimes.com/crosswords/game/...) first.",
    };
  }

  // Ask content script on that tab to extract the live puzzle
  let extracted: { ok: boolean; puzzle?: ParsedPuzzle; method?: string; error?: string };
  try {
    extracted = await ext.tabs.sendMessage(activeTab.id, {
      type: "CONTENT_EXTRACT_PUZZLE",
    });
  } catch {
    return {
      ok: false,
      error:
        "Extension script isn't active on this tab yet. Refresh the NYT crossword tab once and click Send again.",
    };
  }

  if (!extracted?.ok || !extracted.puzzle) {
    return {
      ok: false,
      error: extracted?.error ?? "Could not extract puzzle from this NYT tab.",
    };
  }

  // Connect to loopback /bridge and push the puzzle
  const connected = await connectBridge();
  if (!connected) {
    return {
      ok: false,
      error: `Cannot reach local server on 127.0.0.1:${settings.port}. Make sure crossword-lan is running.`,
    };
  }

  const sent = sendBridge({
    type: "bridge_load_puzzle",
    puzzle: extracted.puzzle,
  });
  if (!sent) {
    return { ok: false, error: "Bridge WebSocket closed before puzzle could be sent." };
  }

  syncedTabId = activeTab.id;
  lastSyncedSummary = {
    title: extracted.puzzle.meta.title,
    width: extracted.puzzle.meta.width,
    height: extracted.puzzle.meta.height,
    method: extracted.method ?? "json",
    syncedAt: Date.now(),
  };

  broadcastMirrorState();
  try {
    await ext.tabs.create({ url: `http://localhost:${settings.port}`, active: true });
  } catch {
    // Non-fatal if tab creation is blocked
  }
  return { ok: true, summary: lastSyncedSummary };
}

ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "POPUP_GET_STATE") {
    (async () => {
      settings = await loadSettings();
      const [serverInfo, tabs] = await Promise.all([
        checkServerInfo(settings.port),
        ext.tabs.query({ active: true, currentWindow: true }),
      ]);
      const activeTab = tabs[0];
      const onNytTab = isNytCrosswordUrl(activeTab?.url);
      sendResponse({
        settings,
        serverInfo,
        wsConnected,
        onNytTab,
        activeTabTitle: activeTab?.title ?? "",
        lastSyncedSummary,
      });
    })();
    return true;
  }

  if (msg?.type === "POPUP_SEND_PUZZLE") {
    (async () => {
      settings = await loadSettings();
      const res = await handleSendActivePuzzle();
      sendResponse(res);
    })();
    return true;
  }

  if (msg?.type === "POPUP_SYNC_TO_NYT") {
    (async () => {
      settings = await loadSettings();
      const res = await handleSyncRoomToNyt();
      sendResponse(res);
    })();
    return true;
  }

  if (msg?.type === "POPUP_SET_SETTINGS") {
    (async () => {
      const prevPort = settings.port;
      settings = await saveSettings({
        ...(msg.port !== undefined ? { port: Number(msg.port) } : {}),
        ...(msg.mirrorEnabled !== undefined
          ? { mirrorEnabled: Boolean(msg.mirrorEnabled) }
          : {}),
      });
      await syncKeepaliveAlarm();
      if (settings.port !== prevPort) {
        closeBridgeSocket();
      }
      if (settings.mirrorEnabled) {
        await connectBridge();
      }
      broadcastMirrorState();
      const serverInfo = await checkServerInfo(settings.port);
      sendResponse({ ok: true, settings, serverInfo, wsConnected });
    })();
    return true;
  }

  return false;
});

// Initialize settings on service worker wake
loadSettings()
  .then((loaded) => {
    settings = loaded;
    void syncKeepaliveAlarm();
    if (settings.mirrorEnabled) {
      void connectBridge();
    }
  })
  .catch(() => {});
