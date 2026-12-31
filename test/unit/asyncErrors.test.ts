/**
 * lib/asyncErrors.ts: a rejected async handler must reach the error handler
 * (a JSON 500) instead of escaping as an unhandled rejection that would exit
 * the server process on Express 4.
 */
import { describe, it, expect } from "vitest";
import http from "node:http";
import "../../backend/src/lib/asyncErrors";

describe("Express async error safety net", () => {
  it("routes a rejected async handler to the error handler", async () => {
    const { default: express } = await import("../../backend/node_modules/express");
    const app = express();
    app.get("/boom", async () => {
      await Promise.resolve();
      throw new Error("db down");
    });
    app.get("/ok", async (_req: any, res: any) => {
      res.json({ ok: true });
    });
    app.use((err: any, _req: any, res: any, _next: any) => {
      res.status(500).json({ error: err.message });
    });

    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as any).port;
    try {
      const boom = await fetch(`http://127.0.0.1:${port}/boom`);
      expect(boom.status).toBe(500);
      expect(await boom.json()).toEqual({ error: "db down" });
      const ok = await fetch(`http://127.0.0.1:${port}/ok`);
      expect(await ok.json()).toEqual({ ok: true });
    } finally {
      server.close();
    }
  });
});
