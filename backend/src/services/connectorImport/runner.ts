/**
 * Runs a one-time connector import.
 *
 * This backend has no job runner or scheduler, so an import runs in-process,
 * started fire-and-forget by the route that created it. Two consequences,
 * both handled here:
 *  - **Resumable.** The importer's paging cursor is saved after every page.
 *    A process that dies mid-import leaves a "running" job with a stale
 *    heartbeat; listing reports it as "interrupted" and the user resumes it
 *    from the saved cursor (see markStaleImports / startImport).
 *  - **Single-flight.** An in-memory guard stops the same job running twice
 *    in one process (a double-clicked Resume).
 *
 * Every write is an upsert keyed on the source tool's own id, so resuming
 * or re-importing never duplicates tasks or items.
 */
import {
  PmxConnectorImportModel,
  PmxImportedItemModel,
  PmxExecutionTaskModel,
  PmxJiraLinkModel,
  PmxJiraProjectLinkModel,
  PmxComposioConnectionModel,
  type IPmxConnectorImport,
} from "../../models/Pmx";
import { ComposioError, deleteConnectedAccount, resolveConnectedAccount } from "../../lib/composio";
import { nextIssueKey, nextRankForGroup } from "../taskKeys";
import { IMPORTERS, ALL_RESOURCE, type ImportRecord, type ImportResource } from "./importers";
import { CONNECTOR_LABELS } from "./catalog";

/** Hard ceiling per import — keeps one import from monopolizing the
 *  process and the workspace's storage. Reported, never silent. */
export const MAX_ITEMS_PER_IMPORT = 10_000;
const MAX_PAGES_PER_RESOURCE = 500;
const MAX_PROBLEMS = 20;
/** A running job whose heartbeat is older than this died with its process. */
const STALE_MS = 3 * 60_000;

const running = new Set<string>();

function errorMessage(err: unknown): string {
  return err instanceof ComposioError ? err.message : (err as Error)?.message || "Unknown error";
}

function addProblem(job: IPmxConnectorImport, message: string) {
  if (job.problems.length < MAX_PROBLEMS) job.problems.push(message);
}

export function labelFor(connectorId: string): string {
  return CONNECTOR_LABELS[connectorId] || connectorId;
}

/** Report jobs whose process died as interrupted, so the UI offers Resume. */
export async function markStaleImports(projectId: string): Promise<void> {
  const cutoff = new Date(Date.now() - STALE_MS);
  const stale = await PmxConnectorImportModel.find({
    projectId,
    isDeleted: false,
    status: { $in: ["running", "queued"] },
    $or: [{ heartbeatAt: { $lt: cutoff } }, { heartbeatAt: { $exists: false }, createdAt: { $lt: cutoff } }],
  });
  for (const job of stale) {
    if (running.has(job._id.toString())) continue;
    job.status = "interrupted";
    job.phase = job.connectorId === "slack-export"
      ? "Interrupted — upload the export file again to finish"
      : "Interrupted — resume to continue where it stopped";
    await job.save();
  }
}

/** Fire-and-forget entry point used by the routes. */
export function startImport(importId: string): void {
  if (running.has(importId)) return;
  running.add(importId);
  runImport(importId)
    .catch((err) => console.error(`[Import] ${importId} crashed:`, errorMessage(err)))
    .finally(() => running.delete(importId));
}

export function isImportRunning(importId: string): boolean {
  return running.has(importId);
}

// ── Writers ─────────────────────────────────────────────────────────────────

async function upsertItems(job: IPmxConnectorImport, records: ImportRecord[]): Promise<{ created: number; updated: number }> {
  if (records.length === 0) return { created: 0, updated: 0 };
  const importId = job._id.toString();
  const result = await PmxImportedItemModel.bulkWrite(
    records.map((r) => ({
      updateOne: {
        filter: { projectId: job.projectId, connectorId: job.connectorId, itemType: r.itemType, externalId: r.externalId },
        update: {
          $set: {
            importId,
            title: r.title,
            text: r.text,
            status: r.status,
            priority: r.priority,
            labels: r.labels || [],
            url: r.url,
            container: r.container,
            remoteCreatedAt: r.remoteCreatedAt,
            remoteUpdatedAt: r.remoteUpdatedAt,
            meta: { ...(r.meta || {}), ...(r.externalKey ? { externalKey: r.externalKey } : {}) },
          },
        },
        upsert: true,
      },
    })),
    { ordered: false }
  );
  return { created: result.upsertedCount || 0, updated: result.modifiedCount || 0 };
}

function taskDescription(r: ImportRecord, label: string): string {
  const origin = `Imported from ${label}${r.externalKey ? ` (${r.externalKey})` : ""}${r.url ? `: ${r.url}` : "."}`;
  return r.text ? `${r.text}\n\n— ${origin}` : origin;
}

/**
 * Issues → Ops backlog tasks. A task already imported earlier is updated
 * in place (title, description, labels); its status is only refreshed while
 * nobody has placed it on the board yet, so a re-import never yanks a card
 * someone moved in STAROX back to where it sits in the old tool.
 */
async function upsertTasks(job: IPmxConnectorImport, resource: ImportResource, records: ImportRecord[]): Promise<{ created: number; updated: number }> {
  const issues = records.filter((r) => r.itemType === "issue");
  if (issues.length === 0) return { created: 0, updated: 0 };

  const label = labelFor(job.connectorId);
  const importId = job._id.toString();
  let created = 0;
  let updated = 0;
  let rank = await nextRankForGroup(job.projectId, null);

  // Jira keeps its optional two-way sync: when this workspace already syncs
  // the same Jira project, imported issues are linked so the sync picks
  // them up instead of treating them as strangers.
  const jiraLink = job.connectorId === "jira"
    ? await PmxJiraProjectLinkModel.findOne({ projectId: job.projectId, jiraProjectKey: resource.id })
    : null;

  for (const r of issues) {
    const filter = {
      projectId: job.projectId,
      "importSource.connectorId": job.connectorId,
      "importSource.externalId": r.externalId,
    };
    const labels = Array.from(new Set([...(r.labels || []), label])).slice(0, 20);
    const existing = await PmxExecutionTaskModel.findOne(filter);

    let task;
    if (existing) {
      existing.title = r.title || existing.title;
      existing.description = taskDescription(r, label);
      existing.labels = labels;
      // Rebuilt field by field: spreading the existing subdocument would
      // copy Mongoose's internal state into the update.
      existing.importSource = { importId, connectorId: job.connectorId, externalId: r.externalId, externalKey: r.externalKey, url: r.url };
      if (!existing.columnId && r.statusCategory) existing.status = r.statusCategory;
      if (existing.isDeleted) existing.isDeleted = false;
      task = await existing.save();
      updated += 1;
    } else {
      task = await PmxExecutionTaskModel.create({
        projectId: job.projectId,
        userId: job.userId,
        reporterUserId: job.userId,
        title: r.title || r.externalKey || "Imported issue",
        description: taskDescription(r, label),
        type: "other",
        status: r.statusCategory || "todo",
        priority: r.priority || "medium",
        issueType: r.issueType || "task",
        labels,
        key: await nextIssueKey(job.projectId),
        rank,
        ...(r.meta?.due ? { dueDate: new Date(r.meta.due) } : {}),
        importSource: { importId, connectorId: job.connectorId, externalId: r.externalId, externalKey: r.externalKey, url: r.url },
      });
      rank += 1000;
      created += 1;
    }

    if (jiraLink && r.externalKey) {
      const taskId = (task._id as any).toString();
      const linked = await PmxJiraLinkModel.exists({ projectId: job.projectId, jiraIssueKey: r.externalKey });
      if (!linked) {
        await PmxJiraLinkModel.create({
          projectId: job.projectId,
          taskId,
          jiraIssueKey: r.externalKey,
          jiraIssueId: r.externalId,
          remoteUpdatedAt: r.remoteUpdatedAt || new Date(),
          localUpdatedAt: task.updatedAt,
          lastSyncedAt: new Date(),
        }).catch(() => { /* unique race with a webhook — already linked */ });
        await PmxExecutionTaskModel.updateOne({ _id: task._id }, { $set: { jiraIssueKey: r.externalKey, jiraIssueId: r.externalId } });
      }
    }
  }
  return { created, updated };
}

/**
 * Write one batch of records for a job — imported items, plus Ops tasks for
 * a "tasks" import — and add the outcome to the job's counts. Shared by the
 * connector loop below and the CSV upload (csvTasks.ts).
 */
export async function importRecords(job: IPmxConnectorImport, resource: ImportResource, records: ImportRecord[]): Promise<void> {
  const items = await upsertItems(job, records);
  if (job.kind === "tasks") {
    const tasks = await upsertTasks(job, resource, records);
    job.counts.created += tasks.created;
    job.counts.updated += tasks.updated;
  } else {
    job.counts.created += items.created;
    job.counts.updated += items.updated;
  }
  job.counts.fetched += records.length;
}

/** Jira epics/parents: link children once every issue exists. */
async function linkParents(job: IPmxConnectorImport): Promise<void> {
  const children = await PmxImportedItemModel.find({
    importId: job._id.toString(),
    itemType: "issue",
    "meta.parentKey": { $exists: true },
  }).select("externalId meta");
  for (const child of children) {
    const parentKey = (child.meta as any)?.parentKey;
    const parent = await PmxExecutionTaskModel.findOne({
      projectId: job.projectId,
      "importSource.connectorId": job.connectorId,
      "importSource.externalKey": parentKey,
    }).select("_id");
    if (!parent) continue;
    await PmxExecutionTaskModel.updateOne(
      { projectId: job.projectId, "importSource.connectorId": job.connectorId, "importSource.externalId": child.externalId },
      { $set: { parentId: parent._id.toString() } }
    );
  }
}

/**
 * Revoke the connection once its data is in. Skipped when something else
 * still depends on it — today, a workspace whose Jira two-way sync runs as
 * this same connected account.
 */
async function disconnectIfDone(job: IPmxConnectorImport, connectedAccountId: string): Promise<void> {
  if (!job.disconnectAfter) return;
  const inUse = await PmxJiraProjectLinkModel.exists({ connectedAccountId });
  if (inUse) {
    addProblem(job, `${labelFor(job.connectorId)} was kept connected because a workspace's Jira sync uses it.`);
    return;
  }
  try {
    await deleteConnectedAccount(connectedAccountId);
  } catch (err) {
    if (!(err instanceof ComposioError) || err.status !== 404) {
      addProblem(job, `Could not disconnect ${labelFor(job.connectorId)}: ${errorMessage(err)}. Disconnect it on the Connectors page.`);
      return;
    }
  }
  await PmxComposioConnectionModel.deleteOne({ userId: job.userId, connectorId: job.connectorId });
  job.disconnectedAt = new Date();
}

// ── Main loop ───────────────────────────────────────────────────────────────

async function heartbeat(job: IPmxConnectorImport, phase?: string) {
  if (phase) job.phase = phase;
  job.heartbeatAt = new Date();
  job.markModified("cursor");
  await job.save();
}

async function finish(job: IPmxConnectorImport) {
  const hadTrouble = job.counts.failed > 0 || job.problems.length > 0;
  job.status = job.counts.fetched === 0 && job.counts.failed > 0 ? "failed" : hadTrouble ? "partial" : "completed";
  job.phase = job.status === "failed" ? "Failed" : "Done";
  job.finishedAt = new Date();
  job.heartbeatAt = new Date();
  await job.save();
}

async function runImport(importId: string): Promise<void> {
  const job = await PmxConnectorImportModel.findOne({ _id: importId, isDeleted: false });
  if (!job) return;

  const importer = IMPORTERS[job.connectorId];
  if (!importer) {
    job.status = "failed";
    job.phase = "Failed";
    addProblem(job, `${job.connectorId} cannot be imported.`);
    await job.save();
    return;
  }

  const account = await resolveConnectedAccount(job.userId, job.connectorId);
  if (!account) {
    job.status = "failed";
    job.phase = "Failed";
    addProblem(job, `${labelFor(job.connectorId)} is not connected — connect it, then resume.`);
    await job.save();
    return;
  }

  job.status = "running";
  job.startedAt = job.startedAt || new Date();

  const resources: ImportResource[] = job.resources.length
    ? job.resources.map((r) => ({ id: r.id, name: r.name || r.id }))
    : [ALL_RESOURCE];
  const cursor = (job.cursor || {}) as { resourceIndex?: number; next?: any };
  let capped = false;

  for (let ri = cursor.resourceIndex || 0; ri < resources.length && !capped; ri++) {
    const resource = resources[ri];
    let next = ri === cursor.resourceIndex ? cursor.next : undefined;

    for (let pageNo = 0; pageNo < MAX_PAGES_PER_RESOURCE; pageNo++) {
      await heartbeat(job, `Importing ${resource.name} — ${job.counts.fetched.toLocaleString()} items so far`);
      let page;
      try {
        page = await importer.fetchPage({ connectedAccountId: account.connectedAccountId, resource, next });
      } catch (err) {
        job.counts.failed += 1;
        addProblem(job, `${resource.name}: ${errorMessage(err)}`);
        break;
      }

      const room = MAX_ITEMS_PER_IMPORT - job.counts.fetched;
      const records = page.records.filter((r) => r.externalId).slice(0, Math.max(0, room));
      job.counts.skipped += page.records.length - records.length;

      try {
        await importRecords(job, resource, records);
      } catch (err) {
        job.counts.failed += 1;
        addProblem(job, `${resource.name}: could not save a page — ${errorMessage(err)}`);
        break;
      }

      job.cursor = { resourceIndex: ri, next: page.next };
      if (job.counts.fetched >= MAX_ITEMS_PER_IMPORT) {
        capped = true;
        addProblem(job, `Stopped at the ${MAX_ITEMS_PER_IMPORT.toLocaleString()}-item limit for one import.`);
        break;
      }
      if (page.next === undefined || page.next === null) break;
      next = page.next;
    }
    job.cursor = { resourceIndex: ri + 1 };
  }

  if (job.kind === "tasks") {
    await heartbeat(job, "Linking parent issues");
    await linkParents(job).catch((err) => addProblem(job, `Parent links: ${errorMessage(err)}`));
  }

  await disconnectIfDone(job, account.connectedAccountId);
  await finish(job);
}

/** Shared by the Slack export importer, which runs outside runImport. */
export const importRunner = { heartbeat, finish, addProblem, errorMessage };
