/**
 * Composio webhook signature verification.
 *
 * Composio signs every delivery with HMAC-SHA256 over
 * `{webhook-id}.{webhook-timestamp}.{rawBody}`, base64-encoded, sent as
 * `webhook-signature: v1,<base64>` (the `v1,` prefix is optional). The raw
 * bytes matter — re-serializing a parsed body changes the signature — so the
 * route is mounted on express.raw() ahead of express.json() (see app.ts).
 *
 * The timestamp is checked against a tolerance window so a captured delivery
 * cannot be replayed later.
 *
 * Without COMPOSIO_WEBHOOK_SECRET set, verification fails closed: an
 * unverifiable delivery is rejected rather than trusted, because acting on
 * one would let anyone who finds the URL rewrite a workspace's tasks.
 */
import crypto from "node:crypto";
import { env } from "../config/env";

const TOLERANCE_SECONDS = 300;

export interface WebhookVerification {
  ok: boolean;
  reason?: string;
}

export function verifyComposioWebhook(
  headers: Record<string, string | string[] | undefined>,
  rawBody: Buffer | string
): WebhookVerification {
  const secret = env.COMPOSIO_WEBHOOK_SECRET;
  if (!secret) return { ok: false, reason: "COMPOSIO_WEBHOOK_SECRET is not configured" };

  const header = (name: string): string | undefined => {
    const value = headers[name] ?? headers[name.toLowerCase()];
    return Array.isArray(value) ? value[0] : value;
  };

  const id = header("webhook-id");
  const timestamp = header("webhook-timestamp");
  const signature = header("webhook-signature");
  if (!id || !timestamp || !signature) return { ok: false, reason: "Missing webhook signature headers" };

  const sentAt = Number(timestamp);
  if (!Number.isFinite(sentAt)) return { ok: false, reason: "Malformed webhook timestamp" };
  if (Math.abs(Math.floor(Date.now() / 1000) - sentAt) > TOLERANCE_SECONDS) {
    return { ok: false, reason: "Webhook timestamp outside tolerance window" };
  }

  const body = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
  const expected = crypto.createHmac("sha256", secret).update(`${id}.${timestamp}.${body}`).digest("base64");

  // A delivery may carry several space-separated signatures during a secret
  // rotation; any match is valid.
  const candidates = signature.split(/\s+/).map((s) => (s.includes(",") ? s.slice(s.indexOf(",") + 1) : s));
  const expectedBuf = Buffer.from(expected);
  const match = candidates.some((candidate) => {
    const buf = Buffer.from(candidate);
    return buf.length === expectedBuf.length && crypto.timingSafeEqual(buf, expectedBuf);
  });

  return match ? { ok: true } : { ok: false, reason: "Invalid webhook signature" };
}
