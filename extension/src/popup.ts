import { getExtApi } from "./extApi.js";

const ext = getExtApi();

const serverBadge = document.getElementById("serverBadge") as HTMLSpanElement;
const sendBtn = document.getElementById("sendBtn") as HTMLButtonElement;
const syncToNytBtn = document.getElementById("syncToNytBtn") as HTMLButtonElement;
const tabHint = document.getElementById("tabHint") as HTMLParagraphElement;
const statusBox = document.getElementById("statusBox") as HTMLDivElement;
const mirrorToggle = document.getElementById("mirrorToggle") as HTMLInputElement;
const portInput = document.getElementById("portInput") as HTMLInputElement;
const savePortBtn = document.getElementById("savePortBtn") as HTMLButtonElement;
const openRoomLink = document.getElementById("openRoomLink") as HTMLAnchorElement;
const lanUrlText = document.getElementById("lanUrlText") as HTMLSpanElement;

interface PopupState {
  settings: { port: number; mirrorEnabled: boolean };
  serverInfo: {
    reachable: boolean;
    lanUrl?: string;
    localUrl?: string;
    roomPuzzleTitle?: string;
    roomDims?: string;
  };
  wsConnected: boolean;
  onNytTab: boolean;
  activeTabTitle: string;
  lastSyncedSummary: {
    title: string;
    width: number;
    height: number;
    method: string;
    syncedAt: number;
  } | null;
}

function showStatus(kind: "ok" | "err", text: string): void {
  statusBox.className = `status-box ${kind === "ok" ? "status-ok" : "status-err"}`;
  statusBox.textContent = text;
}

function renderState(state: PopupState): void {
  portInput.value = String(state.settings.port);
  mirrorToggle.checked = state.settings.mirrorEnabled;

  const localUrl = state.serverInfo.localUrl ?? `http://localhost:${state.settings.port}`;
  openRoomLink.href = localUrl;
  openRoomLink.textContent = `Open Local Room (localhost:${state.settings.port}) ↗`;
  lanUrlText.textContent = state.serverInfo.lanUrl
    ? `Wi-Fi: ${state.serverInfo.lanUrl}`
    : "";

  if (state.serverInfo.reachable) {
    serverBadge.className = "badge badge-ok";
    serverBadge.textContent = state.wsConnected
      ? `Synced :${state.settings.port}`
      : `Server Ready`;
  } else {
    serverBadge.className = "badge badge-err";
    serverBadge.textContent = "Server Offline";
  }

  if (!state.serverInfo.reachable) {
    sendBtn.disabled = true;
    syncToNytBtn.disabled = true;
    tabHint.textContent = `Start crossword-lan locally (npm start) on port ${state.settings.port}.`;
  } else if (!state.onNytTab) {
    sendBtn.disabled = true;
    syncToNytBtn.disabled = true;
    tabHint.textContent =
      "Switch to an open NYT Crossword tab (nytimes.com/crosswords/game/...) to send or sync.";
  } else {
    sendBtn.disabled = false;
    syncToNytBtn.disabled = false;
    tabHint.textContent = state.serverInfo.roomPuzzleTitle
      ? `Room has "${state.serverInfo.roomPuzzleTitle}"${state.serverInfo.roomDims ? ` (${state.serverInfo.roomDims})` : ""}. Click Play on NYT before syncing back.`
      : "Ready to import this NYT puzzle (plus any filled squares) into your shared room.";
  }

  if (state.lastSyncedSummary && statusBox.classList.contains("hidden")) {
    const s = state.lastSyncedSummary;
    showStatus("ok", `Last sent: ${s.title} (${s.width}×${s.height})`);
  }
}

async function refresh(): Promise<void> {
  const state = (await ext.runtime.sendMessage({
    type: "POPUP_GET_STATE",
  })) as PopupState;
  renderState(state);
}

sendBtn.addEventListener("click", async () => {
  sendBtn.disabled = true;
  syncToNytBtn.disabled = true;
  const origLabel = sendBtn.textContent;
  sendBtn.textContent = "Sending puzzle…";
  statusBox.className = "status-box hidden";

  try {
    const res = (await ext.runtime.sendMessage({
      type: "POPUP_SEND_PUZZLE",
    })) as {
      ok: boolean;
      error?: string;
      summary?: { title: string; width: number; height: number; method: string };
    };

    if (res.ok && res.summary) {
      showStatus(
        "ok",
        `Sent "${res.summary.title}" (${res.summary.width}×${res.summary.height}) to the shared room!`
      );
    } else {
      showStatus("err", res.error ?? "Failed to send puzzle.");
    }
  } catch (err) {
    showStatus("err", (err as Error).message);
  } finally {
    sendBtn.textContent = origLabel;
    await refresh();
  }
});

syncToNytBtn.addEventListener("click", async () => {
  sendBtn.disabled = true;
  syncToNytBtn.disabled = true;
  const origLabel = syncToNytBtn.textContent;
  syncToNytBtn.textContent = "Syncing room to NYT…";
  statusBox.className = "status-box hidden";

  try {
    const res = (await ext.runtime.sendMessage({
      type: "POPUP_SYNC_TO_NYT",
    })) as {
      ok: boolean;
      error?: string;
      roomTitle?: string;
      totalDiffs: number;
      verifiedCount: number;
      failedCount: number;
      alreadyMatched: number;
      totalCells: number;
    };

    if (!res.ok) {
      showStatus("err", res.error ?? "Failed to sync room back to NYT.");
    } else if (res.totalDiffs === 0) {
      showStatus(
        "ok",
        `NYT tab is already up to date (${res.alreadyMatched} squares matched).`
      );
    } else if (res.failedCount > 0) {
      showStatus(
        "ok",
        `Synced ${res.verifiedCount}/${res.totalDiffs} squares to NYT (${res.failedCount} unverified).`
      );
    } else {
      showStatus(
        "ok",
        `Synced ${res.verifiedCount}/${res.totalDiffs} squares to NYT!`
      );
    }
  } catch (err) {
    showStatus("err", (err as Error).message);
  } finally {
    syncToNytBtn.textContent = origLabel;
    await refresh();
  }
});

mirrorToggle.addEventListener("change", async () => {
  await ext.runtime.sendMessage({
    type: "POPUP_SET_SETTINGS",
    mirrorEnabled: mirrorToggle.checked,
  });
  await refresh();
});

savePortBtn.addEventListener("click", async () => {
  const parsed = Number.parseInt(portInput.value, 10);
  if (Number.isNaN(parsed) || parsed <= 0 || parsed > 65535) {
    showStatus("err", "Enter a valid port between 1 and 65535.");
    return;
  }
  await ext.runtime.sendMessage({
    type: "POPUP_SET_SETTINGS",
    port: parsed,
  });
  statusBox.className = "status-box hidden";
  await refresh();
});

void refresh();
