/**
 * Jira two-way sync.
 *
 * Outbound: an Ops task becomes a Jira issue (JIRA_CREATE_ISSUE), and later
 * edits update it (JIRA_EDIT_ISSUE). Inbound: Composio trigger webhooks
 * (JIRA_ISSUE_UPDATED, JIRA_COMMENT_CREATED) push Jira's changes back onto
 * the task. A manual pull (JIRA_SEARCH_FOR_ISSUES_USING_JQL_GET) exists for
 * when a delivery is missed — this backend has no scheduler, so that is the
 * user's repair tool rather than a background job.
 *
 * Conflict rule, deliberately simple and stated in one place: last writer
 * wins, decided by comparing Jira's `fields.updated` against the task's own
 * `updatedAt`. A losing inbound change is not silently dropped — it lands in
 * `PmxJiraLink.lastSyncError` so it can be surfaced rather than vanish.
 *
 * Echo suppression: our own push updates the issue, which makes Jira fire
 * JIRA_ISSUE_UPDATED right back at us. `remoteUpdatedAt` is written on every
 * push, so the echo arrives with a timestamp we have already seen and is
 * ignored instead of bouncing.
 *
 * Identity: all calls run as the workspace's recorded connection
 * (PmxJiraProjectLink.connectedAccountId), not as whoever happens to be
 * making the request — a Jira project is shared team state.
 */
import { randomUUID } from "node:crypto";
import {
  PmxExecutionTaskModel,
  PmxJiraLinkModel,
  PmxJiraProjectLinkModel,
  PmxBoardColumnModel,
  type IPmxExecutionTask,
} from "../models/Pmx";
import { executeTool, ComposioError } from "../lib/composio";

// PMX status <-> Jira status category. Jira workflows are per-project and
// renameable, so matching on the status *category* (the thing Jira itself
// keeps stable: To Do / In Progress / Done) is the only mapping that holds
// across arbitrary boards. Review has no Jira category of its own, so it
// maps out to "In Progress" and never overwrites a local "review" coming
// back in (see statusFromJira).
type PmxStatus = "todo" | "in_progress" | "review" | "done";

const JIRA_STATUS_NAME: Record<PmxStatus, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  review: "In Progress",
  done: "Done",
};

export function statusFromJira(categoryKey: string | undefined, current: PmxStatus): PmxStatus {
  if (categoryKey === "done") return "done";
  if (categoryKey === "new" || categoryKey === "undefined") return "todo";
  if (categoryKey === "indeterminate") {
    // Jira cannot express our "review", so an in-progress issue leaves a task
    // already in review where it is rather than dragging it backwards.
    return current === "review" ? "review" : "in_progress";
  }
  return current;
}

const ISSUE_TYPE_BY_PMX: Record<string, string> = {
  epic: "Epic",
  story: "Story",
  task: "Task",
  bug: "Bug",
  subtask: "Sub-task",
};

export interface JiraSyncResult {
  pushed: number;
  updated: number;
  failed: Array<{ taskId: string; error: string }>;
}

async function requireLink(projectId: string) {
  const link = await PmxJiraProjectLinkModel.findOne({ projectId });
  if (!link) throw new Error("This workspace has no Jira project linked.");
  return link;
}

function issueFieldsForTask(task: IPmxExecutionTask, jiraProjectKey: string) {
  return {
    project: { key: jiraProjectKey },
    summary: task.title,
    description: task.description || "",
    issuetype: { name: ISSUE_TYPE_BY_PMX[task.issueType || "task"] || "Task" },
    labels: (task.labels || []).map((l) => String(l).replace(/\s+/g, "-")),
  };
}

/**
 * Push one task to Jira: create the issue the first time, edit it after.
 * Returns the issue key.
 */
async function pushOne(
  task: IPmxExecutionTask,
  link: { jiraProjectKey: string; connectedAccountId: string; projectId: string }
): Promise<string> {
  const taskId = (task._id as any).toString();
  const existing = await PmxJiraLinkModel.findOne({ projectId: link.projectId, taskId });
  const fields = issueFieldsForTask(task, link.jiraProjectKey);

  let issueKey: string;
  let issueId: string | undefined;

  if (existing) {
    await executeTool("JIRA_EDIT_ISSUE", link.connectedAccountId, {
      issue_id_or_key: existing.jiraIssueKey,
      fields: { summary: fields.summary, description: fields.description, labels: fields.labels },
    });
    issueKey = existing.jiraIssueKey;
    issueId = existing.jiraIssueId;
  } else {
    const created = await executeTool<any>("JIRA_CREATE_ISSUE", link.connectedAccountId, { fields });
    issueKey = created?.key || created?.data?.key;
    issueId = created?.id || created?.data?.id;
    if (!issueKey) throw new Error("Jira did not return an issue key");
  }

  // remoteUpdatedAt is stamped from our own write so the JIRA_ISSUE_UPDATED
  // echo this push triggers is recognised as ours and ignored.
  const now = new Date();
  await PmxJiraLinkModel.findOneAndUpdate(
    { projectId: link.projectId, taskId },
    {
      projectId: link.projectId,
      taskId,
      jiraIssueKey: issueKey,
      jiraIssueId: issueId,
      remoteUpdatedAt: now,
      localUpdatedAt: task.updatedAt,
      lastSyncedAt: now,
      lastSyncError: undefined,
    },
    { upsert: true }
  );
  await PmxExecutionTaskModel.updateOne({ _id: task._id }, { $set: { jiraIssueKey: issueKey, jiraIssueId: issueId } });

  return issueKey;
}

/** Push a set of tasks. */
export async function pushTasks(projectId: string, taskIds: string[]): Promise<JiraSyncResult> {
  const link = await requireLink(projectId);

  const tasks = await PmxExecutionTaskModel.find({ _id: { $in: taskIds }, projectId, isDeleted: false });
  const result: JiraSyncResult = { pushed: 0, updated: 0, failed: [] };

  for (const task of tasks) {
    const taskId = (task._id as any).toString();
    const hadLink = !!(await PmxJiraLinkModel.exists({ projectId, taskId }));
    try {
      await pushOne(task, link);
      if (hadLink) result.updated += 1; else result.pushed += 1;
    } catch (err) {
      const message = err instanceof ComposioError ? err.message : (err as Error)?.message || "Push failed";
      result.failed.push({ taskId, error: message });
      await PmxJiraLinkModel.updateOne({ projectId, taskId }, { $set: { lastSyncError: message } });
    }
  }

  link.lastSyncedAt = new Date();
  link.lastSyncError = result.failed.length > 0 ? `${result.failed.length} task(s) failed to push` : undefined;
  await link.save();

  return result;
}

/**
 * Apply one Jira issue's current state to its linked task.
 *
 * Shared by the webhook path and the manual pull so both resolve conflicts
 * the same way — there is exactly one place that decides who wins.
 */
export async function applyInboundIssue(
  projectId: string,
  issue: { key?: string; id?: string; fields?: any }
): Promise<"applied" | "ignored" | "conflict" | "unlinked"> {
  const issueKey = issue?.key;
  if (!issueKey) return "unlinked";

  const jiraLink = await PmxJiraLinkModel.findOne({ projectId, jiraIssueKey: issueKey });
  if (!jiraLink) return "unlinked"; // an issue nobody here created or linked

  const task = await PmxExecutionTaskModel.findOne({ _id: jiraLink.taskId, isDeleted: false });
  if (!task) return "unlinked";

  const remoteUpdated = issue.fields?.updated ? new Date(issue.fields.updated) : null;

  // The echo of our own push, or an out-of-order delivery.
  if (remoteUpdated && jiraLink.remoteUpdatedAt && remoteUpdated <= jiraLink.remoteUpdatedAt) {
    return "ignored";
  }

  // Both sides moved since the last sync — newest wins, and the loser is
  // recorded rather than dropped on the floor.
  if (remoteUpdated && jiraLink.localUpdatedAt && task.updatedAt > jiraLink.localUpdatedAt && task.updatedAt > remoteUpdated) {
    jiraLink.lastSyncError = `Kept the STAROX version of ${issueKey}: it changed here after the Jira edit.`;
    jiraLink.remoteUpdatedAt = remoteUpdated;
    await jiraLink.save();
    return "conflict";
  }

  const summary = issue.fields?.summary;
  if (typeof summary === "string" && summary.trim()) task.title = summary.trim();

  const categoryKey = issue.fields?.status?.statusCategory?.key;
  const nextStatus = statusFromJira(categoryKey, task.status as PmxStatus);
  if (nextStatus !== task.status) {
    task.status = nextStatus;
    // Board columns are keyed to status categories; moving status without
    // moving the column would leave the card rendered in the old column.
    const column = await PmxBoardColumnModel.findOne({ projectId, category: nextStatus, isDeleted: false }).sort({ order: 1 });
    if (column) task.columnId = (column._id as any).toString();
  }

  await task.save();

  jiraLink.remoteUpdatedAt = remoteUpdated || new Date();
  jiraLink.localUpdatedAt = task.updatedAt;
  jiraLink.lastSyncedAt = new Date();
  jiraLink.lastSyncError = undefined;
  await jiraLink.save();

  return "applied";
}

/** Append a Jira comment onto the linked task's comment thread. */
export async function applyInboundComment(
  projectId: string,
  issueKey: string,
  comment: { body?: string; author?: { displayName?: string } }
): Promise<boolean> {
  const jiraLink = await PmxJiraLinkModel.findOne({ projectId, jiraIssueKey: issueKey });
  if (!jiraLink) return false;

  const body = typeof comment?.body === "string" ? comment.body.trim() : "";
  if (!body) return false;

  // Matches PmxExecutionTask's embedded comment shape exactly
  // ({id, author, content}) — a $push does not run schema validation, so a
  // wrong shape here would store silently and render as a blank comment.
  const author = comment.author?.displayName || "Jira";
  await PmxExecutionTaskModel.updateOne(
    { _id: jiraLink.taskId, isDeleted: false },
    {
      $push: {
        comments: {
          id: randomUUID(),
          author: `${author} (via Jira)`,
          content: body,
          createdAt: new Date(),
        },
      },
    }
  );
  return true;
}

/**
 * Manual pull — the repair path for a missed webhook. Reads every issue this
 * workspace has linked and re-applies it, so a delivery lost while the server
 * was down is recoverable without waiting for the next Jira edit.
 */
export async function pullProject(projectId: string): Promise<{ checked: number; applied: number; conflicts: number }> {
  const link = await requireLink(projectId);
  const links = await PmxJiraLinkModel.find({ projectId }).select("jiraIssueKey");
  if (links.length === 0) return { checked: 0, applied: 0, conflicts: 0 };

  const keys = links.map((l) => l.jiraIssueKey);
  const data = await executeTool<any>("JIRA_SEARCH_FOR_ISSUES_USING_JQL_GET", link.connectedAccountId, {
    jql: `key in (${keys.map((k) => `"${k}"`).join(",")})`,
    maxResults: Math.min(keys.length, 100),
    fields: "summary,status,updated",
  });

  const issues = Array.isArray(data?.issues) ? data.issues : Array.isArray(data?.data?.issues) ? data.data.issues : [];
  let applied = 0;
  let conflicts = 0;
  for (const issue of issues) {
    const outcome = await applyInboundIssue(projectId, issue);
    if (outcome === "applied") applied += 1;
    if (outcome === "conflict") conflicts += 1;
  }

  link.lastSyncedAt = new Date();
  await link.save();

  return { checked: issues.length, applied, conflicts };
}

/** The Jira status name a task would map to — used by the UI to explain the
 *  mapping before anyone pushes, rather than after. */
export function jiraStatusNameFor(status: PmxStatus): string {
  return JIRA_STATUS_NAME[status];
}
