// Minimal cross-browser MV3 wrapper (Chrome + Firefox compatible)

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface ExtPort {
  name: string;
  sender?: { tab?: { id?: number; url?: string } };
  postMessage: (msg: unknown) => void;
  disconnect: () => void;
  onMessage: { addListener: (cb: (msg: any) => void) => void };
  onDisconnect: { addListener: (cb: () => void) => void };
}

export interface ExtTab {
  id?: number;
  url?: string;
  title?: string;
}

interface RawExtensionApi {
  runtime: {
    connect: (info?: { name?: string }) => ExtPort;
    sendMessage: (msg: unknown) => Promise<any>;
    onMessage: {
      addListener: (
        cb: (
          msg: any,
          sender: { tab?: ExtTab },
          sendResponse: (resp?: unknown) => void
        ) => boolean | void | Promise<unknown>
      ) => void;
    };
    onConnect: {
      addListener: (cb: (port: ExtPort) => void) => void;
    };
    lastError?: { message?: string };
  };
  tabs: {
    query: (queryInfo: {
      active?: boolean;
      currentWindow?: boolean;
      url?: string | string[];
    }) => Promise<ExtTab[]>;
    create: (createProperties: { url: string; active?: boolean }) => Promise<ExtTab>;
    sendMessage: (tabId: number, msg: unknown) => Promise<any>;
  };
  storage: {
    local: {
      get: (keys: string | string[] | Record<string, unknown>) => Promise<Record<string, any>>;
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
  alarms: {
    create: (name: string, alarmInfo: { periodInMinutes: number }) => void;
    clear: (name: string) => Promise<boolean>;
    onAlarm: {
      addListener: (cb: (alarm: { name: string }) => void) => void;
    };
  };
}

export function getExtApi(): RawExtensionApi {
  const g = globalThis as unknown as {
    browser?: RawExtensionApi;
    chrome?: RawExtensionApi;
  };
  const api = g.browser ?? g.chrome;
  if (!api) {
    throw new Error("WebExtension API not found");
  }
  return api;
}

export const DEFAULT_SERVER_PORT = 3000;

export interface BridgeSettings {
  port: number;
  mirrorEnabled: boolean;
}

export async function loadSettings(): Promise<BridgeSettings> {
  const ext = getExtApi();
  const data = await ext.storage.local.get({
    port: DEFAULT_SERVER_PORT,
    mirrorEnabled: false, // Default to safe one-click import; user can opt into live write-back!
  });
  const port = Number(data.port);
  return {
    port: Number.isInteger(port) && port > 0 && port <= 65535 ? port : DEFAULT_SERVER_PORT,
    mirrorEnabled: Boolean(data.mirrorEnabled),
  };
}

export async function saveSettings(partial: Partial<BridgeSettings>): Promise<BridgeSettings> {
  const ext = getExtApi();
  const current = await loadSettings();
  const next: BridgeSettings = { ...current, ...partial };
  await ext.storage.local.set(next as unknown as Record<string, unknown>);
  return next;
}
