/**
 * Composio-backed connectors — every PMX connector except GitHub.
 *
 * One flow driven by a single COMPOSIO_API_KEY. See lib/composio.ts for the
 * division of labour.
 *
 * Endpoints (all under /api/pmx/composio, authenticated except the callback,
 * which is a plain browser navigation and therefore carries no bearer token):
 *
 *   GET    /catalog              connector -> toolkit, scheme, credential fields
 *   GET    /status               per-connector connected state for this user
 *   POST   /:id/connect          OAuth: { url } to open in a popup
 *                                credential schemes: verifies + connects inline
 *   GET    /callback             Composio returns the user's browser here
 *   POST   /:id/finalize         popup closed -> re-check the account is ACTIVE
 *   DELETE /:id                  disconnect (deletes the Composio account too)
 */
import { Router, type Response } from "express";
import { env } from "../../../config/env";
import { sendOAuthPopup } from "../../../lib/oauthPopup";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import { PmxComposioConnectionModel } from "../../../models/Pmx";
import {
  ComposioError,
  createAuthLink,
  createCredentialAccount,
  deleteConnectedAccount,
  ensureAuthConfig,
  getConnectedAccount,
  getToolkit,
  initiationFields,
  isComposioConfigured,
  preferredScheme,
} from "../../../lib/composio";
import { verifyCredentials } from "../../../lib/composioVerify";

export const composioRouter = Router();

/**
 * PMX connector id -> Composio toolkit slug. GitHub is deliberately absent:
 * it keeps its own OAuth router because the Development module and source
 * ingestion read raw GitHub tokens, which Composio does not hand out.
 */
export const COMPOSIO_TOOLKITS: Record<string, string> = {
  // Task imports into the Ops backlog; Jira also syncs both ways.
  jira: "jira",
  linear: "linear",
  asana: "asana",
  clickup: "clickup",
  monday: "monday",

  // Mirrors channels into Wire.
  slack: "slack",

  // Personal calendars (Ops → Calendar).
  googlecalendar: "googlecalendar",
  outlook: "outlook",
};

function toolkitFor(connectorId: string): string | null {
  return COMPOSIO_TOOLKITS[connectorId] || null;
}

const finishPopup = (res: Response, payload: { success: boolean; error?: unknown; connectorId?: string }) =>
  sendOAuthPopup(res, "starox-composio-oauth", "Connected. You can close this window.", payload);

/** Composio's own error classes carry a usable message; anything else is ours. */
function failure(err: unknown): { status: number; message: string } {
  if (err instanceof ComposioError) return { status: err.status === 404 ? 404 : 400, message: err.message };
  return { status: 500, message: (err as Error)?.message || "Connection failed" };
}

// ── GET /pmx/composio/catalog ───────────────────────────────────────────────
// What each connector needs from the user, sourced live from Composio's
// toolkit metadata so the connect modal can never drift from what the
// provider actually asks for. `mode: "oauth"` means there is nothing to
// type — the popup does everything.
composioRouter.get("/pmx/composio/catalog", authMiddleware, async (_req: AuthenticatedRequest, res, next) => {
  try {
    if (!isComposioConfigured()) {
      return res.json({ success: true, configured: false, data: {} });
    }
    const entries = await Promise.all(
      Object.entries(COMPOSIO_TOOLKITS).map(async ([connectorId, slug]) => {
        try {
          const toolkit = await getToolkit(slug);
          const scheme = preferredScheme(toolkit);
          const { required, optional } = initiationFields(toolkit, scheme);
          const toField = (f: { name: string; displayName?: string; description?: string; required?: boolean; is_secret?: boolean }) => ({
            key: f.name,
            label: f.displayName || f.name,
            placeholder: "",
            description: f.description,
            required: !!f.required,
            secret: !!f.is_secret,
          });
          return [
            connectorId,
            {
              toolkit: slug,
              name: toolkit.name,
              scheme,
              // Some OAuth toolkits still need a field before the popup can
              // open (Zendesk needs the account subdomain to even know which
              // host to send the user to), so "oauth" alone is not enough.
              mode: scheme === "OAUTH2" ? (required.length > 0 ? "oauth_fields" : "oauth") : "fields",
              fields: [...required.map(toField), ...optional.map((f) => ({ ...toField(f), required: false }))],
            },
          ] as const;
        } catch {
          // A toolkit Composio can't describe right now is reported as
          // unavailable rather than silently rendering an empty form.
          return [connectorId, { toolkit: slug, name: connectorId, scheme: "UNKNOWN", mode: "unavailable", fields: [] }] as const;
        }
      })
    );
    res.json({ success: true, configured: true, data: Object.fromEntries(entries) });
  } catch (err) {
    next(err);
  }
});

// Live re-verification is one Composio round-trip per connection, and the
// pop-up blocks on it — so each check is time-boxed and a fresh result is
// reused briefly instead of re-asking Composio on every open.
const STATUS_CHECK_TIMEOUT_MS = 4_000;
const STATUS_CACHE_TTL_MS = 60_000;
const accountStatusCache = new Map<string, { account: Awaited<ReturnType<typeof getConnectedAccount>>; expires: number }>();

async function verifiedAccount(connectedAccountId: string) {
  const hit = accountStatusCache.get(connectedAccountId);
  if (hit && hit.expires > Date.now()) return hit.account;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Composio status check timed out")), STATUS_CHECK_TIMEOUT_MS);
  });
  try {
    const account = await Promise.race([getConnectedAccount(connectedAccountId), timeout]);
    // Only a settled ACTIVE account is reused — a pending one must be
    // re-read so the card flips to Connected as soon as it lands.
    if (account.status === "ACTIVE") {
      accountStatusCache.set(connectedAccountId, { account, expires: Date.now() + STATUS_CACHE_TTL_MS });
    } else {
      accountStatusCache.delete(connectedAccountId);
    }
    return account;
  } finally {
    clearTimeout(timer);
  }
}

// ── GET /pmx/composio/status ────────────────────────────────────────────────
// Re-verifies live against Composio, so an account revoked at the provider
// (or from the Composio dashboard) stops showing "Connected" here instead of
// going stale. A row whose account has disappeared upstream is dropped.
composioRouter.get("/pmx/composio/status", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const status: Record<string, { connected: boolean; label?: string; pending?: boolean }> = {};
    for (const id of Object.keys(COMPOSIO_TOOLKITS)) status[id] = { connected: false };

    if (!isComposioConfigured()) {
      return res.json({ success: true, configured: false, data: status });
    }

    const rows = await PmxComposioConnectionModel.find({ userId: req.userId });
    await Promise.all(
      rows.map(async (row) => {
        try {
          const account = await verifiedAccount(row.connectedAccountId);
          if (account.status !== row.status) {
            row.status = account.status;
            await row.save();
          }
          status[row.connectorId] = {
            connected: account.status === "ACTIVE",
            label: row.label,
            pending: account.status === "INITIATED",
          };
        } catch (err) {
          if (err instanceof ComposioError && err.status === 404) {
            await PmxComposioConnectionModel.deleteOne({ _id: row._id });
            status[row.connectorId] = { connected: false };
          } else {
            // Composio unreachable — report what we last knew rather than
            // falsely disconnecting the user.
            status[row.connectorId] = { connected: row.status === "ACTIVE", label: row.label };
          }
        }
      })
    );

    res.json({ success: true, configured: true, data: status });
  } catch (err) {
    next(err);
  }
});

// ── POST /pmx/composio/:id/connect ──────────────────────────────────────────
composioRouter.post("/pmx/composio/:id/connect", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  const connectorId = req.params.id as string;
  try {
    const slug = toolkitFor(connectorId);
    if (!slug) return res.status(404).json({ success: false, error: "Unknown or unsupported connector" });
    if (!isComposioConfigured()) {
      return res.status(503).json({ success: false, error: "Connectors are not configured on the server." });
    }

    const { authConfigId, scheme } = await ensureAuthConfig(slug);
    const toolkit = await getToolkit(slug);

    // Field collection is shared: an OAuth toolkit can still require an
    // initiation field, and those values ride along as connection_data.
    const { required } = initiationFields(toolkit, scheme);
    const values: Record<string, string> = {};
    for (const [key, value] of Object.entries((req.body || {}) as Record<string, unknown>)) {
      if (typeof value === "string" && value.trim()) values[key] = value.trim();
    }
    const missing = required.filter((f) => !values[f.name]).map((f) => f.displayName || f.name);
    if (missing.length > 0) {
      return res.status(400).json({ success: false, error: `Missing required field${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}` });
    }

    if (scheme === "OAUTH2") {
      // `connectorId` rides along on the callback URL so the popup page can
      // tell the opener which tile just finished.
      const callbackUrl = `${env.COMPOSIO_REDIRECT_URI}?connector=${encodeURIComponent(connectorId)}`;
      const { redirectUrl, connectedAccountId } = await createAuthLink({
        authConfigId,
        userId: req.userId!,
        callbackUrl,
        connectionData: Object.keys(values).length > 0 ? values : undefined,
      });

      await PmxComposioConnectionModel.findOneAndUpdate(
        { userId: req.userId, connectorId },
        {
          userId: req.userId,
          connectorId,
          toolkitSlug: slug,
          connectedAccountId,
          authConfigId,
          authScheme: scheme,
          status: "INITIATED",
          label: toolkit.name,
          connectedAt: new Date(),
        },
        { upsert: true }
      );

      return res.json({ success: true, mode: "oauth", url: redirectUrl });
    }

    // Credential scheme. Composio does not reliably validate key/basic credentials (an invalid
    // Canny key still came back ACTIVE), so PMX makes the real provider call
    // itself before anything is stored — see lib/composioVerify.ts.
    const preflight = await verifyCredentials(connectorId, values);
    if (!preflight.ok) {
      return res.status(400).json({ success: false, error: preflight.error || `${toolkit.name} rejected these credentials` });
    }

    const account = await createCredentialAccount({ authConfigId, userId: req.userId!, scheme, values });
    if (account.status !== "ACTIVE") {
      return res.status(400).json({
        success: false,
        error: account.status_reason || `${toolkit.name} rejected these credentials`,
      });
    }

    await PmxComposioConnectionModel.findOneAndUpdate(
      { userId: req.userId, connectorId },
      {
        userId: req.userId,
        connectorId,
        toolkitSlug: slug,
        connectedAccountId: account.id,
        authConfigId,
        authScheme: scheme,
        status: account.status,
        label: toolkit.name,
        connectedAt: new Date(),
      },
      { upsert: true }
    );

    res.json({ success: true, mode: "fields", label: toolkit.name });
  } catch (err) {
    const { status, message } = failure(err);
    if (status >= 500) return next(err);
    res.status(status).json({ success: false, error: message });
  }
});

// ── GET /pmx/composio/callback ──────────────────────────────────────────────
// Composio redirects the popup here after the hosted auth session. There is
// no bearer token on this navigation, so it does no per-user work beyond
// closing the popup — /finalize (authenticated) records the outcome.
composioRouter.get("/pmx/composio/callback", (req, res) => {
  const connectorId = typeof req.query.connector === "string" ? req.query.connector : undefined;
  const errorParam =
    (typeof req.query.error_description === "string" && req.query.error_description) ||
    (typeof req.query.error === "string" && req.query.error) ||
    undefined;
  const statusParam = typeof req.query.status === "string" ? req.query.status.toLowerCase() : undefined;
  const success = !errorParam && statusParam !== "failed" && statusParam !== "error";
  finishPopup(res, { success, error: errorParam, connectorId });
});

// ── POST /pmx/composio/:id/finalize ─────────────────────────────────────────
// Called by the frontend once the popup reports back. The hosted session can
// land ACTIVE a moment after the redirect, so this polls briefly rather than
// declaring failure on the first read.
composioRouter.post("/pmx/composio/:id/finalize", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  const connectorId = req.params.id as string;
  try {
    const row = await PmxComposioConnectionModel.findOne({ userId: req.userId, connectorId });
    if (!row) return res.status(404).json({ success: false, error: "No pending connection for this connector" });

    let account = await getConnectedAccount(row.connectedAccountId);
    for (let attempt = 0; attempt < 5 && account.status === "INITIATED"; attempt++) {
      await new Promise((r) => setTimeout(r, 600));
      account = await getConnectedAccount(row.connectedAccountId);
    }

    row.status = account.status;
    await row.save();

    if (account.status !== "ACTIVE") {
      return res.status(400).json({
        success: false,
        error: account.status_reason || "Authorization did not complete",
        status: account.status,
      });
    }
    res.json({ success: true, label: row.label });
  } catch (err) {
    const { status, message } = failure(err);
    if (status >= 500) return next(err);
    res.status(status).json({ success: false, error: message });
  }
});

// ── DELETE /pmx/composio/:id ────────────────────────────────────────────────
// Deletes upstream as well as locally — leaving the account behind in
// Composio would keep the provider grant alive after the user disconnected.
composioRouter.delete("/pmx/composio/:id", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const row = await PmxComposioConnectionModel.findOne({ userId: req.userId, connectorId: req.params.id });
    if (row) {
      try {
        await deleteConnectedAccount(row.connectedAccountId);
      } catch (err) {
        // Already gone upstream is fine; anything else still shouldn't
        // strand the local row.
        if (!(err instanceof ComposioError) || err.status !== 404) {
          console.error("Composio disconnect failed", err);
        }
      }
      await PmxComposioConnectionModel.deleteOne({ _id: row._id });
      accountStatusCache.delete(row.connectedAccountId);
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});
