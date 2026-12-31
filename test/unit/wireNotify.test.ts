import { describe, it, expect } from "vitest";
import { matchesKeywords, evaluateNotification } from "../../backend/src/services/wireNotify.js";

describe("wireNotify — matchesKeywords (R1.3)", () => {
  it("matches keywords case-insensitively with word boundaries", () => {
    const text = "We have a critical prod issue on the backend";
    const keywords = ["prod", "urgent", "critical"];
    const matched = matchesKeywords(text, keywords);
    expect(matched).toEqual(["prod", "critical"]);
  });

  it("respects word boundaries to avoid false positives", () => {
    const text = "Looking at the product catalog";
    const keywords = ["prod", "cat"];
    const matched = matchesKeywords(text, keywords);
    // "product" should not match "prod", "catalog" should not match "cat"
    expect(matched).toEqual([]);
  });

  it("handles punctuation and empty inputs cleanly", () => {
    expect(matchesKeywords("", ["alert"])).toEqual([]);
    expect(matchesKeywords("hello world", [])).toEqual([]);
    expect(matchesKeywords("Please review: [urgent]!", ["urgent"])).toEqual(["urgent"]);
  });
});

describe("wireNotify — evaluateNotification (R1.3)", () => {
  const baseInput = {
    recipientId: "user_recipient",
    senderId: "user_sender",
    body: "Hello everyone, normal update",
    conversationId: "conv_channel_1",
    conversationType: "channel" as const,
  };

  it("never notifies sender on sender's own message", () => {
    const result = evaluateNotification({
      ...baseInput,
      recipientId: "user_sender",
      mentions: ["user_sender"],
      userPref: { level: "all" },
    });
    expect(result.shouldNotify).toBe(false);
  });

  it("notifies direct mentions under default level (mentions)", () => {
    const result = evaluateNotification({
      ...baseInput,
      mentions: ["user_recipient"],
    });
    expect(result.shouldNotify).toBe(true);
    expect(result.reason).toBe("mention");
  });

  it("notifies all 1:1 DM messages", () => {
    const result = evaluateNotification({
      ...baseInput,
      conversationType: "dm",
    });
    expect(result.shouldNotify).toBe(true);
    expect(result.reason).toBe("dm");
  });

  it("triggers notification on keyword match in channel messages", () => {
    const result = evaluateNotification({
      ...baseInput,
      body: "Need help with the deployment script immediately",
      userPref: {
        level: "mentions",
        keywords: ["deployment", "urgent"],
      },
    });
    expect(result.shouldNotify).toBe(true);
    expect(result.reason).toBe("keyword");
    expect(result.matchedKeywords).toEqual(["deployment"]);
  });

  it("suppresses channel messages without mention or keyword when level is mentions", () => {
    const result = evaluateNotification({
      ...baseInput,
      userPref: {
        level: "mentions",
        keywords: ["deploy"],
      },
    });
    expect(result.shouldNotify).toBe(false);
  });

  it("notifies every message when level is 'all'", () => {
    const result = evaluateNotification({
      ...baseInput,
      userPref: {
        level: "all",
      },
    });
    expect(result.shouldNotify).toBe(true);
    expect(result.reason).toBe("all");
  });

  it("respects per-channel overrides over global level", () => {
    const result = evaluateNotification({
      ...baseInput,
      userPref: {
        level: "mentions",
        channelOverrides: [
          { conversationId: "conv_channel_1", level: "all" },
        ],
      },
    });
    expect(result.shouldNotify).toBe(true);
    expect(result.reason).toBe("all");

    const suppressed = evaluateNotification({
      ...baseInput,
      mentions: ["user_recipient"],
      userPref: {
        level: "all",
        channelOverrides: [
          { conversationId: "conv_channel_1", level: "nothing" },
        ],
      },
    });
    expect(suppressed.shouldNotify).toBe(false);
  });

  it("handles muted channels: suppresses normal messages but allows direct mentions", () => {
    const mutedResult = evaluateNotification({
      ...baseInput,
      conversationMutedBy: ["user_recipient"],
    });
    expect(mutedResult.shouldNotify).toBe(false);

    const mentionResult = evaluateNotification({
      ...baseInput,
      mentions: ["user_recipient"],
      conversationMutedBy: ["user_recipient"],
    });
    expect(mentionResult.shouldNotify).toBe(true);
    expect(mentionResult.reason).toBe("mention");
  });

  it("silences notifications when recipient is in DND unless urgent override", () => {
    const dndResult = evaluateNotification({
      ...baseInput,
      mentions: ["user_recipient"],
      isDnd: true,
      userPref: { soundEnabled: true },
    });
    expect(dndResult.shouldNotify).toBe(true);
    expect(dndResult.isSilent).toBe(true);
    expect(dndResult.soundEnabled).toBe(false);

    const urgentResult = evaluateNotification({
      ...baseInput,
      conversationType: "dm",
      isDnd: true,
      isUrgentOverride: true,
      userPref: { soundEnabled: true },
    });
    expect(urgentResult.shouldNotify).toBe(true);
    expect(urgentResult.isSilent).toBe(false);
    expect(urgentResult.soundEnabled).toBe(true);
  });

  it("notifies thread replies if user participated and thread notifications are enabled", () => {
    const replyResult = evaluateNotification({
      ...baseInput,
      threadParentId: "msg_parent_123",
      isParentAuthor: true,
      userPref: { notifyThreadReplies: true },
    });
    expect(replyResult.shouldNotify).toBe(true);
    expect(replyResult.reason).toBe("thread_reply");

    const disabledResult = evaluateNotification({
      ...baseInput,
      threadParentId: "msg_parent_123",
      isParentAuthor: true,
      userPref: { notifyThreadReplies: false },
    });
    expect(disabledResult.shouldNotify).toBe(false);
  });
});
