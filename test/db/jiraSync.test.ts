/**
 * jiraSync.applyInboundIssue — the four outcomes.
 *
 * This is where a two-way sync goes wrong in practice: an echo of our own
 * push re-applied as a remote edit, or a simultaneous edit silently
 * discarding the local one. Both are covered here against a real database,
 * because both are decided by queries and by document timestamps.
 *
 * Nothing here reaches Jira: applyInboundIssue only reads the payload it is
 * handed. The outbound half (pushTasks) calls executeTool and is covered by
 * the manual checks in E2E.md section 6.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  PmxJiraLinkModel,
  PmxExecutionTaskModel,
  PmxBoardColumnModel,
} from "../../backend/src/models/Pmx";
import { applyInboundIssue } from "../../backend/src/services/jiraSync";
import { dbAvailable, useDatabase, scoped } from "./helpers";

const d = dbAvailable ? describe : describe.skip;

d("applyInboundIssue", () => {
  useDatabase([
    { model: PmxJiraLinkModel, field: "projectId" },
    { model: PmxExecutionTaskModel, field: "projectId" },
    { model: PmxBoardColumnModel, field: "projectId" },
  ]);

  const projectId = scoped("proj");
  let taskId: string;

  const issue = (over: any = {}) => ({
    key: "ENG-1",
    fields: {
      summary: "Remote title",
      updated: new Date().toISOString(),
      status: { statusCategory: { key: "indeterminate" } },
      ...over,
    },
  });

  beforeEach(async () => {
    await Promise.all([
      PmxJiraLinkModel.deleteMany({ projectId }),
      PmxExecutionTaskModel.deleteMany({ projectId }),
      PmxBoardColumnModel.deleteMany({ projectId }),
    ]);

    const task = await PmxExecutionTaskModel.create({
      projectId,
      userId: scoped("user"),
      title: "Local title",
      description: "d",
      type: "backend",
      status: "todo",
    });
    taskId = (task._id as any).toString();

    await PmxBoardColumnModel.create({
      projectId,
      name: "In Progress",
      category: "in_progress",
      order: 1,
      createdBy: scoped("user"),
    });
  });

  const link = (over: any = {}) =>
    PmxJiraLinkModel.create({ projectId, taskId, jiraIssueKey: "ENG-1", ...over });

  it("returns unlinked for an issue nobody linked", async () => {
    expect(await applyInboundIssue(projectId, issue())).toBe("unlinked");
  });

  it("returns unlinked for a payload with no issue key", async () => {
    await link();
    expect(await applyInboundIssue(projectId, { fields: {} } as any)).toBe("unlinked");
  });

  it("returns unlinked when the linked task has been deleted", async () => {
    await link();
    await PmxExecutionTaskModel.updateOne({ _id: taskId }, { isDeleted: true });
    expect(await applyInboundIssue(projectId, issue())).toBe("unlinked");
  });

  it("applies a remote edit to title and status", async () => {
    await link();
    expect(await applyInboundIssue(projectId, issue())).toBe("applied");

    const task = await PmxExecutionTaskModel.findById(taskId);
    expect(task!.title).toBe("Remote title");
    expect(task!.status).toBe("in_progress");
  });

  it("moves the card into the board column matching the new status", async () => {
    await link();
    await applyInboundIssue(projectId, issue());

    const column = await PmxBoardColumnModel.findOne({ projectId, category: "in_progress" });
    const task = await PmxExecutionTaskModel.findById(taskId);
    // Without this the card renders in its old column even though its
    // status moved — the board is keyed to columnId, not to status.
    expect(task!.columnId).toBe((column!._id as any).toString());
  });

  it("ignores the echo of our own push (remote timestamp not newer)", async () => {
    const updated = new Date();
    await link({ remoteUpdatedAt: updated });

    expect(await applyInboundIssue(projectId, issue({ updated: updated.toISOString() }))).toBe("ignored");
    const task = await PmxExecutionTaskModel.findById(taskId);
    expect(task!.title).toBe("Local title");
  });

  it("ignores an out-of-order delivery older than what we have applied", async () => {
    await link({ remoteUpdatedAt: new Date() });
    const older = new Date(Date.now() - 60_000).toISOString();
    expect(await applyInboundIssue(projectId, issue({ updated: older }))).toBe("ignored");
  });

  it("records a conflict and keeps the local version when both sides moved", async () => {
    const remoteEditedAt = new Date(Date.now() - 30_000);
    // Local edit lands after the Jira edit: last writer wins, and the
    // loser is recorded rather than dropped on the floor.
    await PmxExecutionTaskModel.updateOne({ _id: taskId }, { title: "Edited here" });
    const task = await PmxExecutionTaskModel.findById(taskId);
    await link({ localUpdatedAt: new Date(task!.updatedAt.getTime() - 60_000) });

    expect(await applyInboundIssue(projectId, issue({ updated: remoteEditedAt.toISOString() }))).toBe("conflict");

    const after = await PmxExecutionTaskModel.findById(taskId);
    expect(after!.title).toBe("Edited here");

    const row = await PmxJiraLinkModel.findOne({ projectId, jiraIssueKey: "ENG-1" });
    expect(row!.lastSyncError).toContain("ENG-1");
    // The remote timestamp is advanced even on a conflict, or the same
    // losing edit re-conflicts on every later delivery.
    expect(row!.remoteUpdatedAt!.getTime()).toBe(remoteEditedAt.getTime());
  });

  it("clears a previous sync error once an edit applies cleanly", async () => {
    await link({ lastSyncError: "something went wrong earlier" });
    await applyInboundIssue(projectId, issue());
    const row = await PmxJiraLinkModel.findOne({ projectId, jiraIssueKey: "ENG-1" });
    expect(row!.lastSyncError).toBeUndefined();
    expect(row!.lastSyncedAt).toBeTruthy();
  });

  it("leaves a task in review where it is when Jira says indeterminate", async () => {
    await PmxExecutionTaskModel.updateOne({ _id: taskId }, { status: "review" });
    await link();
    await applyInboundIssue(projectId, issue());
    const task = await PmxExecutionTaskModel.findById(taskId);
    expect(task!.status).toBe("review");
  });

  it("ignores a blank summary rather than blanking the local title", async () => {
    await link();
    await applyInboundIssue(projectId, issue({ summary: "   " }));
    const task = await PmxExecutionTaskModel.findById(taskId);
    expect(task!.title).toBe("Local title");
  });

  it("is scoped by project — the same issue key in another project does not match", async () => {
    await link();
    expect(await applyInboundIssue(scoped("other-proj"), issue())).toBe("unlinked");
  });
});
