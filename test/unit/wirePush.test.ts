import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getVapidPublicKey,
  sendPushToSubscription,
  setCustomPushSender,
  WirePushPayload,
} from "../../backend/src/services/wirePush.js";
import { WirePushSubscriptionModel } from "../../backend/src/models/WireModel.js";

describe("wirePush — Web Push Notifications (R1.1)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setCustomPushSender(null);
  });

  afterEach(() => {
    setCustomPushSender(null);
  });

  it("provides a valid VAPID public key", () => {
    const key = getVapidPublicKey();
    expect(typeof key).toBe("string");
    expect(key.length).toBeGreaterThan(20);
  });

  it("successfully sends push notification when endpoint is valid", async () => {
    const senderMock = vi.fn().mockResolvedValue({});
    setCustomPushSender(senderMock);

    const sub = {
      endpoint: "https://fcm.googleapis.com/fcm/send/sample-token",
      keys: { p256dh: "key_p256dh", auth: "key_auth" },
    };
    const payload: WirePushPayload = {
      title: "STAROX Wire",
      body: "New message from Robert",
      data: {
        url: "/pmx/wire/channel/123",
        conversationId: "123",
        projectId: "proj_1",
      },
    };

    const success = await sendPushToSubscription(sub, payload);
    expect(success).toBe(true);
    expect(senderMock).toHaveBeenCalledWith(sub, JSON.stringify(payload));
  });

  it("handles expired subscriptions (HTTP 410) and cleans them up", async () => {
    const error410: any = new Error("Subscription expired");
    error410.statusCode = 410;
    const senderMock = vi.fn().mockRejectedValue(error410);
    setCustomPushSender(senderMock);

    const deleteSpy = vi.spyOn(WirePushSubscriptionModel, "deleteOne").mockReturnValue({ catch: vi.fn() } as any);

    const sub = {
      endpoint: "https://updates.push.services.mozilla.com/wpush/v2/expired",
      keys: { p256dh: "p256", auth: "auth" },
    };
    const payload: WirePushPayload = {
      title: "STAROX Wire",
      body: "Test message",
      data: { url: "/pmx/wire", conversationId: "c1", projectId: "p1" },
    };

    const success = await sendPushToSubscription(sub, payload);
    expect(success).toBe(false);
    expect(deleteSpy).toHaveBeenCalledWith({ endpoint: sub.endpoint });
  });
});
