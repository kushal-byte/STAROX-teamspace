import { Server as HttpServer, IncomingMessage } from "http";
import { Duplex } from "stream";
import { handleWireUpgrade } from "./wireHub.js";

const attachedServers = new WeakSet<HttpServer>();

/**
 * Dispatches an incoming HTTP upgrade request to the appropriate WebSocket subsystem.
 * Exported directly for unit testing and modular routing.
 */
export function dispatchWsUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
  const url = new URL(req.url || "", "http://localhost");

  if (url.pathname === "/ws/wire") {
    handleWireUpgrade(req, socket, head);
  } else {
    // Safely reject unknown WebSocket upgrade paths
    socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
    socket.destroy();
  }
}

/**
 * Attaches the centralized WebSocket upgrade dispatcher to the HTTP server.
 * Ensures only a single upgrade listener is registered so handlers do not compete
 * or prematurely destroy sockets.
 */
export function attachWsDispatcher(server: HttpServer): void {
  if (attachedServers.has(server)) return;
  attachedServers.add(server);

  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    dispatchWsUpgrade(req, socket, head);
  });
}
