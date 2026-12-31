import { PmxNotificationModel, IPmxNotification } from "../models/Pmx";
import { broadcastToUser } from "./wireHub";

export interface NotifyUserInput {
  projectId: string;
  userId: string;
  type: IPmxNotification["type"];
  title: string;
  body: string;
  link?: string;
  entityType?: string;
  entityId?: string;
}

// Creates one notification row. Email is a deliberately separate, explicit
// call at the route layer (see sendFormAssignedEmail) — this function only
// ever writes the in-app notification, never sends mail itself, so a caller
// can't accidentally double-notify by composing the two.
export async function notifyUser(input: NotifyUserInput): Promise<void> {
  await PmxNotificationModel.create({
    projectId: input.projectId,
    userId: input.userId,
    type: input.type,
    title: input.title,
    body: input.body,
    link: input.link,
    entityType: input.entityType,
    entityId: input.entityId,
  });
  // Bell updates live instead of waiting for its 30s poll.
  broadcastToUser(input.userId, { type: "pmx:notification", projectId: input.projectId });
}

export async function notifyUsers(userIds: string[], input: Omit<NotifyUserInput, "userId">): Promise<void> {
  const unique = [...new Set(userIds)];
  await Promise.all(unique.map((userId) => notifyUser({ ...input, userId })));
}
