/**
 * Fetch-through cache for GitHub repo data — the piece that lets
 * Ops/Development avoid re-pulling a repo's full PR/commit/deployment/
 * release/vulnerability history from GitHub on every page load. No cron or
 * background-job infrastructure exists anywhere in this backend, so this is
 * a plain request-time cache: serve PmxGithubSyncModel if it's fresh enough,
 * otherwise refresh it from GitHub and upsert.
 *
 * Bounded window, not full history (this is a triage dashboard, not a git-log
 * browser): last 100 PRs (all states), last 200 commits on the default
 * branch, last 50 deployments, all open Dependabot alerts, all releases.
 */
import {
  PmxGithubSyncModel,
  PmxGithubConnectionModel,
  PmxInputModel,
  PmxExecutionTaskModel,
  IPmxGithubSync,
} from "../models/Pmx";
import * as gh from "./github";
import { dispatchAutomationEvent } from "./opsAutomation";

const STALE_MS = 8 * 60 * 1000;

export type SyncOutcome =
  | { ok: true; sync: IPmxGithubSync; owner: string; repo: string; stale: boolean; rateLimited: boolean }
  | { ok: false; kind: "invalid_repo" }
  | { ok: false; kind: "no_connection" }
  | { ok: false; kind: "unauthorized" };

// Resolves which GitHub token to use for a connected repo source: the user
// who connected it (PmxInput.userId) — that's whoever ran the repo picker
// in ConnectorBrowserDrawer.tsx, so their token is the one with real access
// to it. There's no per-project GitHub identity in this codebase, only
// per-user (PmxGithubConnectionModel.userId is unique).
export async function resolveOwnerRepoAndToken(projectId: string, inputId: string) {
  const input = await PmxInputModel.findOne({ _id: inputId, projectId, isDeleted: false });
  if (!input) return { kind: "invalid_repo" as const };

  let ownerRepo = (input.metadata as any)?.github as { owner: string; repo: string } | undefined;
  if (!ownerRepo?.owner || !ownerRepo?.repo) {
    const parsed = gh.parseOwnerRepo({ name: input.name, url: input.url });
    if (!parsed) return { kind: "invalid_repo" as const };
    ownerRepo = parsed;
    await PmxInputModel.updateOne({ _id: inputId }, { $set: { "metadata.github": parsed } });
  }

  const connection = await PmxGithubConnectionModel.findOne({ userId: input.userId });
  if (!connection) return { kind: "no_connection" as const };

  return { kind: "ok" as const, owner: ownerRepo.owner, repo: ownerRepo.repo, connection };
}

async function fetchAllCommitPages(token: string, owner: string, repo: string, targetCount: number) {
  const perPage = 100;
  const pages = Math.ceil(targetCount / perPage);
  const all: gh.GhCommit[] = [];
  for (let page = 1; page <= pages; page++) {
    const res = await gh.listCommits(token, owner, repo, { perPage, page });
    if (!res.ok) return { ok: false as const, error: res, partial: all };
    all.push(...res.data);
    if (res.data.length < perPage) break; // no more pages
  }
  return { ok: true as const, data: all.slice(0, targetCount) };
}

export async function getOrSyncRepoData(projectId: string, inputId: string, opts: { force?: boolean; maxAgeMs?: number } = {}): Promise<SyncOutcome> {
  const resolved = await resolveOwnerRepoAndToken(projectId, inputId);
  if (resolved.kind === "invalid_repo") return { ok: false, kind: "invalid_repo" };
  if (resolved.kind === "no_connection") return { ok: false, kind: "no_connection" };
  const { owner, repo, connection } = resolved;

  let sync = await PmxGithubSyncModel.findOne({ projectId, inputId, isDeleted: false });
  const isStale = !sync || !sync.lastSyncedAt || Date.now() - sync.lastSyncedAt.getTime() > (opts.maxAgeMs ?? STALE_MS);

  if (!opts.force && sync && !isStale) {
    return { ok: true, sync, owner, repo, stale: false, rateLimited: false };
  }

  const token = connection.accessToken;
  const wantsDependabot = (connection.scope || "").includes("security_events");

  const [prsRes, commitsRes, deploymentsRes, releasesRes, dependabotRes, branchesRes] = await Promise.all([
    gh.listPullRequests(token, owner, repo, { state: "all", perPage: 100 }),
    fetchAllCommitPages(token, owner, repo, 200),
    gh.listDeployments(token, owner, repo, { perPage: 50 }),
    gh.listReleases(token, owner, repo, { perPage: 30 }),
    wantsDependabot ? gh.listDependabotAlerts(token, owner, repo) : Promise.resolve(null),
    gh.listBranches(token, owner, repo, { perPage: 100 }),
  ]);

  // Any of these being unauthorized means the token is dead — clear the
  // connection (matches the existing /pmx/github/repos 401 precedent) so
  // the frontend prompts a reconnect instead of silently failing forever.
  const results = [prsRes, deploymentsRes, releasesRes, ...(commitsRes.ok ? [] : [commitsRes.error])];
  if (results.some((r) => !r.ok && r.kind === "unauthorized")) {
    await PmxGithubConnectionModel.deleteOne({ _id: connection._id });
    return { ok: false, kind: "unauthorized" };
  }

  // A hard rate limit on the core calls means there's nothing new to show —
  // serve whatever's cached (possibly stale, possibly nothing yet) flagged
  // so the UI can say so honestly rather than erroring outright.
  const rateLimitedNow = [prsRes, deploymentsRes, releasesRes, ...(commitsRes.ok ? [] : [commitsRes.error])].some(
    (r) => !r.ok && r.kind === "rate_limited"
  );
  if (rateLimitedNow) {
    if (sync) {
      sync.rateLimitedAt = new Date();
      await sync.save();
      return { ok: true, sync, owner, repo, stale: true, rateLimited: true };
    }
    // Never synced before and already rate-limited — create an empty
    // placeholder so the caller has something to render an honest
    // "rate limited, nothing synced yet" state from.
    sync = await PmxGithubSyncModel.create({
      projectId,
      inputId,
      owner,
      repo,
      rateLimitedAt: new Date(),
    });
    return { ok: true, sync, owner, repo, stale: true, rateLimited: true };
  }

  const newDeployments = deploymentsRes.ok ? deploymentsRes.data : sync?.deployments || [];
  const everHadDeployments = !!sync?.everHadDeployments || (deploymentsRes.ok && deploymentsRes.data.length > 0);

  let dependabotAccessible = sync?.dependabotAccessible ?? true;
  let dependabotAlerts = sync?.dependabotAlerts || [];
  if (dependabotRes) {
    if (dependabotRes.ok) {
      dependabotAccessible = true;
      dependabotAlerts = dependabotRes.data;
    } else if (dependabotRes.kind === "forbidden_scope" || dependabotRes.kind === "not_found") {
      // Per-repo permission gap even though the connection has the scope
      // (e.g. not an org admin) — distinct from the connection-level
      // "reconnect for broader scope" prompt, see the vulnerabilities route.
      dependabotAccessible = false;
    }
  }

  const update: Partial<IPmxGithubSync> = {
    owner,
    repo,
    pullRequests: prsRes.ok ? prsRes.data : sync?.pullRequests || [],
    commits: commitsRes.ok ? commitsRes.data : sync?.commits || [],
    deployments: newDeployments,
    releases: releasesRes.ok ? releasesRes.data : sync?.releases || [],
    branches: branchesRes.ok ? branchesRes.data : sync?.branches || [],
    dependabotAlerts,
    dependabotAccessible,
    everHadDeployments,
    lastSyncedAt: new Date(),
    lastSyncError: undefined,
    rateLimitedAt: undefined,
  };

  sync = await PmxGithubSyncModel.findOneAndUpdate({ projectId, inputId }, { $set: update }, { upsert: true, new: true });

  // R3.1 Automation: pr_merged trigger
  if (prsRes.ok) {
    const mergedPrs = (prsRes.data as any[]).filter((p) => p.merged_at || p.state === "merged");
    if (mergedPrs.length > 0) {
      Promise.resolve().then(async () => {
        for (const pr of mergedPrs) {
          const prUrl = pr.html_url;
          const tasks = await PmxExecutionTaskModel.find({
            projectId,
            isDeleted: false,
            linkedPrUrls: prUrl,
            status: { $ne: "done" },
          });
          for (const t of tasks) {
            await dispatchAutomationEvent({
              projectId,
              triggerType: "pr_merged",
              triggerPayload: { task: t, taskId: t._id.toString(), prUrl },
              actorUserId: "github-sync",
            });
          }
        }
      }).catch((err) => console.error("Error dispatching pr_merged automations:", err));
    }
  }

  return { ok: true, sync: sync!, owner, repo, stale: false, rateLimited: false };
}
