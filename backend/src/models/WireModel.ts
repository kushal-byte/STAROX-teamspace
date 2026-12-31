import mongoose, { Schema, Document } from "mongoose";

// ══════════════════════════════════════════════════════════════════════════
// Wire — real-time team communication. Two collections, not the seven a
// literal Channel/Conversation/ConversationMember/Message/Attachment/Link/
// Reaction split would imply: this codebase's dominant convention is
// embedded arrays on the owning document (see IPmxExecutionTask.comments,
// IPmxIdeaPrd.versions, PmxBaseForm.questions), so channels/DMs/groups are
// one `WireConversation` type, and attachments/links/reactions live embedded
// on `WireMessage`. Same capabilities, one fewer join on every read.
// ══════════════════════════════════════════════════════════════════════════

export type WireConversationType = "channel" | "dm" | "group";
export type WireChannelVisibility = "public" | "private";

export interface IWireConversationMember {
  userId: string;
  joinedAt: Date;
  lastReadAt: Date;
}

export interface IWireConversation extends Document {
  projectId: string;
  type: WireConversationType;
  name?: string; // channel/group only
  description?: string; // channel only
  visibility?: WireChannelVisibility; // channel only
  members: IWireConversationMember[];
  createdBy: string;
  isArchived: boolean;
  isDeleted: boolean;
  // Per-user, not per-workspace — starring/muting is each member's own
  // preference, so these are userId lists rather than a single flag.
  starredBy: string[];
  mutedBy: string[];
  restrictChannelMentionsToAdmins?: boolean;
  /** Set on channels created by a Slack export import (PmxConnectorImport
   *  id) — deleting the import deletes the channel and its messages. */
  importId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WireConversationMemberSchema = new Schema<IWireConversationMember>(
  {
    userId: { type: String, required: true },
    joinedAt: { type: Date, default: Date.now },
    lastReadAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const WireConversationSchema = new Schema<IWireConversation>(
  {
    projectId: { type: String, required: true, index: true },
    type: { type: String, enum: ["channel", "dm", "group"], required: true },
    name: { type: String },
    description: { type: String },
    visibility: { type: String, enum: ["public", "private"] },
    members: [WireConversationMemberSchema],
    createdBy: { type: String, required: true },
    isArchived: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false },
    starredBy: [{ type: String }],
    mutedBy: [{ type: String }],
    restrictChannelMentionsToAdmins: { type: Boolean, default: false },
    importId: { type: String, index: true, sparse: true },
  },
  { timestamps: true }
);
WireConversationSchema.index({ projectId: 1, isDeleted: 1, type: 1 });
WireConversationSchema.index({ projectId: 1, "members.userId": 1 });
export const WireConversationModel = mongoose.model<IWireConversation>("WireConversation", WireConversationSchema);

export interface IWireAttachment {
  id: string;
  filename: string;
  url: string;
  publicId: string;
  fileType: string;
  size: number;
}

export interface IWireLink {
  id: string;
  url: string;
  title?: string;
  description?: string;
  domain?: string;
  image?: string;
  isInternal?: boolean;
}

export interface IWireReaction {
  emoji: string;
  userIds: string[];
}

/** What a chat card can point at. */
export const WIRE_SHARED_KINDS = [
  "task", "sprint", "release", "milestone", "feature", "objective", "feedback", "form", "dashboard", "meeting",
] as const;
export type WireSharedKind = (typeof WIRE_SHARED_KINDS)[number];

export interface IWireSharedRef {
  kind: WireSharedKind;
  refId: string;
  title: string;
  subtitle?: string;
  url: string;
  /** Off-app destination (a meeting's join link). `url` stays the in-app route. */
  externalUrl?: string;
}

export interface IWireMessage extends Document {
  conversationId: string;
  projectId: string;
  senderId: string;
  body: string;
  mentions: string[];
  attachments: IWireAttachment[];
  links: IWireLink[];
  reactions: IWireReaction[];
  parentMessageId?: string;
  replyCount: number;
  sharedRef?: IWireSharedRef;
  /**
   * Where this message came from. Absent/"wire" means a real member typed it
   * and `senderId` is their Clerk id — which every unread count, search
   * filter and presence lookup in wire.ts assumes. A mirrored message has no
   * Clerk identity at all, so it carries `origin` plus the author's display
   * name from the other side instead (see services/slackWireSync.ts).
   */
  origin?: "wire" | "slack";
  externalAuthor?: { name: string; avatar?: string; externalId?: string };
  isUrgentOverride?: boolean;
  /** Pinned to the conversation (shown in the header's pinned list). */
  pinnedAt?: Date;
  pinnedBy?: string;
  isEdited: boolean;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const WireMessageSchema = new Schema<IWireMessage>(
  {
    conversationId: { type: String, required: true, index: true },
    projectId: { type: String, required: true, index: true },
    senderId: { type: String, required: true },
    body: { type: String, default: "" },
    mentions: [{ type: String }],
    attachments: [
      {
        id: { type: String, required: true },
        filename: { type: String, required: true },
        url: { type: String, required: true },
        publicId: { type: String, required: true },
        fileType: { type: String, required: true },
        size: { type: Number, required: true },
      },
    ],
    links: [
      {
        id: { type: String, required: true },
        url: { type: String, required: true },
        title: { type: String },
        description: { type: String },
        domain: { type: String },
        image: { type: String },
        isInternal: { type: Boolean, default: false },
      },
    ],
    reactions: [
      {
        emoji: { type: String, required: true },
        userIds: [{ type: String }],
      },
    ],
    parentMessageId: { type: String, index: true },
    replyCount: { type: Number, default: 0 },
    sharedRef: {
      kind: { type: String, enum: WIRE_SHARED_KINDS },
      refId: { type: String },
      title: { type: String },
      subtitle: { type: String },
      url: { type: String },
      externalUrl: { type: String },
    },
    origin: { type: String, enum: ["wire", "slack"], default: "wire" },
    externalAuthor: {
      name: { type: String },
      avatar: { type: String },
      externalId: { type: String },
    },
    isEdited: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false },
    isUrgentOverride: { type: Boolean, default: false },
    pinnedAt: { type: Date },
    pinnedBy: { type: String },
  },
  { timestamps: true }
);
WireMessageSchema.index({ conversationId: 1, createdAt: -1 });
WireMessageSchema.index({ conversationId: 1, pinnedAt: -1 }, { partialFilterExpression: { pinnedAt: { $exists: true } } });
WireMessageSchema.index({ projectId: 1, isDeleted: 1 });
export const WireMessageModel = mongoose.model<IWireMessage>("WireMessage", WireMessageSchema);

// ══════════════════════════════════════════════════════════════════════
// Slack mirroring — two link collections, shaped on PmxJiraLink (see
// services/jiraSync.ts for why: unique dedupe key, remote timestamp for
// echo suppression, sync errors recorded rather than dropped).
//
// Identity note: a Composio connection is per-user but a Slack channel is
// shared team state, so the member who links the channel becomes the
// workspace's sync identity and is recorded explicitly.
// ══════════════════════════════════════════════════════════════════════

export interface IWireSlackChannelLink extends Document {
  projectId: string;
  conversationId: string;
  slackChannelId: string;
  slackChannelName?: string;
  connectedAccountId: string;
  syncUserId: string;
  triggerInstanceIds: string[];
  /** Mirror locally-authored messages out to Slack. Inbound always applies. */
  pushEnabled: boolean;
  lastSyncedAt?: Date;
  lastSyncError?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WireSlackChannelLinkSchema = new Schema<IWireSlackChannelLink>(
  {
    projectId: { type: String, required: true, index: true },
    conversationId: { type: String, required: true },
    slackChannelId: { type: String, required: true },
    slackChannelName: { type: String },
    connectedAccountId: { type: String, required: true },
    syncUserId: { type: String, required: true },
    triggerInstanceIds: [{ type: String }],
    pushEnabled: { type: Boolean, default: true },
    lastSyncedAt: { type: Date },
    lastSyncError: { type: String },
  },
  { timestamps: true }
);
WireSlackChannelLinkSchema.index({ conversationId: 1 }, { unique: true });
WireSlackChannelLinkSchema.index({ slackChannelId: 1 }, { unique: true });

export const WireSlackChannelLinkModel = mongoose.model<IWireSlackChannelLink>(
  "WireSlackChannelLink",
  WireSlackChannelLinkSchema
);

export interface IWireSlackMessageLink extends Document {
  conversationId: string;
  messageId: string;
  /** Slack's message timestamp — its per-channel primary key. */
  slackTs: string;
  slackChannelId: string;
  createdAt: Date;
  updatedAt: Date;
}

const WireSlackMessageLinkSchema = new Schema<IWireSlackMessageLink>(
  {
    conversationId: { type: String, required: true, index: true },
    messageId: { type: String, required: true },
    slackTs: { type: String, required: true },
    slackChannelId: { type: String, required: true },
  },
  { timestamps: true }
);
// The dedupe keys in both directions: one row per mirrored message, whether
// the echo arrives back as a Slack ts or as our own message id.
WireSlackMessageLinkSchema.index({ slackChannelId: 1, slackTs: 1 }, { unique: true });
WireSlackMessageLinkSchema.index({ messageId: 1 }, { unique: true });

export const WireSlackMessageLinkModel = mongoose.model<IWireSlackMessageLink>(
  "WireSlackMessageLink",
  WireSlackMessageLinkSchema
);

// ── Meetings (Wire) ─────────────────────────────────────────────────────────
// A scheduled or instant call attached to a workspace. The join link is
// either generated (Jitsi — no account needed) or supplied by the user from
// their provider (Meet/Zoom/Teams); STAROX never invents a link it did not
// create. Sharing posts a `meeting` sharedRef card into a Wire conversation.

export const WIRE_MEETING_PROVIDERS = ["jitsi", "google_meet", "zoom", "teams", "other"] as const;
export type WireMeetingProvider = (typeof WIRE_MEETING_PROVIDERS)[number];

export interface IWireMeeting extends Document {
  projectId: string;
  title: string;
  description?: string;
  provider: WireMeetingProvider;
  joinUrl: string;
  startAt: Date;
  durationMin: number;
  attendeeIds: string[];
  /** Optional item this meeting is about. */
  linkedRef?: { kind: string; refId: string; title: string; url: string };
  sharedToConversationIds: string[];
  createdBy: string;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const WireMeetingSchema = new Schema<IWireMeeting>(
  {
    projectId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    provider: { type: String, enum: WIRE_MEETING_PROVIDERS, required: true },
    joinUrl: { type: String, required: true },
    startAt: { type: Date, required: true, index: true },
    durationMin: { type: Number, default: 30 },
    attendeeIds: [{ type: String }],
    linkedRef: {
      kind: { type: String },
      refId: { type: String },
      title: { type: String },
      url: { type: String },
    },
    sharedToConversationIds: [{ type: String }],
    createdBy: { type: String, required: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);
WireMeetingSchema.index({ projectId: 1, startAt: 1 });

export const WireMeetingModel = mongoose.model<IWireMeeting>("WireMeeting", WireMeetingSchema);

// ── User Status & Presence ────────────────────────────────────────────────
export interface IWireUserStatus extends Document {
  userId: string;
  statusText?: string;
  statusEmoji?: string;
  statusExpiresAt?: Date | null;
  isManualAway?: boolean;
  dndUntil?: Date | null;
  dndSchedule?: {
    enabled?: boolean;
    start?: string; // e.g. "18:00"
    end?: string;   // e.g. "09:00"
    tz?: string;    // e.g. "UTC"
    weekendsOff?: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const WireUserStatusSchema = new Schema<IWireUserStatus>(
  {
    userId: { type: String, required: true, unique: true, index: true },
    statusText: { type: String, default: "" },
    statusEmoji: { type: String, default: "" },
    statusExpiresAt: { type: Date, default: null },
    isManualAway: { type: Boolean, default: false },
    dndUntil: { type: Date, default: null },
    dndSchedule: {
      enabled: { type: Boolean, default: false },
      start: { type: String, default: "18:00" },
      end: { type: String, default: "09:00" },
      tz: { type: String, default: "UTC" },
      weekendsOff: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

export const WireUserStatusModel = mongoose.model<IWireUserStatus>("WireUserStatus", WireUserStatusSchema);

// ── User Groups (R1.7) ────────────────────────────────────────────────────
export interface IWireUserGroup extends Document {
  projectId: string;
  handle: string; // e.g. "design", lowercase, no leading @
  name: string;   // e.g. "Design Team"
  description?: string;
  memberIds: string[];
  createdBy: string;
  isOpsTeam?: boolean;
  opsTeamId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WireUserGroupSchema = new Schema<IWireUserGroup>(
  {
    projectId: { type: String, required: true, index: true },
    handle: { type: String, required: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    memberIds: [{ type: String, required: true }],
    createdBy: { type: String, required: true },
    isOpsTeam: { type: Boolean, default: false },
    opsTeamId: { type: String },
  },
  { timestamps: true }
);

WireUserGroupSchema.index({ projectId: 1, handle: 1 }, { unique: true });
export const WireUserGroupModel = mongoose.model<IWireUserGroup>("WireUserGroup", WireUserGroupSchema);

// ── Notification Preferences (R1.3) ───────────────────────────────────────
export type WireNotificationLevel = "all" | "mentions" | "nothing";

export interface IWireNotificationPref extends Document {
  userId: string;
  projectId: string;
  level: WireNotificationLevel;
  keywords: string[];
  notifyThreadReplies: boolean;
  soundEnabled: boolean;
  emailDelay: "15m" | "1h" | "daily" | "off";
  channelOverrides: Array<{
    conversationId: string;
    level: WireNotificationLevel;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const WireChannelOverrideSchema = new Schema(
  {
    conversationId: { type: String, required: true },
    level: { type: String, enum: ["all", "mentions", "nothing"], required: true },
  },
  { _id: false }
);

const WireNotificationPrefSchema = new Schema<IWireNotificationPref>(
  {
    userId: { type: String, required: true, index: true },
    projectId: { type: String, required: true, index: true },
    level: { type: String, enum: ["all", "mentions", "nothing"], default: "mentions" },
    keywords: [{ type: String, trim: true, lowercase: true }],
    notifyThreadReplies: { type: Boolean, default: true },
    soundEnabled: { type: Boolean, default: true },
    emailDelay: { type: String, enum: ["15m", "1h", "daily", "off"], default: "15m" },
    channelOverrides: [WireChannelOverrideSchema],
  },
  { timestamps: true }
);

WireNotificationPrefSchema.index({ userId: 1, projectId: 1 }, { unique: true });
export const WireNotificationPrefModel = mongoose.model<IWireNotificationPref>("WireNotificationPref", WireNotificationPrefSchema);

// ── Browser Web Push Subscriptions (R1.1) ─────────────────────────────────
export interface IWirePushSubscription extends Document {
  userId: string;
  projectId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WirePushSubscriptionSchema = new Schema<IWirePushSubscription>(
  {
    userId: { type: String, required: true, index: true },
    projectId: { type: String, required: true, index: true },
    endpoint: { type: String, required: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    userAgent: { type: String, default: "" },
  },
  { timestamps: true }
);

WirePushSubscriptionSchema.index({ userId: 1, endpoint: 1 }, { unique: true });
export const WirePushSubscriptionModel = mongoose.model<IWirePushSubscription>("WirePushSubscription", WirePushSubscriptionSchema);

// ── Email Notification Queue (R1.2) ─────────────────────────────────────────
export interface IWireQueuedEmailNotification extends Document {
  userId: string;
  projectId: string;
  conversationId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  conversationName: string;
  conversationType: "channel" | "dm";
  snippet: string;
  scheduledSendAt: Date;
  isSent: boolean;
  isCancelled: boolean;
  sentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const WireQueuedEmailNotificationSchema = new Schema<IWireQueuedEmailNotification>(
  {
    userId: { type: String, required: true, index: true },
    projectId: { type: String, required: true, index: true },
    conversationId: { type: String, required: true, index: true },
    messageId: { type: String, required: true },
    senderId: { type: String, required: true },
    senderName: { type: String, default: "Someone" },
    conversationName: { type: String, default: "" },
    conversationType: { type: String, enum: ["channel", "dm"], default: "channel" },
    snippet: { type: String, default: "" },
    scheduledSendAt: { type: Date, required: true, index: true },
    isSent: { type: Boolean, default: false, index: true },
    isCancelled: { type: Boolean, default: false, index: true },
    sentAt: { type: Date },
  },
  { timestamps: true }
);

WireQueuedEmailNotificationSchema.index({ scheduledSendAt: 1, isSent: 1, isCancelled: 1 });
WireQueuedEmailNotificationSchema.index({ userId: 1, conversationId: 1, isCancelled: 1 });

export const WireQueuedEmailNotificationModel = mongoose.model<IWireQueuedEmailNotification>(
  "WireQueuedEmailNotification",
  WireQueuedEmailNotificationSchema
);



// ══════════════════════════════════════════════════════════════════════
// Saved for later (per person) with an optional reminder.
export interface IWireSavedItem extends Document {
  userId: string;
  projectId: string;
  conversationId: string;
  messageId: string;
  remindAt?: Date;
  remindedAt?: Date;
  done: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const WireSavedItemSchema = new Schema<IWireSavedItem>(
  {
    userId: { type: String, required: true },
    projectId: { type: String, required: true },
    conversationId: { type: String, required: true },
    messageId: { type: String, required: true },
    remindAt: { type: Date },
    remindedAt: { type: Date },
    done: { type: Boolean, default: false },
  },
  { timestamps: true }
);
WireSavedItemSchema.index({ userId: 1, messageId: 1 }, { unique: true });
WireSavedItemSchema.index({ userId: 1, projectId: 1, done: 1, createdAt: -1 });
WireSavedItemSchema.index({ remindAt: 1, remindedAt: 1 });
export const WireSavedItemModel = mongoose.model<IWireSavedItem>("WireSavedItem", WireSavedItemSchema);

// ══════════════════════════════════════════════════════════════════════
// Scheduled send: a message written now, posted at sendAt by the worker.
export interface IWireScheduledMessage extends Document {
  projectId: string;
  conversationId: string;
  senderId: string;
  body: string;
  mentions: string[];
  parentMessageId?: string;
  sendAt: Date;
  status: "pending" | "sent" | "cancelled" | "failed";
  sentMessageId?: string;
  error?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WireScheduledMessageSchema = new Schema<IWireScheduledMessage>(
  {
    projectId: { type: String, required: true },
    conversationId: { type: String, required: true },
    senderId: { type: String, required: true },
    body: { type: String, required: true },
    mentions: [{ type: String }],
    parentMessageId: { type: String },
    sendAt: { type: Date, required: true },
    status: { type: String, enum: ["pending", "sent", "cancelled", "failed"], default: "pending" },
    sentMessageId: { type: String },
    error: { type: String },
  },
  { timestamps: true }
);
WireScheduledMessageSchema.index({ status: 1, sendAt: 1 });
WireScheduledMessageSchema.index({ senderId: 1, conversationId: 1, status: 1 });
export const WireScheduledMessageModel = mongoose.model<IWireScheduledMessage>("WireScheduledMessage", WireScheduledMessageSchema);
