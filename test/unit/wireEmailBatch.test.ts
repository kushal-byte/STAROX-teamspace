import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  generateUnsubscribeToken,
  verifyUnsubscribeToken,
  getDelayMilliseconds,
  queueEmailNotification,
  cancelPendingEmailsForConversation,
  processPendingEmailBatches,
  setCustomMailSender,
} from "../../backend/src/services/wireEmailBatch.js";
import {
  WireQueuedEmailNotificationModel,
  WireConversationModel,
  WireNotificationPrefModel,
} from "../../backend/src/models/WireModel.js";
import { UserModel } from "../../backend/src/models/User.js";
import { PmxWorkspaceMemberModel, PmxUnderstandingModel } from "../../backend/src/models/Pmx.js";

describe("wireEmailBatch — Email Notifications & Batching (R1.2)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setCustomMailSender(null);
    vi.spyOn(PmxUnderstandingModel, "findOne").mockResolvedValue({
      projectId: "proj_1",
      productSummary: { name: "Northwind" },
    } as any);
  });

  afterEach(() => {
    setCustomMailSender(null);
  });

  describe("Unsubscribe HMAC Tokens", () => {
    it("generates a valid token and verifies it correctly", () => {
      const token = generateUnsubscribeToken("user_123", "proj_abc");
      expect(typeof token).toBe("string");
      expect(token.length).toBeGreaterThan(10);

      const verified = verifyUnsubscribeToken(token);
      expect(verified).not.toBeNull();
      expect(verified?.userId).toBe("user_123");
      expect(verified?.projectId).toBe("proj_abc");
    });

    it("rejects invalid or tampered tokens", () => {
      expect(verifyUnsubscribeToken("invalid-token")).toBeNull();
      expect(verifyUnsubscribeToken("")).toBeNull();

      // Tamper signature
      const valid = generateUnsubscribeToken("user_1", "proj_1");
      const tampered = valid.slice(0, -4) + "XXXX";
      expect(verifyUnsubscribeToken(tampered)).toBeNull();
    });
  });

  describe("Delay calculation", () => {
    it("returns correct millisecond delays for each setting", () => {
      expect(getDelayMilliseconds("15m")).toBe(15 * 60 * 1000);
      expect(getDelayMilliseconds("1h")).toBe(60 * 60 * 1000);
      expect(getDelayMilliseconds("daily")).toBe(24 * 60 * 60 * 1000);
      expect(getDelayMilliseconds("off")).toBeNull();
      expect(getDelayMilliseconds()).toBe(15 * 60 * 1000);
    });
  });

  describe("Queueing & Cancellation", () => {
    it("creates a queued notification document with scheduledSendAt", async () => {
      const createSpy = vi.spyOn(WireQueuedEmailNotificationModel, "create").mockResolvedValue({ _id: "q1" } as any);

      const before = Date.now();
      await queueEmailNotification({
        userId: "user_1",
        projectId: "proj_1",
        conversationId: "conv_1",
        messageId: "msg_1",
        senderId: "user_2",
        senderName: "Alice",
        conversationName: "general",
        conversationType: "channel",
        snippet: "Hello world this is a test snippet",
        delay: "15m",
      });

      expect(createSpy).toHaveBeenCalledTimes(1);
      const args = createSpy.mock.calls[0][0] as any;
      expect(args.userId).toBe("user_1");
      expect(args.conversationName).toBe("general");
      expect(args.snippet).toBe("Hello world this is a test snippet");
      expect(args.scheduledSendAt.getTime()).toBeGreaterThanOrEqual(before + 15 * 60 * 1000);
    });

    it("does not queue if delay is 'off'", async () => {
      const createSpy = vi.spyOn(WireQueuedEmailNotificationModel, "create");
      const res = await queueEmailNotification({
        userId: "user_1",
        projectId: "proj_1",
        conversationId: "conv_1",
        messageId: "msg_1",
        senderId: "user_2",
        senderName: "Alice",
        conversationName: "general",
        conversationType: "channel",
        snippet: "Test",
        delay: "off",
      });
      expect(res).toBeNull();
      expect(createSpy).not.toHaveBeenCalled();
    });

    it("cancels pending emails for a conversation on read", async () => {
      const updateManySpy = vi.spyOn(WireQueuedEmailNotificationModel, "updateMany").mockResolvedValue({} as any);

      await cancelPendingEmailsForConversation("user_1", "conv_1");

      expect(updateManySpy).toHaveBeenCalledWith(
        {
          userId: "user_1",
          conversationId: "conv_1",
          isSent: false,
          isCancelled: false,
        },
        {
          $set: { isCancelled: true },
        }
      );
    });
  });

  describe("Batch Processing & Delivery", () => {
    it("aggregates multiple unread messages into a single digest and dispatches email", async () => {
      const now = new Date();
      const item1: any = {
        _id: "q1",
        userId: "user_1",
        projectId: "proj_1",
        conversationId: "conv_1",
        messageId: "m1",
        senderId: "alice",
        senderName: "Alice",
        conversationName: "general",
        conversationType: "channel",
        snippet: "Can you review PR 42?",
        createdAt: new Date(now.getTime() - 20 * 60 * 1000),
      };
      const item2: any = {
        _id: "q2",
        userId: "user_1",
        projectId: "proj_1",
        conversationId: "conv_2",
        messageId: "m2",
        senderId: "bob",
        senderName: "Bob",
        conversationName: "Bob",
        conversationType: "dm",
        snippet: "Meeting starts in 5 min",
        createdAt: new Date(now.getTime() - 18 * 60 * 1000),
      };

      vi.spyOn(WireQueuedEmailNotificationModel, "find").mockReturnValue({
        sort: vi.fn().mockResolvedValue([item1, item2]),
      } as any);

      vi.spyOn(WireNotificationPrefModel, "findOne").mockResolvedValue({
        userId: "user_1",
        projectId: "proj_1",
        emailDelay: "15m",
      } as any);

      vi.spyOn(PmxWorkspaceMemberModel, "findOne").mockResolvedValue({
        userId: "user_1",
        projectId: "proj_1",
        notifyByEmail: true,
      } as any);

      vi.spyOn(UserModel, "findOne").mockResolvedValue({
        clerkId: "user_1",
        email: "user1@example.com",
        firstName: "Robert",
      } as any);

      vi.spyOn(PmxUnderstandingModel, "findOne").mockResolvedValue({
        projectId: "proj_1",
        productSummary: { name: "Northwind" },
      } as any);

      vi.spyOn(WireConversationModel, "find").mockResolvedValue([
        {
          _id: "conv_1",
          members: [{ userId: "user_1", lastReadAt: new Date(now.getTime() - 30 * 60 * 1000) }],
        },
        {
          _id: "conv_2",
          members: [{ userId: "user_1", lastReadAt: new Date(now.getTime() - 30 * 60 * 1000) }],
        },
      ] as any);

      const updateManySpy = vi.spyOn(WireQueuedEmailNotificationModel, "updateMany").mockResolvedValue({} as any);

      const mailMock = vi.fn().mockResolvedValue(undefined);
      setCustomMailSender(mailMock);

      const sentCount = await processPendingEmailBatches();

      expect(sentCount).toBe(1);
      expect(mailMock).toHaveBeenCalledTimes(1);

      const mailArg = mailMock.mock.calls[0][0];
      expect(mailArg.toEmail).toBe("user1@example.com");
      expect(mailArg.recipientName).toBe("Robert");
      expect(mailArg.workspaceName).toBe("Northwind");
      expect(mailArg.items).toHaveLength(2);
      expect(mailArg.items[0].snippet).toBe("Can you review PR 42?");
      expect(mailArg.items[1].snippet).toBe("Meeting starts in 5 min");
      expect(mailArg.unsubscribeUrl).toContain("/api/pmx/wire/notifications/unsubscribe?token=");

      expect(updateManySpy).toHaveBeenCalledWith(
        { _id: { $in: ["q1", "q2"] } },
        expect.objectContaining({ $set: expect.objectContaining({ isSent: true }) })
      );
    });

    it("cancels messages that were already read before dispatch", async () => {
      const now = new Date();
      const readItem: any = {
        _id: "q1",
        userId: "user_1",
        projectId: "proj_1",
        conversationId: "conv_1",
        messageId: "m1",
        senderId: "alice",
        senderName: "Alice",
        conversationName: "general",
        conversationType: "channel",
        snippet: "Already read",
        createdAt: new Date(now.getTime() - 20 * 60 * 1000),
      };

      vi.spyOn(WireQueuedEmailNotificationModel, "find").mockReturnValue({
        sort: vi.fn().mockResolvedValue([readItem]),
      } as any);

      vi.spyOn(WireNotificationPrefModel, "findOne").mockResolvedValue({
        userId: "user_1",
        projectId: "proj_1",
        emailDelay: "15m",
      } as any);

      vi.spyOn(PmxWorkspaceMemberModel, "findOne").mockResolvedValue({
        userId: "user_1",
        projectId: "proj_1",
        notifyByEmail: true,
      } as any);

      vi.spyOn(UserModel, "findOne").mockResolvedValue({
        clerkId: "user_1",
        email: "user1@example.com",
      } as any);

      // lastReadAt is AFTER the message was sent
      vi.spyOn(WireConversationModel, "find").mockResolvedValue([
        {
          _id: "conv_1",
          members: [{ userId: "user_1", lastReadAt: new Date(now.getTime() - 5 * 60 * 1000) }],
        },
      ] as any);

      const updateOneSpy = vi.spyOn(WireQueuedEmailNotificationModel, "updateOne").mockResolvedValue({} as any);
      const mailMock = vi.fn().mockResolvedValue(undefined);
      setCustomMailSender(mailMock);

      const sentCount = await processPendingEmailBatches();

      expect(sentCount).toBe(0);
      expect(mailMock).not.toHaveBeenCalled();
      expect(updateOneSpy).toHaveBeenCalledWith(
        { _id: "q1" },
        { $set: { isCancelled: true } }
      );
    });
  });
});
