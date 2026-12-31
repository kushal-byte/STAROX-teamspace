/**
 * Webhook signature verification.
 *
 * This is the only thing standing between a public URL and a stranger
 * rewriting a workspace's tasks, so the matrix here is deliberately
 * exhaustive rather than representative.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import { verifyComposioWebhook } from "../../backend/src/lib/composioWebhook";

const SECRET = process.env.COMPOSIO_WEBHOOK_SECRET!; // set in setup.ts
const BODY = JSON.stringify({ type: "jira_issue_updated", data: { key: "ENG-1" } });

function sign(id: string, ts: number, body: string, secret = SECRET) {
  return crypto.createHmac("sha256", secret).update(`${id}.${ts}.${body}`).digest("base64");
}

function delivery(overrides: Record<string, any> = {}, body = BODY) {
  const id = "msg_1";
  const ts = Math.floor(Date.now() / 1000);
  return {
    headers: {
      "webhook-id": id,
      "webhook-timestamp": String(ts),
      "webhook-signature": `v1,${sign(id, ts, body)}`,
      ...overrides,
    },
    body,
  };
}

describe("verifyComposioWebhook", () => {
  it("accepts a correctly signed delivery", () => {
    const d = delivery();
    expect(verifyComposioWebhook(d.headers, d.body)).toEqual({ ok: true });
  });

  it("accepts the same signature without the v1, prefix", () => {
    const id = "msg_1";
    const ts = Math.floor(Date.now() / 1000);
    expect(verifyComposioWebhook(
      { "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": sign(id, ts, BODY) },
      BODY
    ).ok).toBe(true);
  });

  it("accepts a Buffer body identically to a string", () => {
    const d = delivery();
    expect(verifyComposioWebhook(d.headers, Buffer.from(d.body, "utf8")).ok).toBe(true);
  });

  it("accepts any one of several space-separated signatures (secret rotation)", () => {
    const id = "msg_1";
    const ts = Math.floor(Date.now() / 1000);
    const headers = {
      "webhook-id": id,
      "webhook-timestamp": String(ts),
      "webhook-signature": `v1,${sign(id, ts, BODY, "old_secret")} v1,${sign(id, ts, BODY)}`,
    };
    expect(verifyComposioWebhook(headers, BODY).ok).toBe(true);
  });

  it("is case-insensitive about header names", () => {
    const d = delivery();
    const upper = Object.fromEntries(Object.entries(d.headers).map(([k, v]) => [k.toLowerCase(), v]));
    expect(verifyComposioWebhook(upper, d.body).ok).toBe(true);
  });

  it("rejects a tampered body", () => {
    const d = delivery();
    const res = verifyComposioWebhook(d.headers, BODY.replace("ENG-1", "ENG-999"));
    expect(res).toEqual({ ok: false, reason: "Invalid webhook signature" });
  });

  it("rejects a signature computed over a different webhook-id", () => {
    const d = delivery();
    expect(verifyComposioWebhook({ ...d.headers, "webhook-id": "msg_2" }, d.body).ok).toBe(false);
  });

  it("rejects a replay outside the 300s window, in both directions", () => {
    const id = "msg_1";
    for (const skew of [-400, 400]) {
      const ts = Math.floor(Date.now() / 1000) + skew;
      const res = verifyComposioWebhook(
        { "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": `v1,${sign(id, ts, BODY)}` },
        BODY
      );
      expect(res).toEqual({ ok: false, reason: "Webhook timestamp outside tolerance window" });
    }
  });

  it("accepts a delivery just inside the window", () => {
    const id = "msg_1";
    const ts = Math.floor(Date.now() / 1000) - 299;
    expect(verifyComposioWebhook(
      { "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": `v1,${sign(id, ts, BODY)}` },
      BODY
    ).ok).toBe(true);
  });

  it("rejects a malformed timestamp", () => {
    const d = delivery({ "webhook-timestamp": "not-a-number" });
    expect(verifyComposioWebhook(d.headers, d.body)).toEqual({ ok: false, reason: "Malformed webhook timestamp" });
  });

  for (const missing of ["webhook-id", "webhook-timestamp", "webhook-signature"]) {
    it(`rejects a delivery missing ${missing}`, () => {
      const d = delivery();
      delete (d.headers as any)[missing];
      expect(verifyComposioWebhook(d.headers, d.body)).toEqual({
        ok: false,
        reason: "Missing webhook signature headers",
      });
    });
  }

  it("takes the first value when a header arrives as an array", () => {
    const d = delivery();
    const headers = { ...d.headers, "webhook-signature": [d.headers["webhook-signature"], "junk"] };
    expect(verifyComposioWebhook(headers as any, d.body).ok).toBe(true);
  });
});

describe("verifyComposioWebhook without a configured secret", () => {
  // The module reads env.COMPOSIO_WEBHOOK_SECRET at call time, so the whole
  // module is re-imported with the var cleared rather than mutated in place.
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.resetModules());

  it("fails closed rather than trusting the delivery", async () => {
    const saved = process.env.COMPOSIO_WEBHOOK_SECRET;
    delete process.env.COMPOSIO_WEBHOOK_SECRET;
    try {
      const { verifyComposioWebhook: fresh } = await import("../../backend/src/lib/composioWebhook");
      const d = delivery();
      expect(fresh(d.headers, d.body)).toEqual({
        ok: false,
        reason: "COMPOSIO_WEBHOOK_SECRET is not configured",
      });
    } finally {
      process.env.COMPOSIO_WEBHOOK_SECRET = saved;
    }
  });
});
