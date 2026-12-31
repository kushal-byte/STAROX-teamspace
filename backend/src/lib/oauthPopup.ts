import crypto from "node:crypto";
import type { Response } from "express";
import { env } from "../config/env";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// JSON placed inside <script>: "<" must not be able to close the tag.
const scriptJson = (value: unknown) =>
  JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/**
 * The page a sign-in popup lands on. It tells the web app how it went, then
 * closes. The query string is untrusted, so text is escaped, only this page's
 * own script may run, and only the configured web origins receive the message.
 */
export function sendOAuthPopup(
  res: Response,
  source: string,
  successText: string,
  payload: { success: boolean; error?: unknown; connectorId?: string }
) {
  const error = payload.success ? undefined : (typeof payload.error === "string" && payload.error.slice(0, 300)) || "Unknown error";
  const message = { source, success: payload.success, error, connectorId: payload.connectorId };
  const origins = env.FRONTEND_ORIGIN.split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
  const nonce = crypto.randomBytes(16).toString("base64");

  res.setHeader("Content-Security-Policy", `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
  // Helmet's default (same-origin) would cut this popup off from the web app
  // that opened it, and the message below would never arrive.
  res.setHeader("Cross-Origin-Opener-Policy", "unsafe-none");
  res.setHeader("Cache-Control", "no-store");
  res.status(200).type("html").send(`<!doctype html><html><body style="background:#0a0a0a;color:#e5e5e5;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <p>${escapeHtml(payload.success ? successText : `Connection failed: ${error}`)}</p>
  <script nonce="${nonce}">
    if (window.opener) {
      for (const origin of ${scriptJson(origins)}) window.opener.postMessage(${scriptJson(message)}, origin);
    }
    window.close();
  </script>
</body></html>`);
}
