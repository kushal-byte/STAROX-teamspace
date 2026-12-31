/**
 * GitHub OAuth — lets a PMX user sign in with GitHub and import one of
 * their repositories as a source connector.
 *
 * Flow:
 *  1. Frontend (authenticated) calls GET /pmx/github/auth-url to get a
 *     GitHub authorize link carrying a short-lived, server-issued `state`.
 *  2. Frontend opens that link in a popup. GitHub redirects the popup to
 *     GET /pmx/github/callback (a plain browser navigation — no bearer
 *     token available), which exchanges the code for an access token,
 *     stores it against the Clerk userId encoded in `state`, then closes
 *     itself via postMessage back to the opener.
 *  3. Frontend re-checks /pmx/github/status and lists /pmx/github/repos.
 */
import { Router, type Response } from "express";
import crypto from "node:crypto";
import { env } from "../../../config/env";
import { sendOAuthPopup } from "../../../lib/oauthPopup";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import { PmxGithubConnectionModel } from "../../../models/Pmx";

export const githubRouter = Router();

// In-memory OAuth state store: state token -> { userId, expires }.
// Short-lived (10 min) and single-process, which matches the rest of
// this backend's deployment model — no external store needed.
const pendingStates = new Map<string, { userId: string; expires: number }>();

function cleanupExpiredStates() {
  const now = Date.now();
  for (const [state, entry] of pendingStates) {
    if (entry.expires < now) pendingStates.delete(state);
  }
}

const finishPopup = (res: Response, payload: { success: boolean; error?: unknown; connectorId?: string }) =>
  sendOAuthPopup(res, "starox-github-oauth", "GitHub connected. You can close this window.", payload);

// ── GET /pmx/github/callback — public, hit by GitHub's redirect ────────────────
githubRouter.get("/pmx/github/callback", async (req, res) => {
  const { code, state, error: oauthError } = req.query as { code?: string; state?: string; error?: string };

  cleanupExpiredStates();

  if (oauthError) {
    return finishPopup(res, { success: false, error: oauthError });
  }
  if (!code || !state || !pendingStates.has(state)) {
    return finishPopup(res, { success: false, error: "Invalid or expired request" });
  }

  const { userId } = pendingStates.get(state)!;
  pendingStates.delete(state);

  try {
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
      return finishPopup(res, { success: false, error: "GitHub OAuth is not configured" });
    }

    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: env.GITHUB_REDIRECT_URI,
      }),
    });
    const tokenData = await tokenRes.json() as { access_token?: string; scope?: string; error_description?: string };
    if (!tokenData.access_token) {
      return finishPopup(res, { success: false, error: tokenData.error_description || "Token exchange failed" });
    }

    const userRes = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: "application/vnd.github+json" },
    });
    if (!userRes.ok) {
      return finishPopup(res, { success: false, error: "Failed to load GitHub profile" });
    }
    const ghUser = await userRes.json() as { id: number; login: string; avatar_url: string };

    await PmxGithubConnectionModel.findOneAndUpdate(
      { userId },
      {
        userId,
        accessToken: tokenData.access_token,
        githubId: ghUser.id,
        githubLogin: ghUser.login,
        avatarUrl: ghUser.avatar_url,
        scope: tokenData.scope,
        connectedAt: new Date(),
      },
      { upsert: true }
    );

    finishPopup(res, { success: true });
  } catch (err) {
    console.error("[GitHub OAuth] Callback failed:", err);
    finishPopup(res, { success: false, error: "Unexpected server error" });
  }
});

// Everything below requires an authenticated PMX session.
githubRouter.use("/pmx/github", authMiddleware);

// ── GET /pmx/github/auth-url ────────────────────────────────────────────────────
githubRouter.get("/pmx/github/auth-url", async (req: AuthenticatedRequest, res, next) => {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_REDIRECT_URI) {
    return res.status(400).json({ success: false, error: "GitHub OAuth is not configured on the server" });
  }

  cleanupExpiredStates();
  const state = crypto.randomUUID();
  pendingStates.set(state, { userId: req.userId!, expires: Date.now() + 10 * 60 * 1000 });

  const params = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: env.GITHUB_REDIRECT_URI,
    // security_events is needed for Ops/Development's Dependabot alert
    // scanning — requested up front for every new connection so a fresh
    // connect never needs a follow-up reconnect. Already-connected users
    // (granted only "repo read:user") get prompted to reconnect lazily,
    // only when they open the Vulnerabilities tab — see /reconnect-url below.
    scope: "repo read:user security_events",
    state,
    allow_signup: "true",
  });

  res.json({ success: true, url: `https://github.com/login/oauth/authorize?${params.toString()}` });
});

// ── GET /pmx/github/reconnect-url — same authorize flow as /auth-url, kept
// as a distinct, clearly-named entry point that Ops/Development's
// Vulnerabilities tab calls for a user who's already connected but granted
// only the original "repo read:user" scope. Re-running the OAuth consent
// screen with the fuller scope string upgrades the existing connection
// (the callback above upserts by userId).
githubRouter.get("/pmx/github/reconnect-url", (req: AuthenticatedRequest, res) => {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_REDIRECT_URI) {
    return res.status(400).json({ success: false, error: "GitHub OAuth is not configured on the server" });
  }

  cleanupExpiredStates();
  const state = crypto.randomUUID();
  pendingStates.set(state, { userId: req.userId!, expires: Date.now() + 10 * 60 * 1000 });

  const params = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: env.GITHUB_REDIRECT_URI,
    scope: "repo read:user security_events",
    state,
    allow_signup: "true",
  });

  res.json({ success: true, url: `https://github.com/login/oauth/authorize?${params.toString()}` });
});

// ── GET /pmx/github/status ───────────────────────────────────────────────────────
githubRouter.get("/pmx/github/status", async (req: AuthenticatedRequest, res, next) => {
  try {
    const connection = await PmxGithubConnectionModel.findOne({ userId: req.userId });
    if (!connection) return res.json({ success: true, connected: false });
    res.json({
      success: true,
      connected: true,
      login: connection.githubLogin,
      avatarUrl: connection.avatarUrl,
      connectedAt: connection.connectedAt,
      hasSecurityScope: (connection.scope || "").includes("security_events"),
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /pmx/github/repos ────────────────────────────────────────────────────────
// GitHub returns at most 100 repos per page, so anyone with more (or with
// org repos sorted below their own) used to see a truncated list. Pages are
// walked up to a cap, and the full list is cached per user briefly so the
// picker's search-as-you-type filters locally instead of re-hitting GitHub.
const REPO_PAGE_SIZE = 100;
const REPO_MAX_PAGES = 10;
const REPO_CACHE_TTL_MS = 2 * 60 * 1000;

type GithubRepoRow = {
  id: number; full_name: string; name: string; html_url: string;
  description: string | null; private: boolean; language: string | null; updated_at: string;
};
const repoCache = new Map<string, { repos: GithubRepoRow[]; expires: number }>();

githubRouter.get("/pmx/github/repos", async (req: AuthenticatedRequest, res, next) => {
  try {
    const connection = await PmxGithubConnectionModel.findOne({ userId: req.userId });
    if (!connection) return res.status(400).json({ success: false, error: "GitHub not connected" });

    const search = ((req.query.search as string) || "").trim().toLowerCase();
    const cacheKey = `${req.userId}:${connection.githubId}`;
    let repos = req.query.refresh ? undefined : (() => {
      const hit = repoCache.get(cacheKey);
      return hit && hit.expires > Date.now() ? hit.repos : undefined;
    })();

    if (!repos) {
      repos = [];
      for (let page = 1; page <= REPO_MAX_PAGES; page++) {
        const reposRes = await fetch(
          `https://api.github.com/user/repos?per_page=${REPO_PAGE_SIZE}&page=${page}&sort=updated&affiliation=owner,collaborator,organization_member`,
          {
            headers: { Authorization: `Bearer ${connection.accessToken}`, Accept: "application/vnd.github+json" },
            signal: AbortSignal.timeout(15_000),
          }
        );

        if (reposRes.status === 401) {
          repoCache.delete(cacheKey);
          await PmxGithubConnectionModel.deleteOne({ userId: req.userId });
          return res.status(401).json({ success: false, error: "GitHub session expired. Please reconnect." });
        }
        if (!reposRes.ok) {
          // A later page failing still leaves a usable list.
          if (repos.length > 0) break;
          return res.status(502).json({ success: false, error: "GitHub API error" });
        }

        const batch = await reposRes.json() as GithubRepoRow[];
        repos.push(...batch);
        if (batch.length < REPO_PAGE_SIZE) break;
      }
      repoCache.set(cacheKey, { repos, expires: Date.now() + REPO_CACHE_TTL_MS });
    }

    const filtered = search
      ? repos.filter(r => r.full_name.toLowerCase().includes(search) || (r.description || "").toLowerCase().includes(search))
      : repos;

    res.json({
      success: true,
      data: filtered.map(r => ({
        id: r.id,
        fullName: r.full_name,
        name: r.name,
        url: r.html_url,
        description: r.description,
        private: r.private,
        language: r.language,
        updatedAt: r.updated_at,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ── DELETE /pmx/github/disconnect ────────────────────────────────────────────────
githubRouter.delete("/pmx/github/disconnect", async (req: AuthenticatedRequest, res, next) => {
  try {
    await PmxGithubConnectionModel.deleteOne({ userId: req.userId });
    for (const key of repoCache.keys()) if (key.startsWith(`${req.userId}:`)) repoCache.delete(key);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});
