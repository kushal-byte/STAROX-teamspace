/**
 * Jira two-way sync routes, plus the one Composio webhook receiver that
 * every integration's inbound events arrive on (Jira and
 * Slack→Wire — routed by trigger slug at the bottom of this file).
 *
 * Auth split is deliberate:
 *  - Everything a user drives is authenticated and workspace-scoped.
 *  - POST /pmx/composio/webhook is NOT — Composio calls it with no bearer
 *    token, so it is authenticated by HMAC signature over the raw body
 *    instead (lib/composioWebhook.ts), and mounted on express.raw() ahead of
 *    express.json() in app.ts.
 *
 * See services/jiraSync.ts for the sync semantics (conflict rule, echo
 * suppression, status mapping).
 */
import { Router } from "express";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import { requireWorkspaceAccess } from "../middleware/workspaceAccess";
import {
  PmxJiraLinkModel,
  PmxJiraProjectLinkModel,
  PmxExecutionTaskModel,
} from "../../../models/Pmx";
import {
  executeTool,
  resolveConnectedAccount,
  upsertTriggerInstance,
  deleteTriggerInstance,
  ComposioError,
} from "../../../lib/composio";
import { verifyComposioWebhook } from "../../../lib/composioWebhook";
import { applyInboundComment, applyInboundIssue, pullProject, pushTasks } from "../../../services/jiraSync";
import { applyInboundSlackMessage } from "../../../services/slackWireSync";

export const jiraRouter = Router();

// The two events that carry state worth mirroring. Issue creation is
// deliberately absent: an issue created in Jira has no task to map to, and
// silently inventing one would import a team's entire backlog on first link.
const JIRA_TRIGGERS = ["JIRA_ISSUE_UPDATED", "JIRA_COMMENT_CREATED"];

// ── GET /pmx/jira/status ────────────────────────────────────────────────────
jiraRouter.get("/pmx/jira/status", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.query.projectId as string;
    if (!projectId) return res.status(400).json({ success: false, error: "projectId is required" });

    const link = await PmxJiraProjectLinkModel.findOne({ projectId });
    if (!link) {
      const account = await resolveConnectedAccount(req.userId!, "jira");
      return res.json({ success: true, data: { linked: false, canLink: !!account } });
    }

    const [linkedCount, failing] = await Promise.all([
      PmxJiraLinkModel.countDocuments({ projectId }),
      PmxJiraLinkModel.countDocuments({ projectId, lastSyncError: { $nin: [null, ""] } }),
    ]);

    res.json({
      success: true,
      data: {
        linked: true,
        jiraProjectKey: link.jiraProjectKey,
        jiraProjectName: link.jiraProjectName,
        syncUserId: link.syncUserId,
        // Whether inbound is live: no trigger instances means pushes still
        // work but Jira-side changes will only arrive on a manual sync.
        inboundActive: (link.triggerInstanceIds || []).length > 0,
        linkedTasks: linkedCount,
        needsAttention: failing,
        lastSyncedAt: link.lastSyncedAt,
        lastSyncError: link.lastSyncError,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /pmx/jira/projects ──────────────────────────────────────────────────
// Jira projects the caller's connection can see, for the link picker.
jiraRouter.get("/pmx/jira/projects", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const account = await resolveConnectedAccount(req.userId!, "jira");
    if (!account) return res.status(400).json({ success: false, error: "Connect Jira first on the Connectors page." });

    const data = await executeTool<any>("JIRA_GET_ALL_PROJECTS", account.connectedAccountId, {});
    const raw = Array.isArray(data) ? data : data?.values || data?.projects || data?.data || [];
    res.json({
      success: true,
      data: raw.map((p: any) => ({ key: p?.key || p?.id, name: p?.name || p?.key })).filter((p: any) => p.key),
    });
  } catch (err) {
    if (err instanceof ComposioError) return res.status(400).json({ success: false, error: err.message });
    next(err);
  }
});

// ── POST /pmx/jira/link ─────────────────────────────────────────────────────
// Binds a workspace to one Jira project and subscribes to its events. The
// caller's Composio connection becomes the workspace's sync identity, which
// is recorded explicitly — a Jira project is shared, Composio connections
// are per-user, and the difference should be visible rather than implied.
jiraRouter.post("/pmx/jira/link", authMiddleware, requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, jiraProjectKey, jiraProjectName } = (req.body || {}) as Record<string, string>;
    if (!projectId || !jiraProjectKey) {
      return res.status(400).json({ success: false, error: "projectId and jiraProjectKey are required" });
    }
    const account = await resolveConnectedAccount(req.userId!, "jira");
    if (!account) return res.status(400).json({ success: false, error: "Connect Jira first on the Connectors page." });

    // Inbound is best-effort: a workspace whose trigger subscription fails
    // still gets outbound push and the manual pull, and /status reports
    // inboundActive:false rather than pretending it is live.
    const triggerInstanceIds: string[] = [];
    let triggerError: string | undefined;
    for (const slug of JIRA_TRIGGERS) {
      try {
        triggerInstanceIds.push(await upsertTriggerInstance(slug, account.connectedAccountId));
      } catch (err) {
        triggerError = err instanceof ComposioError ? err.message : (err as Error)?.message;
        console.error(`[Jira] trigger ${slug} subscription failed:`, triggerError);
      }
    }

    const link = await PmxJiraProjectLinkModel.findOneAndUpdate(
      { projectId },
      {
        projectId,
        jiraProjectKey,
        jiraProjectName,
        connectedAccountId: account.connectedAccountId,
        syncUserId: req.userId,
        triggerInstanceIds,
        lastSyncError: triggerError ? `Inbound events are not active: ${triggerError}` : undefined,
      },
      { upsert: true, new: true }
    );

    res.json({ success: true, data: { link, inboundActive: triggerInstanceIds.length > 0, triggerError } });
  } catch (err) {
    next(err);
  }
});

// ── DELETE /pmx/jira/link ───────────────────────────────────────────────────
// Unlinks the workspace and stops inbound delivery. Issues already created in
// Jira are left alone — deleting someone's tickets because they disconnected
// a tool would be indefensible.
jiraRouter.delete("/pmx/jira/link", authMiddleware, requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = (req.query.projectId as string) || (req.body || {}).projectId;
    if (!projectId) return res.status(400).json({ success: false, error: "projectId is required" });

    const link = await PmxJiraProjectLinkModel.findOne({ projectId });
    if (link) {
      for (const id of link.triggerInstanceIds || []) {
        await deleteTriggerInstance(id).catch((err) => console.error("[Jira] trigger cleanup failed:", err?.message));
      }
      await PmxJiraProjectLinkModel.deleteOne({ _id: link._id });
      await PmxJiraLinkModel.deleteMany({ projectId });
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ── POST /pmx/jira/push ─────────────────────────────────────────────────────
jiraRouter.post("/pmx/jira/push", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, taskIds } = (req.body || {}) as { projectId?: string; taskIds?: string[] };
    if (!projectId) return res.status(400).json({ success: false, error: "projectId is required" });
    // No taskIds = push everything not yet mirrored, which is the usual
    // intent right after linking.
    let ids = Array.isArray(taskIds) ? taskIds.filter(Boolean) : [];
    if (ids.length === 0) {
      const unlinked = await PmxExecutionTaskModel.find(
        { projectId, isDeleted: false, jiraIssueKey: { $in: [null, ""] } },
        { _id: 1 }
      ).limit(100);
      ids = unlinked.map((t) => (t._id as any).toString());
    }
    if (ids.length === 0) return res.json({ success: true, data: { pushed: 0, updated: 0, failed: [] } });

    const result = await pushTasks(projectId, ids);
    res.json({ success: true, data: result });
  } catch (err: any) {
    if (err?.code === "WRITEBACK_NOT_IN_PLAN") {
      return res.status(402).json({ success: false, error: err.message, code: err.code });
    }
    if (err?.message?.includes("no Jira project linked")) {
      return res.status(400).json({ success: false, error: err.message });
    }
    next(err);
  }
});

// ── POST /pmx/jira/sync ─────────────────────────────────────────────────────
// Manual pull — the repair path when a webhook delivery was missed.
jiraRouter.post("/pmx/jira/sync", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = (req.body || {}).projectId as string;
    if (!projectId) return res.status(400).json({ success: false, error: "projectId is required" });
    const result = await pullProject(projectId);
    res.json({ success: true, data: result });
  } catch (err: any) {
    if (err?.message?.includes("no Jira project linked")) {
      return res.status(400).json({ success: false, error: err.message });
    }
    if (err instanceof ComposioError) return res.status(400).json({ success: false, error: err.message });
    next(err);
  }
});

// ── POST /pmx/composio/webhook ──────────────────────────────────────────────
// Composio's trigger deliveries. Unauthenticated by necessity, verified by
// HMAC over the raw body. Always answers 200 once the signature checks out:
// an event we cannot map (an issue nobody linked, a workspace since
// unlinked) is not a delivery failure, and 4xx-ing it would make Composio
// retry something that will never succeed.
jiraRouter.post("/pmx/composio/webhook", async (req, res) => {
  const verification = verifyComposioWebhook(req.headers as any, req.body as Buffer);
  if (!verification.ok) {
    console.warn("[Composio webhook] rejected:", verification.reason);
    return res.status(401).json({ success: false, error: "Invalid signature" });
  }

  let payload: any;
  try {
    payload = JSON.parse((req.body as Buffer).toString("utf8"));
  } catch {
    return res.status(400).json({ success: false, error: "Malformed payload" });
  }

  res.json({ success: true });

  // Everything below is best-effort and must never turn into a non-200: the
  // delivery was genuine, so Composio has done its job.
  //
  // One receiver, two integrations: the trigger slug says which. Routing
  // by prefix rather than registering two endpoints keeps a single
  // webhook subscription (and a single signing secret) in Composio.
  (async () => {
    try {
      const type: string = payload?.type || payload?.trigger_slug || payload?.data?.trigger_slug || "";
      const data = payload?.data?.payload || payload?.data || payload;

      if (type.startsWith("SLACK_")) {
        const event = data?.event || data;
        const outcome = await applyInboundSlackMessage({
          channel: event?.channel || event?.channel_id,
          ts: event?.ts || event?.event_ts,
          text: event?.text,
          user: event?.user,
          bot_id: event?.bot_id,
          subtype: event?.subtype,
          thread_ts: event?.thread_ts,
        });
        console.log(`[Composio webhook] ${type} -> ${outcome}`);
        return;
      }

      // Jira (the original path)
      const issueKey: string | undefined = data?.issue?.key || data?.issue_key || data?.key;
      if (!issueKey) return;

      // The payload does not say which workspace it belongs to — the issue
      // key does, via the link table. An unlinked issue is ignored.
      const jiraLink = await PmxJiraLinkModel.findOne({ jiraIssueKey: issueKey });
      if (!jiraLink) return;

      if (type.includes("COMMENT")) {
        await applyInboundComment(jiraLink.projectId, issueKey, data?.comment || data);
        return;
      }

      const issue = data?.issue || { key: issueKey, fields: data?.fields };
      const outcome = await applyInboundIssue(jiraLink.projectId, issue);
      console.log(`[Composio webhook] ${type || "event"} ${issueKey} -> ${outcome}`);
    } catch (err: any) {
      console.error("[Composio webhook] processing failed:", err?.message);
    }
  })();
});
