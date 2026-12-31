import { Server as HttpServer, IncomingMessage } from "http";
import { Duplex } from "stream";
import { WebSocketServer, WebSocket } from "ws";
import { verifyToken } from "@clerk/backend";
import { getMemberRole } from "../workspaces/pmx/middleware/workspaceAccess.js";
import { WireConversationModel } from "../models/WireModel.js";
import { attachWsDispatcher } from "./wsDispatcher.js";

// Wire's real-time layer. `ws` was already a dependency but never wired to
// anything — this is that wiring: a single in-process WebSocketServer
// attached to STAROX's existing HTTP server (no separate service, no queue,
// consistent with this app running as one Node process today). Browsers
// can't set custom headers on a WS handshake, so auth travels as a query
// param and is verified with the same verifyToken() authMiddleware uses.

interface SocketMeta {
  userId: string;
  projectId: string;
}

const conversationRooms = new Map<string, Set<WebSocket>>();
const projectRooms = new Map<string, Set<WebSocket>>();
const userSockets = new Map<string, Set<WebSocket>>();
const lastActive = new Map<string, Date>();
const socketMeta = new Map<WebSocket, SocketMeta>();
const offlineTimers = new Map<string, ReturnType<typeof setTimeout>>();

export interface CachedUserStatus {
  statusText?: string;
  statusEmoji?: string;
  statusExpiresAt?: Date | null;
  isManualAway?: boolean;
  dndUntil?: Date | null;
  dndSchedule?: {
    enabled?: boolean;
    start?: string;
    end?: string;
    tz?: string;
    weekendsOff?: boolean;
  };
}

const userCustomStatus = new Map<string, CachedUserStatus>();

export function isUserInDnd(statusInfo?: CachedUserStatus | null, now = new Date()): boolean {
  if (!statusInfo) return false;
  if (statusInfo.dndUntil && new Date(statusInfo.dndUntil).getTime() > now.getTime()) {
    return true;
  }
  const sched = statusInfo.dndSchedule;
  if (sched?.enabled) {
    const day = now.getDay(); // 0 = Sun, 6 = Sat
    if (sched.weekendsOff && (day === 0 || day === 6)) {
      return false;
    }
    const startStr = sched.start || "22:00";
    const endStr = sched.end || "08:00";
    const [startH = 22, startM = 0] = startStr.split(":").map(Number);
    const [endH = 8, endM = 0] = endStr.split(":").map(Number);
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const startMinutes = startH * 60 + startM;
    const endMinutes = endH * 60 + endM;

    if (startMinutes > endMinutes) {
      // Overnight schedule (e.g. 22:00 to 08:00)
      if (currentMinutes >= startMinutes || currentMinutes < endMinutes) {
        return true;
      }
    } else if (startMinutes < endMinutes) {
      // Same-day schedule (e.g. 13:00 to 17:00)
      if (currentMinutes >= startMinutes && currentMinutes < endMinutes) {
        return true;
      }
    }
  }
  return false;
}

export interface UserPresence {
  status: "online" | "offline" | "away";
  lastActiveAt: Date | null;
  customStatus: { text: string; emoji: string; expiresAt: Date | null } | null;
  isManualAway?: boolean;
  dndUntil?: Date | null;
  isDnd: boolean;
}

function addToRoom(map: Map<string, Set<WebSocket>>, key: string, ws: WebSocket) {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key)!.add(ws);
}

function removeFromRoom(map: Map<string, Set<WebSocket>>, key: string, ws: WebSocket) {
  const set = map.get(key);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) map.delete(key);
}

function send(ws: WebSocket, event: any) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
}

// Only joins rooms the socket's user can actually see — without this check
// any workspace member could subscribe to another member's DM by id and
// receive its messages live.
export async function subscribeToConversations(ws: WebSocket, conversationIds: string[]) {
  const meta = socketMeta.get(ws);
  if (!meta) return;
  const ids = conversationIds.filter((id) => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id));
  if (!ids.length) return;
  const visible = await WireConversationModel.find(
    {
      _id: { $in: ids },
      projectId: meta.projectId,
      isDeleted: false,
      $or: [{ "members.userId": meta.userId }, { type: "channel", visibility: "public" }],
    },
    { _id: 1 }
  ).lean();
  // Socket may have closed while the lookup ran — don't leak it into a room.
  if (!socketMeta.has(ws)) return;
  for (const c of visible) addToRoom(conversationRooms, c._id.toString(), ws);
}

export function broadcastToConversation(conversationId: string, event: any, exceptWs?: WebSocket) {
  const set = conversationRooms.get(conversationId);
  if (!set) return;
  for (const ws of set) if (ws !== exceptWs) send(ws, event);
}

export function broadcastToProject(projectId: string, event: any) {
  const set = projectRooms.get(projectId);
  if (!set) return;
  for (const ws of set) send(ws, event);
}

export function broadcastToUser(userId: string, event: any) {
  const set = userSockets.get(userId);
  if (!set) return;
  for (const ws of set) send(ws, event);
}

// Someone stopped being a member: drop their sockets for that workspace out
// of its project room and every conversation room, so they stop receiving
// its live events right away instead of on their next reconnect (which
// verifyClient would then refuse).
export function evictUserFromProject(userId: string, projectId: string) {
  const set = userSockets.get(userId);
  if (!set) return;
  for (const ws of set) {
    if (socketMeta.get(ws)?.projectId !== projectId) continue;
    removeFromRoom(projectRooms, projectId, ws);
    for (const [convId, room] of conversationRooms) {
      if (room.has(ws)) removeFromRoom(conversationRooms, convId, ws);
    }
  }
}

export function setCachedUserStatus(userId: string, data: Partial<CachedUserStatus>) {
  const existing = userCustomStatus.get(userId) || {};
  userCustomStatus.set(userId, { ...existing, ...data });
}

export function getPresence(userId: string): UserPresence {
  const online = (userSockets.get(userId)?.size || 0) > 0;
  const statusInfo = userCustomStatus.get(userId);
  const isExpired = Boolean(statusInfo?.statusExpiresAt && new Date(statusInfo.statusExpiresAt).getTime() <= Date.now());
  const text = isExpired ? "" : statusInfo?.statusText || "";
  const emoji = isExpired ? "" : statusInfo?.statusEmoji || "";
  const customStatus = text || emoji ? { text, emoji, expiresAt: isExpired ? null : statusInfo?.statusExpiresAt || null } : null;
  const isAway = Boolean(statusInfo?.isManualAway);
  const effectiveStatus: "online" | "offline" | "away" = isAway ? "away" : online ? "online" : "offline";
  const inDnd = isUserInDnd(statusInfo);

  return {
    status: effectiveStatus,
    lastActiveAt: lastActive.get(userId) || null,
    customStatus,
    isManualAway: isAway,
    dndUntil: statusInfo?.dndUntil || null,
    isDnd: inDnd,
  };
}

export function broadcastUserPresenceUpdate(projectId: string, userId: string) {
  const p = getPresence(userId);
  broadcastToProject(projectId, {
    type: "presence:updated",
    userId,
    status: p.status,
    customStatus: p.customStatus,
    dndUntil: p.dndUntil,
    isDnd: p.isDnd,
  });
}

async function verifyClient(url: URL): Promise<SocketMeta | null> {
  const token = url.searchParams.get("token");
  const projectId = url.searchParams.get("projectId");
  if (!token || !projectId) return null;
  try {
    const verified = await verifyToken(token, { secretKey: process.env.CLERK_SECRET_KEY, clockSkewInMs: 10_000 });
    const userId = verified.sub;
    if (!userId) return null;
    const role = await getMemberRole(projectId, userId);
    if (!role) return null;
    return { userId, projectId };
  } catch {
    return null;
  }
}

// Hosting proxies (Render included) drop WebSockets that stay silent for a
// while, and a half-open TCP connection never fires "close" on its own — so
// without a heartbeat, sockets silently stop receiving events and dead ones
// pile up in the rooms above. Ping every 30s; terminate anything that didn't
// pong since the last round.
const HEARTBEAT_MS = 30_000;
const alive = new WeakMap<WebSocket, boolean>();
const wireWss = new WebSocketServer({ noServer: true });

const heartbeat = setInterval(() => {
  for (const ws of wireWss.clients) {
    if (alive.get(ws) === false) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    try { ws.ping(); } catch { /* socket already gone */ }
  }
}, HEARTBEAT_MS);
wireWss.on("close", () => clearInterval(heartbeat));

export function getWireWss(): WebSocketServer {
  return wireWss;
}

export function handleWireUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
  const url = new URL(req.url || "", "http://localhost");
  verifyClient(url).then((meta) => {
    if (!meta) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wireWss.handleUpgrade(req, socket, head, (ws) => {
      wireWss.emit("connection", ws, meta);
    });
  }).catch(() => {
    socket.write("HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n");
    socket.destroy();
  });
}

export function attachWireHub(server: HttpServer) {
  attachWsDispatcher(server);
}

wireWss.on("connection", (ws: WebSocket, meta: SocketMeta) => {
    socketMeta.set(ws, meta);
    alive.set(ws, true);
    ws.on("pong", () => alive.set(ws, true));
    addToRoom(projectRooms, meta.projectId, ws);
    if (!userSockets.has(meta.userId)) userSockets.set(meta.userId, new Set());
    userSockets.get(meta.userId)!.add(ws);
    lastActive.set(meta.userId, new Date());

    const pendingOffline = offlineTimers.get(meta.userId);
    if (pendingOffline) {
      clearTimeout(pendingOffline);
      offlineTimers.delete(meta.userId);
    }
    const userPres = getPresence(meta.userId);
    broadcastToProject(meta.projectId, {
      type: "presence:updated",
      userId: meta.userId,
      status: userPres.status,
      customStatus: userPres.customStatus,
      dndUntil: userPres.dndUntil,
    });

    ws.on("message", (raw) => {
      let parsed: any;
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        return;
      }
      alive.set(ws, true);
      if (parsed?.type === "ping") {
        send(ws, { type: "pong" });
        return;
      }
      if (parsed?.type === "subscribe" && Array.isArray(parsed.conversationIds)) {
        subscribeToConversations(ws, parsed.conversationIds.slice(0, 500)).catch((err) =>
          console.error("[WireHub] subscribe failed:", err)
        );
      }
      if ((parsed?.type === "typing:start" || parsed?.type === "typing:stop") && typeof parsed.conversationId === "string") {
        const conversationId = parsed.conversationId;
        const room = conversationRooms.get(conversationId);
        if (room && room.has(ws)) {
          broadcastToConversation(
            conversationId,
            {
              type: "typing:user",
              conversationId,
              userId: meta.userId,
              isTyping: parsed.type === "typing:start",
            },
            ws
          );
        }
      }
      lastActive.set(meta.userId, new Date());
    });

    ws.on("close", () => {
      const info = socketMeta.get(ws);
      socketMeta.delete(ws);
      if (!info) return;
      removeFromRoom(projectRooms, info.projectId, ws);
      for (const [convId, set] of conversationRooms) {
        if (set.has(ws)) {
          removeFromRoom(conversationRooms, convId, ws);
          broadcastToConversation(convId, {
            type: "typing:user",
            conversationId: convId,
            userId: info.userId,
            isTyping: false,
          });
        }
      }
      const remaining = userSockets.get(info.userId);
      remaining?.delete(ws);
      if (remaining && remaining.size === 0) {
        userSockets.delete(info.userId);
        // Small grace window so a page refresh / tab switch doesn't flash
        // the user offline — "simple presence", not instant flicker.
        const timer = setTimeout(() => {
          offlineTimers.delete(info.userId);
          lastActive.set(info.userId, new Date());
          const p = getPresence(info.userId);
          broadcastToProject(info.projectId, {
            type: "presence:updated",
            userId: info.userId,
            status: "offline",
            customStatus: p.customStatus,
            dndUntil: p.dndUntil,
          });
        }, 5000);
        offlineTimers.set(info.userId, timer);
      }
    });
  });

