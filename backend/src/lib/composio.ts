/**
 * Composio REST client — the auth backend for every PMX connector except
 * GitHub.
 *
 * Why: each connector used to need either its own registered OAuth app
 * (client id/secret/redirect URI in .env, one per provider, duplicated per
 * environment) or a credential the user pastes into our own modal and that
 * we then store and verify ourselves. Composio collapses both into one
 * project API key: it owns the OAuth clients, the consent screens, the
 * credential validation, the token storage and the refreshes. We store only
 * the connected-account id it hands back.
 *
 * GitHub deliberately stays native (routes/github.ts) — repo import, the
 * Development module and source ingestion all read raw GitHub tokens
 * directly, so it is not just an auth concern.
 *
 * Two connect shapes, both ending in a real, provider-validated connection:
 *  - OAUTH2 toolkits (Slack, Notion, Intercom, HubSpot, Stripe, GA4) use
 *    Composio-managed auth: POST /connected_accounts/link returns a hosted
 *    redirect_url we open in a popup; Composio bounces the browser back to
 *    COMPOSIO_REDIRECT_URI when it's done.
 *  - API_KEY / BASIC toolkits (Mixpanel, Amplitude, Clarity, Canny) have no
 *    managed auth, so we create a custom auth config for the scheme and
 *    POST /connected_accounts with the fields the user typed. Composio
 *    checks those credentials against the provider before storing them.
 *
 * Nothing here is a mock. A connector is "connected" only when Composio
 * reports the connected account ACTIVE.
 */
import { env } from "../config/env";
import { PmxComposioAuthConfigModel, PmxComposioConnectionModel } from "../models/Pmx";

export type ComposioAuthScheme = "OAUTH2" | "API_KEY" | "BASIC" | "BEARER_TOKEN" | string;

export interface ComposioField {
  name: string;
  displayName?: string;
  description?: string;
  type?: string;
  required?: boolean;
  is_secret?: boolean;
}

export interface ComposioToolkit {
  slug: string;
  name: string;
  /** Schemes Composio has its own OAuth app for — no credentials needed from us. */
  composio_managed_auth_schemes?: string[];
  auth_config_details?: {
    name?: string;
    mode: ComposioAuthScheme;
    fields?: {
      connected_account_initiation?: {
        required?: ComposioField[];
        optional?: ComposioField[];
      };
    };
  }[];
  meta?: { logo?: string; description?: string };
}

export interface ComposioConnectedAccount {
  id: string;
  status: "ACTIVE" | "INACTIVE" | "INITIATED" | "FAILED" | "EXPIRED" | string;
  toolkit?: { slug?: string };
  auth_config?: { id?: string };
  user_id?: string;
  status_reason?: string | null;
}

export class ComposioError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

export function isComposioConfigured(): boolean {
  return !!env.COMPOSIO_API_KEY;
}

const COMPOSIO_TIMEOUT_MS = 10_000;

async function composioFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!env.COMPOSIO_API_KEY) {
    throw new ComposioError("Composio is not configured on the server (COMPOSIO_API_KEY missing).", 503);
  }
  // A hung Composio call used to hold the connectors pop-up on its spinner
  // indefinitely; every request now gives up after a bounded wait.
  const res = await fetch(`${env.COMPOSIO_BASE_URL}${path}`, {
    signal: AbortSignal.timeout(COMPOSIO_TIMEOUT_MS),
    ...init,
    headers: {
      "x-api-key": env.COMPOSIO_API_KEY,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });

  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }

  if (!res.ok) {
    // Composio nests its message differently per error class; never leak the
    // raw upstream payload (it can echo submitted credentials back).
    const message =
      body?.error?.message ||
      body?.message ||
      (typeof body?.error === "string" ? body.error : null) ||
      `Composio request failed (${res.status})`;
    throw new ComposioError(message, res.status === 404 ? 404 : 502);
  }
  return body as T;
}

// ── Toolkits ────────────────────────────────────────────────────────────────

const toolkitCache = new Map<string, { toolkit: ComposioToolkit; expires: number }>();
const TOOLKIT_TTL_MS = 10 * 60_000;

/** Toolkit metadata, including the credential fields a non-OAuth connector
 *  needs. Cached in-process — this is static catalog data, not per-user. */
export async function getToolkit(slug: string): Promise<ComposioToolkit> {
  const hit = toolkitCache.get(slug);
  if (hit && hit.expires > Date.now()) return hit.toolkit;
  const toolkit = await composioFetch<ComposioToolkit>(`/toolkits/${encodeURIComponent(slug)}`);
  toolkitCache.set(slug, { toolkit, expires: Date.now() + TOOLKIT_TTL_MS });
  return toolkit;
}

/** The scheme we should authenticate this toolkit with: Composio-managed
 *  OAuth when it exists (nothing for anyone to register or paste), otherwise
 *  the first scheme the toolkit actually supports. */
export function preferredScheme(toolkit: ComposioToolkit): ComposioAuthScheme {
  const managed = toolkit.composio_managed_auth_schemes || [];
  if (managed.includes("OAUTH2")) return "OAUTH2";
  if (managed.length > 0) return managed[0];
  const modes = (toolkit.auth_config_details || []).map((d) => d.mode);
  // Prefer a credential scheme over an OAuth one we have no app for.
  return modes.find((m) => m !== "OAUTH2") || modes[0] || "API_KEY";
}

/** The fields a user must supply for `scheme`, straight from Composio's own
 *  toolkit metadata — so the connect modal never drifts from what the
 *  provider actually wants. Empty for managed OAuth. */
export function initiationFields(toolkit: ComposioToolkit, scheme: ComposioAuthScheme): {
  required: ComposioField[];
  optional: ComposioField[];
} {
  const detail = (toolkit.auth_config_details || []).find((d) => d.mode === scheme);
  const init = detail?.fields?.connected_account_initiation;
  return { required: init?.required || [], optional: init?.optional || [] };
}

// ── Auth configs ────────────────────────────────────────────────────────────

interface AuthConfigResponse {
  auth_config?: { id?: string; auth_scheme?: string; is_composio_managed?: boolean };
  id?: string;
}

/**
 * One auth config per toolkit for the whole project, created on first use and
 * cached in Mongo. Managed-OAuth toolkits get `use_composio_managed_auth`
 * (Composio's own OAuth app); everything else gets a custom config for its
 * credential scheme, which carries no secrets of ours — the user's own
 * credential is supplied per connected account.
 */
export async function ensureAuthConfig(slug: string): Promise<{ authConfigId: string; scheme: ComposioAuthScheme }> {
  const cached = await PmxComposioAuthConfigModel.findOne({ toolkitSlug: slug });
  if (cached) return { authConfigId: cached.authConfigId, scheme: cached.authScheme };

  const toolkit = await getToolkit(slug);
  const scheme = preferredScheme(toolkit);
  const isManaged = (toolkit.composio_managed_auth_schemes || []).includes(scheme);

  // Note the casing split: the custom branch takes `authScheme` (camelCase) —
  // `auth_scheme` is rejected with "Error in payload.auth_config.authScheme:
  // Required" — while the response echoes it back as `auth_scheme`.
  const body = isManaged
    ? { toolkit: { slug }, auth_config: { type: "use_composio_managed_auth" } }
    : { toolkit: { slug }, auth_config: { type: "use_custom_auth", authScheme: scheme, credentials: {} } };

  const created = await composioFetch<AuthConfigResponse>("/auth_configs", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const authConfigId = created.auth_config?.id || created.id;
  if (!authConfigId) throw new ComposioError("Composio did not return an auth config id");

  // Upsert rather than create: two simultaneous first connects would
  // otherwise race on the unique index.
  await PmxComposioAuthConfigModel.findOneAndUpdate(
    { toolkitSlug: slug },
    { toolkitSlug: slug, authConfigId, authScheme: scheme, isManaged },
    { upsert: true }
  );
  return { authConfigId, scheme };
}

// ── Connected accounts ──────────────────────────────────────────────────────

/** Hosted auth session for an OAuth toolkit. The returned redirect_url is
 *  what the frontend opens in a popup; Composio sends the browser to
 *  `callbackUrl` when the user finishes. */
export async function createAuthLink(opts: {
  authConfigId: string;
  userId: string;
  callbackUrl: string;
  /** Initiation fields some OAuth toolkits still need up front — Zendesk
   *  cannot build an authorize URL without the account subdomain. */
  connectionData?: Record<string, string>;
}): Promise<{ redirectUrl: string; connectedAccountId: string }> {
  const res = await composioFetch<{
    redirect_url?: string;
    connected_account_id?: string;
    link_token?: string;
  }>("/connected_accounts/link", {
    method: "POST",
    body: JSON.stringify({
      auth_config_id: opts.authConfigId,
      user_id: opts.userId,
      callback_url: opts.callbackUrl,
      ...(opts.connectionData ? { connection_data: opts.connectionData } : {}),
    }),
  });
  if (!res.redirect_url || !res.connected_account_id) {
    throw new ComposioError("Composio did not return an authorization link");
  }
  return { redirectUrl: res.redirect_url, connectedAccountId: res.connected_account_id };
}

/** Direct connection for credential schemes. Composio validates the
 *  credentials against the provider before it stores them, so a 4xx here
 *  means the user's key is genuinely wrong. */
export async function createCredentialAccount(opts: {
  authConfigId: string;
  userId: string;
  scheme: ComposioAuthScheme;
  values: Record<string, string>;
}): Promise<ComposioConnectedAccount> {
  return composioFetch<ComposioConnectedAccount>("/connected_accounts", {
    method: "POST",
    body: JSON.stringify({
      auth_config: { id: opts.authConfigId },
      connection: {
        user_id: opts.userId,
        state: { authScheme: opts.scheme, val: { status: "ACTIVE", ...opts.values } },
      },
    }),
  });
}

export async function getConnectedAccount(id: string): Promise<ComposioConnectedAccount> {
  return composioFetch<ComposioConnectedAccount>(`/connected_accounts/${encodeURIComponent(id)}`);
}

export async function deleteConnectedAccount(id: string): Promise<void> {
  await composioFetch(`/connected_accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// ── Tool execution ──────────────────────────────────────────────────────────

export interface ComposioToolResult<T = any> {
  data: T;
  successful: boolean;
  error?: string | null;
}

/**
 * Run one Composio tool as a connected account.
 *
 * Used by the connector Source Intelligence agent to read product signal out
 * of a user's own tools (Slack history, Notion pages, Jira issues, ...). The
 * caller owns the whitelist — this function never decides what may run, but
 * it does surface a tool-level failure as a thrown ComposioError so a caller
 * can degrade one source instead of silently treating `{successful: false}`
 * as data.
 */
// connected account id -> the Composio user id it was created under (our
// Clerk userId, see createAuthLink / createCredentialAccount). Stable for
// the life of the account, so cached per process.
const accountUserCache = new Map<string, string>();

async function userIdForAccount(connectedAccountId: string): Promise<string> {
  const hit = accountUserCache.get(connectedAccountId);
  if (hit) return hit;
  const row = await PmxComposioConnectionModel.findOne({ connectedAccountId }).select("userId").lean();
  if (!row?.userId) throw new ComposioError("This connection no longer exists — reconnect it on the Connectors page.", 404);
  accountUserCache.set(connectedAccountId, row.userId);
  return row.userId;
}

export async function executeTool<T = any>(
  toolSlug: string,
  connectedAccountId: string,
  args: Record<string, any> = {}
): Promise<T> {
  // Composio v3 rejects a connected account without the user it belongs to
  // (400 ActionExecute_ConnectedAccountEntityIdRequired), and only accepts
  // the snake_case field names — `connectedAccountId` alone fails every call.
  const res = await composioFetch<ComposioToolResult<T>>(`/tools/execute/${encodeURIComponent(toolSlug)}`, {
    method: "POST",
    body: JSON.stringify({
      connected_account_id: connectedAccountId,
      user_id: await userIdForAccount(connectedAccountId),
      arguments: args,
      version: "latest",
    }),
  });
  if (!res || res.successful === false) {
    throw new ComposioError(res?.error || `${toolSlug} failed`, 502);
  }
  return res.data;
}

/** The ACTIVE connected account for this user + connector, or null. Kept here
 *  rather than in the route so services (the connector agent, Jira sync) can
 *  resolve an account without importing the router. */
export async function resolveConnectedAccount(
  userId: string,
  connectorId: string
): Promise<{ connectedAccountId: string; toolkitSlug: string } | null> {
  const row = await PmxComposioConnectionModel.findOne({ userId, connectorId, status: "ACTIVE" });
  if (!row) return null;
  return { connectedAccountId: row.connectedAccountId, toolkitSlug: row.toolkitSlug };
}

// ── Triggers (inbound webhooks) ─────────────────────────────────────────────

/**
 * Subscribe a connected account to a Composio trigger type (e.g.
 * JIRA_ISSUE_UPDATED). Composio then POSTs matching provider events to the
 * project's webhook subscription URL — there is no polling and no scheduler
 * on our side, which matters because this backend has neither.
 *
 * Upsert, not create: re-linking the same Jira project must not stack
 * duplicate subscriptions that would deliver every event twice.
 */
export async function upsertTriggerInstance(
  triggerSlug: string,
  connectedAccountId: string,
  triggerConfig: Record<string, any> = {}
): Promise<string> {
  const res = await composioFetch<{ trigger_id?: string; id?: string }>(
    `/trigger_instances/${encodeURIComponent(triggerSlug)}/upsert`,
    {
      method: "POST",
      body: JSON.stringify({ connected_account_id: connectedAccountId, trigger_config: triggerConfig }),
    }
  );
  const id = res?.trigger_id || res?.id;
  if (!id) throw new ComposioError(`Composio did not return a trigger instance id for ${triggerSlug}`);
  return id;
}

/** Stops inbound delivery for one subscription. Used on unlink so a
 *  disconnected workspace never keeps receiving events it will drop. */
export async function deleteTriggerInstance(triggerInstanceId: string): Promise<void> {
  await composioFetch(`/trigger_instances/manage/${encodeURIComponent(triggerInstanceId)}`, { method: "DELETE" });
}
