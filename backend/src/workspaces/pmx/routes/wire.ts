/**
 * Wire — real-time team communication. Auth pattern matches base.ts exactly:
 * :projectId-in-path routes use requireWorkspaceAccess(); bare-:id routes
 * (conversation/message scoped) manually resolve projectId then check
 * membership/canWrite, since requireWorkspaceAccess can't see projectId in
 * those paths.
 */
import { Router } from "express";
import multer from "multer";
import { randomUUID } from "crypto";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import { requireWorkspaceAccess, getMemberRole, canWrite } from "../middleware/workspaceAccess";
import { assertCanCreateWireChannel } from "../../../stubs/limits";
import { WireConversationModel, WireMessageModel, IWireConversation, WireUserStatusModel, WireUserGroupModel, IWireUserGroup, WireNotificationPrefModel, WirePushSubscriptionModel, WireSavedItemModel, WireScheduledMessageModel } from "../../../models/WireModel";
import { PmxWorkspaceMemberModel, PmxTeamModel } from "../../../models/Pmx";
import { uploadFile, openFileDownloadStream, signFileId, verifyFileSignature, getFileInfo } from "../../../services/gridFileStorage";
import { setUploadHeaders } from "../../../lib/fileHeaders";

const WIRE_FILES_BUCKET = "wireFiles";
import { buildLinkPreview, extractUrls } from "../../../services/linkPreview";
import { mirrorWireMessageToSlack } from "../../../services/slackWireSync";
import { broadcastToConversation, broadcastToUser, getPresence, setCachedUserStatus, broadcastUserPresenceUpdate, isUserInDnd } from "../../../services/wireHub";
import { cleanSharedRef, listShareable } from "../../../services/wireShareable";
import { expandMentions } from "../../../services/wireMentions";
import { getVapidPublicKey, dispatchPushToUser } from "../../../services/wirePush";
import { evaluateNotification } from "../../../services/wireNotify";
import { queueEmailNotification, cancelPendingEmailsForConversation, verifyUnsubscribeToken } from "../../../services/wireEmailBatch";

// Rate limiter for "Notify anyway": max 5 per hour per user
const notifyAnywayTimestamps = new Map<string, number[]>();

function checkNotifyAnywayRateLimit(userId: string): boolean {
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const timestamps = (notifyAnywayTimestamps.get(userId) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= 5) {
    return false;
  }
  timestamps.push(now);
  notifyAnywayTimestamps.set(userId, timestamps);
  return true;
}

export const wireRouter = Router();

// Registered BEFORE the blanket authMiddleware below on purpose — a plain
// <img src>/<a href> from the browser can't carry the Authorization header
// every other Wire route requires, so this one instead trusts a signed
// fileId (see gridFileStorage.ts): the same "unguessable link" security
// as any public delivery URL.
wireRouter.get("/pmx/wire/files/:fileId", async (req, res, next) => {
  try {
    const { fileId } = req.params;
    if (!verifyFileSignature(WIRE_FILES_BUCKET, fileId, req.query.sig as string | undefined)) {
      return res.status(403).json({ success: false, error: "Invalid or missing file signature." });
    }
    const info = await getFileInfo(WIRE_FILES_BUCKET, fileId);
    if (!info) return res.status(404).json({ success: false, error: "File not found." });
    setUploadHeaders(res, info.filename, info.metadata?.contentType);
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    const stream = openFileDownloadStream(WIRE_FILES_BUCKET, fileId);
    stream.on("error", () => res.status(404).end());
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

// Scoped to /pmx/wire specifically — not a blanket wireRouter.use(authMiddleware)
// with no path, which (since Express tries mounted /api routers in order,
// and a path-less .use() matches every request reaching that router
// regardless of path) would otherwise silently 401 every OTHER router's
// routes too whenever wireRouter happens to be mounted before them. This
// exact bug was found live-affecting production: developmentRouter had the
// same blanket pattern and was intercepting blog's public GET /api/blogs.
wireRouter.use("/pmx/wire", authMiddleware);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

// ── Visibility / access helpers ─────────────────────────────────────────
function isMember(conv: IWireConversation, userId: string): boolean {
  return conv.members.some((m) => m.userId === userId);
}
function isVisible(conv: IWireConversation, userId: string): boolean {
  if (conv.type === "channel" && conv.visibility === "public") return true;
  return isMember(conv, userId);
}
export async function loadVisibleConversation(id: string, userId: string) {
  const conv = await WireConversationModel.findOne({ _id: id, isDeleted: false });
  if (!conv || !isVisible(conv, userId)) return null;
  // "Public" means open to the workspace, not to every STAROX user, and
  // someone removed from the workspace loses its chats too.
  if (!(await getMemberRole(conv.projectId, userId))) return null;
  return conv;
}
// Public channels are open to the whole workspace without an explicit
// invite — this lazily records membership (so lastReadAt/unread work) the
// first time a member actually opens one, backdated to "now" so no
// pre-existing history counts as unread.
async function ensureMembership(conv: IWireConversation, userId: string) {
  if (!isMember(conv, userId)) {
    conv.members.push({ userId, joinedAt: new Date(), lastReadAt: new Date() } as any);
    await conv.save();
  }
}

function conversationTitle(conv: IWireConversation): string {
  if (conv.type === "channel" || conv.type === "group") return conv.name || "Untitled";
  return "Direct message";
}

// ── Conversations ────────────────────────────────────────────────────────
wireRouter.get("/pmx/wire/projects/:projectId/conversations", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const userId = req.userId!;
    const all = await WireConversationModel.find({
      projectId,
      isDeleted: false,
      $or: [{ visibility: "public" }, { "members.userId": userId }],
    }).sort({ updatedAt: -1 }).lean();

    // Two grouped queries for the whole list instead of two per conversation.
    // The unread count is counted in the database rather than by pulling every
    // unread message (a mirrored Slack channel can hold thousands).
    const ids = all.map((conv) => conv._id.toString());
    const lastReadOf = (conv: (typeof all)[number]) =>
      conv.members.find((m) => m.userId === userId)?.lastReadAt || new Date(0);
    const [unreadRows, lastRows] = ids.length === 0 ? [[], []] : await Promise.all([
      WireMessageModel.aggregate<{ _id: string; count: number; mention: number }>([
        {
          $match: {
            isDeleted: false,
            senderId: { $ne: userId },
            $or: all.map((conv) => ({ conversationId: conv._id.toString(), createdAt: { $gt: lastReadOf(conv) } })),
          },
        },
        {
          $group: {
            _id: "$conversationId",
            count: { $sum: 1 },
            mention: { $max: { $cond: [{ $in: [userId, { $ifNull: ["$mentions", []] }] }, 1, 0] } },
          },
        },
      ]),
      WireMessageModel.aggregate<{ _id: string; body: string; senderId: string; createdAt: Date; attachmentCount: number }>([
        { $match: { conversationId: { $in: ids }, isDeleted: false } },
        { $sort: { conversationId: 1, createdAt: -1 } },
        {
          $group: {
            _id: "$conversationId",
            body: { $first: "$body" },
            senderId: { $first: "$senderId" },
            createdAt: { $first: "$createdAt" },
            attachmentCount: { $first: { $size: { $ifNull: ["$attachments", []] } } },
          },
        },
      ]),
    ]);
    const unreadById = new Map(unreadRows.map((r) => [r._id, r]));
    const lastById = new Map(lastRows.map((r) => [r._id, r]));

    const data = all.map((conv) => {
      const id = conv._id.toString();
      const unread = unreadById.get(id);
      const last = lastById.get(id);
      return {
        _id: conv._id,
        type: conv.type,
        name: conv.name,
        description: conv.description,
        visibility: conv.visibility,
        memberIds: conv.members.map((m) => m.userId),
        createdBy: conv.createdBy,
        unreadCount: unread?.count ?? 0,
        hasMention: !!unread?.mention,
        lastMessage: last ? { body: last.body, senderId: last.senderId, createdAt: last.createdAt, hasAttachment: last.attachmentCount > 0 } : null,
        updatedAt: conv.updatedAt,
        lastReadAt: lastReadOf(conv),
        isArchived: !!conv.isArchived,
        isStarred: (conv.starredBy || []).includes(userId),
        isMuted: (conv.mutedBy || []).includes(userId),
      };
    });
    // Archived channels stay out of the default list — same "still exists,
    // just not in your way" behavior as archiving anywhere else in STAROX.
    res.json({ success: true, data: data.filter((c) => !c.isArchived) });
  } catch (err) {
    next(err);
  }
});

wireRouter.post("/pmx/wire/projects/:projectId/channels", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, description, visibility } = req.body;
    if (!name || !String(name).trim()) return res.status(400).json({ success: false, error: "A channel name is required." });
    // Channels only — DMs are never capped, so a limit can't stop two
    // teammates talking to each other.
    const channelCount = await WireConversationModel.countDocuments({
      projectId, type: "channel", isDeleted: false, isArchived: { $ne: true },
    });
    await assertCanCreateWireChannel(projectId, channelCount);
    const conv = await WireConversationModel.create({
      projectId,
      type: "channel",
      name: String(name).trim().replace(/^#/, ""),
      description: description || "",
      visibility: visibility === "private" ? "private" : "public",
      members: [{ userId: req.userId, joinedAt: new Date(), lastReadAt: new Date() }],
      createdBy: req.userId,
    });
    res.json({ success: true, data: conv });
  } catch (err) {
    next(err);
  }
});

wireRouter.post("/pmx/wire/projects/:projectId/dm", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { targetUserId } = req.body;
    if (!targetUserId) return res.status(400).json({ success: false, error: "targetUserId is required." });
    const userId = req.userId!;
    let conv = await WireConversationModel.findOne({
      projectId, type: "dm", isDeleted: false,
      "members.userId": { $all: [userId, targetUserId] },
      members: { $size: 2 },
    });
    if (!conv) {
      conv = await WireConversationModel.create({
        projectId, type: "dm",
        members: [{ userId, joinedAt: new Date(), lastReadAt: new Date() }, { userId: targetUserId, joinedAt: new Date(), lastReadAt: new Date() }],
        createdBy: userId,
      });
      broadcastToUser(targetUserId, { type: "conversation:new", conversation: conv });
    }
    res.json({ success: true, data: conv });
  } catch (err) {
    next(err);
  }
});

wireRouter.post("/pmx/wire/projects/:projectId/group", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, memberIds } = req.body;
    const userId = req.userId!;
    const ids = Array.from(new Set([userId, ...(Array.isArray(memberIds) ? memberIds : [])]));
    if (ids.length < 3) return res.status(400).json({ success: false, error: "A group needs at least two other members." });
    const conv = await WireConversationModel.create({
      projectId, type: "group",
      name: name && String(name).trim() ? String(name).trim() : undefined,
      members: ids.map((id) => ({ userId: id, joinedAt: new Date(), lastReadAt: id === userId ? new Date() : new Date(0) })),
      createdBy: userId,
    });
    for (const id of ids) if (id !== userId) broadcastToUser(id, { type: "conversation:new", conversation: conv });
    res.json({ success: true, data: conv });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/conversations/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    await ensureMembership(conv, req.userId!);
    res.json({ success: true, data: conv });
  } catch (err) {
    next(err);
  }
});

wireRouter.put("/pmx/wire/conversations/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    if (conv.createdBy !== req.userId && !canWrite(await getMemberRole(conv.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    const { name, description, visibility } = req.body;
    if (name !== undefined) conv.name = String(name).trim().replace(/^#/, "");
    if (description !== undefined) conv.description = description;
    if (visibility !== undefined) conv.visibility = visibility;
    await conv.save();
    broadcastToConversation(conv._id.toString(), { type: "conversation:updated", conversation: conv });
    res.json({ success: true, data: conv });
  } catch (err) {
    next(err);
  }
});

wireRouter.post("/pmx/wire/conversations/:id/members", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    const { userId: newUserId } = req.body;
    if (!newUserId) return res.status(400).json({ success: false, error: "userId is required." });
    if (!(await getMemberRole(conv.projectId, newUserId))) return res.status(400).json({ success: false, error: "That person isn't a member of this workspace." });
    if (!isMember(conv, newUserId)) {
      conv.members.push({ userId: newUserId, joinedAt: new Date(), lastReadAt: new Date(0) } as any);
      await conv.save();
      broadcastToConversation(conv._id.toString(), { type: "conversation:updated", conversation: conv });
      broadcastToUser(newUserId, { type: "conversation:new", conversation: conv });
    }
    res.json({ success: true, data: conv });
  } catch (err) {
    next(err);
  }
});

wireRouter.delete("/pmx/wire/conversations/:id/members/:userId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    const targetId = req.params.userId as string;
    const isSelf = targetId === req.userId;
    if (!isSelf && !canWrite(await getMemberRole(conv.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    conv.members = conv.members.filter((m) => m.userId !== targetId) as any;
    await conv.save();
    broadcastToConversation(conv._id.toString(), { type: "conversation:updated", conversation: conv });
    res.json({ success: true, data: conv });
  } catch (err) {
    next(err);
  }
});

// Star/mute are each member's own preference, not shared workspace state —
// no broadcast needed, since no one but the actor should see their own
// star/mute list change.
wireRouter.post("/pmx/wire/conversations/:id/star", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    const userId = req.userId!;
    const starred = (conv.starredBy || []).includes(userId);
    conv.starredBy = starred ? (conv.starredBy || []).filter((id) => id !== userId) : [...(conv.starredBy || []), userId];
    await conv.save();
    res.json({ success: true, data: { isStarred: !starred } });
  } catch (err) {
    next(err);
  }
});

wireRouter.post("/pmx/wire/conversations/:id/mute", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    const userId = req.userId!;
    const muted = (conv.mutedBy || []).includes(userId);
    conv.mutedBy = muted ? (conv.mutedBy || []).filter((id) => id !== userId) : [...(conv.mutedBy || []), userId];
    await conv.save();
    res.json({ success: true, data: { isMuted: !muted } });
  } catch (err) {
    next(err);
  }
});

// Archiving is workspace-visible (everyone stops seeing the channel in
// their default list), so it's gated the same way renaming is.
wireRouter.post("/pmx/wire/conversations/:id/archive", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    if (conv.type !== "channel") return res.status(400).json({ success: false, error: "Only channels can be archived." });
    if (conv.createdBy !== req.userId && !canWrite(await getMemberRole(conv.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    conv.isArchived = !conv.isArchived;
    await conv.save();
    broadcastToConversation(conv._id.toString(), { type: "conversation:updated", conversation: conv });
    res.json({ success: true, data: { isArchived: conv.isArchived } });
  } catch (err) {
    next(err);
  }
});

// ── Messages ─────────────────────────────────────────────────────────────
wireRouter.get("/pmx/wire/conversations/:id/messages", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    const limit = Math.min(Number(req.query.limit) || 30, 100);
    const before = req.query.before as string | undefined;
    const query: any = { conversationId: conv._id.toString(), isDeleted: false, parentMessageId: { $in: [null, undefined] } };
    if (before) query.createdAt = { $lt: new Date(before) };
    const messages = await WireMessageModel.find(query).sort({ createdAt: -1 }).limit(limit).lean();
    res.json({ success: true, data: messages.reverse(), hasMore: messages.length === limit });
  } catch (err) {
    next(err);
  }
});

// File uploads are their own endpoint (below), decoupled from message
// creation entirely — the client uploads first, then sends a message that
// references the already-uploaded attachment. Never blocks message send on
// a storage round-trip.
wireRouter.post(
  "/pmx/wire/conversations/:id/attachments",
  upload.single("file"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
      if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
      if (!canWrite(await getMemberRole(conv.projectId, req.userId!))) return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
      const file = (req as any).file as Express.Multer.File | undefined;
      if (!file) return res.status(400).json({ success: false, error: "No file uploaded." });

      const stored = await uploadFile(WIRE_FILES_BUCKET, file.buffer, file.originalname, file.mimetype, {
        projectId: conv.projectId,
        conversationId: conv._id.toString(),
        uploadedBy: req.userId!,
      });
      const attachment = { id: randomUUID(), filename: file.originalname, url: wireFileUrl(req, stored.fileId), publicId: stored.fileId, fileType: file.mimetype, size: file.size };

      res.json({ success: true, data: attachment });
    } catch (err) {
      next(err);
    }
  }
);

function wireFileUrl(req: AuthenticatedRequest, fileId: string): string {
  const forwarded = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim();
  const scheme = forwarded === "https" || forwarded === "http" ? forwarded : req.protocol;
  return `${scheme}://${req.get("host")}/api/pmx/wire/files/${fileId}?sig=${signFileId(WIRE_FILES_BUCKET, fileId)}`;
}

// A message may only carry a file its sender uploaded to this conversation.
// Everything about it is read back from storage, never taken from the request.
async function ownUploadedAttachment(req: AuthenticatedRequest, conversationId: string) {
  const { id, publicId } = req.body.attachment || {};
  if (typeof publicId !== "string" || !/^[a-f\d]{24}$/i.test(publicId)) return null;
  const info = await getFileInfo(WIRE_FILES_BUCKET, publicId);
  if (!info || info.metadata?.conversationId !== conversationId || info.metadata?.uploadedBy !== req.userId) return null;
  return {
    id: typeof id === "string" ? id : randomUUID(),
    filename: info.filename,
    url: wireFileUrl(req, publicId),
    publicId,
    fileType: info.metadata?.contentType || "application/octet-stream",
    size: info.length,
  };
}

// Resolves real link previews after the message already exists — never
// part of the send critical path. Failures are swallowed per-URL (a link
// that can't be previewed just stays a bare link, same as buildLinkPreview
// already does internally).
async function resolveLinkPreviewsAsync(messageId: string, conversationId: string, urls: string[]) {
  for (const url of urls) {
    try {
      const preview = await buildLinkPreview(url);
      await WireMessageModel.updateOne({ _id: messageId, "links.url": url }, { $set: { "links.$.title": preview.title, "links.$.description": preview.description, "links.$.image": preview.image, "links.$.isInternal": preview.isInternal } });
    } catch (err) {
      console.error("[Wire] Link preview resolution failed for", url, err);
      continue;
    }
  }
  const updated = await WireMessageModel.findById(messageId).lean();
  if (updated) broadcastToConversation(conversationId, { type: "message:updated", conversationId, message: updated });
}

/**
 * Writes a message and does the bookkeeping that goes with it (conversation
 * bump, reply count, link previews). Request-free on purpose: the Slack
 * webhook has no `req` and no Clerk user, so the HTTP route below is a thin
 * wrapper over this rather than the other way round.
 */
export async function getResolvedUserGroups(projectId: string): Promise<Array<{ handle: string; name: string; description?: string; memberIds: string[]; isOpsTeam?: boolean; _id?: string }>> {
  const [customGroups, opsTeams] = await Promise.all([
    WireUserGroupModel.find({ projectId }).lean(),
    PmxTeamModel.find({ projectId }).lean(),
  ]);

  const groups: Array<{ handle: string; name: string; description?: string; memberIds: string[]; isOpsTeam?: boolean; _id?: string }> = customGroups.map((g) => ({
    handle: g.handle,
    name: g.name,
    description: g.description,
    memberIds: g.memberIds,
    isOpsTeam: false,
    _id: g._id.toString(),
  }));

  const usedHandles = new Set(groups.map((g) => g.handle));

  for (const team of opsTeams) {
    const slug = (team.name || "").toLowerCase().replace(/[^a-z0-9_-]/g, "-").replace(/^-+|-+$/g, "");
    if (slug && !usedHandles.has(slug)) {
      usedHandles.add(slug);
      groups.push({
        handle: slug,
        name: team.name,
        description: `Ops Team: ${team.name}`,
        memberIds: team.memberUserIds || [],
        isOpsTeam: true,
        _id: team._id.toString(),
      });
    }
  }

  return groups;
}

export async function createWireMessage(
  conv: IWireConversation,
  input: {
    senderId: string;
    body: string;
    mentions?: string[];
    sharedRef?: any;
    attachment?: any;
    parentMessageId?: string;
    origin?: "wire" | "slack";
    externalAuthor?: { name: string; avatar?: string; externalId?: string };
    senderRole?: string;
  }
) {
  const body = (input.body || "").toString();
  const sharedRef = input.sharedRef || undefined;
  const attachment = input.attachment || undefined;
  const parentMessageId = input.parentMessageId || undefined;

  // Resolve user groups and expand special mentions (@channel, @here, @group)
  const userGroups = await getResolvedUserGroups(conv.projectId).catch(() => []);
  const senderRole = input.senderRole || (await getMemberRole(conv.projectId, input.senderId).catch(() => "member"));

  const { finalMentions } = expandMentions({
    body,
    convMembers: conv.members || [],
    conv,
    senderId: input.senderId,
    senderRole,
    initialMentions: Array.isArray(input.mentions) ? input.mentions : [],
    userGroups,
    isOnline: (uid) => getPresence(uid).status === "online",
  });

  // Bare links, no network fetch — real metadata arrives via a
  // message:updated broadcast a moment later (resolveLinkPreviewsAsync).
  const urls = extractUrls(body);
  const links = urls.map((u) => {
    try {
      return { id: randomUUID(), url: u, domain: new URL(u).hostname, isInternal: new URL(u).pathname.startsWith("/pmx/") };
    } catch {
      return { id: randomUUID(), url: u };
    }
  });

  const message = await WireMessageModel.create({
    conversationId: conv._id.toString(),
    projectId: conv.projectId,
    senderId: input.senderId,
    body,
    mentions: finalMentions,
    attachments: attachment ? [{ ...attachment, id: attachment.id || randomUUID() }] : [],
    links,
    parentMessageId,
    sharedRef,
    origin: input.origin || "wire",
    externalAuthor: input.externalAuthor,
  });

  conv.updatedAt = new Date();
  conv.save().catch((err) => console.error("[Wire] conversation bump failed:", err));
  if (parentMessageId) {
    WireMessageModel.updateOne({ _id: parentMessageId }, { $inc: { replyCount: 1 } }).catch((err) => console.error("[Wire] reply count bump failed:", err));
  }
  if (urls.length) resolveLinkPreviewsAsync(message._id.toString(), conv._id.toString(), urls).catch((err) => console.error("[Wire] link preview batch failed:", err));
  return message;
}

async function dispatchPushAndEmailNotifications(conv: IWireConversation, message: any, authorUserId?: string) {
  try {
    const memberUserIds = (conv.members || []).map((m) => m.userId).filter((id) => id !== authorUserId);
    if (!memberUserIds.length) return;

    const prefs = await WireNotificationPrefModel.find({
      projectId: conv.projectId,
      userId: { $in: memberUserIds },
    });
    const prefMap = new Map(prefs.map((p) => [p.userId, p]));

    let authorName = message.externalAuthor?.name || "Someone";
    if (authorUserId && !message.externalAuthor?.name) {
      const status = await WireUserStatusModel.findOne({ userId: authorUserId });
      if (status?.statusText) authorName = status.statusText;
    }

    for (const userId of memberUserIds) {
      const p = getPresence(userId);
      const userPref = prefMap.get(userId);
      const evalResult = evaluateNotification({
        recipientId: userId,
        senderId: authorUserId || "",
        body: message.body || "",
        mentions: message.mentions || [],
        conversationId: conv._id.toString(),
        conversationType: conv.type,
        conversationMutedBy: conv.mutedBy || [],
        threadParentId: message.parentMessageId,
        isUrgentOverride: Boolean(message.isUrgentOverride),
        userPref: userPref
          ? {
              level: userPref.level,
              keywords: userPref.keywords,
              notifyThreadReplies: userPref.notifyThreadReplies,
              channelOverrides: userPref.channelOverrides,
              soundEnabled: userPref.soundEnabled,
            }
          : null,
        isDnd: Boolean(p.isDnd),
      });

      if (evalResult.reason === "keyword") {
        broadcastToUser(userId, {
          type: "keyword:alert",
          conversationId: conv._id.toString(),
          message,
          keywords: evalResult.matchedKeywords,
          silent: evalResult.isSilent,
        });
      }

      // Push & Email notification dispatch (R1.1, R1.2)
      if (evalResult.shouldNotify && !evalResult.isSilent) {
        const title = conv.type === "dm" ? authorName : `#${conv.name || "channel"}`;
        const previewText = message.body ? message.body.slice(0, 120) : "Sent an attachment";

        // Web Push dispatch (R1.1)
        dispatchPushToUser(userId, conv.projectId, {
          title,
          body: `${authorName}: ${previewText}`,
          data: {
            url: `/pmx/wire/${conv.type}/${conv._id}`,
            conversationId: conv._id.toString(),
            messageId: message._id.toString(),
            projectId: conv.projectId,
          },
        }).catch((err) => console.error("[WirePush] dispatch error:", err));

        // Email notification batch queue (R1.2)
        if (userPref?.emailDelay !== "off") {
          queueEmailNotification({
            userId,
            projectId: conv.projectId,
            conversationId: conv._id.toString(),
            messageId: message._id.toString(),
            senderId: authorUserId || "",
            senderName: authorName,
            conversationName: conv.name || (conv.type === "dm" ? authorName : "channel"),
            conversationType: conv.type === "dm" ? "dm" : "channel",
            snippet: previewText,
            delay: userPref?.emailDelay || "15m",
          }).catch((err) => console.error("[WireEmailBatch] queue error:", err));
        }
      }
    }
  } catch (err) {
    console.error("[WireNotify] dispatch notifications error:", err);
  }
}

/**
 * The socket fan-out every new message needs: the conversation's own room,
 * an activity ping for each other member, and a mention ping. Extracted so
 * an inbound Slack message reaches connected clients the same way a locally
 * typed one does — without it, mirrored messages only appear on refetch.
 */
export function fanOutNewMessage(conv: IWireConversation, message: any, authorUserId?: string) {
  const conversationId = conv._id.toString();
  broadcastToConversation(conversationId, { type: "message:new", conversationId, message });
  for (const m of conv.members) {
    if (m.userId !== authorUserId) {
      const p = getPresence(m.userId);
      const isSilent = p.isDnd && !message.isUrgentOverride;
      broadcastToUser(m.userId, { type: "conversation:activity", conversationId, silent: isSilent });
    }
  }
  for (const mentioned of message.mentions || []) {
    const p = getPresence(mentioned);
    const isSilent = p.isDnd && !message.isUrgentOverride;
    broadcastToUser(mentioned, { type: "mention:new", conversationId, message, silent: isSilent });
  }

  // Fire-and-forget push and email notification dispatch
  dispatchPushAndEmailNotifications(conv, message, authorUserId).catch((err) =>
    console.error("[Wire] notification dispatch failed:", err)
  );
}

wireRouter.post("/pmx/wire/conversations/:id/messages", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    if (!canWrite(await getMemberRole(conv.projectId, req.userId!))) return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    const sharedRef = req.body.sharedRef ? cleanSharedRef(req.body.sharedRef) : undefined;
    if (sharedRef === null) return res.status(400).json({ success: false, error: "That item can't be shared." });
    const attachment = req.body.attachment ? await ownUploadedAttachment(req, conv._id.toString()) : undefined;
    if (attachment === null) return res.status(400).json({ success: false, error: "That file can't be attached. Upload it to this conversation first." });
    await ensureMembership(conv, req.userId!);

    const message = await createWireMessage(conv, {
      senderId: req.userId!,
      body: (req.body.body || "").toString(),
      mentions: req.body.mentions,
      sharedRef,
      attachment,
      parentMessageId: req.body.parentMessageId,
    });

    fanOutNewMessage(conv, message, req.userId);

    // Mirror out to Slack when this conversation is linked. Fire-and-forget,
    // same as the conversation bump and link previews above — a Slack outage
    // must never fail a message the user already sees as sent.
    mirrorWireMessageToSlack(conv, message).catch((err: any) =>
      console.error("[Wire] Slack mirror failed:", err?.message)
    );

    res.json({ success: true, data: message });
  } catch (err) {
    next(err);
  }
});

wireRouter.put("/pmx/wire/messages/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const message = await WireMessageModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!message) return res.status(404).json({ success: false, error: "Message not found." });
    if (message.senderId !== req.userId) return res.status(403).json({ success: false, error: "You can only edit your own messages." });
    const { body } = req.body;
    let urls: string[] = [];
    if (body !== undefined) {
      message.body = body;
      message.isEdited = true;
      urls = extractUrls(body);
      message.links = urls.map((u) => {
        try {
          return { id: randomUUID(), url: u, domain: new URL(u).hostname, isInternal: new URL(u).pathname.startsWith("/pmx/") };
        } catch {
          return { id: randomUUID(), url: u };
        }
      }) as any;
    }
    await message.save();
    broadcastToConversation(message.conversationId, { type: "message:updated", conversationId: message.conversationId, message });
    if (urls.length) resolveLinkPreviewsAsync(message._id.toString(), message.conversationId, urls).catch((err) => console.error("[Wire] link preview batch failed:", err));
    res.json({ success: true, data: message });
  } catch (err) {
    next(err);
  }
});

wireRouter.delete("/pmx/wire/messages/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const message = await WireMessageModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!message) return res.status(404).json({ success: false, error: "Message not found." });
    if (!(await loadVisibleConversation(message.conversationId, req.userId!))) return res.status(404).json({ success: false, error: "Message not found." });
    const isAuthor = message.senderId === req.userId;
    if (!isAuthor && !canWrite(await getMemberRole(message.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You can only delete your own messages." });
    }
    message.isDeleted = true;
    await message.save();
    if (message.parentMessageId) {
      await WireMessageModel.updateOne({ _id: message.parentMessageId, replyCount: { $gt: 0 } }, { $inc: { replyCount: -1 } });
    }
    broadcastToConversation(message.conversationId, { type: "message:deleted", conversationId: message.conversationId, messageId: message._id.toString() });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/messages/:id/thread", async (req: AuthenticatedRequest, res, next) => {
  try {
    const parent = await WireMessageModel.findOne({ _id: req.params.id, isDeleted: false }).lean();
    if (!parent) return res.status(404).json({ success: false, error: "Message not found." });
    const conv = await loadVisibleConversation(parent.conversationId, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    const replies = await WireMessageModel.find({ parentMessageId: parent._id.toString(), isDeleted: false }).sort({ createdAt: 1 }).lean();
    res.json({ success: true, data: { parent, replies } });
  } catch (err) {
    next(err);
  }
});

wireRouter.post("/pmx/wire/messages/:id/reactions", async (req: AuthenticatedRequest, res, next) => {
  try {
    const message = await WireMessageModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!message) return res.status(404).json({ success: false, error: "Message not found." });
    if (!(await loadVisibleConversation(message.conversationId, req.userId!))) return res.status(404).json({ success: false, error: "Message not found." });
    if (!canWrite(await getMemberRole(message.projectId, req.userId!))) return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    const { emoji } = req.body;
    if (!emoji) return res.status(400).json({ success: false, error: "emoji is required." });
    const userId = req.userId!;
    const existingIndex = message.reactions.findIndex((r) => r.emoji === emoji);
    const existingUserIds = existingIndex === -1 ? [] : message.reactions[existingIndex].userIds;
    const already = existingUserIds.includes(userId);
    const nextUserIds = already ? existingUserIds.filter((u) => u !== userId) : [...existingUserIds, userId];
    if (existingIndex === -1) {
      message.reactions.push({ emoji, userIds: nextUserIds } as any);
    } else {
      message.reactions[existingIndex].userIds = nextUserIds as any;
    }
    message.reactions = message.reactions.filter((r) => r.userIds.length > 0) as any;
    await message.save();
    broadcastToConversation(message.conversationId, { type: "reaction:updated", conversationId: message.conversationId, messageId: message._id.toString(), reactions: message.reactions });
    res.json({ success: true, data: message.reactions });
  } catch (err) {
    next(err);
  }
});

// ── Pins ─────────────────────────────────────────────────────────────
// Any member who can write can pin or unpin; the header lists a
// conversation's pins, newest first.
wireRouter.post("/pmx/wire/messages/:id/pin", async (req: AuthenticatedRequest, res, next) => {
  try {
    const message = await WireMessageModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!message) return res.status(404).json({ success: false, error: "Message not found." });
    const conv = await loadVisibleConversation(message.conversationId, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    if (!canWrite(await getMemberRole(message.projectId, req.userId!))) return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    const pinned = req.body?.pinned !== false;
    if (pinned) { message.pinnedAt = new Date(); message.pinnedBy = req.userId!; }
    else { message.pinnedAt = undefined; message.pinnedBy = undefined; }
    await message.save();
    broadcastToConversation(message.conversationId, { type: "message:updated", conversationId: message.conversationId, message });
    res.json({ success: true, data: message });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/conversations/:id/pins", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    const pins = await WireMessageModel.find({ conversationId: conv._id.toString(), isDeleted: false, pinnedAt: { $exists: true } })
      .sort({ pinnedAt: -1 }).limit(50).lean();
    res.json({ success: true, data: pins });
  } catch (err) {
    next(err);
  }
});

// ── Saved for later + reminders ──────────────────────────────────────
// Per person. An optional remindAt makes the worker send a notification
// at that time (services/wireScheduler.ts).
wireRouter.post("/pmx/wire/messages/:id/save", async (req: AuthenticatedRequest, res, next) => {
  try {
    const message = await WireMessageModel.findOne({ _id: req.params.id, isDeleted: false }).lean();
    if (!message) return res.status(404).json({ success: false, error: "Message not found." });
    const conv = await loadVisibleConversation(message.conversationId, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    let remindAt: Date | undefined;
    if (req.body?.remindAt) {
      remindAt = new Date(req.body.remindAt);
      if (Number.isNaN(remindAt.getTime())) return res.status(400).json({ success: false, error: "remindAt is not a valid date." });
      if (remindAt.getTime() < Date.now() - 60_000) return res.status(400).json({ success: false, error: "Pick a reminder time in the future." });
    }
    const update: Record<string, any> = {
      $set: { projectId: message.projectId, conversationId: message.conversationId, done: false, ...(remindAt ? { remindAt } : {}) },
    };
    if (remindAt) update.$unset = { remindedAt: 1 };
    const item = await WireSavedItemModel.findOneAndUpdate(
      { userId: req.userId!, messageId: message._id.toString() },
      update,
      { upsert: true, new: true }
    );
    res.json({ success: true, data: item });
  } catch (err) {
    next(err);
  }
});

wireRouter.delete("/pmx/wire/messages/:id/save", async (req: AuthenticatedRequest, res, next) => {
  try {
    await WireSavedItemModel.deleteOne({ userId: req.userId!, messageId: req.params.id as string });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

wireRouter.patch("/pmx/wire/saved/:itemId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const patch: Record<string, any> = {};
    if (typeof req.body?.done === "boolean") patch.done = req.body.done;
    if (req.body?.remindAt === null) patch.remindAt = null;
    const item = await WireSavedItemModel.findOneAndUpdate({ _id: req.params.itemId, userId: req.userId! }, { $set: patch }, { new: true });
    if (!item) return res.status(404).json({ success: false, error: "Saved item not found." });
    res.json({ success: true, data: item });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/projects/:projectId/saved", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const done = req.query.done === "1";
    const items = await WireSavedItemModel.find({ userId: req.userId!, projectId: req.params.projectId as string, done })
      .sort({ createdAt: -1 }).limit(200).lean();
    const messages = await WireMessageModel.find({ _id: { $in: items.map((i) => i.messageId) }, isDeleted: false }).lean();
    const byId = new Map(messages.map((m: any) => [m._id.toString(), m]));
    const convs = await WireConversationModel.find({ _id: { $in: [...new Set(items.map((i) => i.conversationId))] } }).lean();
    const convById = new Map(convs.map((c: any) => [c._id.toString(), c]));
    const data = items
      .filter((i) => byId.has(i.messageId))
      .map((i) => {
        const c: any = convById.get(i.conversationId);
        return { ...i, message: byId.get(i.messageId), conversation: c ? { _id: c._id, type: c.type, name: c.name } : null };
      });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/projects/:projectId/saved-ids", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const items = await WireSavedItemModel.find({ userId: req.userId!, projectId: req.params.projectId as string, done: false }).select("messageId remindAt").lean();
    res.json({ success: true, data: items.map((i) => ({ messageId: i.messageId, remindAt: i.remindAt || null })) });
  } catch (err) {
    next(err);
  }
});

// ── Scheduled send ───────────────────────────────────────────────────
wireRouter.post("/pmx/wire/conversations/:id/scheduled", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    if (!canWrite(await getMemberRole(conv.projectId, req.userId!))) return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    const body = String(req.body?.body || "").trim();
    if (!body) return res.status(400).json({ success: false, error: "Write a message to schedule." });
    const sendAt = new Date(req.body?.sendAt);
    if (Number.isNaN(sendAt.getTime()) || sendAt.getTime() < Date.now() + 30_000) {
      return res.status(400).json({ success: false, error: "Pick a time at least a minute from now." });
    }
    const pendingCount = await WireScheduledMessageModel.countDocuments({ senderId: req.userId!, status: "pending" });
    if (pendingCount >= 100) return res.status(400).json({ success: false, error: "You already have 100 scheduled messages." });
    const item = await WireScheduledMessageModel.create({
      projectId: conv.projectId,
      conversationId: conv._id.toString(),
      senderId: req.userId!,
      body: body.slice(0, 40_000),
      mentions: Array.isArray(req.body?.mentions) ? req.body.mentions.slice(0, 100) : [],
      parentMessageId: req.body?.parentMessageId || undefined,
      sendAt,
    });
    res.json({ success: true, data: item });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/conversations/:id/scheduled", async (req: AuthenticatedRequest, res, next) => {
  try {
    const items = await WireScheduledMessageModel.find({ senderId: req.userId!, conversationId: req.params.id as string, status: "pending" }).sort({ sendAt: 1 }).lean();
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

wireRouter.delete("/pmx/wire/scheduled/:itemId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const item = await WireScheduledMessageModel.findOneAndUpdate(
      { _id: req.params.itemId, senderId: req.userId!, status: "pending" },
      { $set: { status: "cancelled" } },
      { new: true }
    );
    if (!item) return res.status(404).json({ success: false, error: "That message was already sent or cancelled." });
    res.json({ success: true, data: item });
  } catch (err) {
    next(err);
  }
});

wireRouter.post("/pmx/wire/conversations/:id/read", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    await ensureMembership(conv, req.userId!);
    const member = conv.members.find((m) => m.userId === req.userId);
    if (member) member.lastReadAt = new Date();
    await conv.save();
    cancelPendingEmailsForConversation(req.userId!, conv._id.toString()).catch((err) =>
      console.error("[WireEmailBatch] cancel on read error:", err)
    );
    broadcastToConversation(conv._id.toString(), { type: "read:updated", conversationId: conv._id.toString(), userId: req.userId, lastReadAt: member?.lastReadAt });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// 1-Click unsubscribe from email digests (R1.2)
wireRouter.get("/pmx/wire/notifications/unsubscribe", async (req, res, next) => {
  try {
    const token = req.query.token as string;
    if (!token) {
      return res.status(400).send("<h3>Missing unsubscribe token.</h3>");
    }
    const verified = verifyUnsubscribeToken(token);
    if (!verified) {
      return res.status(400).send("<h3>Invalid or expired unsubscribe link.</h3>");
    }
    await WireNotificationPrefModel.findOneAndUpdate(
      { userId: verified.userId, projectId: verified.projectId },
      { $set: { emailDelay: "off" } },
      { upsert: true }
    );
    res.send(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Unsubscribed from STAROX Wire Digests</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { max-width: 440px; background: #1e293b; padding: 32px; border-radius: 12px; border: 1px solid #334155; text-align: center; }
            h1 { font-size: 20px; margin-bottom: 12px; color: #38bdf8; }
            p { font-size: 14px; color: #94a3b8; line-height: 1.6; margin-bottom: 24px; }
            a { display: inline-block; background: #0284c7; color: #fff; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-size: 13px; font-weight: 500; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>Unsubscribed from Email Digests</h1>
            <p>You will no longer receive batched email notifications for unread messages on STAROX Wire in this workspace.</p>
            <a href="/pmx/wire">Back to Wire</a>
          </div>
        </body>
      </html>
    `);
  } catch (err) {
    next(err);
  }
});

// Rewinds this conversation's lastReadAt to just before one specific
// message — real "mark unread from here", not a client-only cosmetic flag.
wireRouter.post("/pmx/wire/conversations/:id/unread", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    const { beforeMessageId } = req.body;
    const target = await WireMessageModel.findOne({ _id: beforeMessageId, conversationId: conv._id.toString() }).select("createdAt").lean();
    if (!target) return res.status(404).json({ success: false, error: "Message not found." });
    await ensureMembership(conv, req.userId!);
    const member = conv.members.find((m) => m.userId === req.userId);
    if (member) member.lastReadAt = new Date(target.createdAt.getTime() - 1);
    await conv.save();
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/conversations/:id/files", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    const messages = await WireMessageModel.find({ conversationId: conv._id.toString(), isDeleted: false, "attachments.0": { $exists: true } })
      .select("attachments senderId createdAt")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, data: messages });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/conversations/:id/links", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });
    const messages = await WireMessageModel.find({ conversationId: conv._id.toString(), isDeleted: false, "links.0": { $exists: true } })
      .select("links senderId createdAt")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, data: messages });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/projects/:projectId/recent-links", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const userId = req.userId!;
    const visibleConvs = await WireConversationModel.find({ projectId, isDeleted: false, $or: [{ visibility: "public" }, { "members.userId": userId }] }).select("_id name type").lean();
    const messages = await WireMessageModel.find({ conversationId: { $in: visibleConvs.map((c) => c._id.toString()) }, isDeleted: false, "links.0": { $exists: true } })
      .select("links senderId conversationId createdAt")
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();
    const convById = new Map(visibleConvs.map((c) => [c._id.toString(), c]));
    res.json({ success: true, data: messages.map((m) => ({ ...m, conversationName: convById.get(m.conversationId)?.name })) });
  } catch (err) {
    next(err);
  }
});

// Wire's own Files view — every file shared across communication, not the
// files attached to tasks. Same visible-conversations scoping as
// recent-links above.
wireRouter.get("/pmx/wire/projects/:projectId/files", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const userId = req.userId!;
    const visibleConvs = await WireConversationModel.find({ projectId, isDeleted: false, $or: [{ visibility: "public" }, { "members.userId": userId }] }).select("_id name type").lean();
    const messages = await WireMessageModel.find({ conversationId: { $in: visibleConvs.map((c) => c._id.toString()) }, isDeleted: false, "attachments.0": { $exists: true } })
      .select("attachments senderId conversationId createdAt")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    const convById = new Map(visibleConvs.map((c) => [c._id.toString(), c]));
    res.json({ success: true, data: messages.map((m) => ({ ...m, conversationName: convById.get(m.conversationId)?.name, conversationType: convById.get(m.conversationId)?.type })) });
  } catch (err) {
    next(err);
  }
});

// Threads I'm involved in (started, or replied to) across every visible
// conversation — derived entirely from replyCount/parentMessageId/senderId
// already on WireMessage, no separate thread-index collection needed.
wireRouter.get("/pmx/wire/projects/:projectId/threads", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const userId = req.userId!;
    const visibleConvs = await WireConversationModel.find({ projectId, isDeleted: false, $or: [{ visibility: "public" }, { "members.userId": userId }] }).select("_id name type").lean();
    const conversationIds = visibleConvs.map((c) => c._id.toString());

    const myReplies = await WireMessageModel.find({ conversationId: { $in: conversationIds }, isDeleted: false, senderId: userId, parentMessageId: { $ne: null } })
      .select("parentMessageId").lean();
    const rootIdsIReplyIn = new Set(myReplies.map((m) => m.parentMessageId).filter(Boolean) as string[]);

    const roots = await WireMessageModel.find({
      conversationId: { $in: conversationIds },
      isDeleted: false,
      replyCount: { $gt: 0 },
      $or: [{ senderId: userId }, { _id: { $in: Array.from(rootIdsIReplyIn) } }],
    }).sort({ updatedAt: -1 }).limit(40).lean();

    const convById = new Map(visibleConvs.map((c) => [c._id.toString(), c]));
    res.json({ success: true, data: roots.map((m) => ({ ...m, conversationName: convById.get(m.conversationId)?.name, conversationType: convById.get(m.conversationId)?.type })) });
  } catch (err) {
    next(err);
  }
});

// Activity — mentions, replies to my messages, and reactions on my
// messages, merged into one real (never fabricated) feed. Reactions have no
// per-event timestamp in this schema (just an aggregate userIds list), so
// "recently reacted to" uses the message's updatedAt as the best available
// real signal rather than inventing one.
wireRouter.get("/pmx/wire/projects/:projectId/activity", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const userId = req.userId!;
    const visibleConvs = await WireConversationModel.find({ projectId, isDeleted: false, $or: [{ visibility: "public" }, { "members.userId": userId }] }).select("_id name type").lean();
    const conversationIds = visibleConvs.map((c) => c._id.toString());
    const convById = new Map(visibleConvs.map((c) => [c._id.toString(), c]));

    const [mentions, myMessages] = await Promise.all([
      WireMessageModel.find({ conversationId: { $in: conversationIds }, isDeleted: false, senderId: { $ne: userId }, mentions: userId })
        .sort({ createdAt: -1 }).limit(30).lean(),
      WireMessageModel.find({ conversationId: { $in: conversationIds }, isDeleted: false, senderId: userId })
        .sort({ updatedAt: -1 }).limit(80).lean(),
    ]);

    const myMessageIds = myMessages.map((m) => m._id.toString());
    const replies = myMessageIds.length
      ? await WireMessageModel.find({ conversationId: { $in: conversationIds }, isDeleted: false, senderId: { $ne: userId }, parentMessageId: { $in: myMessageIds } })
          .sort({ createdAt: -1 }).limit(30).lean()
      : [];

    const reactedTo = myMessages.filter((m) => m.reactions.some((r) => r.userIds.some((id) => id !== userId))).slice(0, 30);

    const items = [
      ...mentions.map((m) => ({ type: "mention", message: m, conversation: convById.get(m.conversationId), at: m.createdAt })),
      ...replies.map((m) => ({ type: "reply", message: m, conversation: convById.get(m.conversationId), at: m.createdAt })),
      ...reactedTo.map((m) => ({ type: "reaction", message: m, conversation: convById.get(m.conversationId), at: m.updatedAt })),
    ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 40);

    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

// ── Search ───────────────────────────────────────────────────────────────
wireRouter.get("/pmx/wire/projects/:projectId/search", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const userId = req.userId!;
    let q = (req.query.q as string || "").trim();
    if (!q) return res.json({ success: true, data: [] });

    let channelFilter: string | undefined;
    let fromFilter: string | undefined;
    let hasFile = false;
    q = q.replace(/in:(\S+)/i, (_, v) => { channelFilter = v.replace(/^#/, ""); return ""; });
    q = q.replace(/from:(\S+)/i, (_, v) => { fromFilter = v; return ""; });
    q = q.replace(/has:file/i, () => { hasFile = true; return ""; });
    q = q.trim();

    const visibleConvs = await WireConversationModel.find({ projectId, isDeleted: false, $or: [{ visibility: "public" }, { "members.userId": userId }] }).lean();
    let conversationIds = visibleConvs.map((c) => c._id.toString());
    if (channelFilter) {
      conversationIds = visibleConvs.filter((c) => c.name?.toLowerCase() === channelFilter!.toLowerCase()).map((c) => c._id.toString());
    }
    if (conversationIds.length === 0) return res.json({ success: true, data: [] });

    const query: any = { conversationId: { $in: conversationIds }, isDeleted: false };
    if (q) query.body = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    if (fromFilter) query.senderId = fromFilter;
    if (hasFile) query["attachments.0"] = { $exists: true };

    const messages = await WireMessageModel.find(query).sort({ createdAt: -1 }).limit(30).lean();
    const convById = new Map(visibleConvs.map((c) => [c._id.toString(), c]));
    const data = messages.map((m) => ({ message: m, conversation: convById.get(m.conversationId) }));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/projects/:projectId/unread-summary", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const userId = req.userId!;
    const convs = await WireConversationModel.find({ projectId, isDeleted: false, "members.userId": userId }).select("members").lean();
    // Was a serial for-loop (N sequential round-trips) with two queries per
    // conversation — now one parallel batch, one query per conversation.
    const perConversation = await Promise.all(
      convs.map((conv) => {
        const member = conv.members.find((m) => m.userId === userId);
        const lastReadAt = member?.lastReadAt || new Date(0);
        return WireMessageModel.find({ conversationId: conv._id.toString(), isDeleted: false, senderId: { $ne: userId }, createdAt: { $gt: lastReadAt } }).select("mentions").lean();
      })
    );
    let unreadConversations = 0;
    let mentions = 0;
    for (const docs of perConversation) {
      if (docs.length > 0) unreadConversations += 1;
      mentions += docs.filter((d) => d.mentions?.includes(userId)).length;
    }
    res.json({ success: true, data: { unreadConversations, mentions } });
  } catch (err) {
    next(err);
  }
});

// ── Custom Status & Presence (R1.5) ───────────────────────────────────────
wireRouter.get("/pmx/wire/status", async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const doc = await WireUserStatusModel.findOne({ userId }).lean();
    const isExpired = Boolean(doc?.statusExpiresAt && new Date(doc.statusExpiresAt).getTime() <= Date.now());
    res.json({
      success: true,
      data: {
        userId,
        statusText: isExpired ? "" : doc?.statusText || "",
        statusEmoji: isExpired ? "" : doc?.statusEmoji || "",
        statusExpiresAt: isExpired ? null : doc?.statusExpiresAt || null,
        isManualAway: Boolean(doc?.isManualAway),
        dndUntil: doc?.dndUntil || null,
        dndSchedule: doc?.dndSchedule || { enabled: false },
      },
    });
  } catch (err) {
    next(err);
  }
});

wireRouter.put("/pmx/wire/status", async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const { statusText, statusEmoji, durationMinutes, expiresAt, isManualAway } = req.body || {};

    // Validate and sanitize statusText (max 100 characters)
    const sanitizedText = typeof statusText === "string" ? statusText.trim().slice(0, 100) : "";
    const sanitizedEmoji = typeof statusEmoji === "string" ? statusEmoji.trim().slice(0, 16) : "";

    let statusExpiresAt: Date | null = null;
    if (typeof durationMinutes === "number" && durationMinutes > 0) {
      statusExpiresAt = new Date(Date.now() + durationMinutes * 60 * 1000);
    } else if (expiresAt) {
      const parsed = new Date(expiresAt);
      if (!isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) {
        statusExpiresAt = parsed;
      }
    }

    const update: any = {
      statusText: sanitizedText,
      statusEmoji: sanitizedEmoji,
      statusExpiresAt,
    };
    if (typeof isManualAway === "boolean") {
      update.isManualAway = isManualAway;
    }

    const doc = await WireUserStatusModel.findOneAndUpdate(
      { userId },
      { $set: update },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();

    setCachedUserStatus(userId, {
      statusText: sanitizedText,
      statusEmoji: sanitizedEmoji,
      statusExpiresAt,
      isManualAway: doc.isManualAway,
    });

    // Broadcast updated presence to all workspaces the user belongs to
    const workspaces = await PmxWorkspaceMemberModel.find({ userId }).distinct("projectId");
    for (const projectId of workspaces) {
      broadcastUserPresenceUpdate(projectId, userId);
    }

    res.json({
      success: true,
      data: {
        userId,
        statusText: sanitizedText,
        statusEmoji: sanitizedEmoji,
        statusExpiresAt,
        isManualAway: Boolean(doc.isManualAway),
      },
    });
  } catch (err) {
    next(err);
  }
});

wireRouter.delete("/pmx/wire/status", async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    await WireUserStatusModel.findOneAndUpdate(
      { userId },
      { $set: { statusText: "", statusEmoji: "", statusExpiresAt: null } }
    );
    setCachedUserStatus(userId, {
      statusText: "",
      statusEmoji: "",
      statusExpiresAt: null,
    });
    const workspaces = await PmxWorkspaceMemberModel.find({ userId }).distinct("projectId");
    for (const projectId of workspaces) {
      broadcastUserPresenceUpdate(projectId, userId);
    }
    res.json({ success: true, data: { cleared: true } });
  } catch (err) {
    next(err);
  }
});

// ── Do Not Disturb (R1.4) ─────────────────────────────────────────────────
wireRouter.put("/pmx/wire/dnd", async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

    const { durationMinutes, dndUntil, clearDnd, dndSchedule } = req.body || {};

    let targetDndUntil: Date | null = null;
    if (clearDnd) {
      targetDndUntil = null;
    } else if (typeof durationMinutes === "number") {
      if (durationMinutes === -1) {
        // Until tomorrow 8:00 AM
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        tomorrow.setHours(8, 0, 0, 0);
        targetDndUntil = tomorrow;
      } else if (durationMinutes > 0) {
        targetDndUntil = new Date(Date.now() + durationMinutes * 60 * 1000);
      }
    } else if (dndUntil) {
      const parsed = new Date(dndUntil);
      if (!isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) {
        targetDndUntil = parsed;
      }
    }

    const update: any = {};
    if (clearDnd || targetDndUntil !== null) {
      update.dndUntil = targetDndUntil;
    }
    if (dndSchedule && typeof dndSchedule === "object") {
      update.dndSchedule = {
        enabled: Boolean(dndSchedule.enabled),
        start: typeof dndSchedule.start === "string" ? dndSchedule.start : "22:00",
        end: typeof dndSchedule.end === "string" ? dndSchedule.end : "08:00",
        tz: typeof dndSchedule.tz === "string" ? dndSchedule.tz : "UTC",
        weekendsOff: Boolean(dndSchedule.weekendsOff),
      };
    }

    const doc = await WireUserStatusModel.findOneAndUpdate(
      { userId },
      { $set: update },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();

    setCachedUserStatus(userId, {
      dndUntil: doc.dndUntil,
      dndSchedule: doc.dndSchedule,
    });

    const workspaces = await PmxWorkspaceMemberModel.find({ userId }).distinct("projectId");
    for (const projectId of workspaces) {
      broadcastUserPresenceUpdate(projectId, userId);
    }

    res.json({
      success: true,
      data: {
        userId,
        dndUntil: doc.dndUntil,
        dndSchedule: doc.dndSchedule,
        isDnd: isUserInDnd(doc),
      },
    });
  } catch (err) {
    next(err);
  }
});

wireRouter.post("/pmx/wire/conversations/:id/messages/:messageId/notify-anyway", async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });

    const conv = await loadVisibleConversation(req.params.id as string, userId);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });

    // Restriction: strictly 1-to-1 DMs only
    if (conv.type !== "dm") {
      return res.status(400).json({ success: false, error: "Notify anyway is only available in 1-to-1 direct messages." });
    }

    const msg = await WireMessageModel.findOne({
      _id: req.params.messageId,
      conversationId: conv._id.toString(),
      isDeleted: false,
    });
    if (!msg) return res.status(404).json({ success: false, error: "Message not found." });
    if (msg.senderId !== userId) {
      return res.status(403).json({ success: false, error: "You can only notify anyway on your own messages." });
    }
    if (msg.isUrgentOverride) {
      return res.status(400).json({ success: false, error: "This message has already been sent as an urgent notification." });
    }

    const otherMember = conv.members.find((m) => m.userId !== userId);
    if (!otherMember) {
      return res.status(400).json({ success: false, error: "Recipient not found." });
    }

    const recipientPresence = getPresence(otherMember.userId);
    if (!recipientPresence.isDnd) {
      return res.status(400).json({ success: false, error: "Recipient is not currently in Do Not Disturb." });
    }

    // Rate-limiting check: max 5 per hour per user
    if (!checkNotifyAnywayRateLimit(userId)) {
      return res.status(429).json({ success: false, error: "Rate limit exceeded. You can only use Notify anyway 5 times per hour." });
    }

    msg.isUrgentOverride = true;
    await msg.save();

    // Broadcast urgent notification to recipient
    broadcastToUser(otherMember.userId, {
      type: "message:urgent",
      conversationId: conv._id.toString(),
      message: msg,
      senderId: userId,
    });

    // Also broadcast message:updated to the conversation so both see the urgent badge
    broadcastToConversation(conv._id.toString(), {
      type: "message:updated",
      conversationId: conv._id.toString(),
      message: msg,
    });

    res.json({ success: true, data: { notified: true, messageId: msg._id } });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/projects/:projectId/presence", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const members = await PmxWorkspaceMemberModel.find({ projectId }).select("userId").lean();
    const userIds = members.map((m) => m.userId);

    // Warm cache from DB for these members
    const statuses = await WireUserStatusModel.find({ userId: { $in: userIds } }).lean();
    for (const s of statuses) {
      setCachedUserStatus(s.userId, {
        statusText: s.statusText,
        statusEmoji: s.statusEmoji,
        statusExpiresAt: s.statusExpiresAt,
        isManualAway: s.isManualAway,
        dndUntil: s.dndUntil,
        dndSchedule: s.dndSchedule,
      });
    }

    const presenceMap: Record<string, any> = {};
    for (const uid of userIds) {
      presenceMap[uid] = getPresence(uid);
    }

    res.json({ success: true, data: presenceMap });
  } catch (err) {
    next(err);
  }
});

wireRouter.get("/pmx/wire/presence/:userId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const callerId = req.userId;
    if (!callerId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const targetUserId = req.params.userId as string;
    if (targetUserId !== callerId) {
      const callerWorkspaces = await PmxWorkspaceMemberModel.find({ userId: callerId }).distinct("projectId");
      const sharesWorkspace = await PmxWorkspaceMemberModel.exists({
        projectId: { $in: callerWorkspaces },
        userId: targetUserId,
      });
      if (!sharesWorkspace) {
        return res.status(403).json({ success: false, error: "Cannot view presence of user outside your workspaces." });
      }
    }

    const s = await WireUserStatusModel.findOne({ userId: targetUserId }).lean();
    if (s) {
      setCachedUserStatus(targetUserId, {
        statusText: s.statusText,
        statusEmoji: s.statusEmoji,
        statusExpiresAt: s.statusExpiresAt,
        isManualAway: s.isManualAway,
        dndUntil: s.dndUntil,
        dndSchedule: s.dndSchedule,
      });
    }

    res.json({ success: true, data: getPresence(targetUserId) });
  } catch (err) {
    next(err);
  }
});

// ── Share picker: everything the person can bring into a chat ─────────────
wireRouter.get("/pmx/wire/projects/:projectId/shareable", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const role = await getMemberRole(projectId, req.userId!);
    const items = await listShareable(projectId, req.userId!, role, typeof req.query.q === "string" ? req.query.q : "");
    res.json({ success: true, data: { items } });
  } catch (err) {
    next(err);
  }
});

// ── User Groups & Mentions Settings (R1.7) ───────────────────────────────
wireRouter.get("/pmx/wire/projects/:projectId/user-groups", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const groups = await getResolvedUserGroups(req.params.projectId as string);
    res.json({ success: true, data: groups });
  } catch (err) {
    next(err);
  }
});

wireRouter.post("/pmx/wire/projects/:projectId/user-groups", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const role = await getMemberRole(req.params.projectId as string, req.userId!);
    if (!canWrite(role)) return res.status(403).json({ success: false, error: "Access denied." });

    const handle = (req.body.handle || "").toString().trim().toLowerCase().replace(/^@/, "");
    const name = (req.body.name || "").toString().trim();
    const description = (req.body.description || "").toString().trim();
    const memberIds = Array.isArray(req.body.memberIds) ? req.body.memberIds : [];

    if (!handle || !/^[a-z0-9_-]{2,30}$/.test(handle)) {
      return res.status(400).json({ success: false, error: "Handle must be 2-30 characters (letters, numbers, dashes, underscores)." });
    }
    if (handle === "channel" || handle === "here") {
      return res.status(400).json({ success: false, error: "Handle is reserved." });
    }
    if (!name) {
      return res.status(400).json({ success: false, error: "Group name is required." });
    }

    const existing = await WireUserGroupModel.findOne({ projectId: req.params.projectId as string, handle });
    if (existing) {
      return res.status(409).json({ success: false, error: `Group @${handle} already exists.` });
    }

    const group = await WireUserGroupModel.create({
      projectId: req.params.projectId as string,
      handle,
      name,
      description,
      memberIds,
      createdBy: req.userId!,
    });

    res.status(201).json({ success: true, data: group });
  } catch (err) {
    next(err);
  }
});

wireRouter.put("/pmx/wire/projects/:projectId/user-groups/:id", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const role = await getMemberRole(req.params.projectId as string, req.userId!);
    if (!canWrite(role)) return res.status(403).json({ success: false, error: "Access denied." });

    const group = await WireUserGroupModel.findOne({ _id: req.params.id as string, projectId: req.params.projectId as string });
    if (!group) return res.status(404).json({ success: false, error: "User group not found." });

    if (req.body.name !== undefined) group.name = req.body.name.toString().trim();
    if (req.body.description !== undefined) group.description = req.body.description.toString().trim();
    if (Array.isArray(req.body.memberIds)) group.memberIds = req.body.memberIds;

    await group.save();
    res.json({ success: true, data: group });
  } catch (err) {
    next(err);
  }
});

wireRouter.delete("/pmx/wire/projects/:projectId/user-groups/:id", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const role = await getMemberRole(req.params.projectId as string, req.userId!);
    if (!canWrite(role)) return res.status(403).json({ success: false, error: "Access denied." });

    const result = await WireUserGroupModel.deleteOne({ _id: req.params.id as string, projectId: req.params.projectId as string });
    if (result.deletedCount === 0) return res.status(404).json({ success: false, error: "User group not found." });

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

wireRouter.patch("/pmx/wire/conversations/:id/settings", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });

    const role = await getMemberRole(conv.projectId, req.userId!);
    if (conv.createdBy !== req.userId && role !== "owner" && role !== "admin") {
      return res.status(403).json({ success: false, error: "Only channel creators or workspace admins can change channel settings." });
    }

    if (req.body.restrictChannelMentionsToAdmins !== undefined) {
      conv.restrictChannelMentionsToAdmins = Boolean(req.body.restrictChannelMentionsToAdmins);
    }

    await conv.save();
    res.json({ success: true, data: conv });
  } catch (err) {
    next(err);
  }
});

// ── Notification Preferences Routes (R1.3) ────────────────────────────────
wireRouter.get("/pmx/wire/projects/:projectId/notifications/preferences", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    let pref = await WireNotificationPrefModel.findOne({ userId: req.userId!, projectId: req.params.projectId as string });
    if (!pref) {
      pref = await WireNotificationPrefModel.create({
        userId: req.userId!,
        projectId: req.params.projectId as string,
        level: "mentions",
        keywords: [],
        notifyThreadReplies: true,
        soundEnabled: true,
        emailDelay: "15m",
        channelOverrides: [],
      });
    }
    res.json({ success: true, data: pref });
  } catch (err) {
    next(err);
  }
});

wireRouter.patch("/pmx/wire/projects/:projectId/notifications/preferences", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const update: Record<string, any> = {};
    if (["all", "mentions", "nothing"].includes(req.body.level)) update.level = req.body.level;
    if (Array.isArray(req.body.keywords)) {
      update.keywords = req.body.keywords.map((k: any) => String(k).trim().toLowerCase()).filter(Boolean);
    }
    if (typeof req.body.notifyThreadReplies === "boolean") update.notifyThreadReplies = req.body.notifyThreadReplies;
    if (typeof req.body.soundEnabled === "boolean") update.soundEnabled = req.body.soundEnabled;
    if (["15m", "1h", "daily", "off"].includes(req.body.emailDelay)) update.emailDelay = req.body.emailDelay;
    if (Array.isArray(req.body.channelOverrides)) update.channelOverrides = req.body.channelOverrides;

    const pref = await WireNotificationPrefModel.findOneAndUpdate(
      { userId: req.userId!, projectId: req.params.projectId as string },
      { $set: update },
      { new: true, upsert: true }
    );
    res.json({ success: true, data: pref });
  } catch (err) {
    next(err);
  }
});

wireRouter.patch("/pmx/wire/conversations/:id/notification-level", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conv = await loadVisibleConversation(req.params.id as string, req.userId!);
    if (!conv) return res.status(404).json({ success: false, error: "Conversation not found." });

    const level = req.body.level;
    if (!["all", "mentions", "nothing"].includes(level)) {
      return res.status(400).json({ success: false, error: "Invalid notification level." });
    }

    let pref = await WireNotificationPrefModel.findOne({ userId: req.userId!, projectId: conv.projectId });
    if (!pref) {
      pref = new WireNotificationPrefModel({
        userId: req.userId!,
        projectId: conv.projectId,
        level: "mentions",
        channelOverrides: [],
      });
    }

    const existingIndex = pref.channelOverrides.findIndex((o) => o.conversationId === conv._id.toString());
    if (existingIndex >= 0) {
      pref.channelOverrides[existingIndex].level = level;
    } else {
      pref.channelOverrides.push({ conversationId: conv._id.toString(), level });
    }

    await pref.save();
    res.json({ success: true, data: { level } });
  } catch (err) {
    next(err);
  }
});

// ── Web Push Routes (R1.1) ────────────────────────────────────────────────
wireRouter.get("/pmx/wire/push/vapid-key", async (_req, res) => {
  res.json({ success: true, data: { publicKey: getVapidPublicKey() } });
});

wireRouter.post("/pmx/wire/projects/:projectId/push/subscribe", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { endpoint, keys } = req.body;
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return res.status(400).json({ success: false, error: "Invalid subscription payload." });
    }

    const sub = await WirePushSubscriptionModel.findOneAndUpdate(
      { userId: req.userId!, endpoint },
      {
        $set: {
          userId: req.userId!,
          projectId: req.params.projectId as string,
          endpoint,
          keys,
          userAgent: req.headers["user-agent"] || "",
        },
      },
      { upsert: true, new: true }
    );

    res.json({ success: true, data: sub });
  } catch (err) {
    next(err);
  }
});

wireRouter.post("/pmx/wire/projects/:projectId/push/unsubscribe", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { endpoint } = req.body;
    if (!endpoint) return res.status(400).json({ success: false, error: "Endpoint required." });

    await WirePushSubscriptionModel.deleteOne({ userId: req.userId!, endpoint });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});


