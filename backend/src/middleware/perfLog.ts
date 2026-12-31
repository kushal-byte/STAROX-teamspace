import { Request, Response, NextFunction } from "express";
import { env } from "../config/env";

// Temporary dev-only request-timing log — "add instrumentation before
// guessing where latency comes from" per the Wire performance pass. Not a
// UI panel, just console output; auto-excluded from production via the
// same NODE_ENV check the rest of the app already uses.
export function perfLog(req: Request, res: Response, next: NextFunction) {
  if (env.NODE_ENV === "production") return next();
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1_000_000;
    const flag = ms > 500 ? " !!!" : ms > 250 ? " !!" : ms > 100 ? " !" : "";
    // eslint-disable-next-line no-console
    console.log(`[perf] ${req.method} ${req.originalUrl}  ${ms.toFixed(0)}ms  ${res.statusCode}${flag}`);
  });
  next();
}
