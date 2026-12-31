// Background worker for time-based work that nothing else triggers:
//  - Wire scheduled messages (posted at sendAt, as their author)
//  - Wire "remind me" on saved messages (a notification at remindAt)
//  - Ops due-date automations (previously only ran when the manual
//    /automations/scheduler/check route was called)
// One process-wide timer; every pass claims its items atomically, so a second
// instance (or an overlapping pass) never sends the same thing twice.
import { WireConversationModel, WireMessageModel, WireSavedItemModel, WireScheduledMessageModel } from "../models/WireModel";
import { createWireMessage, fanOutNewMessage, loadVisibleConversation } from "../workspaces/pmx/routes/wire";
import { mirrorWireMessageToSlack } from "./slackWireSync";
import { notifyUser } from "./pmxNotifications";
import { runDueDatesAndScheduledAutomations } from "./opsAutomation";

const TICK_MS = 30_000;
const AUTOMATION_EVERY_MS = 15 * 60_000;
let timer: NodeJS.Timeout | null = null;
let running = false;
let lastAutomationRun = 0;

export async function sendDueScheduledMessages(now: Date) {
  for (let i = 0; i < 50; i++) {
    // Claim one due message at a time (pending -> sent) so it posts once.
    const item = await WireScheduledMessageModel.findOneAndUpdate(
      { status: "pending", sendAt: { $lte: now } },
      { $set: { status: "sent" } },
      { sort: { sendAt: 1 }, new: true }
    );
    if (!item) return;
    try {
      // Rechecked at send time: the sender may have left since scheduling it.
      const conv = await loadVisibleConversation(item.conversationId, item.senderId);
      if (!conv) throw new Error("conversation no longer available to the sender");
      const message = await createWireMessage(conv, {
        senderId: item.senderId,
        body: item.body,
        mentions: item.mentions,
        parentMessageId: item.parentMessageId,
      });
      fanOutNewMessage(conv, message, item.senderId);
      mirrorWireMessageToSlack(conv, message).catch(() => {});
      await WireScheduledMessageModel.updateOne({ _id: item._id }, { $set: { sentMessageId: message._id.toString() } });
    } catch (err: any) {
      await WireScheduledMessageModel.updateOne({ _id: item._id }, { $set: { status: "failed", error: String(err?.message || err) } });
      notifyUser({
        projectId: item.projectId,
        userId: item.senderId,
        type: "wire_scheduled_failed",
        title: "A scheduled message wasn't sent",
        body: item.body.slice(0, 140),
        link: `/pmx/wire/channel/${item.conversationId}`,
        entityType: "WireScheduledMessage",
        entityId: item._id.toString(),
      }).catch(() => {});
    }
  }
}

async function sendDueReminders(now: Date) {
  for (let i = 0; i < 100; i++) {
    const item = await WireSavedItemModel.findOneAndUpdate(
      { done: false, remindAt: { $lte: now }, remindedAt: { $exists: false } },
      { $set: { remindedAt: now } },
      { sort: { remindAt: 1 }, new: true }
    );
    if (!item) return;
    const message = await WireMessageModel.findById(item.messageId).lean();
    const conv = await WireConversationModel.findById(item.conversationId).lean();
    const where = conv ? (conv.type === "channel" ? `#${conv.name}` : "a direct message") : "Wire";
    const kind = conv?.type === "dm" ? "dm" : conv?.type === "group" ? "group" : "channel";
    await notifyUser({
      projectId: item.projectId,
      userId: item.userId,
      type: "wire_reminder",
      title: `Reminder: message in ${where}`,
      body: (message?.body || "A message you saved").slice(0, 160),
      link: `/pmx/wire/${kind}/${item.conversationId}?m=${item.messageId}`,
      entityType: "WireMessage",
      entityId: item.messageId,
    }).catch((err) => console.error("[WireScheduler] reminder notify failed:", err));
  }
}

async function tick() {
  if (running) return;
  running = true;
  const now = new Date();
  try {
    await sendDueScheduledMessages(now);
    await sendDueReminders(now);
    if (Date.now() - lastAutomationRun >= AUTOMATION_EVERY_MS) {
      lastAutomationRun = Date.now();
      await runDueDatesAndScheduledAutomations();
    }
  } catch (err) {
    console.error("[WireScheduler] pass failed:", err);
  } finally {
    running = false;
  }
}

export function startWireScheduler() {
  if (timer) return;
  timer = setInterval(() => void tick(), TICK_MS);
  // First pass shortly after boot, once the database is warm.
  setTimeout(() => void tick(), 5_000);
}
