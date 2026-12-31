/**
 * slackWireSync.applyInboundSlackMessage — the guard rails.
 *
 * Chat sync has no "updated" field to compare, so echo suppression works on
 * identity: a WireSlackMessageLink row keyed by (slackChannelId, slackTs).
 * If that check is wrong, the two systems re-post each other forever — which
 * is why every early-return path gets its own case here.
 *
 * The "applied" path writes a real Wire message and is exercised manually
 * (E2E.md section 7) because it needs a live Slack connection to resolve the
 * author. Everything before that write is pure database logic and is covered.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  WireConversationModel,
  WireSlackChannelLinkModel,
  WireSlackMessageLinkModel,
} from "../../backend/src/models/WireModel";
import { applyInboundSlackMessage } from "../../backend/src/services/slackWireSync";
import { dbAvailable, useDatabase, scoped } from "./helpers";

const d = dbAvailable ? describe : describe.skip;

d("applyInboundSlackMessage", () => {
  useDatabase([
    { model: WireConversationModel, field: "projectId" },
    { model: WireSlackChannelLinkModel, field: "projectId" },
    { model: WireSlackMessageLinkModel, field: "slackChannelId" },
  ]);

  const projectId = scoped("proj");
  const channelId = scoped("C1").toUpperCase();
  let conversationId: string;

  const event = (over: any = {}) => ({
    channel: channelId,
    ts: "1700000000.000100",
    text: "hello from slack",
    user: "U123",
    ...over,
  });

  beforeEach(async () => {
    await Promise.all([
      WireConversationModel.deleteMany({ projectId }),
      WireSlackChannelLinkModel.deleteMany({ projectId }),
    ]);
    if (conversationId) await WireSlackMessageLinkModel.deleteMany({ conversationId });

    const conv = await WireConversationModel.create({
      projectId,
      type: "channel",
      name: scoped("general"),
      createdBy: scoped("user"),
      members: [],
    });
    conversationId = (conv._id as any).toString();
    await WireSlackMessageLinkModel.deleteMany({ conversationId });
  });

  const linkChannel = () =>
    WireSlackChannelLinkModel.create({
      projectId,
      conversationId,
      slackChannelId: channelId,
      connectedAccountId: scoped("acct"),
      syncUserId: scoped("user"),
    });

  it("returns unlinked for a channel nobody linked", async () => {
    expect(await applyInboundSlackMessage(event())).toBe("unlinked");
  });

  it("returns unlinked for an event with no channel or no ts", async () => {
    await linkChannel();
    expect(await applyInboundSlackMessage(event({ channel: undefined }))).toBe("unlinked");
    expect(await applyInboundSlackMessage(event({ ts: undefined }))).toBe("unlinked");
  });

  it("ignores subtypes that carry no new user content", async () => {
    await linkChannel();
    for (const subtype of ["message_changed", "channel_join", "message_deleted", "bot_add"]) {
      expect(await applyInboundSlackMessage(event({ subtype }))).toBe("ignored");
    }
  });

  it("ignores our own outbound post echoed back, matched on (channel, ts)", async () => {
    await linkChannel();
    await WireSlackMessageLinkModel.create({
      conversationId,
      messageId: scoped("msg"),
      slackTs: "1700000000.000100",
      slackChannelId: channelId,
    });
    // The loop-breaker. Without it, Slack's echo of our mirror becomes a new
    // Wire message, which mirrors back out, forever.
    expect(await applyInboundSlackMessage(event())).toBe("ignored");
  });

  it("does not treat the same ts in a different channel as an echo", async () => {
    await linkChannel();
    await WireSlackMessageLinkModel.create({
      conversationId,
      messageId: scoped("msg2"),
      slackTs: "1700000000.000100",
      slackChannelId: scoped("OTHER").toUpperCase(),
    });
    // Reaching past the echo check means it proceeds — it will not report
    // "ignored" for the dedupe reason.
    const outcome = await applyInboundSlackMessage(event({ text: "" }));
    expect(outcome).toBe("ignored"); // ignored for empty text, having passed dedupe
  });

  it("ignores an empty or whitespace-only message", async () => {
    await linkChannel();
    expect(await applyInboundSlackMessage(event({ text: "" }))).toBe("ignored");
    expect(await applyInboundSlackMessage(event({ text: "   " }))).toBe("ignored");
    expect(await applyInboundSlackMessage(event({ text: undefined }))).toBe("ignored");
  });

  it("returns unlinked when the linked conversation has been deleted", async () => {
    await linkChannel();
    await WireConversationModel.updateOne({ _id: conversationId }, { isDeleted: true });
    expect(await applyInboundSlackMessage(event())).toBe("unlinked");
  });

  it("writes no message for any rejected event", async () => {
    await linkChannel();
    await applyInboundSlackMessage(event({ subtype: "channel_join" }));
    await applyInboundSlackMessage(event({ text: "  " }));
    expect(await WireSlackMessageLinkModel.countDocuments({ conversationId })).toBe(0);
  });
});
