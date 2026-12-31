/**
 * Wire Meetings — schedule, share and join calls from inside Wire.
 *
 * Link policy, stated once: STAROX only ever hands out a join link it can
 * stand behind.
 *  - `jitsi` links are generated here (meet.jit.si rooms need no account and
 *    exist the moment someone opens them), so "Instant meeting" always works.
 *  - Meet / Zoom / Teams links come from the user, created in their own
 *    provider (the UI opens each provider's "new meeting" page for them).
 *    The URL is validated against that provider's domain so a Zoom tile can't
 *    silently carry some other link. Auto-creating them through Composio is
 *    the next step; it is not faked here.
 *
 * Mounted at /api with its own auth, like the other Wire side routers.
 */
import { Router } from "express";
import { randomBytes } from "crypto";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import { getMemberRole, canWrite } from "../middleware/workspaceAccess";
import { WireMeetingModel, WireConversationModel, WIRE_MEETING_PROVIDERS, type WireMeetingProvider } from "../../../models/WireModel";
import { createWireMessage, fanOutNewMessage } from "./wire";
import { notifyUsers } from "../../../services/pmxNotifications";

export const meetingsRouter = Router();

const PROVIDER_LABEL: Record<WireMeetingProvider, string> = {
  jitsi: "Jitsi",
  google_meet: "Google Meet",
  zoom: "Zoom",
  teams: "Microsoft Teams",
  other: "Video call",
};

// Hosts a pasted link must belong to, per provider. `other` accepts any
// https URL on purpose — it is the escape hatch for Webex, Whereby, etc.
const PROVIDER_HOSTS: Partial<Record<WireMeetingProvider, RegExp>> = {
  google_meet: /(^|\.)meet\.google\.com$/i,
  zoom: /(^|\.)zoom\.(us|com)$/i,
  teams: /(^|\.)(teams\.microsoft\.com|teams\.live\.com)$/i,
  jitsi: /(^|\.)(meet\.jit\.si|8x8\.vc)$/i,
};

function validateJoinUrl(provider: WireMeetingProvider, raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:") return null;
    const rule = PROVIDER_HOSTS[provider];
    if (rule && !rule.test(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function jitsiRoom(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "meeting";
  // Unguessable suffix: a public Jitsi room is open to anyone with the name.
  return `https://meet.jit.si/starox-${slug}-${randomBytes(5).toString("hex")}`;
}

function subtitleFor(m: { startAt: Date; durationMin: number; provider: WireMeetingProvider }): string {
  const when = new Date(m.startAt).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${when} · ${m.durationMin} min · ${PROVIDER_LABEL[m.provider]}`;
}

async function shareToConversation(meeting: any, conversationId: string, userId: string) {
  const conv = await WireConversationModel.findOne({ _id: conversationId, projectId: meeting.projectId, isDeleted: false });
  if (!conv) throw Object.assign(new Error("Conversation not found."), { status: 404 });
  if (!conv.members.some((m: any) => m.userId === userId)) {
    throw Object.assign(new Error("You're not a member of that conversation."), { status: 403 });
  }
  const message = await createWireMessage(conv, {
    senderId: userId,
    body: "",
    sharedRef: {
      kind: "meeting",
      refId: meeting._id.toString(),
      title: meeting.title,
      subtitle: subtitleFor(meeting),
      url: `/pmx/wire/meetings?open=${meeting._id}`,
      externalUrl: meeting.joinUrl,
    },
  });
  fanOutNewMessage(conv, message, userId);
  if (!meeting.sharedToConversationIds.includes(conversationId)) {
    meeting.sharedToConversationIds.push(conversationId);
    await meeting.save();
  }
  return message;
}

// ── GET /pmx/wire/projects/:projectId/meetings ─────────────────────────────
// Window defaults to 7 days back .. 30 days ahead — enough for "earlier this
// week" and the upcoming list without paging.
meetingsRouter.get("/pmx/wire/projects/:projectId/meetings", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    if (!(await getMemberRole(projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 7 * 86400000);
    const to = req.query.to ? new Date(String(req.query.to)) : new Date(Date.now() + 30 * 86400000);
    const meetings = await WireMeetingModel.find({ projectId, isDeleted: false, startAt: { $gte: from, $lte: to } }).sort({ startAt: 1 }).limit(200);
    res.json({ success: true, data: meetings });
  } catch (err) {
    next(err);
  }
});

// ── POST /pmx/wire/projects/:projectId/meetings ────────────────────────────
meetingsRouter.post("/pmx/wire/projects/:projectId/meetings", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    if (!canWrite(await getMemberRole(projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    const body = req.body || {};
    const provider: WireMeetingProvider = (WIRE_MEETING_PROVIDERS as readonly string[]).includes(body.provider) ? body.provider : "jitsi";
    const title = String(body.title || "").trim().slice(0, 140) || "Quick sync";
    const startAt = body.startAt ? new Date(body.startAt) : new Date();
    if (Number.isNaN(startAt.getTime())) return res.status(400).json({ success: false, error: "Invalid start time." });
    const durationMin = Math.min(Math.max(Number(body.durationMin) || 30, 5), 480);

    let joinUrl: string | null;
    if (body.joinUrl) {
      joinUrl = validateJoinUrl(provider, String(body.joinUrl));
      if (!joinUrl) {
        return res.status(400).json({ success: false, error: `That doesn't look like a ${PROVIDER_LABEL[provider]} link (https, ${provider === "other" ? "any host" : "provider domain"}).` });
      }
    } else if (provider === "jitsi") {
      joinUrl = jitsiRoom(title);
    } else {
      return res.status(400).json({ success: false, error: `Paste the ${PROVIDER_LABEL[provider]} link — create it in ${PROVIDER_LABEL[provider]} first.` });
    }

    const attendeeIds: string[] = Array.isArray(body.attendeeIds) ? [...new Set<string>(body.attendeeIds.map(String))].slice(0, 100) : [];
    const meeting = await WireMeetingModel.create({
      projectId,
      title,
      description: String(body.description || "").slice(0, 4000),
      provider,
      joinUrl,
      startAt,
      durationMin,
      attendeeIds,
      linkedRef: body.linkedRef?.refId ? body.linkedRef : undefined,
      sharedToConversationIds: [],
      createdBy: req.userId!,
    });

    const others = attendeeIds.filter((id) => id !== req.userId);
    if (others.length) {
      await notifyUsers(others, {
        projectId,
        type: "meeting_invite",
        title: `Meeting: ${title}`,
        body: subtitleFor(meeting),
        link: `/pmx/wire/meetings?open=${meeting._id}`,
        entityType: "meeting",
        entityId: meeting._id.toString(),
      }).catch((e) => console.error("[Meetings] notify failed:", e?.message));
    }

    if (body.shareToConversationId) {
      await shareToConversation(meeting, String(body.shareToConversationId), req.userId!).catch((e) =>
        console.error("[Meetings] share on create failed:", e?.message)
      );
    }

    res.json({ success: true, data: meeting });
  } catch (err) {
    next(err);
  }
});

async function loadForWrite(req: AuthenticatedRequest, res: any) {
  const meeting = await WireMeetingModel.findOne({ _id: req.params.id, isDeleted: false });
  if (!meeting) {
    res.status(404).json({ success: false, error: "Meeting not found." });
    return null;
  }
  if (!canWrite(await getMemberRole(meeting.projectId, req.userId!))) {
    res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    return null;
  }
  return meeting;
}

// ── PATCH /pmx/wire/meetings/:id ────────────────────────────────────────────
meetingsRouter.patch("/pmx/wire/meetings/:id", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const meeting = await loadForWrite(req, res);
    if (!meeting) return;
    const b = req.body || {};
    if (typeof b.title === "string" && b.title.trim()) meeting.title = b.title.trim().slice(0, 140);
    if (typeof b.description === "string") meeting.description = b.description.slice(0, 4000);
    if (b.startAt) {
      const d = new Date(b.startAt);
      if (!Number.isNaN(d.getTime())) meeting.startAt = d;
    }
    if (b.durationMin) meeting.durationMin = Math.min(Math.max(Number(b.durationMin) || 30, 5), 480);
    if (Array.isArray(b.attendeeIds)) meeting.attendeeIds = [...new Set(b.attendeeIds.map(String))] as string[];
    if (b.joinUrl) {
      const url = validateJoinUrl(meeting.provider, String(b.joinUrl));
      if (!url) return res.status(400).json({ success: false, error: `That doesn't look like a ${PROVIDER_LABEL[meeting.provider]} link.` });
      meeting.joinUrl = url;
    }
    await meeting.save();
    res.json({ success: true, data: meeting });
  } catch (err) {
    next(err);
  }
});

// ── DELETE /pmx/wire/meetings/:id ───────────────────────────────────────────
// Soft delete. Cards already posted in Wire keep their text; opening one
// lands on the meetings page, which says the meeting was cancelled.
meetingsRouter.delete("/pmx/wire/meetings/:id", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const meeting = await loadForWrite(req, res);
    if (!meeting) return;
    meeting.isDeleted = true;
    await meeting.save();
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ── POST /pmx/wire/meetings/:id/share ───────────────────────────────────────
meetingsRouter.post("/pmx/wire/meetings/:id/share", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const meeting = await loadForWrite(req, res);
    if (!meeting) return;
    const conversationId = String(req.body?.conversationId || "");
    if (!conversationId) return res.status(400).json({ success: false, error: "conversationId is required." });
    const message = await shareToConversation(meeting, conversationId, req.userId!);
    res.json({ success: true, data: { messageId: message._id } });
  } catch (err: any) {
    if (err?.status) return res.status(err.status).json({ success: false, error: err.message });
    next(err);
  }
});
