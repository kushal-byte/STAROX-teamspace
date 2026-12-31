/**
 * One-time connector imports — the control surface for
 * services/connectorImport.
 *
 *   GET    /pmx/imports/catalog                          what can be imported, live connectors, consent text
 *   GET    /pmx/imports/:connectorId/resources           projects/boards to pick from (connected user's account)
 *   GET    /pmx/projects/:projectId/imports              this workspace's imports
 *   POST   /pmx/projects/:projectId/imports              start an API import
 *   POST   /pmx/projects/:projectId/imports/slack-export upload a Slack export .zip
 *   POST   /pmx/projects/:projectId/imports/csv-tasks    upload a CSV of tasks into Ops (Trello/Jira/Asana/Linear exports)
 *   POST   /pmx/projects/:projectId/imports/:id/resume   continue an interrupted/failed import
 *   DELETE /pmx/projects/:projectId/imports/:id          delete the import and everything it created
 *
 * Who may import: workspace leads (owner, admin, product
 * manager). An import copies organization data into the workspace, so it is
 * not something every member should be able to trigger. Every import
 * records the consent the importing user gave (see catalog.ts).
 */
import { Router } from "express";
import multer from "multer";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import { requireWorkspaceAccess } from "../middleware/workspaceAccess";
import { requireCapability, canLeadWork } from "../permissions";
import { PmxConnectorImportModel, PmxExecutionTaskModel, PmxImportedItemModel, PmxJiraLinkModel } from "../../../models/Pmx";
import { WireConversationModel, WireMessageModel } from "../../../models/WireModel";
import { resolveConnectedAccount, ComposioError } from "../../../lib/composio";
import { IMPORTERS, ALL_RESOURCE } from "../../../services/connectorImport/importers";
import {
  CONNECTOR_LABELS,
  IMPORT_CONSENT_TEXT,
  IMPORT_CONSENT_VERSION,
  KIND_DESCRIPTIONS,
  LIVE_CONNECTORS,
  SLACK_EXPORT_ID,
  importKindFor,
} from "../../../services/connectorImport/catalog";
import { markStaleImports, startImport, isImportRunning, MAX_ITEMS_PER_IMPORT } from "../../../services/connectorImport/runner";
import { parseSlackExport, runSlackExportImport, summarizeSlackExport } from "../../../services/connectorImport/slackExport";
import { parseCsvTasks, CSV_TASKS_ID } from "../../../services/connectorImport/csvTasks";
import { importRecords, importRunner } from "../../../services/connectorImport/runner";

export const importsRouter = Router();

// Slack exports of a few years of a busy workspace run to tens of MB.
const exportUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024 } });

const canImport = [authMiddleware, requireWorkspaceAccess("member"), requireCapability(canLeadWork)] as const;

function consentFrom(body: any, userId: string) {
  const accepted = body?.consent === true || body?.consent === "true";
  if (!accepted || body?.consentVersion !== IMPORT_CONSENT_VERSION) return null;
  return { acceptedAt: new Date(), version: IMPORT_CONSENT_VERSION, userId };
}

function publicJob(job: any) {
  const o = job.toObject ? job.toObject() : job;
  return {
    id: String(o._id),
    connectorId: o.connectorId,
    label: CONNECTOR_LABELS[o.connectorId] || o.connectorId,
    kind: o.kind,
    resources: o.resources,
    status: o.status,
    phase: o.phase,
    counts: o.counts,
    problems: o.problems || [],
    wireConversationIds: o.wireConversationIds || [],
    disconnectAfter: o.disconnectAfter,
    disconnectedAt: o.disconnectedAt,
    startedAt: o.startedAt,
    finishedAt: o.finishedAt,
    createdAt: o.createdAt,
    userId: o.userId,
  };
}

// ── GET /pmx/imports/catalog ────────────────────────────────────────────────
importsRouter.get("/pmx/imports/catalog", authMiddleware, (_req, res) => {
  const importable = Object.fromEntries(
    [...Object.keys(IMPORTERS), SLACK_EXPORT_ID].map((id) => {
      const kind = importKindFor(id)!;
      return [id, {
        label: CONNECTOR_LABELS[id] || id,
        kind,
        description: KIND_DESCRIPTIONS[kind],
        picksResources: id !== SLACK_EXPORT_ID && !!IMPORTERS[id]?.listResources,
      }];
    })
  );
  res.json({
    success: true,
    data: {
      importable,
      live: LIVE_CONNECTORS,
      consent: { version: IMPORT_CONSENT_VERSION, text: IMPORT_CONSENT_TEXT },
      limits: { itemsPerImport: MAX_ITEMS_PER_IMPORT },
    },
  });
});

// ── GET /pmx/imports/:connectorId/resources ─────────────────────────────────
importsRouter.get("/pmx/imports/:connectorId/resources", authMiddleware, async (req: AuthenticatedRequest, res, next) => {
  try {
    const connectorId = req.params.connectorId as string;
    const importer = IMPORTERS[connectorId];
    if (!importer) return res.status(404).json({ success: false, error: "This connector cannot be imported." });
    if (!importer.listResources) return res.json({ success: true, data: [ALL_RESOURCE], picker: false });

    const account = await resolveConnectedAccount(req.userId!, connectorId);
    if (!account) return res.status(400).json({ success: false, error: `Connect ${CONNECTOR_LABELS[connectorId] || connectorId} first.` });

    const resources = await importer.listResources(account.connectedAccountId);
    res.json({ success: true, data: resources, picker: true });
  } catch (err) {
    if (err instanceof ComposioError) return res.status(400).json({ success: false, error: err.message });
    next(err);
  }
});

// ── GET /pmx/projects/:projectId/imports ────────────────────────────────────
importsRouter.get("/pmx/projects/:projectId/imports", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    await markStaleImports(projectId);
    const jobs = await PmxConnectorImportModel.find({ projectId, isDeleted: false }).sort({ createdAt: -1 }).limit(50);
    res.json({ success: true, data: jobs.map(publicJob) });
  } catch (err) {
    next(err);
  }
});

// ── POST /pmx/projects/:projectId/imports ───────────────────────────────────
importsRouter.post("/pmx/projects/:projectId/imports", ...canImport, async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { connectorId, resources, disconnectAfter } = (req.body || {}) as {
      connectorId?: string;
      resources?: Array<{ id?: string; name?: string }>;
      disconnectAfter?: boolean;
    };
    const importer = connectorId ? IMPORTERS[connectorId] : undefined;
    if (!connectorId || !importer) return res.status(400).json({ success: false, error: "This connector cannot be imported." });

    const consent = consentFrom(req.body, req.userId!);
    if (!consent) return res.status(400).json({ success: false, error: "Please review and accept the import terms first." });

    const account = await resolveConnectedAccount(req.userId!, connectorId);
    if (!account) return res.status(400).json({ success: false, error: `Connect ${CONNECTOR_LABELS[connectorId] || connectorId} first.` });

    const picked = (Array.isArray(resources) ? resources : [])
      .filter((r) => r && typeof r.id === "string" && r.id.trim() && r.id !== ALL_RESOURCE.id)
      .slice(0, 50)
      .map((r) => ({ id: String(r.id).trim(), name: typeof r.name === "string" ? r.name.slice(0, 200) : undefined }));
    if (importer.listResources && picked.length === 0) {
      return res.status(400).json({ success: false, error: "Pick at least one project, board or workspace to import." });
    }

    const active = await PmxConnectorImportModel.exists({ projectId, connectorId, isDeleted: false, status: { $in: ["queued", "running"] } });
    if (active) return res.status(409).json({ success: false, error: "An import from this tool is already running in this workspace." });

    const job = await PmxConnectorImportModel.create({
      projectId,
      userId: req.userId,
      connectorId,
      kind: importer.kind,
      resources: picked,
      consent,
      disconnectAfter: disconnectAfter !== false,
    });
    startImport(job._id.toString());
    res.json({ success: true, data: publicJob(job) });
  } catch (err) {
    next(err);
  }
});

// ── POST /pmx/projects/:projectId/imports/slack-export ──────────────────────
// Access checks run before multer so a non-member's upload is rejected
// before the file is buffered; projectId comes from the URL. The consent
// fields ride in the same multipart body, so they are read after multer.
importsRouter.post(
  "/pmx/projects/:projectId/imports/slack-export",
  authMiddleware,
  requireWorkspaceAccess("member"),
  requireCapability(canLeadWork),
  exportUpload.single("file"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      const consent = consentFrom(req.body, req.userId!);
      if (!consent) return res.status(400).json({ success: false, error: "Please review and accept the import terms first." });
      if (!req.file?.buffer?.length) return res.status(400).json({ success: false, error: "Choose your Slack export .zip file." });

      let parsed;
      try {
        parsed = parseSlackExport(req.file.buffer);
      } catch (err) {
        return res.status(400).json({ success: false, error: (err as Error).message });
      }
      if (parsed.channels.length === 0) return res.status(400).json({ success: false, error: "This export has no public channels." });

      const job = await PmxConnectorImportModel.create({
        projectId,
        userId: req.userId,
        connectorId: SLACK_EXPORT_ID,
        kind: "chat",
        resources: parsed.channels.slice(0, 500).map((c) => ({ id: c.id, name: `#${c.name}` })),
        consent,
        disconnectAfter: false,
      });
      const importId = job._id.toString();
      runSlackExportImport(importId, parsed).catch((err) => console.error(`[Import] slack export ${importId}:`, err?.message));

      res.json({ success: true, data: publicJob(job), channels: summarizeSlackExport(parsed).slice(0, 100) });
    } catch (err) {
      next(err);
    }
  }
);

// ── POST /pmx/projects/:projectId/imports/csv-tasks ─────────────────────────
// Ops' file import: any member who can write to the workspace may bring in
// their own CSV export — unlike a connector import there is no third-party
// account involved, so no consent step and no lead-role requirement.
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

importsRouter.post(
  "/pmx/projects/:projectId/imports/csv-tasks",
  authMiddleware,
  requireWorkspaceAccess("member"),
  csvUpload.single("file"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = req.params.projectId as string;
      if (!req.file?.buffer?.length) return res.status(400).json({ success: false, error: "Choose a .csv file." });
      const fileName = req.file.originalname || "tasks.csv";

      let parsed;
      try {
        parsed = parseCsvTasks(req.file.buffer, fileName);
      } catch (err) {
        return res.status(400).json({ success: false, error: (err as Error).message });
      }
      if (parsed.records.length === 0) return res.status(400).json({ success: false, error: "No rows with a title were found in this file." });

      const job = await PmxConnectorImportModel.create({
        projectId,
        userId: req.userId,
        connectorId: CSV_TASKS_ID,
        kind: "tasks",
        resources: [{ id: fileName, name: fileName }],
        consent: { acceptedAt: new Date(), version: "file-upload", userId: req.userId },
        disconnectAfter: false,
        status: "running",
        startedAt: new Date(),
      });

      // Synchronous: a CSV is bounded (5,000 rows) and the user is waiting
      // on the board to fill, so the response reports the real outcome.
      await importRecords(job, { id: fileName, name: fileName }, parsed.records);
      job.counts.skipped += parsed.skipped;
      await importRunner.finish(job);

      res.json({ success: true, data: publicJob(job), mapping: parsed.mapping });
    } catch (err) {
      next(err);
    }
  }
);

// ── POST /pmx/projects/:projectId/imports/:importId/resume ──────────────────
importsRouter.post("/pmx/projects/:projectId/imports/:importId/resume", ...canImport, async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const job = await PmxConnectorImportModel.findOne({ _id: req.params.importId, projectId, isDeleted: false });
    if (!job) return res.status(404).json({ success: false, error: "Import not found." });
    if (!IMPORTERS[job.connectorId]) {
      return res.status(400).json({ success: false, error: "File imports can't be resumed — delete this import and upload the file again." });
    }
    if (!["interrupted", "failed", "partial"].includes(job.status) || isImportRunning(job._id.toString())) {
      return res.status(409).json({ success: false, error: "This import is not stopped." });
    }
    // Resuming runs as the user who started the import — the connection and
    // the recorded consent are theirs.
    if (job.userId !== req.userId) {
      return res.status(403).json({ success: false, error: "Only the person who started this import can resume it." });
    }
    job.status = "queued";
    job.phase = "Resuming";
    job.problems = [];
    job.counts.failed = 0;
    await job.save();
    startImport(job._id.toString());
    res.json({ success: true, data: publicJob(job) });
  } catch (err) {
    next(err);
  }
});

// ── DELETE /pmx/projects/:projectId/imports/:importId ───────────────────────
// Deletes the imported copy and everything built from it: Ops tasks, Wire
// channels and their messages. This is
// the user-facing half of "you can delete your data at any time".
importsRouter.delete("/pmx/projects/:projectId/imports/:importId", ...canImport, async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const importId = req.params.importId as string;
    const job = await PmxConnectorImportModel.findOne({ _id: importId, projectId, isDeleted: false });
    if (!job) return res.status(404).json({ success: false, error: "Import not found." });
    if (isImportRunning(importId) || job.status === "running") {
      return res.status(409).json({ success: false, error: "Wait for the import to stop before deleting it." });
    }

    const tasks = await PmxExecutionTaskModel.find({ projectId, "importSource.importId": importId }).select("_id");
    const taskIds = tasks.map((t) => t._id.toString());
    const [taskResult] = await Promise.all([
      PmxExecutionTaskModel.deleteMany({ projectId, "importSource.importId": importId }),
      PmxJiraLinkModel.deleteMany({ projectId, taskId: { $in: taskIds } }),
      PmxImportedItemModel.deleteMany({ importId }),
    ]);

    const conversationIds = job.wireConversationIds || [];
    if (conversationIds.length) {
      await WireMessageModel.deleteMany({ conversationId: { $in: conversationIds } });
      await WireConversationModel.deleteMany({ _id: { $in: conversationIds }, importId });
    }


    job.isDeleted = true;
    job.cursor = undefined;
    await job.save();

    res.json({
      success: true,
      data: { tasksDeleted: taskResult.deletedCount || 0, channelsDeleted: conversationIds.length },
    });
  } catch (err) {
    next(err);
  }
});
