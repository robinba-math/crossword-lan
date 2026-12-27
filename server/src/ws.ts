import type http from "node:http";
import {
  type BridgeToServerMessage,
  type ClientMessage,
  type ServerMessage,
  type ServerToBridgeMessage,
} from "@crossword-lan/shared";
import { WebSocket, WebSocketServer } from "ws";
import { isLoopbackAddress } from "./network.js";
import type { RoomManager } from "./room.js";

interface PlayerSocket extends WebSocket {
  playerId?: string;
  isAlive?: boolean;
}

interface BridgeSocket extends WebSocket {
  isAlive?: boolean;
}

export class RealtimeHub {
  private playerWss = new WebSocketServer({ noServer: true });
  private bridgeWss = new WebSocketServer({ noServer: true });
  private bridgeSocket: BridgeSocket | null = null;
  private heartbeatInterval: NodeJS.Timeout;
  private clockInterval: NodeJS.Timeout;

  constructor(
    private readonly server: http.Server,
    private readonly room: RoomManager
  ) {
    this.setupUpgradeRouting();
    this.setupPlayerHandlers();
    this.setupBridgeHandlers();

    // 20-second ping/pong heartbeat to clean up dead mobile sockets promptly
    this.heartbeatInterval = setInterval(() => {
      for (const client of this.playerWss.clients as Set<PlayerSocket>) {
        if (client.isAlive === false) {
          client.terminate();
          continue;
        }
        client.isAlive = false;
        client.ping();
      }
      if (this.bridgeSocket) {
        if (this.bridgeSocket.isAlive === false) {
          this.bridgeSocket.terminate();
        } else {
          this.bridgeSocket.isAlive = false;
          this.bridgeSocket.ping();
        }
      }
    }, 20_000);

    // 1-second authoritative game timer
    this.clockInterval = setInterval(() => {
      const tick = this.room.tickSecond();
      if (tick) {
        this.broadcastToPlayers({
          type: "timer_updated",
          timerSeconds: tick.timerSeconds,
          timerRunning: tick.timerRunning,
        });
      }
    }, 1_000);
  }

  public close(): void {
    clearInterval(this.heartbeatInterval);
    clearInterval(this.clockInterval);
    this.playerWss.close();
    this.bridgeWss.close();
  }

  private setupUpgradeRouting(): void {
    this.server.on("upgrade", (req, socket, head) => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

      if (url.pathname === "/ws") {
        this.playerWss.handleUpgrade(req, socket, head, (ws) => {
          this.playerWss.emit("connection", ws, req);
        });
        return;
      }

      if (url.pathname === "/bridge") {
        // Strictly restrict /bridge to loopback (host machine only)
        if (!isLoopbackAddress(req.socket.remoteAddress)) {
          socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        this.bridgeWss.handleUpgrade(req, socket, head, (ws) => {
          this.bridgeWss.emit("connection", ws, req);
        });
        return;
      }

      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
    });
  }

  private sendToPlayer(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendToBridge(msg: ServerToBridgeMessage): void {
    if (this.bridgeSocket && this.bridgeSocket.readyState === WebSocket.OPEN) {
      this.bridgeSocket.send(JSON.stringify(msg));
    }
  }

  public broadcastToPlayers(msg: ServerMessage, exclude?: WebSocket): void {
    const serialized = JSON.stringify(msg);
    for (const client of this.playerWss.clients) {
      if (client !== exclude && client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }

  public broadcastSnapshot(): void {
    this.broadcastToPlayers({
      type: "snapshot",
      snapshot: this.room.getSnapshot(),
    });
  }

  private setupPlayerHandlers(): void {
    this.playerWss.on("connection", (ws: PlayerSocket) => {
      ws.isAlive = true;
      ws.on("pong", () => {
        ws.isAlive = true;
      });

      ws.on("message", (raw) => {
        let msg: ClientMessage;
        try {
          msg = JSON.parse(raw.toString("utf8")) as ClientMessage;
        } catch {
          this.sendToPlayer(ws, { type: "error", message: "Invalid JSON message" });
          return;
        }

        switch (msg.type) {
          case "join": {
            const player = this.room.joinPlayer({
              playerId: msg.playerId,
              name: msg.name,
              initials: msg.initials,
              color: msg.color,
            });
            ws.playerId = player.id;
            this.sendToPlayer(ws, {
              type: "welcome",
              playerId: player.id,
              snapshot: this.room.getSnapshot(),
            });
            this.broadcastToPlayers(
              { type: "presence_updated", players: this.room.getPlayers() },
              ws
            );
            break;
          }

          case "update_profile": {
            if (!ws.playerId) return;
            const updated = this.room.updatePlayerProfile(ws.playerId, {
              name: msg.name,
              initials: msg.initials,
              color: msg.color,
            });
            if (updated) {
              this.broadcastToPlayers({
                type: "presence_updated",
                players: this.room.getPlayers(),
              });
            }
            break;
          }

          case "set_cell": {
            if (!ws.playerId) return;
            const res = this.room.setCell(
              msg.cellIndex,
              msg.value,
              msg.pencil,
              ws.playerId
            );
            if (!res) return;

            this.broadcastToPlayers({
              type: "cell_updated",
              version: res.version,
              cellIndex: res.cellIndex,
              cell: res.cell,
              solved: res.solved,
              almostThere: res.almostThere,
              ...(msg.clientSeq !== undefined ? { clientSeq: msg.clientSeq } : {}),
              actorId: ws.playerId,
            });

            if (res.changed) {
              this.sendToBridge({
                type: "server_cell_to_nyt",
                cellIndex: res.cellIndex,
                value: res.cell.value,
                pencil: res.cell.pencil,
              });
            }

            if (res.justSolved) {
              this.broadcastToPlayers({
                type: "puzzle_solved",
                elapsedSeconds: this.room.getSnapshot().timerSeconds,
                stats: res.stats,
              });
            }
            break;
          }

          case "set_cursor": {
            if (!ws.playerId) return;
            if (this.room.setCursor(ws.playerId, msg.activeCell, msg.direction)) {
              this.broadcastToPlayers(
                { type: "presence_updated", players: this.room.getPlayers() },
                ws
              );
            }
            break;
          }

          case "set_following": {
            if (!ws.playerId) return;
            if (this.room.setFollowing(ws.playerId, msg.followingPlayerId)) {
              this.broadcastToPlayers({
                type: "presence_updated",
                players: this.room.getPlayers(),
              });
            }
            break;
          }

          case "ping_clue": {
            if (!ws.playerId) return;
            const ping = this.room.createCluePing(
              ws.playerId,
              msg.direction,
              msg.clueNumber,
              msg.cellIndex
            );
            if (ping) {
              this.broadcastToPlayers({ type: "clue_pinged", ping });
            }
            break;
          }

          case "toggle_timer": {
            const next = this.room.setTimerRunning(msg.running);
            this.broadcastToPlayers({
              type: "timer_updated",
              timerSeconds: next.timerSeconds,
              timerRunning: next.timerRunning,
            });
            break;
          }

          case "check_puzzle": {
            const res = this.room.checkPuzzle();
            if (res.checked) {
              this.broadcastSnapshot();
            }
            break;
          }

          case "request_snapshot": {
            this.sendToPlayer(ws, {
              type: "snapshot",
              snapshot: this.room.getSnapshot(),
            });
            break;
          }

          case "ping": {
            this.sendToPlayer(ws, { type: "pong", ts: msg.ts });
            break;
          }
        }
      });

      ws.on("close", () => {
        if (!ws.playerId) return;
        // Only mark offline if no other socket holds this playerId (e.g. fast phone reconnect)
        let stillOpen = false;
        for (const other of this.playerWss.clients as Set<PlayerSocket>) {
          if (other !== ws && other.playerId === ws.playerId && other.readyState === WebSocket.OPEN) {
            stillOpen = true;
            break;
          }
        }
        if (!stillOpen && this.room.disconnectPlayer(ws.playerId)) {
          this.broadcastToPlayers({
            type: "presence_updated",
            players: this.room.getPlayers(),
          });
        }
      });
    });
  }

  private setupBridgeHandlers(): void {
    this.bridgeWss.on("connection", (ws: BridgeSocket) => {
      if (this.bridgeSocket && this.bridgeSocket.readyState === WebSocket.OPEN) {
        this.bridgeSocket.close(1000, "Replaced by new bridge connection");
      }
      this.bridgeSocket = ws;
      ws.isAlive = true;
      this.room.setBridgeConnected(true);
      this.broadcastSnapshot();

      this.sendToBridge({
        type: "bridge_ready",
        puzzleId: this.room.getPuzzleId(),
      });

      ws.on("pong", () => {
        ws.isAlive = true;
      });

      ws.on("message", (raw) => {
        let msg: BridgeToServerMessage;
        try {
          msg = JSON.parse(raw.toString("utf8")) as BridgeToServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case "bridge_load_puzzle": {
            this.room.loadPuzzle(msg.puzzle);
            this.broadcastSnapshot();
            break;
          }
          case "bridge_cell_from_nyt": {
            const res = this.room.setCell(
              msg.cellIndex,
              msg.value,
              msg.pencil,
              undefined,
              msg.status
            );
            if (res && res.changed) {
              this.broadcastToPlayers({
                type: "cell_updated",
                version: res.version,
                cellIndex: res.cellIndex,
                cell: res.cell,
                solved: res.solved,
                almostThere: res.almostThere,
              });
              if (res.justSolved) {
                this.broadcastToPlayers({
                  type: "puzzle_solved",
                  elapsedSeconds: this.room.getSnapshot().timerSeconds,
                  stats: res.stats,
                });
              }
            }
            break;
          }
          case "bridge_timer_sync": {
            const next = this.room.syncTimerFromBridge(msg.timerSeconds, msg.timerRunning);
            this.broadcastToPlayers({
              type: "timer_updated",
              timerSeconds: next.timerSeconds,
              timerRunning: next.timerRunning,
            });
            break;
          }
          case "bridge_solved": {
            const info = this.room.markSolvedFromBridge();
            this.broadcastToPlayers({
              type: "puzzle_solved",
              elapsedSeconds: info.elapsedSeconds,
              stats: info.stats,
            });
            break;
          }
          case "bridge_ping": {
            this.sendToBridge({ type: "bridge_pong", ts: msg.ts });
            break;
          }
        }
      });

      ws.on("close", () => {
        if (this.bridgeSocket === ws) {
          this.bridgeSocket = null;
          this.room.setBridgeConnected(false);
          this.broadcastSnapshot();
        }
      });
    });
  }
}
