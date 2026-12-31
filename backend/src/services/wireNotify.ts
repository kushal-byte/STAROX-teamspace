/**
 * Notification evaluation & dispatch engine for STAROX Wire (R1.1, R1.2, R1.3).
 *
 * Evaluates whether a recipient member should receive push/email/sound alerts
 * based on their workspace preferences, keyword alerts, channel overrides,
 * thread participation, and Do Not Disturb (DND) state.
 */

export type WireNotificationLevel = "all" | "mentions" | "nothing";

export interface EvaluateNotificationInput {
  recipientId: string;
  senderId: string;
  body: string;
  mentions?: string[];
  conversationId: string;
  conversationType: "channel" | "dm" | "group";
  conversationMutedBy?: string[];
  threadParentId?: string;
  isParentAuthor?: boolean;
  isThreadParticipant?: boolean;
  isUrgentOverride?: boolean;
  userPref?: {
    level?: WireNotificationLevel;
    keywords?: string[];
    notifyThreadReplies?: boolean;
    channelOverrides?: Array<{ conversationId: string; level: WireNotificationLevel }>;
    soundEnabled?: boolean;
  } | null;
  isDnd?: boolean;
}

export interface NotificationResult {
  shouldNotify: boolean;
  reason?: "mention" | "dm" | "keyword" | "thread_reply" | "all";
  matchedKeywords: string[];
  isSilent: boolean;
  soundEnabled: boolean;
}

/**
 * Escape special regex characters in a keyword string.
 */
function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Scan text for configured keywords using case-insensitive word boundaries.
 */
export function matchesKeywords(text: string, keywords: string[]): string[] {
  if (!text || !Array.isArray(keywords) || keywords.length === 0) return [];
  const matched: string[] = [];
  for (const rawKw of keywords) {
    const kw = (rawKw || "").trim();
    if (!kw) continue;
    try {
      // Word boundary if keyword starts/ends with alphanumeric; otherwise literal search
      const leadingBoundary = /^\w/.test(kw) ? "\\b" : "";
      const trailingBoundary = /\w$/.test(kw) ? "\\b" : "";
      const regex = new RegExp(`${leadingBoundary}${escapeRegex(kw)}${trailingBoundary}`, "i");
      if (regex.test(text)) {
        matched.push(kw.toLowerCase());
      }
    } catch {
      if (text.toLowerCase().includes(kw.toLowerCase())) {
        matched.push(kw.toLowerCase());
      }
    }
  }
  return matched;
}

/**
 * Pure evaluation of notification triggers for a recipient.
 */
export function evaluateNotification(input: EvaluateNotificationInput): NotificationResult {
  const {
    recipientId,
    senderId,
    body,
    mentions = [],
    conversationId,
    conversationType,
    conversationMutedBy = [],
    threadParentId,
    isParentAuthor = false,
    isThreadParticipant = false,
    isUrgentOverride = false,
    userPref,
    isDnd = false,
  } = input;

  // Never notify self of own messages
  if (recipientId === senderId) {
    return {
      shouldNotify: false,
      matchedKeywords: [],
      isSilent: false,
      soundEnabled: false,
    };
  }

  const matchedKeywords = matchesKeywords(body, userPref?.keywords || []);
  const hasKeywordMatch = matchedKeywords.length > 0;
  const isDirectMention = mentions.includes(recipientId);
  const isDm = conversationType === "dm";
  const isThreadReply = Boolean(
    threadParentId && (isParentAuthor || isThreadParticipant) && userPref?.notifyThreadReplies !== false
  );

  const override = userPref?.channelOverrides?.find((o) => o.conversationId === conversationId);
  const isMuted = conversationMutedBy.includes(recipientId);

  // Effective level calculation
  let effectiveLevel: WireNotificationLevel = userPref?.level || "mentions";
  if (override?.level) {
    effectiveLevel = override.level;
  } else if (isMuted) {
    effectiveLevel = "nothing";
  }

  let shouldNotify = false;
  let reason: NotificationResult["reason"];

  if (isUrgentOverride) {
    shouldNotify = true;
    reason = isDm ? "dm" : isDirectMention ? "mention" : "all";
  } else if (effectiveLevel === "nothing") {
    // If channel is muted, Slack still allows direct mentions to notify
    if (isMuted && isDirectMention && (!override || override.level !== "nothing")) {
      shouldNotify = true;
      reason = "mention";
    } else {
      shouldNotify = false;
    }
  } else if (isDirectMention) {
    shouldNotify = true;
    reason = "mention";
  } else if (isDm) {
    shouldNotify = true;
    reason = "dm";
  } else if (hasKeywordMatch) {
    shouldNotify = true;
    reason = "keyword";
  } else if (isThreadReply) {
    shouldNotify = true;
    reason = "thread_reply";
  } else if (effectiveLevel === "all") {
    shouldNotify = true;
    reason = "all";
  }

  const isSilent = Boolean(isDnd && !isUrgentOverride);
  const soundEnabled = Boolean(userPref?.soundEnabled !== false && !isSilent && shouldNotify);

  return {
    shouldNotify,
    reason,
    matchedKeywords,
    isSilent,
    soundEnabled,
  };
}
