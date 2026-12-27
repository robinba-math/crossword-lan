import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { parsePuzzleFile } from "@crossword-lan/shared";
import express from "express";
import QRCode from "qrcode";
import { detectLanIps, isLoopbackAddress } from "./network.js";
import { PuzzleLibrary } from "./puzzles.js";
import { RoomManager } from "./room.js";
import { RealtimeHub } from "./ws.js";

function parseArgs(argv: string[]): { port: number; hostOverride?: string } {
  let port = Number.parseInt(process.env.PORT ?? "3000", 10);
  let hostOverride = process.env.LAN_HOST;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === "--port" || arg === "-p") && argv[i + 1]) {
      port = Number.parseInt(argv[++i]!, 10);
    } else if (arg === "--host" && argv[i + 1]) {
      hostOverride = argv[++i];
    }
  }
  if (Number.isNaN(port) || port <= 0 || port > 65535) port = 3000;
  return { port, ...(hostOverride ? { hostOverride } : {}) };
}

async function main() {
  const { port, hostOverride } = parseArgs(process.argv.slice(2));
  const repoRoot = path.resolve(import.meta.dirname, "../..");
  const puzzlesDir = path.join(repoRoot, "puzzles");
  const webDistDir = path.join(repoRoot, "web", "dist");
  const statePath = path.join(repoRoot, "server", "data", "state.json");

  const library = new PuzzleLibrary(puzzlesDir);
  const initialPuzzle = library.loadDefault();
  const room = new RoomManager(initialPuzzle, statePath);

  const { primaryIp, candidates } = detectLanIps(hostOverride);
  const lanUrl = `http://${primaryIp}:${port}`;
  const localUrl = `http://localhost:${port}`;

  const app = express();
  app.use(express.json({ limit: "5mb" }));

  // Room & LAN metadata (used by in-app QR share sheet)
  app.get("/api/info", (_req, res) => {
    res.json({
      lanUrl,
      localUrl,
      primaryIp,
      port,
      candidates,
      bridgeConnected: room.getSnapshot().bridgeConnected,
    });
  });

  // Loopback-only room cell state (used by extension "Sync Room -> NYT Tab" button)
  app.get("/api/bridge/state", (req, res) => {
    if (!isLoopbackAddress(req.socket.remoteAddress)) {
      res.status(403).json({ error: "Loopback only" });
      return;
    }
    const snap = room.getSnapshot();
    res.json({
      puzzleId: snap.puzzle.id,
      title: snap.puzzle.title,
      width: snap.puzzle.width,
      height: snap.puzzle.height,
      solved: snap.solved,
      cells: snap.cells.map((c) => ({ value: c.value, pencil: c.pencil })),
    });
  });

  // Catalog of puzzles in /puzzles directory
  app.get("/api/puzzles", (_req, res) => {
    res.json({
      activePuzzleId: room.getPuzzleId(),
      puzzles: library.listPuzzles(),
    });
  });

  // Switch active puzzle to one in /puzzles
  app.post("/api/puzzles/select", (req, res) => {
    const filename = typeof req.body?.filename === "string" ? req.body.filename : "";
    if (!filename) {
      res.status(400).json({ error: "Missing filename" });
      return;
    }
    try {
      const parsed = library.loadByFilename(filename);
      const snapshot = room.loadPuzzle(parsed);
      hub.broadcastSnapshot();
      res.json({ ok: true, puzzle: snapshot.puzzle });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Upload a .puz, .ipuz, or NYT JSON file directly from any browser
  app.post(
    "/api/puzzles/upload",
    express.raw({ type: "*/*", limit: "5mb" }),
    (req, res) => {
      const rawBody = req.body as Buffer;
      if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
        res.status(400).json({ error: "Empty upload body" });
        return;
      }
      const filenameHeader =
        typeof req.headers["x-filename"] === "string"
          ? decodeURIComponent(req.headers["x-filename"])
          : "uploaded-puzzle";

      try {
        const parsed = parsePuzzleFile(new Uint8Array(rawBody), filenameHeader);
        const snapshot = room.loadPuzzle(parsed);
        hub.broadcastSnapshot();
        res.json({ ok: true, puzzle: snapshot.puzzle });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  // Reset current puzzle progress
  app.post("/api/room/reset", (_req, res) => {
    room.resetCurrentPuzzle();
    hub.broadcastSnapshot();
    res.json({ ok: true });
  });

  // Serve built web app in production / single-port mode
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(webDistDir, "index.html"));
    });
  } else {
    app.get("/", (_req, res) => {
      res
        .status(200)
        .type("text/plain")
        .send(
          `crossword-lan API server running on ${lanUrl}\n\nIn dev mode, open the Vite frontend (usually http://${primaryIp}:5173) or run "npm run build" to serve everything from port ${port}.`
        );
    });
  }

  const server = http.createServer(app);
  const hub = new RealtimeHub(server, room);

  server.listen(port, "0.0.0.0", async () => {
    console.log("");
    console.log("==================================================");
    console.log("  crossword-lan — Local Multiplayer Crossword");
    console.log("==================================================");
    console.log(`  Host:   ${localUrl}`);
    console.log(`  Wi-Fi:  ${lanUrl}`);
    if (candidates.length > 1) {
      console.log(
        `  Other:  ${candidates
          .slice(1)
          .map((c) => `http://${c.address}:${port} (${c.interfaceName})`)
          .join(", ")}`
      );
    }
    console.log(`  Puzzle: ${room.getSnapshot().puzzle.title} (${room.getSnapshot().puzzle.width}×${room.getSnapshot().puzzle.height})`);
    console.log("--------------------------------------------------");
    try {
      const qr = await QRCode.toString(lanUrl, { type: "terminal", small: true });
      console.log(qr);
    } catch {
      // ignore terminal QR error
    }
  });

  const shutdown = () => {
    room.saveNow();
    hub.close();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Failed to start crossword-lan server:", err);
  process.exit(1);
});
