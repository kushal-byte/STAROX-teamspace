/**
 * Link/unlink and manual-sync routes for the Wire ↔ Slack mirror.
 *
 * The inbound half lives on the shared Composio webhook receiver in jira.ts;
 * the sync semantics live in services/slackWireSync.ts. This file is only the
 * user-facing control surface — pick a channel, turn push on or off, repair a
 * missed delivery, unlink.
 */
import { Router } from "express";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import { getMemberRole, canWrite } from "../middleware/workspaceAccess";
import { loadVisibleConversation } from "./wire";
import { WireConversationModel, WireSlackChannelLinkModel } from "../../../models/WireModel";
import {
  executeTool,
  resolveConnectedAccount,
  upsertTriggerInstance,
  deleteTriggerInstance,
  ComposioError,
} from "../../../lib/composio";
import { clearSlackLink, pullSlackChannel, slackLinkStats } from "../../../services/slackWireSync";
import { assertCanCreateWireChannel } from "../../../stubs/limits";

export const mirrorsRouter = Router();

// Message events only. SLACK_RECEIVE_MESSAGE covers channels the app is in;
// reactions and channel lifecycle events carry nothing Wire mirrors today.
const SLACK_TRIGGERS = ["SLACK_RECEIVE_MESSAGE", "SLACK_CHANNEL_MESSAGE_RECEIVED"];

function composioError(err: unknown): string {
  return err instanceof ComposioError ? err.message : (err as Error)?.message || "Request failed";
}

/** Subscribes a connection to its trigger set. Best-effort by design: a
 *  workspace whose subscription fails still gets outbound push and the
 *  manual pull, and status reports inbound as inactive rather than
 *  pretending it is live. */
async function subscribeTriggers(slugs: string[], connectedAccountId: string) {
  const ids: string[] = [];
  let error: string | undefined;
  for (const slug of slugs) {
    try {
      ids.push(await upsertTriggerInstance(slug, connectedAccountId));
    } catch (err) {
      error = composioError(err);
      console.error(`[Mirrors] trigger ${slug} failed:`, error);
    }
  }
  return { ids, error };
}

// ════════════════════════════════════════════════════════════════════════
// Wire ↔ Slack
// ════════════════════════════════════════════════════════════════════════

// ── GET /pmx/wire/conversations/:id/slack ───────────────────────────────────
mirrorsRouter.get("/pmx/wire/conversations/:id/slack", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    // Seeing the chat is required: a link copies its messages to Slack.
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });

    const link = await WireSlackChannelLinkModel.findOne({ conversationId: conv._id.toString() });
    if (!link) {
      const account = await resolveConnectedAccount(req.userId!, "slack");
      return res.json({ success: true, data: { linked: false, canLink: !!account } });
    }

    const stats = await slackLinkStats(conv._id.toString());
    res.json({
      success: true,
      data: {
        linked: true,
        slackChannelId: link.slackChannelId,
        slackChannelName: link.slackChannelName,
        syncUserId: link.syncUserId,
        pushEnabled: link.pushEnabled,
        inboundActive: (link.triggerInstanceIds || []).length > 0,
        lastSyncedAt: link.lastSyncedAt,
        lastSyncError: link.lastSyncError,
        ...stats,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /pmx/wire/slack/channels ────────────────────────────────────────────
mirrorsRouter.get("/pmx/wire/slack/channels", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const account = await resolveConnectedAccount(req.userId!, "slack");
    if (!account) return res.status(400).json({ success: false, error: "Connect Slack first on the Connectors page." });

    const data = await executeTool<any>("SLACK_LIST_ALL_CHANNELS", account.connectedAccountId, {
      limit: 200,
      exclude_archived: true,
    });
    const channels: any[] = data?.channels || data?.data || [];
    res.json({
      success: true,
      data: channels.map((c) => ({ id: c?.id, name: c?.name, isPrivate: !!c?.is_private })).filter((c) => c.id),
    });
  } catch (err) {
    res.status(400).json({ success: false, error: composioError(err) });
  }
});

// ── POST /pmx/wire/conversations/:id/slack ──────────────────────────────────
mirrorsRouter.post("/pmx/wire/conversations/:id/slack", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    // Seeing the chat is required: a link copies its messages to Slack.
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    if (!canWrite(await getMemberRole(conv.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const { slackChannelId, slackChannelName, pushEnabled } = (req.body || {}) as Record<string, any>;
    if (!slackChannelId) return res.status(400).json({ success: false, error: "slackChannelId is required" });

    const account = await resolveConnectedAccount(req.userId!, "slack");
    if (!account) return res.status(400).json({ success: false, error: "Connect Slack first on the Connectors page." });

    const { ids, error } = await subscribeTriggers(SLACK_TRIGGERS, account.connectedAccountId);

    const link = await WireSlackChannelLinkModel.findOneAndUpdate(
      { conversationId: conv._id.toString() },
      {
        projectId: conv.projectId,
        conversationId: conv._id.toString(),
        slackChannelId,
        slackChannelName,
        connectedAccountId: account.connectedAccountId,
        syncUserId: req.userId,
        triggerInstanceIds: ids,
        pushEnabled: pushEnabled !== false,
        lastSyncError: error ? `Inbound events are not active: ${error}` : undefined,
      },
      { upsert: true, new: true }
    );

    res.json({ success: true, data: { link, inboundActive: ids.length > 0, triggerError: error } });
  } catch (err: any) {
    // A channel already mirrored elsewhere trips the unique index.
    if (err?.code === 11000) {
      return res.status(409).json({ success: false, error: "That Slack channel is already linked to another conversation." });
    }
    next(err);
  }
});

// ── PATCH /pmx/wire/conversations/:id/slack ─────────────────────────────────
mirrorsRouter.patch("/pmx/wire/conversations/:id/slack", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!(await loadVisibleConversation(req.params.id as string, req.userId!))) return res.status(404).json({ success: false, error: "Conversation not found." });
    const link = await WireSlackChannelLinkModel.findOne({ conversationId: req.params.id });
    if (!link) return res.status(404).json({ success: false, error: "This conversation is not linked." });
    if (!canWrite(await getMemberRole(link.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    if (typeof req.body?.pushEnabled === "boolean") link.pushEnabled = req.body.pushEnabled;
    await link.save();
    res.json({ success: true, data: { pushEnabled: link.pushEnabled } });
  } catch (err) {
    next(err);
  }
});

// ── POST /pmx/wire/conversations/:id/slack/sync ─────────────────────────────
mirrorsRouter.post("/pmx/wire/conversations/:id/slack/sync", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!(await loadVisibleConversation(req.params.id as string, req.userId!))) return res.status(404).json({ success: false, error: "Conversation not found." });
    const link = await WireSlackChannelLinkModel.findOne({ conversationId: req.params.id });
    if (!link) return res.status(400).json({ success: false, error: "This conversation is not linked to Slack." });
    if (!canWrite(await getMemberRole(link.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    const result = await pullSlackChannel(req.params.id as string);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, error: composioError(err) });
  }
});

// ── DELETE /pmx/wire/conversations/:id/slack ────────────────────────────────
// Unlinks. Slack keeps every message it already has — unlinking is not a
// delete, in either direction.
mirrorsRouter.delete("/pmx/wire/conversations/:id/slack", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!(await loadVisibleConversation(req.params.id as string, req.userId!))) return res.status(404).json({ success: false, error: "Conversation not found." });
    const link = await WireSlackChannelLinkModel.findOne({ conversationId: req.params.id });
    if (link) {
      if (!canWrite(await getMemberRole(link.projectId, req.userId!))) {
        return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
      }
      for (const id of link.triggerInstanceIds || []) {
        await deleteTriggerInstance(id).catch((err) => console.error("[Mirrors] Slack trigger cleanup:", err?.message));
      }
      await clearSlackLink(req.params.id as string);
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ── GET /pmx/wire/projects/:projectId/slack/links ───────────────────────────
// Every Slack link in the workspace, for the sidebar's badges/health dots
// and so the "Bring in" picker can mark channels that are already mirrored.
mirrorsRouter.get("/pmx/wire/projects/:projectId/slack/links", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    if (!(await getMemberRole(projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    // Links of private chats stay hidden from people who aren't in them.
    const visible = await WireConversationModel.find({
      projectId, isDeleted: false,
      $or: [{ "members.userId": req.userId }, { type: "channel", visibility: "public" }],
    }, { _id: 1 }).lean();
    const links = await WireSlackChannelLinkModel.find({ projectId, conversationId: { $in: visible.map((c) => c._id.toString()) } });
    res.json({
      success: true,
      data: links.map((l) => ({
        conversationId: l.conversationId,
        slackChannelId: l.slackChannelId,
        slackChannelName: l.slackChannelName,
        pushEnabled: l.pushEnabled,
        inboundActive: (l.triggerInstanceIds || []).length > 0,
        lastSyncedAt: l.lastSyncedAt,
        lastSyncError: l.lastSyncError,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ── POST /pmx/wire/projects/:projectId/slack/import ─────────────────────────
// The "Bring in" picker's one call: link several Slack channels at once,
// each either into a brand-new Wire channel or onto an existing one, then
// pull its recent history so the channel is not empty on arrival.
//
// Per-item, never all-or-nothing: a plan's channel cap or one channel that
// is already linked elsewhere must not throw away the rest of the batch, so
// each item reports its own outcome.
mirrorsRouter.post("/pmx/wire/projects/:projectId/slack/import", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    if (!canWrite(await getMemberRole(projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    const items: any[] = Array.isArray(req.body?.items) ? req.body.items.slice(0, 25) : [];
    if (!items.length) return res.status(400).json({ success: false, error: "Pick at least one Slack channel." });

    const account = await resolveConnectedAccount(req.userId!, "slack");
    if (!account) return res.status(400).json({ success: false, error: "Connect Slack first on the Connectors page." });

    // One subscription covers every channel on this connection.
    const { ids: triggerIds, error: triggerError } = await subscribeTriggers(SLACK_TRIGGERS, account.connectedAccountId);

    const results: any[] = [];
    for (const item of items) {
      const slackChannelId = String(item?.slackChannelId || "");
      const slackChannelName = String(item?.slackChannelName || "").replace(/^#/, "") || slackChannelId;
      if (!slackChannelId) continue;
      try {
        let conv;
        if (item.target && item.target !== "new") {
          conv = await loadVisibleConversation(String(item.target), req.userId!);
          if (!conv || conv.projectId !== projectId) throw new Error("That Wire conversation no longer exists.");
        } else {
          const channelCount = await WireConversationModel.countDocuments({
            projectId, type: "channel", isDeleted: false, isArchived: { $ne: true },
          });
          await assertCanCreateWireChannel(projectId, channelCount);
          conv = await WireConversationModel.create({
            projectId,
            type: "channel",
            name: slackChannelName,
            description: `Mirrored from Slack #${slackChannelName}`,
            visibility: item.isPrivate ? "private" : "public",
            members: [{ userId: req.userId, joinedAt: new Date(), lastReadAt: new Date() }],
            createdBy: req.userId,
          });
        }

        const conversationId = conv._id.toString();
        await WireSlackChannelLinkModel.findOneAndUpdate(
          { conversationId },
          {
            projectId,
            conversationId,
            slackChannelId,
            slackChannelName,
            connectedAccountId: account.connectedAccountId,
            syncUserId: req.userId,
            triggerInstanceIds: triggerIds,
            pushEnabled: item.pushEnabled !== false,
            lastSyncError: triggerError ? `Inbound events are not active: ${triggerError}` : undefined,
          },
          { upsert: true, new: true }
        );

        // Backfill is best-effort: the link stands even if Slack rate-limits
        // the first read, and the panel's "Sync now" repairs it later.
        const pulled = await pullSlackChannel(conversationId).catch((e: any) => ({ checked: 0, applied: 0, error: composioError(e) }));
        results.push({ slackChannelId, conversationId, ok: true, pulled });
      } catch (err: any) {
        const error =
          err?.code === 11000 ? "Already linked to another Wire conversation." : err?.message || "Could not bring this channel in.";
        results.push({ slackChannelId, ok: false, error });
      }
    }

    res.json({ success: true, data: { results, inboundActive: triggerIds.length > 0, triggerError } });
  } catch (err) {
    next(err);
  }
});
