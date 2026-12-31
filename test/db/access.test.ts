/**
 * Every API route, called twice: with no sign-in at all, and by someone who is
 * signed in but not a member of the workspace. A new route that forgets either
 * check fails here. PUBLIC_ROUTES and OWN_DATA_ROUTES are the reviewed
 * exceptions; keep them short.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// Swaps only token checking. No header means "not signed in", which goes
// through the real middleware.
vi.mock("../../backend/src/middleware/auth", async (importOriginal) => {
  const real: any = await importOriginal();
  return {
    ...real,
    authMiddleware: (req: any, res: any, next: any) => {
      const id = req.headers["x-test-user"];
      if (!id) return real.authMiddleware(req, res, next);
      req.userId = String(id);
      next();
    },
  };
});

import { app } from "../../backend/src/app";
import * as M from "../../backend/src/models/Pmx";
import * as W from "../../backend/src/models/WireModel";
import { dbAvailable, scoped, useDatabase } from "./helpers";

/** Open to anyone by design: health, provider callbacks, and pages reached with a secret token. */
const PUBLIC_ROUTES = new Set([
  "GET /health/",
  "GET /api/pmx/github/callback",
  "GET /api/pmx/composio/callback",
  "POST /api/pmx/composio/webhook",
  "GET /api/pmx/wire/files/:fileId",
  "GET /api/pmx-invite/:token",
  "GET /api/pmx-invite-email/:token",
  ...["GET /public/portal/:token", "POST /public/portal/:token/vote", "GET /public/roadmap/:token", "GET /public/board/:token", "GET /public/widget/:token", "POST /public/widget/:token/submit"]
    .flatMap((r) => [r, r.replace(" ", " /api")]),
]);

/** Signed-in routes that only touch the caller's own rows, never the workspace they name. (POST save and POST scheduled do check it.) */
const OWN_DATA_ROUTES = /^(?!POST .*(\/save|\/scheduled)$)(GET|PUT|POST|DELETE) \/api\/(users\/|pmx\/(projects$|github\/|composio\/|imports\/|jira\/projects|invite-codes\/|invites\/email\/|invite\/:token|wire\/(status|dnd|push\/|slack\/channels|presence\/|messages\/:id\/save$|conversations\/:id\/scheduled$)))/;

type Route = { method: string; path: string };

/** Reads the routes Express actually has, so none can be missed. */
function listRoutes(): Route[] {
  const out: Route[] = [];
  const prefixOf = (layer: any) => {
    const m = layer.regexp.source.match(/^\^((?:\\\/[\w-]+)*)/);
    return m ? m[1].replace(/\\\//g, "/") : "";
  };
  const walk = (stack: any[], prefix: string) => {
    for (const layer of stack) {
      if (layer.route) {
        const paths = [layer.route.path].flat();
        for (const method of Object.keys(layer.route.methods)) for (const p of paths) out.push({ method: method.toUpperCase(), path: prefix + p });
      } else if (layer.name === "router") walk(layer.handle.stack, prefix + prefixOf(layer));
    }
  };
  walk((app as any)._router.stack, "");
  return out;
}

const d = dbAvailable ? describe : describe.skip;

d("route access", () => {
  const project = scoped("access");
  const [owner, outsider] = ["owner", "outsider"].map(scoped);
  useDatabase([...Object.values(M), ...Object.values(W)]
    .filter((m: any) => m?.schema?.path?.("projectId"))
    .map((model: any) => ({ model, field: "projectId" })));

  let server: Server;
  let base = "";
  const ids: Record<string, string> = {};
  const routes = listRoutes();

  beforeAll(async () => {
    if (!dbAvailable) return;
    const p = { projectId: project };
    await M.PmxUnderstandingModel.create({ ...p, userId: owner, workspaceName: "Private", productSummary: { name: "Private" } } as any);
    await M.PmxWorkspaceMemberModel.create({ ...p, userId: owner, role: "owner" });
    const insert = async (model: any, over: object) => String((await model.collection.insertOne({ ...p, createdBy: owner, isDeleted: false, ...over })).insertedId);
    ids.task = await insert(M.PmxExecutionTaskModel, { title: "Secret task", description: "x", key: "SEC-1", status: "todo", comments: [], attachments: [], linkedWireConversationIds: [] });
    ids.sprint = await insert(M.PmxSprintModel, { name: "Secret sprint", status: "planned" });
    ids.milestone = await insert(M.PmxMilestoneModel, { name: "Secret milestone" });
    ids.column = await insert(M.PmxBoardColumnModel, { name: "To do", category: "todo" });
    ids.conversation = await insert(W.WireConversationModel, { type: "channel", name: "secret", visibility: "public", members: [{ userId: owner }] });
    ids.message = await insert(W.WireMessageModel, { conversationId: ids.conversation, senderId: owner, body: "secret", attachments: [], links: [], reactions: [], mentions: [] });
    ids.meeting = await insert(W.WireMeetingModel, { title: "Secret", provider: "jitsi", joinUrl: "https://example.test", startAt: new Date() });
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { if (server) await new Promise((r) => server.close(r)); });

  const other = String(new mongoose.Types.ObjectId());
  const urlFor = (path: string) => {
    const own = (kind: string) => ids[kind] || other;
    const main = /\/tasks\//.test(path) ? "task" : /\/sprints\//.test(path) ? "sprint" : /^\/api\/pmx\/milestones\//.test(path) ? "milestone" : /^\/api\/pmx\/board\/columns/.test(path) ? "column"
      : /wire\/conversations\//.test(path) ? "conversation" : /wire\/messages\//.test(path) ? "message" : /wire\/meetings\//.test(path) ? "meeting" : "";
    const url = path.replace(":projectId", project).replace(":id", own(main)).replace(":messageId", own("message")).replace(/:\w+/g, other);
    return `${base}${url}?projectId=${project}&repo=acme/app`;
  };
  const call = async (r: Route, user?: string) => {
    const res = await fetch(urlFor(r.path), {
      method: r.method,
      headers: { "Content-Type": "application/json", ...(user ? { "x-test-user": user } : {}) },
      body: r.method === "GET" ? undefined : JSON.stringify({ projectId: project, name: "x", title: "x", body: "x", type: "x", taskId: ids.task }),
      redirect: "manual",
    });
    return { status: res.status, text: await res.text() };
  };
  const name = (r: Route) => `${r.method} ${r.path}`;

  it("finds the whole API", () => { expect(routes.length).toBeGreaterThan(200); });

  it("refuses every request without a sign-in, except the public ones", async () => {
    const open: string[] = [];
    for (const r of routes) if (!PUBLIC_ROUTES.has(name(r)) && (await call(r)).status !== 401) open.push(name(r));
    expect(open).toEqual([]);
  }, 60_000);

  it("refuses people outside the workspace", async () => {
    const leaks: string[] = [];
    for (const r of routes) {
      if (PUBLIC_ROUTES.has(name(r)) || OWN_DATA_ROUTES.test(name(r))) continue;
      const { status, text } = await call(r, outsider);
      if (status < 400 || /secret/i.test(text)) leaks.push(`${name(r)} -> ${status}`);
    }
    expect(leaks).toEqual([]);
    // Nothing was changed on the way.
    expect(await M.PmxExecutionTaskModel.collection.countDocuments({ projectId: project, title: "Secret task", isDeleted: false })).toBe(1);
    expect(await M.PmxWorkspaceMemberModel.countDocuments({ projectId: project })).toBe(1);
  }, 60_000);
});
