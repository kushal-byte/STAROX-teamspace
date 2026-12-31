/**
 * Ops / Development — Engineering Intelligence Hub routes. Every route here
 * is path-scoped as /pmx/projects/:projectId/development/... (not keyed by
 * a bare resource :id) specifically so requireWorkspaceAccess() always
 * resolves projectId straight from the path — this sidesteps the
 * ":id"-only-route auth bug class that had to be fixed on 7 routes during
 * the Backlog build earlier this session.
 *
 * Real data only: everything here reads from PmxGithubSyncModel (a
 * fetch-through cache over the real GitHub API, see services/githubSync.ts)
 * or real STAROX task/sprint/milestone data. Never fabricated.
 */
import { Router } from "express";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import {
  PmxInputModel,
  PmxExecutionTaskModel,
  PmxMilestoneModel,
  PmxSprintModel,
  PmxGithubConnectionModel,
  PmxGithubSyncModel,
  PmxAuditLogModel,
} from "../../../models/Pmx";
import { requireWorkspaceAccess, WorkspaceScopedRequest, WorkspaceRole } from "../middleware/workspaceAccess";
import { buildTeamScopedTaskFilter } from "../teamScope";
import { getOrSyncRepoData, resolveOwnerRepoAndToken } from "../../../services/githubSync";
import * as gh from "../../../services/github";

async function logDevAudit(req: AuthenticatedRequest, projectId: string, action: string, details: string, entityType: string, entityId?: string) {
  await PmxAuditLogModel.create({ projectId, userId: req.userId, action, details, entityType, entityId });
}
import { computePulse, computeNeedsAttention, type RepoBundle, type RangeKey } from "../../../services/developmentMetrics";

export const developmentRouter = Router();
// Scoped to this router's own real path shape specifically — not a blanket
// developmentRouter.use(authMiddleware) with no path. That blanket form was
// found live-breaking blog's public GET /api/blogs in production: since
// Express tries mounted /api routers in order and a path-less .use()
// matches every request reaching that router regardless of path,
// developmentRouter (mounted before blogRouter) was silently 401ing every
// /api/* request that reached it before blogRouter's own (correctly
// per-route-scoped) auth ever got a chance to run.
developmentRouter.use("/pmx/projects/:projectId/development", authMiddleware);

const VALID_RANGES: RangeKey[] = ["7d", "30d", "90d"];
function parseRange(v: unknown): RangeKey {
  return VALID_RANGES.includes(v as RangeKey) ? (v as RangeKey) : "30d";
}

// ── Shared repo-resolution/sync helpers ─────────────────────────────────────

async function getConnectedRepoInputs(projectId: string, repoFilter?: string) {
  const query: Record<string, any> = { projectId, type: "repo", isDeleted: false, isArchived: false };
  if (repoFilter && repoFilter !== "all") query.name = repoFilter;
  return PmxInputModel.find(query).sort({ createdAt: 1 });
}

interface LoadedBundles {
  bundles: RepoBundle[];
  staleness: { lastSyncedAt: string | null; rateLimited: boolean };
  reconnectNeeded: boolean;
  // True only when there ARE connected repo sources but none of them could
  // be synced (no GitHub connection at all) — distinct from `noReposAtAll`,
  // which means the workspace has no repo source connected in the first
  // place. Collapsing these into one flag previously made noRepoConnected
  // read as false when there were zero repos, which is backwards.
  noConnection: boolean;
  noReposAtAll: boolean;
}

async function loadRepoBundles(projectId: string, repoFilter: string | undefined, force: boolean): Promise<LoadedBundles> {
  const inputs = await getConnectedRepoInputs(projectId, repoFilter);
  const bundles: RepoBundle[] = [];
  let rateLimited = false;
  let reconnectNeeded = false;
  let anySynced = false;
  let lastSyncedAt: string | null = null;

  for (const input of inputs) {
    const outcome = await getOrSyncRepoData(projectId, String(input._id), { force });
    if (!outcome.ok) {
      if (outcome.kind === "unauthorized") reconnectNeeded = true;
      continue;
    }
    anySynced = true;
    if (outcome.rateLimited) rateLimited = true;
    const s = outcome.sync;
    if (s.lastSyncedAt && (!lastSyncedAt || s.lastSyncedAt.toISOString() > lastSyncedAt)) {
      lastSyncedAt = s.lastSyncedAt.toISOString();
    }
    bundles.push({
      inputId: String(input._id),
      owner: outcome.owner,
      repo: outcome.repo,
      pullRequests: s.pullRequests || [],
      commits: s.commits || [],
      deployments: s.deployments || [],
      releases: s.releases || [],
      dependabotAlerts: s.dependabotAlerts || [],
      dependabotAccessible: s.dependabotAccessible,
      everHadDeployments: s.everHadDeployments,
      branches: s.branches || [],
    });
  }

  return {
    bundles,
    staleness: { lastSyncedAt, rateLimited },
    reconnectNeeded,
    noConnection: inputs.length > 0 && !anySynced,
    noReposAtAll: inputs.length === 0,
  };
}

function paginate<T>(arr: T[], page: number, perPage: number) {
  const start = (page - 1) * perPage;
  return { items: arr.slice(start, start + perPage), total: arr.length, page, perPage };
}

// STAR-key detection in a PR title — resolves to the real linked issue plus
// its sprint/milestone chips. Title-only (not body) per spec, to keep this
// low-noise.
// role/userId thread through so this never surfaces a task from a team the
// caller can't otherwise see (a non-PM-tier viewer's task list is already
// team-scoped — a PR cross-link must respect the exact same boundary).
async function resolveCrossLinks(projectId: string, title: string, role: WorkspaceRole | null, userId: string) {
  const matches = Array.from(new Set((title.match(/\b([A-Z][A-Z0-9]{1,9}-\d+)\b/g) || [])));
  if (matches.length === 0) return [];
  const scope = await buildTeamScopedTaskFilter(projectId, role, userId);
  const tasks = await PmxExecutionTaskModel.find({ projectId, key: { $in: matches }, isDeleted: false, ...scope });
  if (tasks.length === 0) return [];
  const sprintIds = Array.from(new Set(tasks.map((t) => t.sprintId).filter(Boolean))) as string[];
  const sprints = sprintIds.length ? await PmxSprintModel.find({ _id: { $in: sprintIds } }) : [];
  const sprintById = new Map(sprints.map((s) => [String(s._id), s]));

  return tasks.map((t) => {
    const sprint = t.sprintId ? sprintById.get(t.sprintId) : null;
    return {
      key: t.key,
      title: t.title,
      status: t.status,
      link: `/pmx/ops/backlog?issue=${t.key}`,
      sprint: sprint ? { name: sprint.name, status: sprint.status } : null,
      milestone: t.milestone ? { name: t.milestone, link: "/pmx/ops/releases" } : null,
    };
  });
}


// ── Pulse ─────────────────────────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/pulse",
  requireWorkspaceAccess(),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const range = parseRange(req.query.range);
      const repoFilter = req.query.repo as string | undefined;

      const { bundles, staleness, reconnectNeeded, noConnection, noReposAtAll } = await loadRepoBundles(projectId, repoFilter, false);

      const [openBugCount, milestones] = await Promise.all([
        PmxExecutionTaskModel.countDocuments({ projectId, issueType: "bug", status: { $ne: "done" }, isDeleted: false }),
        PmxMilestoneModel.find({ projectId, isDeleted: false }, { name: 1, order: 1 }).sort({ order: 1 }),
      ]);
      const criticalVulnCount = bundles.reduce(
        (sum, b) => sum + b.dependabotAlerts.filter((a) => a.state === "open" && a.security_advisory?.severity === "critical").length,
        0
      );

      let nearestMilestone: { name: string; taskCount: number; done: number } | null = null;
      if (milestones.length) {
        const tasks = await PmxExecutionTaskModel.find({ projectId, isDeleted: false }, { milestone: 1, status: 1 });
        const sorted = [...milestones].sort((a, b) => a.order - b.order);
        for (const m of sorted) {
          const mTasks = tasks.filter((t) => t.milestone === m.name);
          const done = mTasks.filter((t) => t.status === "done").length;
          if (mTasks.length === 0 || done < mTasks.length) {
            nearestMilestone = { name: m.name, taskCount: mTasks.length, done };
            break;
          }
        }
      }

      // Quality health bar's review-pushback sample: only the PRs merged in
      // the window, capped small — never the full cached PR list, to avoid
      // an N-calls-per-repo blowup fetching reviews.
      const reviewsByPr = new Map<number, { approvedOrCommented: boolean; changesRequested: boolean }>();
      const windowMs = range === "7d" ? 7 : range === "90d" ? 90 : 30;
      const cutoff = Date.now() - windowMs * 24 * 60 * 60 * 1000;
      const recentMerged = bundles
        .flatMap((b) => b.pullRequests.map((p) => ({ ...p, __owner: b.owner, __repo: b.repo })))
        .filter((p: any) => p.merged_at && new Date(p.merged_at).getTime() >= cutoff)
        .slice(0, 15);
      if (recentMerged.length > 0) {
        const connection = await resolveAnyConnection(projectId);
        if (connection) {
          await Promise.all(
            recentMerged.map(async (p: any) => {
              const res = await gh.listPullRequestReviews(connection.accessToken, p.__owner, p.__repo, p.number);
              if (res.ok) {
                reviewsByPr.set(p.number, {
                  approvedOrCommented: res.data.some((r) => r.state === "APPROVED" || r.state === "COMMENTED"),
                  changesRequested: res.data.some((r) => r.state === "CHANGES_REQUESTED"),
                });
              }
            })
          );
        }
      }

      const pulse = computePulse(bundles, range, openBugCount, criticalVulnCount, nearestMilestone, reviewsByPr);

      const activeSprint = await PmxSprintModel.findOne({ projectId, status: "active", isDeleted: false });
      const unestimatedCount = activeSprint
        ? await PmxExecutionTaskModel.countDocuments({
            projectId,
            sprintId: String(activeSprint._id),
            status: { $ne: "done" },
            isDeleted: false,
            storyPoints: { $exists: false },
          })
        : 0;

      let overdueReleaseTasks = 0;
      if (nearestMilestone) {
        overdueReleaseTasks = await PmxExecutionTaskModel.countDocuments({
          projectId,
          milestone: nearestMilestone.name,
          status: { $ne: "done" },
          isDeleted: false,
          dueDate: { $lt: new Date() },
        });
      }

      const needsAttention = computeNeedsAttention(bundles, unestimatedCount, overdueReleaseTasks, {
        pullRequests: "/pmx/ops/development?tab=pull-requests",
        vulnerabilities: "/pmx/ops/development?tab=vulnerabilities",
        sprints: "/pmx/ops/sprints",
        releases: "/pmx/ops/releases",
      });

      res.json({
        success: true,
        data: { ...pulse, needsAttention, staleness, reconnectNeeded, noRepoConnected: noConnection || noReposAtAll },
      });
    } catch (err) {
      next(err);
    }
  }
);

// Resolves a token for ad-hoc calls (e.g. bulk review sampling) not tied to
// one specific repo input — uses the first connected repo source's creator.
async function resolveAnyConnection(projectId: string) {
  const anyInput = await PmxInputModel.findOne({ projectId, type: "repo", isDeleted: false });
  if (!anyInput) return null;
  return PmxGithubConnectionModel.findOne({ userId: anyInput.userId });
}

// ── Pull requests ────────────────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/pull-requests",
  requireWorkspaceAccess(),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.query.repo as string | undefined;
      const contributor = req.query.contributor as string | undefined;
      const state = req.query.state as string | undefined;
      const page = Math.max(1, Number(req.query.page) || 1);
      const perPage = Math.min(50, Math.max(1, Number(req.query.perPage) || 20));

      const { bundles, staleness, reconnectNeeded, noConnection, noReposAtAll } = await loadRepoBundles(projectId, repoFilter, false);
      let all = bundles.flatMap((b) =>
        b.pullRequests.map((p) => {
          const stars = Array.from(new Set((p.title.match(/\b([A-Z][A-Z0-9]{1,9}-\d+)\b/g) || [])));
          return { ...p, repo: `${b.owner}/${b.repo}`, starKeys: stars };
        })
      );
      if (contributor) all = all.filter((p) => p.user?.login === contributor);
      if (state && state !== "all") all = all.filter((p) => (state === "merged" ? !!p.merged_at : p.state === state));
      all.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());

      res.json({ success: true, data: paginate(all, page, perPage), staleness, reconnectNeeded, noRepoConnected: noConnection || noReposAtAll });
    } catch (err) {
      next(err);
    }
  }
);

developmentRouter.get(
  "/pmx/projects/:projectId/development/pull-requests/:number",
  requireWorkspaceAccess(),
  async (req: WorkspaceScopedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const prNumber = Number(req.params.number);
      const repoFull = req.query.repo as string;
      if (!repoFull) return res.status(400).json({ success: false, error: "repo is required" });

      const input = await PmxInputModel.findOne({ projectId, type: "repo", name: repoFull, isDeleted: false });
      if (!input) return res.status(404).json({ success: false, error: "Repository not connected to this workspace." });

      const connection = await PmxGithubConnectionModel.findOne({ userId: input.userId });
      if (!connection) return res.status(400).json({ success: false, error: "GitHub not connected", needsReconnect: true });

      const parsed = gh.parseOwnerRepo({ name: input.name, url: input.url });
      if (!parsed) return res.status(400).json({ success: false, error: "This source doesn't look like a valid GitHub repository." });

      const [prRes, reviewsRes] = await Promise.all([
        gh.getPullRequestDetail(connection.accessToken, parsed.owner, parsed.repo, prNumber),
        gh.listPullRequestReviews(connection.accessToken, parsed.owner, parsed.repo, prNumber),
      ]);

      if (!prRes.ok) {
        if (prRes.kind === "not_found") return res.status(404).json({ success: false, error: "Pull request not found." });
        if (prRes.kind === "rate_limited") return res.status(503).json({ success: false, error: "GitHub rate limit reached. Try again shortly." });
        if (prRes.kind === "unauthorized") {
          await PmxGithubConnectionModel.deleteOne({ _id: connection._id });
          return res.status(401).json({ success: false, error: "GitHub session expired. Please reconnect.", needsReconnect: true });
        }
        return res.status(502).json({ success: false, error: "GitHub API error." });
      }

      const pr = prRes.data;
      const reviews = reviewsRes.ok ? reviewsRes.data : [];

      const [crossLinks, details] = await Promise.all([
        resolveCrossLinks(projectId, pr.title, req.workspaceRole ?? null, req.userId!),
        ensurePrDetailsCached(projectId, String(input._id), parsed.owner, parsed.repo, connection.accessToken, prNumber, pr.head?.ref || ""),
      ]);

      res.json({
        success: true,
        data: {
          pr: { ...pr, repo: repoFull },
          reviews,
          files: details.files,
          crossLinks,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ── Commits ──────────────────────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/commits",
  requireWorkspaceAccess(),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.query.repo as string | undefined;
      const contributor = req.query.contributor as string | undefined;
      const page = Math.max(1, Number(req.query.page) || 1);
      const perPage = Math.min(50, Math.max(1, Number(req.query.perPage) || 25));

      const { bundles, staleness, reconnectNeeded, noConnection, noReposAtAll } = await loadRepoBundles(projectId, repoFilter, false);
      let all = bundles.flatMap((b) => b.commits.map((c) => ({ ...c, repo: `${b.owner}/${b.repo}` })));
      if (contributor) all = all.filter((c) => c.author?.login === contributor || c.commit?.author?.name === contributor);
      all.sort((a, b) => new Date(b.commit?.author?.date || 0).getTime() - new Date(a.commit?.author?.date || 0).getTime());

      const contributors = Array.from(
        new Set(bundles.flatMap((b) => b.commits.map((c) => c.author?.login || c.commit?.author?.name).filter(Boolean)))
      );

      res.json({ success: true, data: paginate(all, page, perPage), contributors, staleness, reconnectNeeded, noRepoConnected: noConnection || noReposAtAll });
    } catch (err) {
      next(err);
    }
  }
);

// ── Deployments ──────────────────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/deployments",
  requireWorkspaceAccess(),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.query.repo as string | undefined;
      const page = Math.max(1, Number(req.query.page) || 1);
      const perPage = Math.min(50, Math.max(1, Number(req.query.perPage) || 20));

      const { bundles, staleness, reconnectNeeded, noConnection, noReposAtAll } = await loadRepoBundles(projectId, repoFilter, false);
      const all = bundles
        .flatMap((b) => b.deployments.map((d) => ({ ...d, repo: `${b.owner}/${b.repo}` })))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      const everHadDeployments = bundles.some((b) => b.everHadDeployments);

      res.json({
        success: true,
        data: paginate(all, page, perPage),
        everHadDeployments,
        staleness,
        reconnectNeeded,
        noRepoConnected: noConnection || noReposAtAll,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ── Repositories ─────────────────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/repositories",
  requireWorkspaceAccess(),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const inputs = await getConnectedRepoInputs(projectId);
      const data = await Promise.all(
        inputs.map(async (input) => {
          const sync = await PmxGithubSyncModel.findOne({ projectId, inputId: String(input._id) });
          return {
            inputId: String(input._id),
            name: input.name,
            url: input.url,
            lastSyncedAt: sync?.lastSyncedAt || null,
            openPrCount: sync?.pullRequests?.filter((p: any) => p.state === "open").length ?? null,
            everHadDeployments: sync?.everHadDeployments ?? false,
          };
        })
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ── Development links (PMX-owned metadata, §27) — the one real, persisted
// task<->PR/commit/branch connection. Populated only by this explicit
// action; the heuristic STAR-key match in resolveCrossLinks is never
// auto-written here. ─────────────────────────────────────────────────────
developmentRouter.post(
  "/pmx/projects/:projectId/development/links",
  requireWorkspaceAccess("member"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const { taskId, prUrl, commitSha, branchName, wireConversationId } = req.body as {
        taskId?: string; prUrl?: string; commitSha?: string; branchName?: string; wireConversationId?: string;
      };
      if (!taskId || (!prUrl && !commitSha && !branchName && !wireConversationId)) {
        return res.status(400).json({ success: false, error: "taskId and one of prUrl/commitSha/branchName/wireConversationId are required." });
      }
      const task = await PmxExecutionTaskModel.findOne({ _id: taskId, projectId, isDeleted: false });
      if (!task) return res.status(404).json({ success: false, error: "Task not found." });

      const update: Record<string, any> = {};
      if (prUrl && !task.linkedPrUrls.includes(prUrl)) update.linkedPrUrls = [...task.linkedPrUrls, prUrl];
      if (commitSha && !task.linkedCommitShas.includes(commitSha)) update.linkedCommitShas = [...task.linkedCommitShas, commitSha];
      if (branchName && !task.linkedBranchNames.includes(branchName)) update.linkedBranchNames = [...task.linkedBranchNames, branchName];
      if (wireConversationId && !task.linkedWireConversationIds.includes(wireConversationId)) update.linkedWireConversationIds = [...task.linkedWireConversationIds, wireConversationId];
      Object.assign(task, update);
      await task.save();

      await logDevAudit(req, projectId, "pr_linked_to_task", `Linked ${prUrl || commitSha || branchName || wireConversationId} to "${task.title}"`, "PmxExecutionTask", task._id.toString());
      res.json({ success: true, data: task });
    } catch (err) {
      next(err);
    }
  }
);

developmentRouter.delete(
  "/pmx/projects/:projectId/development/links",
  requireWorkspaceAccess("member"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const { taskId, prUrl, commitSha, branchName, wireConversationId } = req.body as {
        taskId?: string; prUrl?: string; commitSha?: string; branchName?: string; wireConversationId?: string;
      };
      if (!taskId) return res.status(400).json({ success: false, error: "taskId is required." });
      const task = await PmxExecutionTaskModel.findOne({ _id: taskId, projectId, isDeleted: false });
      if (!task) return res.status(404).json({ success: false, error: "Task not found." });

      if (prUrl) task.linkedPrUrls = task.linkedPrUrls.filter((u) => u !== prUrl);
      if (commitSha) task.linkedCommitShas = task.linkedCommitShas.filter((s) => s !== commitSha);
      if (branchName) task.linkedBranchNames = task.linkedBranchNames.filter((b) => b !== branchName);
      if (wireConversationId) task.linkedWireConversationIds = task.linkedWireConversationIds.filter((w) => w !== wireConversationId);
      await task.save();

      await logDevAudit(req, projectId, "pr_unlinked_from_task", `Unlinked ${prUrl || commitSha || branchName || wireConversationId} from "${task.title}"`, "PmxExecutionTask", task._id.toString());
      res.json({ success: true, data: task });
    } catch (err) {
      next(err);
    }
  }
);

// ── Unlinked work (§14) — recent PRs/commits with no task referencing them,
// plus resolveCrossLinks' heuristic title match surfaced as a suggestion
// only (never auto-applied). ────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/unlinked",
  requireWorkspaceAccess(),
  async (req: WorkspaceScopedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.query.repo as string | undefined;
      const { bundles, staleness, reconnectNeeded, noConnection, noReposAtAll } = await loadRepoBundles(projectId, repoFilter, false);

      const scope = await buildTeamScopedTaskFilter(projectId, req.workspaceRole ?? null, req.userId!);
      const tasks = await PmxExecutionTaskModel.find({ projectId, isDeleted: false, ...scope }, { linkedPrUrls: 1, linkedCommitShas: 1, key: 1, title: 1 });
      const linkedPrUrls = new Set(tasks.flatMap((t) => t.linkedPrUrls));
      const linkedShas = new Set(tasks.flatMap((t) => t.linkedCommitShas));

      const recentPrs = bundles.flatMap((b) => b.pullRequests.slice(0, 30).map((p) => ({ ...p, repo: `${b.owner}/${b.repo}` })));
      const unlinkedPrs = await Promise.all(
        recentPrs
          .filter((p) => !linkedPrUrls.has(p.html_url))
          .slice(0, 20)
          .map(async (p) => {
            const matches = await resolveCrossLinks(projectId, p.title, req.workspaceRole ?? null, req.userId!);
            return { type: "pr" as const, number: p.number, title: p.title, url: p.html_url, repo: p.repo, updatedAt: p.updated_at, suggestedTask: matches[0] || null };
          })
      );

      const recentCommits = bundles.flatMap((b) => b.commits.slice(0, 30).map((c) => ({ ...c, repo: `${b.owner}/${b.repo}` })));
      const unlinkedCommits = await Promise.all(
        recentCommits
          .filter((c) => !linkedShas.has(c.sha))
          .slice(0, 20)
          .map(async (c) => {
            const message = c.commit?.message || "";
            const matches = await resolveCrossLinks(projectId, message, req.workspaceRole ?? null, req.userId!);
            return { type: "commit" as const, sha: c.sha, message, url: c.html_url, repo: c.repo, date: c.commit?.author?.date, suggestedTask: matches[0] || null };
          })
      );

      res.json({
        success: true,
        data: { prs: unlinkedPrs, commits: unlinkedCommits },
        staleness, reconnectNeeded, noRepoConnected: noConnection || noReposAtAll,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ── Branches ─────────────────────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/branches",
  requireWorkspaceAccess(),
  async (req: WorkspaceScopedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.query.repo as string | undefined;
      const { bundles, staleness, reconnectNeeded, noConnection, noReposAtAll } = await loadRepoBundles(projectId, repoFilter, false);

      const scope = await buildTeamScopedTaskFilter(projectId, req.workspaceRole ?? null, req.userId!);
      const tasks = await PmxExecutionTaskModel.find({ projectId, isDeleted: false, ...scope }, { linkedBranchNames: 1, key: 1, title: 1 });
      const taskByBranch = new Map<string, { key?: string; title: string }>();
      for (const t of tasks) for (const b of t.linkedBranchNames) taskByBranch.set(b, { key: t.key, title: t.title });

      const data = bundles.flatMap((bundle) =>
        bundle.branches.map((br) => {
          const openPr = bundle.pullRequests.find((p) => p.state === "open" && p.head?.ref === br.name);
          const commitsOnBranch = bundle.commits.filter((c) => c.sha === br.commit.sha).length;
          return {
            name: br.name,
            repo: `${bundle.owner}/${bundle.repo}`,
            headSha: br.commit.sha,
            protected: br.protected,
            openPr: openPr ? { number: openPr.number, title: openPr.title, url: openPr.html_url } : null,
            linkedTask: taskByBranch.get(br.name) || null,
            recentCommitCount: commitsOnBranch,
          };
        })
      );

      res.json({ success: true, data, staleness, reconnectNeeded, noRepoConnected: noConnection || noReposAtAll });
    } catch (err) {
      next(err);
    }
  }
);

// ── Contributors (§7) — neutral labels only, never a ranking/score. ────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/contributors",
  requireWorkspaceAccess(),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.query.repo as string | undefined;
      const { bundles, staleness, reconnectNeeded, noConnection, noReposAtAll } = await loadRepoBundles(projectId, repoFilter, false);

      const byLogin = new Map<string, { login: string; avatarUrl?: string; commitCount: number; prCount: number; openWorkCount: number }>();
      const get = (login: string, avatarUrl?: string) => {
        if (!byLogin.has(login)) byLogin.set(login, { login, avatarUrl, commitCount: 0, prCount: 0, openWorkCount: 0 });
        return byLogin.get(login)!;
      };

      for (const b of bundles) {
        for (const c of b.commits) {
          const login = c.author?.login || c.commit?.author?.name;
          if (!login) continue;
          get(login, c.author?.avatar_url).commitCount++;
        }
        for (const p of b.pullRequests) {
          const login = p.user?.login;
          if (!login) continue;
          const entry = get(login, p.user?.avatar_url);
          entry.prCount++;
          if (p.state === "open") entry.openWorkCount++;
        }
      }

      const data = [...byLogin.values()].sort((a, b) => b.commitCount + b.prCount - (a.commitCount + a.prCount));
      res.json({ success: true, data, staleness, reconnectNeeded, noRepoConnected: noConnection || noReposAtAll });
    } catch (err) {
      next(err);
    }
  }
);

// Lazily fetches + caches one PR's files/checks/commits — the expensive,
// rarely-needed detail this route/§26's perf principle says never to pull
// eagerly for every PR on every sync. Reused by Files, Checks, and Graph.
async function ensurePrDetailsCached(projectId: string, inputId: string, owner: string, repo: string, token: string, prNumber: number, headSha: string) {
  const sync = await PmxGithubSyncModel.findOne({ projectId, inputId });
  const cached = sync?.prDetailsCache?.[String(prNumber)];
  if (cached) return cached;

  const [filesRes, checksRes, commitsRes] = await Promise.all([
    gh.listPullRequestFiles(token, owner, repo, prNumber),
    gh.listCheckRuns(token, owner, repo, headSha),
    gh.listPullRequestCommits(token, owner, repo, prNumber),
  ]);
  const entry = {
    files: filesRes.ok ? filesRes.data : [],
    checks: checksRes.ok ? checksRes.data.check_runs : [],
    commits: commitsRes.ok ? commitsRes.data : [],
    fetchedAt: new Date(),
  };
  await PmxGithubSyncModel.updateOne({ projectId, inputId }, { $set: { [`prDetailsCache.${prNumber}`]: entry } }, { upsert: true });
  return entry;
}

// ── Checks (§4/§19) — GitHub Checks API only (see plan scope-down); "Not
// available" (empty array) if the repo uses only the legacy Status API. ───
developmentRouter.get(
  "/pmx/projects/:projectId/development/checks",
  requireWorkspaceAccess(),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const prNumber = Number(req.query.pr);
      const repoFull = req.query.repo as string;
      if (!prNumber || !repoFull) return res.status(400).json({ success: false, error: "pr and repo are required" });

      const input = await PmxInputModel.findOne({ projectId, type: "repo", name: repoFull, isDeleted: false });
      if (!input) return res.status(404).json({ success: false, error: "Repository not connected to this workspace." });
      const resolved = await resolveOwnerRepoAndToken(projectId, String(input._id));
      if (resolved.kind !== "ok") return res.status(400).json({ success: false, error: "GitHub not connected", needsReconnect: resolved.kind === "no_connection" });

      const prRes = await gh.getPullRequestDetail(resolved.connection.accessToken, resolved.owner, resolved.repo, prNumber);
      if (!prRes.ok) return res.status(404).json({ success: false, error: "Pull request not found." });

      const details = await ensurePrDetailsCached(projectId, String(input._id), resolved.owner, resolved.repo, resolved.connection.accessToken, prNumber, prRes.data.head?.ref || "");
      res.json({ success: true, data: details.checks });
    } catch (err) {
      next(err);
    }
  }
);

// ── File Change Explorer (§6) — aggregated from already-synced/cached PR
// file lists (bounded to recently-active PRs), never a full repo crawl. ───
developmentRouter.get(
  "/pmx/projects/:projectId/development/files",
  requireWorkspaceAccess(),
  async (req: WorkspaceScopedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.query.repo as string | undefined;
      const { bundles, staleness, reconnectNeeded, noConnection, noReposAtAll } = await loadRepoBundles(projectId, repoFilter, false);

      const scope = await buildTeamScopedTaskFilter(projectId, req.workspaceRole ?? null, req.userId!);
      const tasks = await PmxExecutionTaskModel.find({ projectId, isDeleted: false, ...scope }, { linkedPrUrls: 1, key: 1, title: 1 });
      const taskByPrUrl = new Map<string, { key?: string; title: string }>();
      for (const t of tasks) for (const url of t.linkedPrUrls) taskByPrUrl.set(url, { key: t.key, title: t.title });

      // Bounded: only the 10 most recently updated PRs per repo get their
      // files lazily fetched — a File Explorer over everything ever merged
      // would mean pulling files for hundreds of PRs, which §26 rules out.
      const fileMap = new Map<string, { path: string; changes: number; contributors: Set<string>; prs: Set<string>; lastChange: string; linkedTask: { key?: string; title: string } | null }>();

      for (const bundle of bundles) {
        const input = await PmxInputModel.findOne({ projectId, type: "repo", name: `${bundle.owner}/${bundle.repo}`, isDeleted: false });
        if (!input) continue;
        const resolved = await resolveOwnerRepoAndToken(projectId, String(input._id));
        if (resolved.kind !== "ok") continue;

        const recentPrs = [...bundle.pullRequests].sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()).slice(0, 10);
        for (const pr of recentPrs) {
          const details = await ensurePrDetailsCached(projectId, String(input._id), resolved.owner, resolved.repo, resolved.connection.accessToken, pr.number, pr.head?.ref || "");
          for (const f of details.files as gh.GhPullRequestFile[]) {
            const entry = fileMap.get(f.filename) || { path: f.filename, changes: 0, contributors: new Set<string>(), prs: new Set<string>(), lastChange: pr.updated_at, linkedTask: taskByPrUrl.get(pr.html_url) || null };
            entry.changes += f.changes;
            if (pr.user?.login) entry.contributors.add(pr.user.login);
            entry.prs.add(`#${pr.number}`);
            if (new Date(pr.updated_at) > new Date(entry.lastChange)) entry.lastChange = pr.updated_at;
            if (!entry.linkedTask && taskByPrUrl.has(pr.html_url)) entry.linkedTask = taskByPrUrl.get(pr.html_url)!;
            fileMap.set(f.filename, entry);
          }
        }
      }

      const data = [...fileMap.values()]
        .sort((a, b) => b.changes - a.changes)
        .slice(0, 50)
        .map((e) => ({ ...e, contributors: [...e.contributors], prs: [...e.prs] }));

      res.json({ success: true, data, staleness, reconnectNeeded, noRepoConnected: noConnection || noReposAtAll });
    } catch (err) {
      next(err);
    }
  }
);

// ── Planned vs Actual (§12) ─────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/planned-vs-actual",
  requireWorkspaceAccess(),
  async (req: WorkspaceScopedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const scope = await buildTeamScopedTaskFilter(projectId, req.workspaceRole ?? null, req.userId!);
      const tasks = await PmxExecutionTaskModel.find({
        projectId, isDeleted: false, ...scope,
        $or: [{ linkedPrUrls: { $exists: true, $ne: [] } }],
      });

      const { bundles } = await loadRepoBundles(projectId, undefined, false);
      const prByUrl = new Map(bundles.flatMap((b) => b.pullRequests.map((p) => [p.html_url, { ...p, repo: `${b.owner}/${b.repo}` }])));

      const data = tasks.map((t) => {
        const linkedPrs = t.linkedPrUrls.map((u) => prByUrl.get(u)).filter(Boolean) as Array<gh.GhPullRequest & { repo: string }>;
        return {
          task: { _id: t._id, key: t.key, title: t.title, status: t.status },
          linkedPrs: linkedPrs.map((p) => ({ number: p.number, title: p.title, url: p.html_url, repo: p.repo, state: p.state, merged: !!p.merged_at })),
          commitCount: t.linkedCommitShas.length,
        };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ── Traceability graph (§8/§35) — resolves exactly the real edges that
// exist for one focused task; a hop with nothing real is simply absent,
// never a placeholder node. ─────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/graph",
  requireWorkspaceAccess(),
  async (req: WorkspaceScopedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const focus = req.query.task as string;
      if (!focus) return res.status(400).json({ success: false, error: "task is required" });

      const scope = await buildTeamScopedTaskFilter(projectId, req.workspaceRole ?? null, req.userId!);
      const task = await PmxExecutionTaskModel.findOne({ _id: focus, projectId, isDeleted: false, ...scope });
      if (!task) return res.status(404).json({ success: false, error: "Task not found or not visible to you." });

      const nodes: Array<{ id: string; type: string; label: string; link?: string }> = [
        { id: `task:${task._id}`, type: "task", label: task.key ? `${task.key} ${task.title}` : task.title, link: `/pmx/ops/backlog?issue=${task.key}` },
      ];
      const edges: Array<{ from: string; to: string }> = [];

      if (task.linkedPrUrls.length === 0) {
        return res.json({ success: true, data: { nodes, edges, insufficientData: true } });
      }

      const { bundles } = await loadRepoBundles(projectId, undefined, false);
      const prByUrl = new Map(bundles.flatMap((b) => b.pullRequests.map((p) => [p.html_url, { ...p, owner: b.owner, repo: b.repo }])));

      for (const prUrl of task.linkedPrUrls) {
        const pr = prByUrl.get(prUrl);
        if (!pr) continue;
        const prNodeId = `pr:${pr.number}`;
        nodes.push({ id: prNodeId, type: "pr", label: `PR #${pr.number} ${pr.title}`, link: `/pmx/ops/development?pr=${pr.number}&prRepo=${pr.owner}/${pr.repo}` });
        edges.push({ from: `task:${task._id}`, to: prNodeId });

        const input = await PmxInputModel.findOne({ projectId, type: "repo", name: `${pr.owner}/${pr.repo}`, isDeleted: false });
        if (!input) continue;
        const resolved = await resolveOwnerRepoAndToken(projectId, String(input._id));
        if (resolved.kind !== "ok") continue;
        const details = await ensurePrDetailsCached(projectId, String(input._id), resolved.owner, resolved.repo, resolved.connection.accessToken, pr.number, pr.head?.ref || "");

        if (details.files.length > 0) {
          const filesNodeId = `files:${pr.number}`;
          nodes.push({ id: filesNodeId, type: "files", label: `${details.files.length} files` });
          edges.push({ from: prNodeId, to: filesNodeId });
        }
        const reviewsRes = await gh.listPullRequestReviews(resolved.connection.accessToken, resolved.owner, resolved.repo, pr.number);
        if (reviewsRes.ok && reviewsRes.data.length > 0) {
          const reviewNodeId = `review:${pr.number}`;
          nodes.push({ id: reviewNodeId, type: "review", label: `${reviewsRes.data.length} review(s)` });
          edges.push({ from: prNodeId, to: reviewNodeId });
        }
        const bundle = bundles.find((b) => b.owner === pr.owner && b.repo === pr.repo);
        const deployment = bundle?.deployments.find((d) => d.sha === pr.merge_commit_sha || details.commits.some((c: gh.GhCommit) => c.sha === d.sha));
        if (deployment) {
          const deployNodeId = `deployment:${deployment.id}`;
          nodes.push({ id: deployNodeId, type: "deployment", label: `Deployment · ${deployment.environment}` });
          edges.push({ from: prNodeId, to: deployNodeId });
        }
      }

      res.json({ success: true, data: { nodes, edges, insufficientData: false } });
    } catch (err) {
      next(err);
    }
  }
);

// ── Releases summary — thin, links out to /pmx/ops/releases ────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/releases-summary",
  requireWorkspaceAccess(),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.query.repo as string | undefined;

      const [planned, tasks] = await Promise.all([
        PmxMilestoneModel.find({ projectId, isDeleted: false }, { name: 1, order: 1, description: 1 }).sort({ order: 1 }),
        PmxExecutionTaskModel.find({ projectId, isDeleted: false }, { milestone: 1, status: 1 }),
      ]);
      const milestones = [...planned].sort((a, b) => a.order - b.order);
      const releaseItems = milestones.map((m) => {
        const mTasks = tasks.filter((t) => t.milestone === m.name);
        const done = mTasks.filter((t) => t.status === "done").length;
        const status = mTasks.length === 0 ? "Not started" : done === mTasks.length ? "Complete" : "In progress";
        return { name: m.name, goal: m.description, taskCount: mTasks.length, done, status, link: "/pmx/ops/releases" };
      });

      const { bundles } = await loadRepoBundles(projectId, repoFilter, false);
      const ghReleases = bundles
        .flatMap((b) => b.releases.map((r: any) => ({ ...r, repo: `${b.owner}/${b.repo}` })))
        .sort((a: any, b: any) => new Date(b.published_at || b.created_at).getTime() - new Date(a.published_at || a.created_at).getTime())
        .slice(0, 10);

      res.json({ success: true, data: { milestones: releaseItems, githubReleases: ghReleases } });
    } catch (err) {
      next(err);
    }
  }
);

// ── Vulnerabilities ──────────────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/vulnerabilities",
  requireWorkspaceAccess(),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.query.repo as string | undefined;
      const inputs = await getConnectedRepoInputs(projectId, repoFilter);
      if (inputs.length === 0) return res.json({ success: true, data: { repos: [], noRepoConnected: true } });

      const repos = await Promise.all(
        inputs.map(async (input) => {
          const connection = await PmxGithubConnectionModel.findOne({ userId: input.userId });
          const hasScope = !!connection && (connection.scope || "").includes("security_events");
          if (!connection || !hasScope) {
            return { repo: input.name, needsReconnect: true, accessible: false, alerts: [] as any[] };
          }
          const outcome = await getOrSyncRepoData(projectId, String(input._id), {});
          if (!outcome.ok) return { repo: input.name, needsReconnect: outcome.kind === "unauthorized", accessible: false, alerts: [] as any[] };
          return {
            repo: input.name,
            needsReconnect: false,
            accessible: outcome.sync.dependabotAccessible,
            alerts: outcome.sync.dependabotAccessible ? outcome.sync.dependabotAlerts : [],
          };
        })
      );

      res.json({ success: true, data: { repos, noRepoConnected: false } });
    } catch (err) {
      next(err);
    }
  }
);

// ── Activity feed ────────────────────────────────────────────────────────
developmentRouter.get(
  "/pmx/projects/:projectId/development/activity",
  requireWorkspaceAccess(),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.query.repo as string | undefined;
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));

      const { bundles } = await loadRepoBundles(projectId, repoFilter, false);
      const events: Array<{ type: string; text: string; repo: string; url?: string; at: string }> = [];

      for (const b of bundles) {
        for (const c of b.commits.slice(0, 30)) {
          events.push({ type: "commit", text: c.commit?.message?.split("\n")[0] || c.sha.slice(0, 7), repo: `${b.owner}/${b.repo}`, url: c.html_url, at: c.commit?.author?.date || "" });
        }
        for (const p of b.pullRequests.slice(0, 30)) {
          if (p.merged_at) events.push({ type: "pr_merged", text: `Merged #${p.number} — ${p.title}`, repo: `${b.owner}/${b.repo}`, url: p.html_url, at: p.merged_at });
          else events.push({ type: "pr_opened", text: `Opened #${p.number} — ${p.title}`, repo: `${b.owner}/${b.repo}`, url: p.html_url, at: p.created_at });
        }
      }

      events.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
      res.json({ success: true, data: events.slice(0, limit) });
    } catch (err) {
      next(err);
    }
  }
);

// ── Manual refresh ───────────────────────────────────────────────────────
developmentRouter.post(
  "/pmx/projects/:projectId/development/sync",
  requireWorkspaceAccess("member"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const repoFilter = req.body.repo as string | undefined;
      const result = await loadRepoBundles(projectId, repoFilter, true);
      res.json({ success: true, data: { staleness: result.staleness, reconnectNeeded: result.reconnectNeeded } });
    } catch (err) {
      next(err);
    }
  }
);
