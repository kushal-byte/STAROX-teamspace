/**
 * Wire ↔ Slack two-way message mirroring.
 *
 * Same shape as jiraSync.ts, because the hard parts are identical: a link
 * table with a unique dedupe key, echo suppression, failures recorded rather
 * than dropped, and no scheduler anywhere in this backend (so inbound is
 * webhook-driven, never polled).
 *
 * Echo suppression works on identity rather than timestamps here. Every
 * mirrored message — in either direction — gets a WireSlackMessageLink row
 * keyed by both its Slack `ts` and our `_id`. An inbound event whose `ts` is
 * already linked is our own outbound post coming back, and is dropped. That
 * is stricter than Jira's timestamp comparison and it has to be: chat has no
 * "updated" field to compare against, and a bounce would be an infinite loop
 * of two systems re-posting each other.
 *
 * Identity: a Slack author has no Clerk id, so an inbound message is written
 * with `origin: "slack"` and an `externalAuthor` display name rather than a
 * fake `senderId`. Everything in wire.ts that assumes `senderId` is a Clerk
 * id (unread counts, `from:` search, presence) therefore keeps working — it
 * simply never matches a mirrored message.
 */
import {
  WireConversationModel,
  WireMessageModel,
  WireSlackChannelLinkModel,
  WireSlackMessageLinkModel,
  type IWireConversation,
} from "../models/WireModel";
import { executeTool, ComposioError } from "../lib/composio";

/** Slack user id → display name, cached per process. A channel's messages
 *  come from a small set of people, so this turns N lookups into a handful. */
const userNameCache = new Map<string, { name: string; avatar?: string; expires: number }>();
const USER_TTL_MS = 30 * 60_000;

async function resolveSlackUser(
  connectedAccountId: string,
  slackUserId: string
): Promise<{ name: string; avatar?: string }> {
  const hit = userNameCache.get(slackUserId);
  if (hit && hit.expires > Date.now()) return { name: hit.name, avatar: hit.avatar };

  let name = slackUserId;
  let avatar: string | undefined;
  try {
    const data = await executeTool<any>("SLACK_RETRIEVE_DETAILED_USER_INFORMATION", connectedAccountId, { user: slackUserId });
    const profile = data?.user?.profile || data?.profile || {};
    name = data?.user?.real_name || profile.real_name || profile.display_name || slackUserId;
    avatar = profile.image_72 || profile.image_48;
  } catch {
    // An unresolvable author is shown by id rather than dropping the message.
  }
  userNameCache.set(slackUserId, { name, avatar, expires: Date.now() + USER_TTL_MS });
  return { name, avatar };
}

// ── Outbound: Wire → Slack ──────────────────────────────────────────────────

/**
 * Mirror a locally-authored message into the linked Slack channel.
 *
 * Called fire-and-forget from the send route. Returns silently when the
 * conversation isn't linked, when push is off, or when the message came
 * from Slack in the first place.
 */
export async function mirrorWireMessageToSlack(conv: IWireConversation, message: any): Promise<void> {
  if (message?.origin === "slack") return; // never bounce an inbound message back

  const link = await WireSlackChannelLinkModel.findOne({ conversationId: conv._id.toString() });
  if (!link || !link.pushEnabled) return;

  try {
    const data = await executeTool<any>("SLACK_CHAT_POST_MESSAGE", link.connectedAccountId, {
      channel: link.slackChannelId,
      text: message.body || "",
    });
    const ts = data?.ts || data?.message?.ts;
    if (ts) {
      // Recording the ts is what stops Slack's echo of this very post from
      // being written back in as a new Wire message.
      await WireSlackMessageLinkModel.create({
        conversationId: conv._id.toString(),
        messageId: message._id.toString(),
        slackTs: ts,
        slackChannelId: link.slackChannelId,
      });
    }
    link.lastSyncedAt = new Date();
    link.lastSyncError = undefined;
    await link.save();
  } catch (err: any) {
    const reason = err instanceof ComposioError ? err.message : err?.message || "Slack mirror failed";
    link.lastSyncError = reason;
    await link.save().catch(() => {});
    console.error(`[Wire→Slack] ${conv._id}: ${reason}`);
  }
}

// ── Inbound: Slack → Wire ───────────────────────────────────────────────────

export type InboundOutcome = "applied" | "ignored" | "unlinked";

/**
 * Apply one Slack message event to the linked Wire conversation.
 *
 * Shared by the webhook and any future backfill so both dedupe identically.
 */
export async function applyInboundSlackMessage(event: {
  channel?: string;
  ts?: string;
  text?: string;
  user?: string;
  bot_id?: string;
  subtype?: string;
  thread_ts?: string;
}): Promise<InboundOutcome> {
  const channelId = event?.channel;
  const ts = event?.ts;
  if (!channelId || !ts) return "unlinked";

  // Edits/joins/leaves and other subtypes carry no new user content worth
  // mirroring; only plain messages and file shares do.
  if (event.subtype && event.subtype !== "file_share") return "ignored";

  const link = await WireSlackChannelLinkModel.findOne({ slackChannelId: channelId });
  if (!link) return "unlinked";

  // Our own outbound post, echoed back by Slack.
  const existing = await WireSlackMessageLinkModel.findOne({ slackChannelId: channelId, slackTs: ts });
  if (existing) return "ignored";

  const conv = await WireConversationModel.findById(link.conversationId);
  if (!conv || conv.isDeleted) return "unlinked";

  const text = (event.text || "").trim();
  if (!text) return "ignored";

  const author = event.user
    ? await resolveSlackUser(link.connectedAccountId, event.user)
    : { name: event.bot_id ? "Slack app" : "Slack" };

  // Imported lazily: wire.ts imports this module for the outbound path, so a
  // static import here would be a cycle.
  const { createWireMessage, fanOutNewMessage } = await import("../workspaces/pmx/routes/wire");

  const message = await createWireMessage(conv, {
    // No Clerk identity exists for a Slack author. `senderId` is kept as the
    // Slack id purely so the field stays populated; `origin` is what every
    // reader should branch on.
    senderId: event.user || event.bot_id || "slack",
    body: text,
    origin: "slack",
    externalAuthor: { name: author.name, avatar: author.avatar, externalId: event.user },
  });

  await WireSlackMessageLinkModel.create({
    conversationId: conv._id.toString(),
    messageId: message._id.toString(),
    slackTs: ts,
    slackChannelId: channelId,
  });

  // Delivered exactly like a locally-typed message — without this, connected
  // clients would not see it until they refetched.
  fanOutNewMessage(conv, message);

  link.lastSyncedAt = new Date();
  link.lastSyncError = undefined;
  await link.save();

  return "applied";
}

/**
 * Manual backfill — the repair path for missed deliveries, since nothing
 * polls. Reads recent channel history and applies anything not yet linked.
 */
export async function pullSlackChannel(conversationId: string, limit = 30): Promise<{ checked: number; applied: number }> {
  const link = await WireSlackChannelLinkModel.findOne({ conversationId });
  if (!link) throw new Error("This conversation is not linked to a Slack channel.");

  const data = await executeTool<any>("SLACK_FETCH_CONVERSATION_HISTORY", link.connectedAccountId, {
    channel: link.slackChannelId,
    limit,
  });
  const messages: any[] = Array.isArray(data?.messages) ? data.messages : Array.isArray(data) ? data : [];

  let applied = 0;
  // Oldest first, so a backfilled conversation reads in the right order.
  for (const m of [...messages].reverse()) {
    const outcome = await applyInboundSlackMessage({ ...m, channel: link.slackChannelId });
    if (outcome === "applied") applied += 1;
  }

  link.lastSyncedAt = new Date();
  await link.save();
  return { checked: messages.length, applied };
}

/** Drops the local mirror state for a conversation. Slack keeps its messages
 *  — unlinking is not a delete. */
export async function clearSlackLink(conversationId: string): Promise<void> {
  await WireSlackMessageLinkModel.deleteMany({ conversationId });
  await WireSlackChannelLinkModel.deleteOne({ conversationId });
}

/** Wire messages already mirrored, for a status panel. */
export async function slackLinkStats(conversationId: string): Promise<{ mirrored: number; inbound: number }> {
  const [mirrored, inbound] = await Promise.all([
    WireSlackMessageLinkModel.countDocuments({ conversationId }),
    WireMessageModel.countDocuments({ conversationId, origin: "slack", isDeleted: false }),
  ]);
  return { mirrored, inbound };
}
