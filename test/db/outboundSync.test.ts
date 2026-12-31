/**
 * The outbound half of the Slack mirror: what we send, and what we record
 * after. `executeTool` is stubbed, so nothing reaches Composio or Slack.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const executeTool = vi.fn();

vi.mock("../../backend/src/lib/composio", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  executeTool,
}));

const {
  WireConversationModel,
  WireSlackChannelLinkModel,
  WireSlackMessageLinkModel,
} = await import("../../backend/src/models/WireModel");
const { mirrorWireMessageToSlack } = await import("../../backend/src/services/slackWireSync");
const { dbAvailable, useDatabase, scoped } = await import("./helpers");

const d = dbAvailable ? describe : describe.skip;

d("outbound sync", () => {
  useDatabase([
    { model: WireConversationModel, field: "projectId" },
    { model: WireSlackChannelLinkModel, field: "projectId" },
    { model: WireSlackMessageLinkModel, field: "slackChannelId" },
  ]);

  const projectId = scoped("proj");

  beforeEach(() => {
    executeTool.mockReset();
  });

  describe("mirrorWireMessageToSlack", () => {
    const channelId = scoped("C9").toUpperCase();
    let conv: any;

    beforeEach(async () => {
      await Promise.all([
        WireConversationModel.deleteMany({ projectId }),
        WireSlackChannelLinkModel.deleteMany({ projectId }),
      ]);
      conv = await WireConversationModel.create({
        projectId,
        type: "channel",
        name: scoped("eng"),
        createdBy: scoped("user"),
        members: [],
      });
      // Cleared by channel, not by conversation: each case makes a fresh
      // conversation, so message links from the previous one would survive
      // and the (slackChannelId, slackTs) lookups below would find those.
      await WireSlackMessageLinkModel.deleteMany({ slackChannelId: channelId });
    });

    const linkChannel = (over: any = {}) =>
      WireSlackChannelLinkModel.create({
        projectId,
        conversationId: conv._id.toString(),
        slackChannelId: channelId,
        connectedAccountId: scoped("acct"),
        syncUserId: scoped("user"),
        ...over,
      });

    // messageId carries a unique index (it is half the echo-dedupe key), so
    // every case needs its own id or the second one fails on E11000.
    let msgSeq = 0;
    const message = (over: any = {}) => ({
      _id: scoped(`msg${++msgSeq}`),
      body: "ship it",
      senderId: "user_1",
      ...over,
    });

    it("posts with SLACK_CHAT_POST_MESSAGE and the linked channel", async () => {
      await linkChannel();
      executeTool.mockResolvedValue({ ts: "1700000000.000200" });

      await mirrorWireMessageToSlack(conv, message());

      expect(executeTool).toHaveBeenCalledTimes(1);
      const [slug, accountId, args] = executeTool.mock.calls[0];
      expect(slug).toBe("SLACK_CHAT_POST_MESSAGE");
      expect(accountId).toBe(scoped("acct"));
      expect(args).toEqual({ channel: channelId, text: "ship it" });
    });

    it("records the returned ts, which is what stops the echo", async () => {
      await linkChannel();
      executeTool.mockResolvedValue({ ts: "1700000000.000200" });

      await mirrorWireMessageToSlack(conv, message());

      const row = await WireSlackMessageLinkModel.findOne({ slackChannelId: channelId, slackTs: "1700000000.000200" });
      expect(row).toBeTruthy();
      expect(row!.messageId).toBe(scoped(`msg${msgSeq}`));
    });

    it("also accepts the ts nested under message", async () => {
      await linkChannel();
      executeTool.mockResolvedValue({ message: { ts: "1700000000.000300" } });
      await mirrorWireMessageToSlack(conv, message());
      expect(await WireSlackMessageLinkModel.countDocuments({ slackTs: "1700000000.000300" })).toBe(1);
    });

    it("never mirrors a message that came from Slack", async () => {
      await linkChannel();
      await mirrorWireMessageToSlack(conv, message({ origin: "slack" }));
      expect(executeTool).not.toHaveBeenCalled();
    });

    it("does nothing when the conversation is not linked", async () => {
      await mirrorWireMessageToSlack(conv, message());
      expect(executeTool).not.toHaveBeenCalled();
    });

    it("does nothing when push is disabled on the link", async () => {
      await linkChannel({ pushEnabled: false });
      await mirrorWireMessageToSlack(conv, message());
      expect(executeTool).not.toHaveBeenCalled();
    });

    it("records the reason on failure instead of throwing at the caller", async () => {
      // Called fire-and-forget from the send route: a throw here would be an
      // unhandled rejection, and the user's message would still have sent.
      await linkChannel();
      executeTool.mockImplementation(async () => {
        throw new Error("channel_not_found");
      });

      await expect(mirrorWireMessageToSlack(conv, message())).resolves.toBeUndefined();

      const link = await WireSlackChannelLinkModel.findOne({ conversationId: conv._id.toString() });
      expect(link!.lastSyncError).toBe("channel_not_found");
    });

    it("clears a previous error and stamps lastSyncedAt on success", async () => {
      await linkChannel({ lastSyncError: "older failure" });
      executeTool.mockResolvedValue({ ts: "1700000000.000400" });

      await mirrorWireMessageToSlack(conv, message());

      const link = await WireSlackChannelLinkModel.findOne({ conversationId: conv._id.toString() });
      expect(link!.lastSyncError).toBeUndefined();
      expect(link!.lastSyncedAt).toBeTruthy();
    });

    it("sends an empty string rather than undefined for a bodyless message", async () => {
      await linkChannel();
      executeTool.mockResolvedValue({ ts: "1700000000.000500" });
      await mirrorWireMessageToSlack(conv, message({ body: undefined }));
      expect(executeTool.mock.calls[0][2].text).toBe("");
    });
  });
});
