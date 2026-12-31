import webpush from "web-push";
import { WirePushSubscriptionModel } from "../models/WireModel.js";

export function getVapidPublicKey(): string {
  return process.env.VAPID_PUBLIC_KEY || "";
}

// Browser push is off until you set your own key pair:
//   npx web-push generate-vapid-keys
export function initWebPush() {
  const publicKey = getVapidPublicKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return;
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
  } catch (err) {
    console.error("[WirePush] Failed to set VAPID details:", err);
  }
}

// Auto-initialize VAPID configuration
initWebPush();

export interface WirePushPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data: {
    url: string;
    conversationId: string;
    messageId?: string;
    projectId: string;
  };
}

export type PushSender = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payloadString: string
) => Promise<any>;

let customPushSender: PushSender | null = null;

export function setCustomPushSender(sender: PushSender | null) {
  customPushSender = sender;
}

export async function sendPushToSubscription(
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: WirePushPayload
): Promise<boolean> {
  try {
    if (customPushSender) {
      await customPushSender(subscription, JSON.stringify(payload));
    } else {
      await webpush.sendNotification(subscription, JSON.stringify(payload));
    }
    return true;
  } catch (err: any) {
    // 404 or 410 indicates the push token expired or user unregistered
    if (err?.statusCode === 404 || err?.statusCode === 410) {
      WirePushSubscriptionModel.deleteOne({ endpoint: subscription.endpoint }).catch(() => {});
    }
    return false;
  }
}

export async function dispatchPushToUser(
  userId: string,
  projectId: string,
  payload: WirePushPayload
): Promise<number> {
  try {
    const subs = await WirePushSubscriptionModel.find({ userId, projectId });
    if (!subs.length) return 0;

    const results = await Promise.all(
      subs.map((s) =>
        sendPushToSubscription(
          {
            endpoint: s.endpoint,
            keys: {
              p256dh: s.keys.p256dh,
              auth: s.keys.auth,
            },
          },
          payload
        )
      )
    );

    return results.filter(Boolean).length;
  } catch (err) {
    console.error("[WirePush] dispatchPushToUser failed:", err);
    return 0;
  }
}
