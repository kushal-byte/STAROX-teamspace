import crypto from "crypto";
import { env } from "../config/env";
import {
  WireQueuedEmailNotificationModel,
  IWireQueuedEmailNotification,
  WireConversationModel,
  WireNotificationPrefModel,
} from "../models/WireModel";
import { UserModel } from "../models/User";
import { PmxWorkspaceMemberModel, PmxUnderstandingModel } from "../models/Pmx";
import { sendWireDigestEmail, WireDigestEmailInput, WireDigestItem } from "./mail";

// Signs unsubscribe links. Derived from CLERK_SECRET_KEY, the same way
// gridFileStorage.ts derives its file-link key, so there is no default secret.
const TOKEN_SECRET = crypto.createHmac("sha256", "starox-wire-unsubscribe").update(env.CLERK_SECRET_KEY).digest();

export function generateUnsubscribeToken(userId: string, projectId: string): string {
  const payload = `${userId}:${projectId}`;
  const sig = crypto.createHmac("sha256", TOKEN_SECRET).update(payload).digest("hex");
  return Buffer.from(`${payload}:${sig}`).toString("base64url");
}

export function verifyUnsubscribeToken(token: string): { userId: string; projectId: string } | null {
  try {
    const raw = Buffer.from(token, "base64url").toString("utf8");
    const parts = raw.split(":");
    if (parts.length !== 3) return null;
    const [userId, projectId, sig] = parts;
    const expectedSig = crypto.createHmac("sha256", TOKEN_SECRET).update(`${userId}:${projectId}`).digest("hex");
    if (sig === expectedSig) {
      return { userId, projectId };
    }
    return null;
  } catch {
    return null;
  }
}

export interface QueueEmailNotificationInput {
  userId: string;
  projectId: string;
  conversationId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  conversationName: string;
  conversationType: "channel" | "dm";
  snippet: string;
  delay?: "15m" | "1h" | "daily" | "off";
}

export function getDelayMilliseconds(delay?: "15m" | "1h" | "daily" | "off"): number | null {
  if (delay === "off") return null;
  switch (delay) {
    case "1h":
      return 60 * 60 * 1000;
    case "daily":
      return 24 * 60 * 60 * 1000;
    case "15m":
    default:
      return 15 * 60 * 1000;
  }
}

export async function queueEmailNotification(input: QueueEmailNotificationInput) {
  const delayMs = getDelayMilliseconds(input.delay);
  if (delayMs === null) return null;

  const scheduledSendAt = new Date(Date.now() + delayMs);
  return await WireQueuedEmailNotificationModel.create({
    userId: input.userId,
    projectId: input.projectId,
    conversationId: input.conversationId,
    messageId: input.messageId,
    senderId: input.senderId,
    senderName: input.senderName,
    conversationName: input.conversationName,
    conversationType: input.conversationType,
    snippet: input.snippet.slice(0, 140),
    scheduledSendAt,
    isSent: false,
    isCancelled: false,
  });
}

export async function cancelPendingEmailsForConversation(userId: string, conversationId: string) {
  return await WireQueuedEmailNotificationModel.updateMany(
    {
      userId,
      conversationId,
      isSent: false,
      isCancelled: false,
    },
    {
      $set: { isCancelled: true },
    }
  );
}

type MailSender = (input: WireDigestEmailInput) => Promise<void>;
let customMailSender: MailSender | null = null;

export function setCustomMailSender(sender: MailSender | null) {
  customMailSender = sender;
}

export async function processPendingEmailBatches(): Promise<number> {
  const now = new Date();
  const pendingItems = await WireQueuedEmailNotificationModel.find({
    isSent: false,
    isCancelled: false,
    scheduledSendAt: { $lte: now },
  }).sort({ createdAt: 1 });

  if (pendingItems.length === 0) return 0;

  // Group by (userId, projectId)
  const groups = new Map<string, IWireQueuedEmailNotification[]>();
  for (const item of pendingItems) {
    const key = `${item.userId}::${item.projectId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }

  let totalEmailsSent = 0;

  for (const [key, items] of groups.entries()) {
    const [userId, projectId] = key.split("::");

    // Check user preference
    const pref = await WireNotificationPrefModel.findOne({ userId, projectId });
    if (pref?.emailDelay === "off") {
      await WireQueuedEmailNotificationModel.updateMany(
        { _id: { $in: items.map((i) => i._id) } },
        { $set: { isCancelled: true } }
      );
      continue;
    }

    // Check workspace member or user email
    const member = await PmxWorkspaceMemberModel.findOne({ projectId, userId });
    if (member && member.notifyByEmail === false) {
      await WireQueuedEmailNotificationModel.updateMany(
        { _id: { $in: items.map((i) => i._id) } },
        { $set: { isCancelled: true } }
      );
      continue;
    }

    const user = await UserModel.findOne({ clerkId: userId });
    const toEmail = user?.email;
    if (!toEmail) {
      await WireQueuedEmailNotificationModel.updateMany(
        { _id: { $in: items.map((i) => i._id) } },
        { $set: { isCancelled: true } }
      );
      continue;
    }

    const recipientName = [user?.firstName, user?.lastName].filter(Boolean).join(" ") || user?.username || "there";

    // Verify which items are actually still unread
    const unreadItems: IWireQueuedEmailNotification[] = [];
    const convIds = Array.from(new Set(items.map((i) => i.conversationId)));
    const convs = await WireConversationModel.find({ _id: { $in: convIds } });
    const convMap = new Map(convs.map((c) => [c._id.toString(), c]));

    for (const item of items) {
      const conv = convMap.get(item.conversationId);
      if (conv) {
        const mem = conv.members?.find((m: any) => m.userId === userId);
        if (mem?.lastReadAt && mem.lastReadAt >= item.createdAt) {
          // Already read in-app!
          await WireQueuedEmailNotificationModel.updateOne(
            { _id: item._id },
            { $set: { isCancelled: true } }
          );
          continue;
        }
      }
      unreadItems.push(item);
    }

    if (unreadItems.length === 0) continue;

    // Workspace name
    const understanding = await PmxUnderstandingModel.findOne({ projectId, isDeleted: false });
    const workspaceName = understanding?.productSummary?.name || "your workspace";

    // Build digest email items
    const digestItems: WireDigestItem[] = unreadItems.map((item) => ({
      senderName: item.senderName,
      conversationName: item.conversationName,
      conversationType: item.conversationType,
      snippet: item.snippet,
      openUrl: `${env.FRONTEND_ORIGIN}/pmx/wire/${item.conversationType}/${item.conversationId}`,
    }));

    const unsubscribeToken = generateUnsubscribeToken(userId, projectId);
    const unsubscribeUrl = `${env.FRONTEND_ORIGIN}/api/pmx/wire/notifications/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`;
    const settingsUrl = `${env.FRONTEND_ORIGIN}/pmx/wire`;

    try {
      const mailInput: WireDigestEmailInput = {
        toEmail,
        recipientName,
        workspaceName,
        items: digestItems,
        unsubscribeUrl,
        settingsUrl,
      };

      if (customMailSender) {
        await customMailSender(mailInput);
      } else {
        await sendWireDigestEmail(mailInput);
      }

      const itemIds = unreadItems.map((i) => i._id);
      await WireQueuedEmailNotificationModel.updateMany(
        { _id: { $in: itemIds } },
        { $set: { isSent: true, sentAt: new Date() } }
      );
      totalEmailsSent++;
    } catch (err) {
      console.error(`[WireEmailBatch] Failed sending digest to ${toEmail}:`, err);
    }
  }

  return totalEmailsSent;
}

let batchWorkerTimer: NodeJS.Timeout | null = null;

export function startEmailBatchWorker(intervalMs = 60_000) {
  if (batchWorkerTimer) return;
  batchWorkerTimer = setInterval(() => {
    processPendingEmailBatches().catch((err) => {
      console.error("[WireEmailBatch] Worker tick error:", err);
    });
  }, intervalMs);
  batchWorkerTimer.unref();
}

