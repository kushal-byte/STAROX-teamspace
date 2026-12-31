/**
 * Wire end to end against the real app and a real database: every kind of
 * conversation, message actions, who may see what, and the "Share a STAROX
 * item" picker. Only sign-in is faked (a test header).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

vi.mock("../../backend/src/middleware/auth", async (importOriginal) => {
  const real: any = await importOriginal();
  const fake = (req: any, res: any, next: any) => {
    const id = req.headers["x-test-user"];
    if (!id) return res.status(401).json({ success: false, error: "Unauthorized" });
    req.userId = String(id);
    next();
  };
  return { ...real, authMiddleware: fake, optionalAuth: fake };
});

import { app } from "../../backend/src/app";
import * as M from "../../backend/src/models/Pmx";
import * as W from "../../backend/src/models/WireModel";
import { sendDueScheduledMessages } from "../../backend/src/services/wireScheduler";
import { dbAvailable, scoped, useDatabase } from "./helpers";

const d = dbAvailable ? describe : describe.skip;

d("Wire routes", () => {
  useDatabase([
    ...[M.PmxWorkspaceMemberModel, M.PmxUnderstandingModel, M.PmxNotificationModel, M.PmxExecutionTaskModel, M.PmxSprintModel, M.PmxFeatureModel, M.PmxInsightModel, M.PmxObjectiveModel,
      M.PmxReleaseModel, M.PmxMilestoneModel, M.PmxFormSubmissionModel, M.PmxDashboardModel, M.PmxInputModel,
      W.WireConversationModel, W.WireMessageModel, W.WireSavedItemModel, W.WireScheduledMessageModel, W.WireNotificationPrefModel, W.WireUserGroupModel, W.WireMeetingModel, W.WireSlackChannelLinkModel,
    ].map((model: any) => ({ model, field: "projectId" })),
  ]);

  const project = scoped("wire");
  const [owner, member, viewer, outsider] = ["owner", "member", "viewer", "outsider"].map(scoped);
  let server: Server;
  let base = "";
  let channel = "";
  const call = async (method: string, path: string, user?: string, body?: unknown) => {
    const res = await fetch(`${base}/api/pmx/wire${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(user ? { "x-test-user": user } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  };
  const say = async (conv: string, body: string, user = owner, extra: object = {}) =>
    (await call("POST", `/conversations/${conv}/messages`, user, { body, ...extra })).body.data;

  beforeAll(async () => {
    if (!dbAvailable) return;
    await M.PmxUnderstandingModel.collection.insertOne({ projectId: project, userId: owner, workspaceName: project, isDeleted: false } as any);
    await M.PmxWorkspaceMemberModel.create([
      { projectId: project, userId: owner, role: "owner" },
      { projectId: project, userId: member, role: "member" },
      { projectId: project, userId: viewer, role: "viewer" },
    ]);
    // Nobody in this test should ever have an email queued.
    await W.WireNotificationPrefModel.create([owner, member, viewer].map((userId) => ({ projectId: project, userId, emailDelay: "off" })));
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    channel = (await call("POST", `/projects/${project}/channels`, owner, { name: "general" })).body.data._id;
  });
  afterAll(async () => { if (server) await new Promise((r) => server.close(r)); });

  describe("messages", () => {
    it("sends, edits, reacts, threads, pins, saves, searches and deletes", async () => {
      const m = await say(channel, "Launch is on friday");
      expect((await call("GET", `/conversations/${channel}/messages`, member)).status).toBe(200);
      expect((await call("PUT", `/messages/${m._id}`, owner, { body: "Launch is on monday" })).body.data).toMatchObject({ body: "Launch is on monday", isEdited: true });
      expect((await call("PUT", `/messages/${m._id}`, member, { body: "hacked" })).status).toBe(403);
      expect((await call("POST", `/messages/${m._id}/reactions`, member, { emoji: "🎉" })).body.data[0].userIds).toEqual([member]);
      expect((await call("POST", `/messages/${m._id}/reactions`, member, { emoji: "🎉" })).body.data).toEqual([]);
      const reply = await say(channel, "Great", member, { parentMessageId: m._id });
      expect((await call("GET", `/messages/${m._id}/thread`, owner)).body.data.replies).toHaveLength(1);
      await call("POST", `/messages/${m._id}/pin`, owner, {});
      expect((await call("GET", `/conversations/${channel}/pins`, member)).body.data.map((p: any) => p._id)).toEqual([m._id]);
      expect((await call("POST", `/messages/${m._id}/save`, member, {})).status).toBe(200);
      expect((await call("GET", `/projects/${project}/saved`, member)).body.data).toHaveLength(1);
      expect((await call("GET", `/projects/${project}/search?q=${encodeURIComponent("in:general monday")}`, member)).body.data).toHaveLength(1);
      expect((await call("GET", `/projects/${project}/threads`, owner)).status).toBe(200);
      expect((await call("GET", `/projects/${project}/activity`, owner)).status).toBe(200);
      await call("DELETE", `/messages/${reply._id}`, member);
      expect((await call("GET", `/messages/${m._id}/thread`, owner)).body.data.replies).toHaveLength(0);
      await vi.waitFor(async () => expect((await W.WireMessageModel.findById(m._id))!.replyCount).toBe(0));
    });

    it("counts unread until read, and can be marked unread", async () => {
      await call("POST", `/conversations/${channel}/read`, member);
      await say(channel, "New for you", owner, { mentions: [member] });
      expect((await call("GET", `/projects/${project}/unread-summary`, member)).body.data).toEqual({ unreadConversations: 1, mentions: 1 });
      await call("POST", `/conversations/${channel}/read`, member);
      expect((await call("GET", `/projects/${project}/unread-summary`, member)).body.data.unreadConversations).toBe(0);
    });

    it("schedules and cancels a message", async () => {
      const sendAt = new Date(Date.now() + 3600_000).toISOString();
      const made = await call("POST", `/conversations/${channel}/scheduled`, owner, { body: "Later", sendAt });
      expect(made.status).toBe(200);
      expect((await call("GET", `/conversations/${channel}/scheduled`, owner)).body.data).toHaveLength(1);
      expect((await call("DELETE", `/scheduled/${made.body.data._id}`, owner)).status).toBe(200);
      expect((await call("GET", `/conversations/${channel}/scheduled`, owner)).body.data).toHaveLength(0);
    });

    it("a viewer reads but cannot post", async () => {
      expect((await call("GET", `/conversations/${channel}/messages`, viewer)).status).toBe(200);
      expect((await call("POST", `/conversations/${channel}/messages`, viewer, { body: "hi" })).status).toBe(403);
      expect((await call("POST", `/projects/${project}/channels`, viewer, { name: "x" })).status).toBe(403);
    });
  });

  describe("conversations, files and meetings", () => {
    it("runs a private channel: add, leave, rename, star, mute, archive", async () => {
      const c = (await call("POST", `/projects/${project}/channels`, owner, { name: "secret", visibility: "private" })).body.data;
      expect((await call("GET", `/conversations/${c._id}`, member)).status).toBe(404);
      expect((await call("POST", `/conversations/${c._id}/members`, owner, { userId: outsider })).status).toBe(400);
      expect((await call("POST", `/conversations/${c._id}/members`, owner, { userId: member })).status).toBe(200);
      expect((await call("GET", `/conversations/${c._id}`, member)).status).toBe(200);
      expect((await call("PUT", `/conversations/${c._id}`, owner, { name: "secret-2" })).body.data.name).toBe("secret-2");
      expect((await call("POST", `/conversations/${c._id}/star`, member)).status).toBe(200);
      expect((await call("POST", `/conversations/${c._id}/mute`, member)).status).toBe(200);
      expect((await call("DELETE", `/conversations/${c._id}/members/${member}`, member)).status).toBe(200);
      expect((await call("GET", `/conversations/${c._id}`, member)).status).toBe(404);
      expect((await call("POST", `/conversations/${c._id}/archive`, owner)).body.data.isArchived).toBe(true);
    });
    it("makes a group", async () => {
      const g = await call("POST", `/projects/${project}/group`, owner, { name: "Trio", memberUserIds: [member, viewer], memberIds: [member, viewer], userIds: [member, viewer] });
      expect(g.status).toBe(200);
      expect(g.body.data.members).toHaveLength(3);
    });
    it("uploads a file, serves it only with its signature", async () => {
      const form = new FormData();
      form.append("file", new Blob(["hello wire"], { type: "text/plain" }), "notes.txt");
      const up = await fetch(`${base}/api/pmx/wire/conversations/${channel}/attachments`, { method: "POST", headers: { "x-test-user": owner }, body: form });
      const attachment = ((await up.json()) as any).data;
      expect(attachment).toMatchObject({ filename: "notes.txt", size: 10 });
      const m = await say(channel, "", owner, { attachment });
      expect(m.attachments[0].filename).toBe("notes.txt");
      expect(await (await fetch(attachment.url)).text()).toBe("hello wire");
      expect((await fetch(attachment.url.split("?")[0])).status).toBe(403);
      expect((await call("GET", `/conversations/${channel}/files`, member)).body.data).toHaveLength(1);
    });
    it("schedules a meeting and shares it as a card", async () => {
      const startAt = new Date(Date.now() + 86400_000).toISOString();
      const made = await call("POST", `/projects/${project}/meetings`, owner, { title: "Standup", provider: "jitsi", startAt, durationMin: 15 });
      expect(made.status).toBeLessThan(300);
      const id = made.body.data._id;
      expect((await call("GET", `/projects/${project}/meetings`, member)).status).toBe(200);
      expect((await call("POST", `/meetings/${id}/share`, owner, { conversationId: channel })).status).toBe(200);
      const messages = (await call("GET", `/conversations/${channel}/messages`, member)).body.data;
      expect(JSON.stringify(messages)).toContain('"kind":"meeting"');
    });
    it("Slack bring-in lists links and refuses people outside", async () => {
      expect((await call("GET", `/projects/${project}/slack/links`, member)).body.data).toEqual([]);
      expect((await call("GET", `/projects/${project}/slack/links`, outsider)).status).toBe(403);
      expect((await call("POST", `/projects/${project}/slack/import`, owner, { items: [] })).status).toBe(400);
      expect((await call("POST", `/projects/${project}/slack/import`, viewer, { items: [{ slackChannelId: "C1" }] })).status).toBe(403);
    });
  });

  describe("Slack links and scheduled messages respect who can see a chat", () => {
    it("a teammate outside a private channel can't see, make, change or remove its Slack link", async () => {
      const secret = (await call("POST", `/projects/${project}/channels`, owner, { name: "board-only", visibility: "private" })).body.data._id;
      await W.WireSlackChannelLinkModel.collection.insertOne({ projectId: project, conversationId: secret, slackChannelId: scoped("C"), slackChannelName: "board", pushEnabled: true, triggerInstanceIds: [], syncUserId: owner, connectedAccountId: "ca_test" } as any);
      const path = `/conversations/${secret}/slack`;
      expect((await call("GET", path, member)).status).toBe(404);
      expect((await call("POST", path, member, { slackChannelId: "C-mine" })).status).toBe(404);
      expect((await call("PATCH", path, member, { pushEnabled: false })).status).toBe(404);
      expect((await call("POST", `${path}/sync`, member)).status).toBe(404);
      expect((await call("DELETE", path, member)).status).toBe(404);
      const ids = async (u: string) => (await call("GET", `/projects/${project}/slack/links`, u)).body.data.map((l: any) => l.conversationId);
      expect(await ids(member)).not.toContain(secret);
      expect(await ids(owner)).toContain(secret);
      expect((await call("PATCH", path, owner, { pushEnabled: false })).body.data.pushEnabled).toBe(false);
      expect((await call("DELETE", path, owner)).status).toBe(200);
      expect(await ids(owner)).not.toContain(secret);
    });
    it("sends a due message, but not for someone who has left the workspace", async () => {
      const left = scoped("left");
      const due = { projectId: project, conversationId: channel, sendAt: new Date(Date.now() - 1000), status: "pending", mentions: [] };
      const [ok, gone] = await W.WireScheduledMessageModel.create([{ ...due, senderId: owner, body: "on time" }, { ...due, senderId: left, body: "from a leaver" }]);
      await sendDueScheduledMessages(new Date());
      const bodies = (await call("GET", `/conversations/${channel}/messages`, owner)).body.data.map((m: any) => m.body);
      expect(bodies).toContain("on time");
      expect(bodies).not.toContain("from a leaver");
      expect((await W.WireScheduledMessageModel.findById(ok._id))!.status).toBe("sent");
      expect((await W.WireScheduledMessageModel.findById(gone._id))!.status).toBe("failed");
    });
  });

  describe("privacy", () => {
    it("people outside the workspace see nothing, even with a public channel's id", async () => {
      const m = await say(channel, "Internal only");
      for (const path of [`/conversations/${channel}`, `/conversations/${channel}/messages`, `/conversations/${channel}/pins`, `/conversations/${channel}/files`, `/conversations/${channel}/links`, `/messages/${m._id}/thread`]) {
        expect((await call("GET", path, outsider)).status, path).toBe(404);
      }
      expect((await call("POST", `/conversations/${channel}/read`, outsider)).status).toBe(404);
      expect((await call("GET", `/projects/${project}/conversations`, outsider)).status).toBe(403);
      expect((await call("GET", `/projects/${project}/shareable`, outsider)).status).toBe(403);
      expect((await call("GET", `/conversations/${channel}`)).status).toBe(401);
    });

    it("a direct message is closed to everyone else in the workspace", async () => {
      const dm = (await call("POST", `/projects/${project}/dm`, owner, { targetUserId: viewer })).body.data;
      expect((await call("POST", `/projects/${project}/dm`, owner, { targetUserId: viewer })).body.data._id).toBe(dm._id);
      const m = await say(dm._id, "Between us");
      expect((await call("GET", `/conversations/${dm._id}/messages`, member)).status).toBe(404);
      expect((await call("DELETE", `/messages/${m._id}`, member)).status).toBe(404);
      expect((await call("POST", `/messages/${m._id}/reactions`, member, { emoji: "👀" })).status).toBe(404);
      expect((await call("GET", `/projects/${project}/search?q=Between`, member)).body.data).toHaveLength(0);
      expect((await call("GET", `/conversations/${dm._id}/messages`, viewer)).status).toBe(200);
    });
  });

  describe("bringing Ops items into a chat", () => {
    const ITEMS: Record<string, string> = {
      task: "Task Ant", sprint: "Sprint Bee", milestone: "Milestone Cat", release: "Release Dog", feature: "Feature Eel", objective: "Goal Fox",
      feedback: "Feedback Gnu", form: "Form Ibis", dashboard: "Dashboard Jay",
    };
    const shareable = async (user = owner, q = "") => (await call("GET", `/projects/${project}/shareable?q=${encodeURIComponent(q)}`, user)).body.data.items as any[];

    beforeAll(async () => {
      if (!dbAvailable) return;
      const p = { projectId: project };
      const T = ITEMS;
      await M.PmxExecutionTaskModel.collection.insertOne({ ...p, title: T.task, key: "WIRE-1", status: "todo", priority: "high", isDeleted: false, updatedAt: new Date() } as any);
      await M.PmxSprintModel.collection.insertOne({ ...p, name: T.sprint, status: "active", isDeleted: false } as any);
      await M.PmxMilestoneModel.create({ ...p, name: T.milestone, targetDate: new Date(), createdBy: owner });
      await M.PmxReleaseModel.create({ ...p, name: T.release, createdBy: owner });
      await M.PmxFeatureModel.create({ ...p, title: T.feature, roadmapColumn: "now", createdBy: owner });
      await M.PmxObjectiveModel.create({ ...p, name: T.objective, createdBy: owner });
      await M.PmxInsightModel.create({ ...p, rawText: T.feedback, createdBy: owner });
      await M.PmxFormSubmissionModel.create({ ...p, userId: owner, submitterName: "Sam", type: "bug", title: T.form });
      await M.PmxDashboardModel.create([{ ...p, name: T.dashboard, ownerId: owner, isShared: true }, { ...p, name: "Someone's own dashboard", ownerId: member }]);
    });

    it.each(Object.entries(ITEMS))("offers, posts and links a %s", async (kind, title) => {
      const item = (await shareable()).find((i) => i.title === title);
      expect(item, title).toMatchObject({ kind });
      expect(item.url).toMatch(/^\/pmx\//);
      const { group: _group, ...sharedRef } = item;
      const sent = await call("POST", `/conversations/${channel}/messages`, owner, { body: "", sharedRef });
      expect(sent.status).toBe(200);
      expect(sent.body.data.sharedRef).toMatchObject({ kind, title });
    });

    it("searches everything at once, and treats symbols as text", async () => {
      expect((await shareable(owner, "gnu")).map((i) => i.kind)).toEqual(["feedback"]);
      expect((await shareable(owner, "WIRE-1")).map((i) => i.title)).toEqual([ITEMS.task]);
      expect(await shareable(owner, ".*(")).toEqual([]);
    });
    it("hides what the person can't open themselves", async () => {
      const titles = (await shareable()).map((i) => i.title);
      expect(titles).not.toContain("Someone's own dashboard");
      const forMember = (await shareable(member)).map((i) => i.kind);
      expect(forMember).toContain("task");
    });
    it("refuses a card that isn't a real STAROX link", async () => {
      const post = (sharedRef: object) => call("POST", `/conversations/${channel}/messages`, owner, { body: "", sharedRef });
      expect((await post({ kind: "task", refId: "1", title: "x", url: "https://evil.example" })).status).toBe(400);
      expect((await post({ kind: "nonsense", refId: "1", title: "x", url: "/pmx/ops/board" })).status).toBe(400);
    });
  });
});
