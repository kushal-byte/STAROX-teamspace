/**
 * Uploaded files and sign-in popups: a file can't run code in the browser,
 * can't be borrowed from another conversation or workspace, and text in a
 * callback link is only ever text.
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
import { deleteFile } from "../../backend/src/services/gridFileStorage";
import { dbAvailable, scoped, useDatabase } from "./helpers";

const d = dbAvailable ? describe : describe.skip;
const HTML = "<script>alert(1)</script>";

d("Uploads and sign-in popups", () => {
  useDatabase([M.PmxWorkspaceMemberModel, M.PmxUnderstandingModel, M.PmxExecutionTaskModel, W.WireConversationModel, W.WireMessageModel].map((model: any) => ({ model, field: "projectId" })));

  const project = scoped("files");
  const [owner, member] = ["f_owner", "f_member"].map(scoped);
  const stored: Array<[string, string]> = [];
  let server: Server;
  let base = "";
  let channel = "";
  let other = "";

  const json = async (method: string, path: string, user: string, body: unknown) => {
    const res = await fetch(`${base}/api/pmx${path}`, { method, headers: { "Content-Type": "application/json", "x-test-user": user }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as any };
  };
  const upload = async (path: string, user: string, name: string, type: string, headers: Record<string, string> = {}) => {
    const form = new FormData();
    form.append("file", new Blob([HTML], { type }), name);
    const res = await fetch(`${base}/api/pmx${path}`, { method: "POST", headers: { "x-test-user": user, ...headers }, body: form });
    return (await res.json()).data as any;
  };
  const wireUpload = async (name: string, type: string, headers = {}) => {
    const file = await upload(`/wire/conversations/${channel}/attachments`, owner, name, type, headers);
    stored.push(["wireFiles", file.publicId]);
    return file;
  };

  beforeAll(async () => {
    await M.PmxUnderstandingModel.collection.insertOne({ projectId: project, userId: owner, workspaceName: project, isDeleted: false } as any);
    await M.PmxWorkspaceMemberModel.create([{ projectId: project, userId: owner, role: "owner" }, { projectId: project, userId: member, role: "member" }]);
    const conv = (name: string) => W.WireConversationModel.create({ projectId: project, type: "channel", visibility: "public", name, createdBy: owner, members: [{ userId: owner }, { userId: member }] } as any);
    channel = (await conv("files-a"))._id.toString();
    other = (await conv("files-b"))._id.toString();
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    for (const [bucket, id] of stored) await deleteFile(bucket, id).catch(() => {});
    server?.close();
  });

  it.each([["page.html", "text/html"], ["logo.svg", "image/svg+xml"], ["feed.xml", "application/xml"], ["x.html", "text/html; charset=utf-8"]])("downloads %s instead of showing it", async (name, type) => {
    const res = await fetch((await wireUpload(name, type)).url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toBe(HTML);
  });

  it("still shows pictures and PDFs, with their real names", async () => {
    for (const [name, type] of [["r\u00e9sum\u00e9 (1).pdf", "application/pdf"], ["a.png", "image/png"]]) {
      const res = await fetch((await wireUpload(name, type)).url);
      expect(res.headers.get("content-type")).toBe(type);
      expect(res.headers.get("content-disposition")).toMatch(/^inline; filename\*=UTF-8''/);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });

  it("sends an uploaded file, using stored details and not the request's", async () => {
    const file = await wireUpload("plan.pdf", "application/pdf", { "x-forwarded-proto": "javascript" });
    expect(file.url).toMatch(/^http:\/\//);
    const sent = await json("POST", `/wire/conversations/${channel}/messages`, owner, { body: "", attachment: { ...file, url: "javascript:alert(1)", filename: "fake", fileType: "image/png" } });
    expect(sent.status).toBe(200);
    expect(sent.body.data.attachments[0]).toMatchObject({ filename: "plan.pdf", fileType: "application/pdf", publicId: file.publicId, url: file.url });
  });

  it("refuses made-up files, other people's files and files from another conversation", async () => {
    const file = await wireUpload("a.png", "image/png");
    const send = async (conv: string, user: string, attachment: unknown) => (await json("POST", `/wire/conversations/${conv}/messages`, user, { body: "hi", attachment })).status;
    expect(await send(channel, owner, { url: "javascript:alert(1)", filename: "x", fileType: "text/plain", publicId: "x", size: 1 })).toBe(400);
    expect(await send(channel, member, file)).toBe(400);
    expect(await send(other, owner, file)).toBe(400);
  });

  it("ignores an attachments field when a task is created or edited", async () => {
    const fake = [{ id: "a", fileId: "0123456789abcdef01234567", name: "x", mime: "text/html", size: 1, uploadedBy: owner }];
    const made = await json("POST", "/tasks", owner, { projectId: project, title: "With file", attachments: fake });
    const id = made.body.data._id;
    expect(made.body.data.attachments).toEqual([]);

    const real = await upload(`/tasks/${id}/attachments`, owner, "page.html", "text/html");
    stored.push(["taskAttachments", real[0].fileId]);
    const edited = await json("PUT", `/tasks/${id}`, owner, { title: "Renamed", attachments: fake });
    expect(edited.status).toBe(200);
    const task: any = await M.PmxExecutionTaskModel.findById(id).lean();
    expect(task.title).toBe("Renamed");
    expect(task.attachments.map((a: any) => a.fileId)).toEqual([real[0].fileId]);

    const res = await fetch(`${base}/api/pmx/tasks/${id}/attachments/${real[0].id}`, { headers: { "x-test-user": owner } });
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''page.html");
  });

  it.each(["/pmx/github/callback?error=", "/pmx/composio/callback?connector=%3C/script%3E%3Cscript%3Ealert(2)%3C/script%3E&error_description="])("treats text in %s as text", async (path) => {
    const res = await fetch(`${base}/api${path}${encodeURIComponent("</script><img src=x onerror=alert(1)>")}`);
    const page = await res.text();
    expect(page).not.toContain("<img");
    expect(page.match(/<script/g)).toHaveLength(1);
    expect(page.match(/<\/script/g)).toHaveLength(1);
    expect(page).toContain("&lt;img src=x");
    expect(page).not.toContain('"*"');
    expect(page).toContain("http://localhost:5173");
    expect(res.headers.get("content-security-policy")).toMatch(/script-src 'nonce-[^']+'/);
  });

  it("still reports a successful connection", async () => {
    const res = await fetch(`${base}/api/pmx/composio/callback?connector=jira&status=success`);
    const page = await res.text();
    expect(res.headers.get("cross-origin-opener-policy")).toBe("unsafe-none"); // else the popup can't reach the app
    expect(page).toContain("Connected. You can close this window.");
    expect(page).toContain('"success":true');
    expect(page).toContain('"connectorId":"jira"');
  });
});
