/**
 * STAROX Wire — Mentions, @channel, @here and User Groups (R1.7)
 *
 * Implements Slack-parity mention parsing:
 * - @channel: notifies all members of the conversation
 * - @here: notifies online members of the conversation
 * - Channel admin restrictions: creators/admins can restrict @channel/@here
 * - User groups: expands @handle to group members belonging to the conversation
 * - Private channel boundary: only group members who are conversation members receive mentions
 */

export interface SpecialMentionsParseResult {
  hasChannel: boolean;
  hasHere: boolean;
  groupHandles: string[];
}

export function parseSpecialMentions(body: string): SpecialMentionsParseResult {
  if (!body) return { hasChannel: false, hasHere: false, groupHandles: [] };

  const hasChannel = /(?:^|\s)@channel\b/i.test(body);
  const hasHere = /(?:^|\s)@here\b/i.test(body);

  // Match @handle tokens (alphanumeric, dashes, underscores)
  const matches = body.match(/(?:^|\s)@([a-zA-Z0-9_-]+)/g) || [];
  const groupHandles = new Set<string>();

  for (const m of matches) {
    const raw = m.trim().replace(/^@/, "").toLowerCase();
    // Exclude special tokens and clerk user IDs (e.g. user_2abc...)
    if (raw !== "channel" && raw !== "here" && !raw.startsWith("user_")) {
      groupHandles.add(raw);
    }
  }

  return {
    hasChannel,
    hasHere,
    groupHandles: Array.from(groupHandles),
  };
}

export function canUseChannelMentions(
  conv: { createdBy?: string; restrictChannelMentionsToAdmins?: boolean; type?: string },
  senderId: string,
  senderRole?: string | null
): boolean {
  // DMs and group DMs do not support @channel / @here
  if (conv.type && conv.type !== "channel") return false;

  if (!conv.restrictChannelMentionsToAdmins) return true;
  return conv.createdBy === senderId || senderRole === "owner" || senderRole === "admin";
}

export interface ExpandMentionsParams {
  body: string;
  convMembers: Array<{ userId: string }>;
  conv: {
    type?: string;
    createdBy?: string;
    restrictChannelMentionsToAdmins?: boolean;
  };
  senderId: string;
  senderRole?: string | null;
  initialMentions?: string[];
  userGroups?: Array<{ handle: string; memberIds: string[] }>;
  isOnline?: (userId: string) => boolean;
}

export interface ExpandedMentionsResult {
  finalMentions: string[];
  hasChannelMention: boolean;
  hasHereMention: boolean;
  mentionedGroupHandles: string[];
}

export function expandMentions(params: ExpandMentionsParams): ExpandedMentionsResult {
  const {
    body,
    convMembers,
    conv,
    senderId,
    senderRole,
    initialMentions = [],
    userGroups = [],
    isOnline = () => true,
  } = params;

  const convMemberIds = new Set(convMembers.map((m) => m.userId));
  const mentionSet = new Set<string>(initialMentions.filter((id) => id !== senderId && convMemberIds.has(id)));

  const parsed = parseSpecialMentions(body);
  const allowChannelMentions = canUseChannelMentions(conv, senderId, senderRole);

  const hasChannelMention = parsed.hasChannel && allowChannelMentions;
  const hasHereMention = parsed.hasHere && allowChannelMentions;

  if (hasChannelMention) {
    for (const m of convMembers) {
      if (m.userId !== senderId) {
        mentionSet.add(m.userId);
      }
    }
  } else if (hasHereMention) {
    for (const m of convMembers) {
      if (m.userId !== senderId && isOnline(m.userId)) {
        mentionSet.add(m.userId);
      }
    }
  }

  const mentionedGroupHandles: string[] = [];
  if (parsed.groupHandles.length > 0 && userGroups.length > 0) {
    const groupMap = new Map<string, string[]>();
    for (const g of userGroups) {
      groupMap.set(g.handle.toLowerCase(), g.memberIds || []);
    }

    for (const handle of parsed.groupHandles) {
      const members = groupMap.get(handle);
      if (members) {
        mentionedGroupHandles.push(handle);
        for (const uid of members) {
          // Strictly enforce conversation boundary (never leak into private channel)
          if (uid !== senderId && convMemberIds.has(uid)) {
            mentionSet.add(uid);
          }
        }
      }
    }
  }

  return {
    finalMentions: Array.from(mentionSet),
    hasChannelMention,
    hasHereMention,
    mentionedGroupHandles,
  };
}
