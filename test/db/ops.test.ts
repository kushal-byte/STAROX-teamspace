/**
 * Ops end to end, against the real app and a real database. Only sign-in is
 * faked (a test header).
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
import { dbAvailable, scoped, useDatabase } from "./helpers";

const d = dbAvailable ? describe : describe.skip;

d("Ops", () => {
  useDatabase([
    ...[M.PmxWorkspaceMemberModel, M.PmxExecutionTaskModel, M.PmxTaskEventModel, M.PmxBoardColumnModel, M.PmxSprintModel, M.PmxTeamModel,
      M.PmxFeatureModel, M.PmxInsightModel, M.PmxObjectiveModel, M.PmxCustomerModel, M.PmxReleaseModel, M.PmxMilestoneModel,
      M.PmxFormSubmissionModel, M.PmxAutomationRuleModel,
    ].map((model) => ({ model, field: "projectId" })),
  ]);

  const project = scoped("ops");
  const [owner, member, viewer, outsider] = ["owner", "member", "viewer", "outsider"].map(scoped);
  let server: Server;
  let base = "";
  const call = async (method: string, path: string, user?: string, body?: unknown) => {
    const res = await fetch(`${base}/api/pmx${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(user ? { "x-test-user": user } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  };
  const add = async (title: string, over: object = {}, user = owner) =>
    (await call("POST", "/tasks", user, { projectId: project, title, description: title, assigneeUserId: owner, ...over })).body.data;
  const progress = async (user = owner) => (await call("GET", `/projects/${project}/ops-progress?tz=Asia/Kolkata`, user)).body.data;

  beforeAll(async () => {
    if (!dbAvailable) return;
    await M.PmxWorkspaceMemberModel.create([
      { projectId: project, userId: owner, role: "owner", notifyByEmail: false },
      { projectId: project, userId: member, role: "member", notifyByEmail: false },
      { projectId: project, userId: viewer, role: "viewer", notifyByEmail: false },
    ]);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { if (server) await new Promise((r) => server.close(r)); });

  describe("finishing work", () => {
    it("moves the board card with the status, and gives points once", async () => {
      const columns = (await call("GET", `/projects/${project}/board/columns`, owner)).body.data;
      const column = (category: string) => columns.find((c: any) => c.category === category)._id;
      const t = await add("Ship it", { columnId: column("todo"), priority: "high" });
      expect(t.columnId).toBe(column("todo"));

      const started = await call("PUT", `/tasks/${t._id}`, owner, { status: "in_progress" });
      expect(started.body.data).toMatchObject({ status: "in_progress", columnId: column("in_progress") });

      expect((await call("PUT", `/tasks/${t._id}`, owner, { status: "done" })).body.data.columnId).toBe(column("done"));
      expect(await progress()).toMatchObject({ points: 15, doneToday: 1, streak: 1, doneTotal: 1 });

      await call("PUT", `/tasks/${t._id}`, owner, { status: "todo" });
      expect((await progress()).points).toBe(0);
      await call("PUT", `/tasks/${t._id}`, owner, { status: "done" });
      expect(await progress()).toMatchObject({ points: 15, doneTotal: 1 });
    });

    it("leaves a card alone when it already sits in a matching custom column", async () => {
      const made = await call("POST", `/projects/${project}/board/columns`, owner, { name: "Pairing", category: "in_progress" });
      const custom = made.body.data._id;
      const t = await add("Pair up", { columnId: custom });
      const same = await call("PUT", `/tasks/${t._id}`, owner, { status: "in_progress", title: "Pair up now" });
      expect(same.body.data.columnId).toBe(custom);
    });

    it("keeps the rules about who can do what", async () => {
      const t = await add("Owner's task");
      expect((await call("PUT", `/tasks/${t._id}`, member, { status: "done" })).status).toBe(403);
      expect((await call("PUT", `/tasks/${t._id}`, member, { assigneeUserId: member })).status).toBe(403);
      expect((await call("PUT", `/tasks/${t._id}`, viewer, { status: "done" })).status).toBe(403);
      const mine = await add("Member's own", { assigneeUserId: member }, member);
      expect((await call("PUT", `/tasks/${mine._id}`, member, { status: "done" })).status).toBe(200);
      expect(await progress(member)).toMatchObject({ points: 10, doneToday: 1 });
    });

    it("shows progress to members only", async () => {
      expect((await call("GET", `/projects/${project}/ops-progress`)).status).toBe(401);
      expect((await call("GET", `/projects/${project}/ops-progress`, outsider)).status).toBe(403);
      expect((await call("GET", `/projects/${project}/ops-progress?tz=nonsense`, viewer)).status).toBe(200);
    });

    it("a viewer cannot add tasks", async () => {
      expect((await call("POST", "/tasks", viewer, { projectId: project, title: "nope" })).status).toBe(403);
    });
  });
});
