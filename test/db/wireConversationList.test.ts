/**
 * GET /pmx/wire/projects/:projectId/conversations — unread counts, mention
 * flags and last-message previews, computed by two grouped queries for the
 * whole list. Runs against a real mongod because the logic is the queries.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { WireConversationModel, WireMessageModel } from "../../backend/src/models/WireModel";
import { dbAvailable, useDatabase, scoped } from "./helpers";

const d = dbAvailable ? describe : describe.skip;

d("Wire conversation list", () => {
  useDatabase([
    { model: WireConversationModel, field: "projectId" },
    { model: WireMessageModel, field: "projectId" },
  ]);

  let handler: (req: any, res: any, next: any) => Promise<void>;

  beforeAll(async () => {
    const { wireRouter } = await import("../../backend/src/workspaces/pmx/routes/wire");
    const layer = (wireRouter.stack as any[]).find(
      (l) => l.route?.path === "/pmx/wire/projects/:projectId/conversations" && l.route?.methods?.get
    );
    handler = layer.route.stack[layer.route.stack.length - 1].handle;
  }, 120_000);

  const run = async (projectId: string, userId: string) => {
    let body: any;
    let error: any;
    const res = { json: (b: any) => { body = b; }, status() { return res; } };
    await handler({ params: { projectId }, userId }, res, (e: any) => { error = e; });
    if (error) throw error;
    return body.data as any[];
  };

  it("counts unread messages after lastReadAt, excludes own and deleted ones, and flags mentions", async () => {
    const projectId = scoped("wire_list");
    const me = "user_me";
    const readAt = new Date("2026-01-01T00:00:00Z");
    const later = (min: number) => new Date(readAt.getTime() + min * 60_000);

    const general = await WireConversationModel.create({
      projectId, type: "channel", name: "general", visibility: "public",
      members: [{ userId: me, joinedAt: readAt, lastReadAt: readAt }], createdBy: me,
    });
    const quiet = await WireConversationModel.create({
      projectId, type: "channel", name: "quiet", visibility: "public",
      members: [{ userId: me, joinedAt: readAt, lastReadAt: readAt }], createdBy: me,
    });
    const archived = await WireConversationModel.create({
      projectId, type: "channel", name: "old", visibility: "public", isArchived: true,
      members: [{ userId: me, joinedAt: readAt, lastReadAt: readAt }], createdBy: me,
    });

    const msg = (conv: any, senderId: string, createdAt: Date, extra: Record<string, unknown> = {}) =>
      ({ projectId, conversationId: conv._id.toString(), senderId, body: `m ${createdAt.toISOString()}`, createdAt, ...extra });

    await WireMessageModel.create([
      msg(general, "user_a", new Date(readAt.getTime() - 60_000)), // read already
      msg(general, "user_a", later(1)),                             // unread
      msg(general, "user_b", later(2), { mentions: [me] }),         // unread + mention
      msg(general, me, later(3)),                                   // own: not unread
      msg(general, "user_a", later(4), { isDeleted: true }),        // deleted: ignored
      msg(quiet, "user_a", new Date(readAt.getTime() - 120_000), { attachments: [{ id: "f1", filename: "a.png", url: "https://example.test/a.png", publicId: "f1", fileType: "image/png", size: 10 }] }),
      msg(archived, "user_a", later(5)),
    ]);

    const list = await run(projectId, me);
    const byName = Object.fromEntries(list.map((c) => [c.name, c]));

    expect(Object.keys(byName).sort()).toEqual(["general", "quiet"]);
    expect(byName.general.unreadCount).toBe(2);
    expect(byName.general.hasMention).toBe(true);
    expect(byName.general.lastMessage.senderId).toBe(me);
    expect(new Date(byName.general.lastMessage.createdAt).getTime()).toBe(later(3).getTime());

    expect(byName.quiet.unreadCount).toBe(0);
    expect(byName.quiet.hasMention).toBe(false);
    expect(byName.quiet.lastMessage.hasAttachment).toBe(true);
  });

  it("returns an empty list for a workspace with no conversations", async () => {
    expect(await run(scoped("wire_empty"), "user_me")).toEqual([]);
  });
});
