import { Router } from "express";
import multer from "multer";
import { randomUUID } from "crypto";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import { nextIssueKey, nextRankForGroup } from "../../../services/taskKeys";
import {
  PmxInputModel,
  PmxUnderstandingModel,
  PmxExecutionTaskModel,
  PmxAuditLogModel,
  PmxWorkspaceMemberModel,
  PmxWorkspaceInviteModel,
  PmxWorkspaceInviteCodeModel,
  PmxWorkspaceEmailInviteModel,
  PMX_INVITE_ROLES,
  PMX_ROLE_LABELS,
  PmxWorkspaceRole,
  type PmxDepartment,
  PmxFormSubmissionModel,
  PmxSprintModel,
  PmxMilestoneModel,
  PmxBoardColumnModel,
  type PmxBoardColumnCategory,
  type PmxBoardColumnColor,
  PmxNotificationModel,
  PmxTeamModel,
  DEFAULT_TEAM_ROLE,
  PmxIssueLinkModel,
  PmxTemplateModel,
  PmxCustomFieldModel,
  PmxStatusModel,
  PmxWorkflowModel,
  PmxSavedFilterModel,
  PmxTaskEventModel,
  PmxWorklogModel,
  PmxReleaseModel,
  PmxBoardModel,
  PmxDashboardModel,
  PmxAutomationRuleModel,
  PmxAutomationRunModel,
} from "../../../models/Pmx";
import {
  dispatchAutomationEvent,
  SYSTEM_AUTOMATION_TEMPLATES,
  runDueDatesAndScheduledAutomations,
} from "../../../services/opsAutomation";
import { canRunAutomation, assertCanCreateWorkspace, assertCanInviteMember, runWithUserWorkspaceLock, LimitError } from "../../../stubs/limits";
import { parseOpsQuery } from "../../../services/opsQuery";
import {
  recordTaskEvent,
  getSprintBurndown,
  getBurnupReport,
  getVelocityReport,
  getCFDReport,
  getCycleLeadTimeReport,
  backfillTaskEventsFromAudit,
} from "../../../services/opsReports";
import { WireConversationModel } from "../../../models/WireModel";
import { uploadFile, openFileDownloadStream, deleteFile } from "../../../services/gridFileStorage";
import { setUploadHeaders } from "../../../lib/fileHeaders";
import { getMemberRole, requireWorkspaceAccess, WorkspaceScopedRequest, canWrite } from "../middleware/workspaceAccess";
import { requireCapability, canLeadWork, canManageWorkspace, canManageTeamWork, isTeamMember } from "../permissions";
import { findOrCreateDefaultTeam, buildTeamScopedTaskFilter, ensureDefaultTeamsExist } from "../teamScope";
import UserModel from "../../../models/User";
import crypto from "node:crypto";
import rateLimit from "express-rate-limit";
import { sendWorkspaceInviteEmail, sendFormAssignedEmail, sendTaskAssignedEmail } from "../../../services/mail";
import { notifyUser, notifyUsers } from "../../../services/pmxNotifications";
import { broadcastToUser, evictUserFromProject } from "../../../services/wireHub";
import { pmxLiveSync, markPmxChanged } from "../../../services/pmxLiveSync";
import { env } from "../../../config/env";

export const pmxRouter = Router();

// Apply auth middleware to all PMX routes
pmxRouter.use(authMiddleware);
// Pushes a "pmx:changed" socket ping after every successful mutation so
// other open clients refetch — see services/pmxLiveSync.ts.
pmxRouter.use(pmxLiveSync);

// ==========================================
// HELPERS
// ==========================================

// Invite code alphabet — excludes the visually-ambiguous pairs called out
// in the spec (O/0, I/1, S/5), 30 symbols. Generated with crypto.randomInt
// (Node's CSPRNG, unbiased over an arbitrary range — never Math.random()),
// matching this codebase's existing convention of node:crypto for every
// other opaque id/token (crypto.randomUUID, crypto.randomBytes).
const INVITE_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRTUVWXYZ";

function generateInviteCodePlaintext(): string {
  let raw = "";
  for (let i = 0; i < 8; i++) {
    raw += INVITE_CODE_ALPHABET[crypto.randomInt(0, INVITE_CODE_ALPHABET.length)];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

// Accepts either "X7K9MP42" or "X7K9-MP42" and normalizes to the latter,
// uppercased, before hashing — so both forms of the same code validate.
function normalizeInviteCode(input: string): string {
  const stripped = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return stripped.length === 8 ? `${stripped.slice(0, 4)}-${stripped.slice(4)}` : stripped;
}

function hashInviteCode(normalized: string): string {
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

// Explicit constant-time comparison of the two hash buffers, on top of the
// DB's own equality lookup — belt-and-suspenders against any timing signal
// leaking whether a near-miss hash was close to a real one.
function hashesMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

// Rate limiter for the two public-to-any-authenticated-user invite-code
// endpoints — the whole point of an 8-character code is that it's short
// enough for a human to type, which also makes it short enough to try to
// brute-force without this. Same express-rate-limit pattern already used
// for the public contact-form endpoint (api/routes/contact.ts).
const inviteCodeLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { success: false, error: "Too many attempts. Please try again later." },
});

async function logAudit(req: AuthenticatedRequest, projectId: string, action: string, details: string, entityType: string, entityId?: string) {
  // Every mutation that audits also knows its projectId — the most reliable
  // place to hand it to live sync for routes keyed only by entity id.
  markPmxChanged(req, projectId);
  try {
    await PmxAuditLogModel.create({
      projectId,
      userId: req.userId,
      action,
      details,
      entityType,
      entityId
    });
  } catch (err) {
    console.error("[PMX Audit Log] Failed to log audit:", err);
  }
}

const DEFAULT_BOARD_COLUMNS: Array<{ name: string; category: PmxBoardColumnCategory; color: PmxBoardColumnColor }> = [
  { name: "To Do", category: "todo", color: "neutral" },
  { name: "In Progress", category: "in_progress", color: "blue" },
  { name: "In Review", category: "review", color: "purple" },
  { name: "Completed", category: "done", color: "green" },
];

// Lazily seeds a project's 4 default board columns the first time anyone
// lists them — mirrors the milestone lazy-migration pattern, no backfill
// job needed.
async function ensureDefaultBoardColumns(projectId: string, userId: string) {
  const existingCount = await PmxBoardColumnModel.countDocuments({ projectId, isDeleted: false });
  if (existingCount > 0) return;
  await PmxBoardColumnModel.insertMany(
    DEFAULT_BOARD_COLUMNS.map((c, i) => ({ projectId, name: c.name, category: c.category, color: c.color, order: i, isDefault: true, createdBy: userId }))
  );
}

// The one load-bearing invariant for board columns: task.status is a
// hard-enforced 4-value Mongoose enum that the AI regenerate diff's "never
// touch a done task" gate and ~15 other places read via exact-string
// comparison. Every write that moves a task into a column MUST go through
// this helper so status stays perpetually derived from the column's
// category — never set independently, never left stale. Returns null if
// the column doesn't exist, isn't in this project, or is archived.
async function applyColumnMove(projectId: string, columnId: string): Promise<{ columnId: string; status: PmxBoardColumnCategory } | null> {
  const column = await PmxBoardColumnModel.findOne({ _id: columnId, projectId, isDeleted: false });
  if (!column) return null;
  return { columnId: column._id.toString(), status: column.category };
}

// Mirrors nextRankForGroup, scoped to {projectId, columnId} instead of
// {projectId, sprintId} — deliberately a separate field/grouping, see
// PmxExecutionTask.boardRank's own comment for why the two must not share
// one stored number.
async function nextBoardRank(projectId: string, columnId?: string | null): Promise<number> {
  const top = await PmxExecutionTaskModel.findOne({ projectId, columnId: columnId || null, isDeleted: false })
    .sort({ boardRank: -1 })
    .select("boardRank");
  return (top?.boardRank ?? 0) + 1000;
}

// Materializes a workspace the moment it gets real content — the frontend no
// longer eagerly creates a blank "Untitled N" workspace up front; instead a
// fresh projectId is only promoted to an actual workspace (and shows up in
// GET /projects) here, the first time a source is added
// under it. $setOnInsert means this is a no-op for a projectId that
// already has a workspace — an existing name is never overwritten.
//
// Looked up by projectId alone (not projectId+userId) since the workspace
// doc is shared once a workspace has members — callers MUST verify the
// caller already has access before calling this for an EXISTING workspace
// (see the inline genesis gate on POST /inputs);
// this function itself only decides what happens for a brand-new projectId,
// where the caller becomes the owner.
async function ensureWorkspace(projectId: string, userId: string, name: string) {
  return runWithUserWorkspaceLock(userId, async () => {
    // Checked before the upsert (not derived from its result) so ownership
    // is only granted the one time this projectId truly had no workspace
    // yet — a plain upsert result doesn't cleanly distinguish "just created"
    // from "already existed" across mongoose versions/typings.
    const existedBefore = await PmxUnderstandingModel.exists({ projectId, isDeleted: false });

    // A brand-new workspace materializing from its first source is still
    // a workspace creation — check the limit here too, not just on the
    // explicit POST /projects path. Thrown OUT of the function
    // (past the swallow-all catch below) so the caller returns a real 402.
    if (!existedBefore) {
      await assertCanCreateWorkspace(userId);
    }

    try {
      await PmxUnderstandingModel.findOneAndUpdate(
        { projectId, isDeleted: false },
        {
          $setOnInsert: {
            projectId,
            userId,
            productSummary: { name: name?.trim() || "Untitled", oneLiner: "", category: "SaaS", stage: "idea" },
          },
        },
        { upsert: true }
      );

      if (!existedBefore) {
        await PmxWorkspaceMemberModel.findOneAndUpdate(
          { projectId, userId },
          { $setOnInsert: { projectId, userId, role: "owner", joinedAt: new Date() } },
          { upsert: true }
        );
      }
    } catch (err) {
      console.error("[PMX] Failed to materialize workspace:", err);
    }
  });
}

// ==========================================
// 0. PROJECT / PRODUCT LIFECYCLE
// ==========================================

// List every PMX workspace the caller is a MEMBER of (owner, admin, or
// member — not just the ones they created). `PmxUnderstandingModel` doubles
// as the workspace registry — a row here is what makes a projectId a "real"
// workspace. Rows are created explicitly (POST /projects) or implicitly the
// moment a projectId gets real content (see ensureWorkspace, called from
// idea generation and source creation) — never as a side effect of a GET.
pmxRouter.get("/projects", async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.userId!;
    const memberships = await PmxWorkspaceMemberModel.find({ userId }, { projectId: 1, role: 1, joinedAt: 1 });
    const roleByProject = new Map(memberships.map((m) => [m.projectId, m.role]));
    const joinedAtByProject = new Map(memberships.map((m) => [m.projectId, m.joinedAt]));
    const projectIds = [...roleByProject.keys()];

    const workspaces = await PmxUnderstandingModel.find({ projectId: { $in: projectIds }, isDeleted: false });

    const inputAgg = await PmxInputModel.aggregate([
      { $match: { projectId: { $in: projectIds }, isDeleted: false } },
      { $sort: { createdAt: 1 } },
      {
        $group: {
          _id: "$projectId",
          count: { $sum: 1 },
          first: { $first: "$$ROOT" },
          lastCreatedAt: { $last: "$createdAt" },
        },
      },
    ]);
    const inputsByProject = new Map(inputAgg.map((r) => [r._id as string, r]));

    // Total member count per workspace — shown on the Workspaces page card
    // so a joined user can see how many teammates are already there.
    const memberAgg = await PmxWorkspaceMemberModel.aggregate([
      { $match: { projectId: { $in: projectIds } } },
      { $group: { _id: "$projectId", count: { $sum: 1 } } },
    ]);
    const memberCountByProject = new Map(memberAgg.map((r) => [r._id as string, r.count as number]));

    const data = workspaces
      .map((w) => {
        const agg = inputsByProject.get(w.projectId);
        const sourceCount = agg?.count ?? 0;
        const primarySource = agg?.first
          ? { _id: agg.first._id, name: agg.first.name, url: agg.first.url, type: agg.first.type }
          : null;
        const updatedAt = agg?.lastCreatedAt && agg.lastCreatedAt > w.updatedAt ? agg.lastCreatedAt : w.updatedAt;
        return {
          projectId: w.projectId,
          name: w.workspaceName || w.productSummary?.name || "Untitled Project",
          purpose: w.workspacePurpose || "",
          sourceCount,
          isProject: sourceCount >= 2,
          primarySource,
          updatedAt,
          role: roleByProject.get(w.projectId) || "member",
          memberCount: memberCountByProject.get(w.projectId) ?? 1,
          joinedAt: joinedAtByProject.get(w.projectId) || w.createdAt,
        };
      })
      .sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));

    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Create a new PMX workspace. Just materializes a fresh `projectId` and its
// placeholder understanding doc — every other endpoint already works with
// any projectId string, so nothing else needs to know about it up front.
pmxRouter.post("/projects", async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.userId!;
    const result = await runWithUserWorkspaceLock(userId, async () => {
      // Enforce the plan's workspace limit against the authenticated account (unrestricted in dev)
      await assertCanCreateWorkspace(userId);
      let name = (req.body?.name as string | undefined)?.trim();
      const purpose = (req.body?.purpose as string | undefined)?.trim() || "";
      const category = (req.body?.category as string | undefined)?.trim() || "SaaS";

      if (!name) {
        // Number untitled workspaces like browser tabs: Untitled 1, Untitled 2…
        const untitled = await PmxUnderstandingModel.find(
          { userId, isDeleted: false, "productSummary.name": { $regex: /^Untitled \d+$/ } },
          { "productSummary.name": 1 }
        );
        const nextNumber = untitled.reduce((max, w) => {
          const n = parseInt(w.productSummary?.name?.replace("Untitled ", "") || "0", 10);
          return Number.isFinite(n) && n > max ? n : max;
        }, 0) + 1;
        name = `Untitled ${nextNumber}`;
      }
      const projectId = crypto.randomUUID();

      await PmxUnderstandingModel.create({
        projectId,
        userId,
        workspaceName: name,
        workspacePurpose: purpose,
        productSummary: { name, oneLiner: "", category, stage: "idea" },
      });
      await PmxWorkspaceMemberModel.create({ projectId, userId, role: "owner", joinedAt: new Date() });

      return { projectId, name, purpose };
    });

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// Rename a workspace — a targeted update of just productSummary.name so it
// can be called from the Products list without loading (and risking
// clobbering) the rest of that workspace's understanding doc.
pmxRouter.put("/projects/:projectId/rename", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const name = (req.body?.name as string | undefined)?.trim();
    if (!name) return res.status(400).json({ success: false, error: "A name is required" });

    const understanding = await PmxUnderstandingModel.findOneAndUpdate(
      { projectId, isDeleted: false },
      { $set: { "productSummary.name": name } },
      { new: true }
    );
    if (!understanding) return res.status(404).json({ success: false, error: "Workspace not found" });

    await logAudit(req, projectId, "project_renamed", `Renamed workspace to "${name}"`, "PmxUnderstanding", understanding._id.toString());
    res.json({ success: true, data: { projectId, name } });
  } catch (err) {
    next(err);
  }
});

// Delete a workspace and the data scoped to it. Audit logs are preserved.
// Owner-only: this also destroys every other member's access.
pmxRouter.delete("/projects/:projectId", requireWorkspaceAccess("owner"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    if (!projectId) {
      return res.status(400).json({ success: false, error: "projectId is required" });
    }

    const filter = { projectId };
    const softDelete = { isDeleted: true };

    const [inputs, understanding, tasks] = await Promise.all([
      PmxInputModel.updateMany(filter, softDelete),
      PmxUnderstandingModel.updateMany(filter, softDelete),
      PmxExecutionTaskModel.updateMany(filter, softDelete),
    ]);
    await Promise.all([
      PmxWorkspaceMemberModel.deleteMany(filter),
      PmxWorkspaceInviteModel.deleteMany(filter),
      PmxWorkspaceInviteCodeModel.deleteMany(filter),
    ]);

    await logAudit(
      req,
      projectId,
      "project_deleted",
      `Deleted product "${projectId}" and all related data.`,
      "PmxProject",
      projectId
    );

    res.json({
      success: true,
      message: "Product and all related data deleted successfully.",
      data: {
        inputsRemoved: inputs.modifiedCount,
        understandingRemoved: understanding.modifiedCount,
        tasksRemoved: tasks.modifiedCount,
      }
    });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 1. INPUT SOURCES ENDPOINTS (Stage 1)
// ==========================================

// Get all inputs
pmxRouter.get("/projects/:projectId/inputs", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId } = req.params;
    const inputs = await PmxInputModel.find({
      projectId,
      isDeleted: false
    }).sort({ createdAt: -1 });

    res.json({ success: true, data: inputs });
  } catch (err) {
    next(err);
  }
});

// Create new input source. This is a "genesis" route — projectId may not
// have a workspace yet (see ensureWorkspace) — so it can't use the standard
// requireWorkspaceAccess() middleware, which would 403 the very first
// source in a brand-new workspace. Gate inline: only enforce membership if
// the workspace already exists; a truly new projectId has no gate, since
// the caller is about to become its owner via ensureWorkspace.
pmxRouter.post("/projects/:projectId/inputs", async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, type, url, content, metadata = {} } = req.body;
    if (!name || !type) {
      return res.status(400).json({ success: false, error: "Name and Type are required fields" });
    }

    const existingWorkspace = await PmxUnderstandingModel.exists({ projectId, isDeleted: false });
    if (existingWorkspace) {
      const role = await getMemberRole(projectId, req.userId!);
      if (!role) return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const summary = String(content || url || name).replace(/\s+/g, " ").trim().slice(0, 160) || "Source added.";

    const inputNode = await PmxInputModel.create({
      projectId,
      userId: req.userId,
      name,
      type,
      url,
      content,
      metadata,
      status: "completed",
      summary,
      history: [{ status: "completed", note: "Source successfully uploaded and parsed." }]
    });

    // Connecting a source materializes the workspace — a no-op if this projectId already has one.
    await ensureWorkspace(projectId, req.userId!, name);

    await logAudit(req, projectId, "input_created", `Imported new source: "${name}" (${type})`, "PmxInput", inputNode._id.toString());

    res.json({ success: true, data: inputNode });
  } catch (err) {
    next(err);
  }
});

// Soft delete input source
pmxRouter.delete("/projects/:projectId/inputs/:id", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const existing = await PmxInputModel.findOne({ _id: req.params.id, projectId: req.params.projectId, isDeleted: false });
    if (!existing) return res.status(404).json({ success: false, error: "Source not found in this workspace" });

    const input = await PmxInputModel.findOneAndUpdate(
      { _id: req.params.id, projectId: req.params.projectId, isDeleted: false },
      { isDeleted: true },
      { new: true }
    );
    if (!input) return res.status(404).json({ success: false, error: "Source not found in this workspace" });

    await logAudit(req, input.projectId, "input_deleted", `Deleted source node: "${input.name}"`, "PmxInput", input._id.toString());
    res.json({ success: true, message: "Source deleted successfully." });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// ACTIVITY LOG
// ==========================================

pmxRouter.get("/history", requireWorkspaceAccess(), requireCapability(canLeadWork), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = (req.query.projectId as string) || "default";
    const history = await PmxAuditLogModel.find({ projectId }).sort({ createdAt: -1 });
    res.json({ success: true, data: history });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// WORKSPACE PROFILE
// ==========================================

// Get current product understanding. Deliberately does NOT auto-create a
// placeholder anymore — this used to fire on every page load/tab switch
// (via fetchAll), which meant just looking at a brand-new projectId
// silently materialized it as a real "My Product Workspace" workspace.
// Workspaces only become real via POST /projects or ensureWorkspace — this route just reports what's there, or null.
//
// Not gated with requireWorkspaceAccess() — fetchAll() polls this for a
// projectId that may have no workspace (and so no membership) yet, and
// should just get null back; membership is enforced once a workspace
// actually exists.
pmxRouter.get("/understanding", async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = (req.query.projectId as string) || "default";
    const understanding = await PmxUnderstandingModel.findOne({ projectId, isDeleted: false });
    if (understanding && !(await getMemberRole(projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    res.json({ success: true, data: understanding || null });
  } catch (err) {
    next(err);
  }
});

// Save the workspace profile: also the save path for the Workspace settings
// section (workspaceName/workspaceDescription/inviteLinksEnabled).
//
// Genesis route, same reasoning as POST /inputs: Settings is reachable for
// a projectId that hasn't materialized a workspace yet (no NAV_GATES entry
// blocks it), and this is the one existing path that creates the
// PmxUnderstandingModel doc directly rather than via ensureWorkspace — so it
// can't use the blanket requireWorkspaceAccess() middleware either.
pmxRouter.put("/understanding", async (req: AuthenticatedRequest, res, next) => {
  try {
    const {
      projectId = "default", productSummary, workspaceName, workspaceDescription, inviteLinksEnabled,
    } = req.body;
    let understanding = await PmxUnderstandingModel.findOne({ projectId, isDeleted: false });

    if (!understanding) {
      understanding = await runWithUserWorkspaceLock(req.userId!, async () => {
        const doubleCheck = await PmxUnderstandingModel.findOne({ projectId, isDeleted: false });
        if (!doubleCheck) {
          await assertCanCreateWorkspace(req.userId!);
          const doc = new PmxUnderstandingModel({ projectId, userId: req.userId, version: 1 });
          await PmxWorkspaceMemberModel.findOneAndUpdate(
            { projectId, userId: req.userId! },
            { $setOnInsert: { projectId, userId: req.userId!, role: "owner", joinedAt: new Date() } },
            { upsert: true }
          );
          return doc;
        }
        return doubleCheck;
      });
    } else {
      const understandingRole = await getMemberRole(projectId, req.userId!);
      if (!canWrite(understandingRole)) {
        return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
      }
      // workspaceName/workspaceDescription/inviteLinksEnabled are workspace
      // settings: owner/admin only. productSummary is writable by any
      // non-viewer member.
      const touchesWorkspaceSettings =
        workspaceName !== undefined || workspaceDescription !== undefined ||
        inviteLinksEnabled !== undefined;
      if (touchesWorkspaceSettings && !canManageWorkspace(understandingRole)) {
        return res.status(403).json({ success: false, error: "Only workspace owners and admins can change workspace settings." });
      }
      understanding.version += 1;
      // Push history
      understanding.history.push({
        updatedAt: new Date(),
        updatedBy: req.userId!,
        understandingData: {
          productSummary: understanding.productSummary,
        }
      });
    }

    understanding.productSummary = productSummary;
    if (workspaceName !== undefined) understanding.workspaceName = workspaceName;
    if (workspaceDescription !== undefined) understanding.workspaceDescription = workspaceDescription;
    if (inviteLinksEnabled !== undefined) understanding.inviteLinksEnabled = !!inviteLinksEnabled;

    await understanding.save();
    await logAudit(req, projectId, "understanding_updated", "Updated the workspace profile.", "PmxUnderstanding", understanding._id.toString());

    res.json({ success: true, data: understanding });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// TASKS
// ==========================================

// Get all execution tickets
// Team-scoped: Owner/Admin/PM see every task (unchanged); every other role
// only sees tasks belonging to a team they're on (lead or member) — the
// single chokepoint every Ops surface (Board/Backlog/Sprints/Timeline/
// Calendar) reads through, so this is where §33's "API queries must be
// scoped, not just hidden with CSS" is actually enforced.
pmxRouter.get("/tasks", requireWorkspaceAccess(), async (req: WorkspaceScopedRequest, res, next) => {
  try {
    const projectId = (req.query.projectId as string) || "default";
    const scope = await buildTeamScopedTaskFilter(projectId, req.workspaceRole ?? null, req.userId!);
    const filter: Record<string, any> = { projectId, isDeleted: false, ...scope };
    let crossTeamDependencies: Array<{ taskId: string; title: string; teamName: string; status: string; dueDate?: Date }> = [];
    const tasks = await PmxExecutionTaskModel.find(filter).sort({ priority: 1 });

    // Cross-team dependency stubs (§15) — a task in MY team may depend on a
    // task in a team I can't otherwise see. Surface just enough to know it
    // exists and what's blocking it, never the other team's full record.
    if (filter.$or) {
      const myTaskIds = new Set(tasks.map((t) => (t._id as any).toString()));
      const externalIds = [...new Set(tasks.flatMap((t) => t.dependencyTaskIds || []).filter((id) => !myTaskIds.has(id)))];
      if (externalIds.length > 0) {
        const externalTasks = await PmxExecutionTaskModel.find({ _id: { $in: externalIds }, isDeleted: false }, { title: 1, status: 1, dueDate: 1, teamId: 1, department: 1 });
        const externalTeamIds = [...new Set(externalTasks.map((t) => t.teamId).filter((id): id is string => !!id))];
        const teamNameById = new Map((await PmxTeamModel.find({ _id: { $in: externalTeamIds } }, { name: 1 })).map((t) => [(t._id as any).toString(), t.name]));
        crossTeamDependencies = externalTasks.map((t) => ({
          taskId: (t._id as any).toString(),
          title: t.title,
          teamName: (t.teamId && teamNameById.get(t.teamId)) || t.department,
          status: t.status,
          dueDate: t.dueDate,
        }));
      }
    }

    // Lazily backfill a key for any task created before Ops/Backlog existed
    // — self-healing on read instead of a separate migration script.
    const keyless = tasks.filter((t) => !t.key);
    for (const t of keyless) {
      t.key = await nextIssueKey(projectId);
      await t.save();
    }

    // R1.1 Checklists (P0): Existing acceptance criteria become a checklist called "Acceptance criteria"
    for (const t of tasks) {
      if ((!t.checklists || t.checklists.length === 0) && t.acceptanceCriteria && t.acceptanceCriteria.length > 0) {
        t.checklists = [
          {
            id: randomUUID(),
            name: "Acceptance criteria",
            items: t.acceptanceCriteria.map((c) => ({
              id: randomUUID(),
              text: c,
              done: t.status === "done",
            })),
          },
        ];
        await t.save();
      }
    }

    res.json({ success: true, data: tasks, meta: { crossTeamDependencies } });
  } catch (err) {
    next(err);
  }
});

// Create task manually
pmxRouter.post("/tasks", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const {
      projectId = "default", title, description = "", type = "other", department = "Engineering", milestone, sprintPlan = "Backlog",
      priority = "medium", timeEstimate = "1d", assignee, dependencies = [],
      issueType = "task", parentId, storyPoints, assigneeUserId, reporterUserId, labels = [], sprintId, dueDate,
      milestoneId, startDate, isBlocked, columnId,
      checklists = [], coverAttachmentId, coverColor, watchers = [], recurrence, acceptanceCriteria = []
    } = req.body;
    // Description is genuinely optional (Backlog's own "Create issue" modal
    // labels it "(optional)", and Timeline's quick-add composer never
    // collects one at all) — only a real title is required.
    if (!title || !String(title).trim()) {
      return res.status(400).json({ success: false, error: "A title is required" });
    }

    // Same columnId-derives-status invariant as PUT /tasks/:id — a task
    // created directly onto a board column must never disagree with it.
    let resolvedStatus: PmxBoardColumnCategory | undefined;
    let resolvedColumnId: string | undefined;
    let boardRank: number | undefined;
    if (columnId) {
      const moved = await applyColumnMove(projectId, columnId);
      if (!moved) return res.status(404).json({ success: false, error: "Workflow stage not found." });
      resolvedStatus = moved.status;
      resolvedColumnId = moved.columnId;
      boardRank = await nextBoardRank(projectId, moved.columnId);
    }

    const [key, rank] = await Promise.all([nextIssueKey(projectId), nextRankForGroup(projectId, sprintId)]);

    let initialChecklists = checklists;
    if (initialChecklists.length === 0 && acceptanceCriteria && acceptanceCriteria.length > 0) {
      initialChecklists = [
        {
          id: randomUUID(),
          name: "Acceptance criteria",
          items: acceptanceCriteria.map((c: string) => ({ id: randomUUID(), text: c, done: false })),
        },
      ];
    }

    const initialWatchers = Array.from(new Set([
      req.userId,
      ...(watchers || []),
      ...(assigneeUserId ? [assigneeUserId] : [])
    ].filter(Boolean))) as string[];

    const task = await PmxExecutionTaskModel.create({
      projectId,
      userId: req.userId,
      title,
      description,
      type,
      department,
      milestone,
      sprintPlan,
      priority,
      timeEstimate,
      assignee,
      dependencies,
      key,
      issueType,
      parentId,
      storyPoints,
      assigneeUserId,
      reporterUserId: reporterUserId || req.userId,
      labels,
      sprintId,
      rank,
      dueDate,
      milestoneId,
      startDate,
      isBlocked,
      ...(resolvedStatus ? { status: resolvedStatus } : {}),
      columnId: resolvedColumnId,
      boardRank,
      checklists: initialChecklists,
      coverAttachmentId,
      coverColor,
      watchers: initialWatchers,
      recurrence,
      acceptanceCriteria
    });

    await logAudit(req, projectId, "task_created", `Created sprint ticket: "${title}"`, "PmxExecutionTask", task._id.toString());

    // R3.1 Automation: task_created trigger
    dispatchAutomationEvent({
      projectId,
      triggerType: "task_created",
      triggerPayload: { task, taskId: task._id.toString() },
      actorUserId: req.userId,
    }).catch((err) => console.error("Automation error on task_created:", err));

    res.json({ success: true, data: task });
  } catch (err) {
    next(err);
  }
});

// Update task details / status / Kanban columns
pmxRouter.put("/tasks/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const {
      status, title, description, type, department, milestone, sprintPlan, priority, timeEstimate, assignee, dependencies,
      issueType, parentId, storyPoints, assigneeUserId, reporterUserId, labels, sprintId, rank, dueDate,
      milestoneId, startDate, isBlocked, blockedReason, blockedAt, dependencyTaskIds,
      columnId, boardRank,
      checklists, coverAttachmentId, coverColor, watchers, recurrence,
      customFields, statusId, resolution, originalEstimateMin, remainingMin, fixVersionIds
    } = req.body;
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task ticket not found" });
    const taskRole = await getMemberRole(task.projectId, req.userId!);
    if (!canWrite(taskRole)) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    // Assignment specifically (not general task editing — status/priority/
    // comments stay under the canWrite check above, unchanged) is gated to
    // the task's team lead or an owner/admin, per the task-assignment
    // hierarchy: Owner/Admin -> anyone, Team Lead -> their team, Member ->
    // cannot arbitrarily assign.
    if (assigneeUserId !== undefined && assigneeUserId !== task.assigneeUserId) {
      const team = task.teamId
        ? await PmxTeamModel.findById(task.teamId)
        : await PmxTeamModel.findOne({ projectId: task.projectId, name: task.department });
      if (!canManageTeamWork(taskRole, req.userId!, team || { leadUserIds: [] })) {
        return res.status(403).json({ success: false, error: "Only that team's lead (or a workspace owner/admin) can assign this task." });
      }
    }

    // 2 levels deep max: epic -> issue -> subtask. Reject a parentId whose
    // own parent already has a parent (would make this a 3rd level).
    if (parentId !== undefined && parentId) {
      const parent = await PmxExecutionTaskModel.findOne({ _id: parentId, isDeleted: false }).select("parentId");
      if (parent?.parentId) {
        const grandparent = await PmxExecutionTaskModel.findOne({ _id: parent.parentId, isDeleted: false }).select("parentId");
        if (grandparent?.parentId) {
          return res.status(400).json({ success: false, error: "Issue hierarchy only supports 2 levels (epic → issue → subtask)." });
        }
      }
    }

    // Snapshot for the field_changed automation trigger (which fields moved).
    const before = task.toObject() as Record<string, any>;
    const oldStatus = task.status;
    const oldStatusId = task.statusId;
    const oldSprintId = task.sprintId;
    const oldColumnId = task.columnId;
    const oldAssigneeUserId = task.assigneeUserId;
    const oldTeamId = task.teamId;
    const oldStoryPoints = task.storyPoints;
    const oldPriority = task.priority;

    // ── Task status / column movement authorization ────────────────────
    // A status or column change is a "move" in the pipeline sense — it
    // signals work progressing (or regressing) between workflow stages.
    // Only the task's assignee, a workspace owner, or an admin may make
    // that call. Every other role can edit other fields (title, description,
    // priority, due date, story points, etc.) but cannot move the task.
    const isStatusChange = status !== undefined && status !== task.status;
    const isColumnChange = columnId !== undefined && columnId !== null &&
      String(columnId) !== String(task.columnId ?? "");

    if (isStatusChange || isColumnChange) {
      const isOwnerOrAdmin = taskRole === "owner" || taskRole === "admin";
      const isAssignee = !!task.assigneeUserId && task.assigneeUserId === req.userId;

      if (!isOwnerOrAdmin && !isAssignee) {
        const reason = task.assigneeUserId
          ? "Only the assigned person or a workspace admin/owner can move this task."
          : "This task has no assignee. Only an admin or owner can move it.";
        return res.status(403).json({ success: false, error: reason });
      }
    }
    // ── end movement authorization ──────────────────────────────────────

    let derivedStatus: string | undefined = status;
    if (columnId !== undefined && columnId) {
      const moved = await applyColumnMove(task.projectId, columnId);
      if (!moved) return res.status(404).json({ success: false, error: "Workflow stage not found." });
      derivedStatus = moved.status;
    }

    if (statusId !== undefined) {
      if (statusId) {
        const customStatusDoc = await PmxStatusModel.findOne({ _id: statusId, projectId: task.projectId });
        if (customStatusDoc) {
          task.statusId = customStatusDoc._id.toString();
          derivedStatus = customStatusDoc.category;
        }
      } else {
        task.statusId = undefined;
      }
    }

    // Workflow validation (R2.2)
    if (derivedStatus && (derivedStatus !== oldStatus || (statusId && statusId !== oldStatusId))) {
      const workflow = await PmxWorkflowModel.findOne({
        projectId: task.projectId,
        issueType: { $in: [task.issueType, "all"] },
      }).sort({ issueType: -1 });

      if (workflow && workflow.transitions.length > 0) {
        const fromVal = oldStatusId || oldStatus;
        const toVal = task.statusId || derivedStatus;
        const allowed = workflow.transitions.find(
          (t) =>
            (t.fromStatusId === "*" || t.fromStatusId === fromVal || t.fromStatusId === oldStatus) &&
            (t.toStatusId === toVal || t.toStatusId === derivedStatus)
        );
        if (!allowed) {
          return res.status(400).json({
            success: false,
            error: `Transition from "${oldStatus}" to "${derivedStatus}" is not permitted by the workflow.`,
          });
        }
        if (allowed.requiredFields?.length) {
          for (const reqField of allowed.requiredFields) {
            const val = req.body[reqField] ?? (task as any)[reqField];
            if (val === undefined || val === null || val === "") {
              return res.status(400).json({
                success: false,
                error: `Workflow requires field "${reqField}" to complete this transition.`,
              });
            }
          }
        }
      }
    }

    // A status-only change (Today, Backlog) must move the board card
    // too: a task that keeps its old columnId would sit in "To do" while done.
    if (derivedStatus && derivedStatus !== oldStatus && !columnId && task.columnId) {
      const current = await PmxBoardColumnModel.findOne({ _id: task.columnId, projectId: task.projectId, isDeleted: false }).select("category");
      if (current?.category !== derivedStatus) {
        const target = await PmxBoardColumnModel.findOne({ projectId: task.projectId, category: derivedStatus as PmxBoardColumnCategory, isDeleted: false }).sort({ order: 1 }).select("_id");
        // No such column: clear it, and the board falls back to the status.
        task.columnId = target ? target._id.toString() : undefined;
        if (boardRank === undefined) task.boardRank = await nextBoardRank(task.projectId, task.columnId);
      }
    }

    const updates: Record<string, any> = {
      status: derivedStatus, title, description, type, department, milestone, sprintPlan, priority, timeEstimate, assignee, dependencies,
      issueType, parentId, storyPoints, assigneeUserId, reporterUserId, labels, sprintId, rank, dueDate,
      milestoneId, startDate, isBlocked, blockedReason, blockedAt, dependencyTaskIds,
      columnId, boardRank,
      checklists, coverAttachmentId, coverColor, watchers, recurrence,
      customFields, statusId, resolution, originalEstimateMin, remainingMin, fixVersionIds
    };
    for (const [key, value] of Object.entries(updates)) {
      if (value !== undefined) (task as any)[key] = value;
    }

    if (assigneeUserId && (!task.watchers || !task.watchers.includes(assigneeUserId))) {
      if (!task.watchers) task.watchers = [];
      task.watchers.push(assigneeUserId);
    }

    if (rank !== undefined) {
      const targetSprintId = sprintId !== undefined ? sprintId : task.sprintId;
      const siblings = await PmxExecutionTaskModel.find({
        projectId: task.projectId,
        sprintId: targetSprintId || null,
        isDeleted: false,
        _id: { $ne: task._id }
      })
        .sort({ rank: 1 })
        .select("rank");
      const tooClose = siblings.some((s) => Math.abs(s.rank - rank) < 0.001);
      if (tooClose) {
        const ordered = [...siblings.map((s) => ({ id: s._id.toString(), rank: s.rank })), { id: task._id.toString(), rank }].sort(
          (a, b) => a.rank - b.rank
        );
        await Promise.all(
          ordered.map((entry, i) => {
            const newRank = (i + 1) * 1000;
            if (entry.id === task._id.toString()) {
              task.rank = newRank;
              return Promise.resolve();
            }
            return PmxExecutionTaskModel.updateOne({ _id: entry.id }, { rank: newRank });
          })
        );
      }
    }

    if (boardRank !== undefined) {
      const targetColumnId = columnId !== undefined ? columnId : task.columnId;
      const siblings = await PmxExecutionTaskModel.find({
        projectId: task.projectId,
        columnId: targetColumnId || null,
        isDeleted: false,
        _id: { $ne: task._id }
      })
        .sort({ boardRank: 1 })
        .select("boardRank");
      const tooClose = siblings.some((s) => Math.abs((s.boardRank ?? 0) - boardRank) < 0.001);
      if (tooClose) {
        const ordered = [...siblings.map((s) => ({ id: s._id.toString(), boardRank: s.boardRank ?? 0 })), { id: task._id.toString(), boardRank }].sort(
          (a, b) => a.boardRank - b.boardRank
        );
        await Promise.all(
          ordered.map((entry, i) => {
            const newBoardRank = (i + 1) * 1000;
            if (entry.id === task._id.toString()) {
              task.boardRank = newBoardRank;
              return Promise.resolve();
            }
            return PmxExecutionTaskModel.updateOne({ _id: entry.id }, { boardRank: newBoardRank });
          })
        );
      }
    }

    await task.save();

    // R2.6 Record task events for status/field history
    if (task.status !== oldStatus) {
      // Awaited: Ops asks for points as soon as this request returns.
      await recordTaskEvent({ projectId: task.projectId, taskId: task._id.toString(), field: "status", from: oldStatus, to: task.status, by: req.userId! });
    }
    if (task.assigneeUserId !== oldAssigneeUserId) {
      void recordTaskEvent({ projectId: task.projectId, taskId: task._id.toString(), field: "assignee", from: oldAssigneeUserId, to: task.assigneeUserId, by: req.userId! });
    }
    if (String(task.sprintId || "") !== String(oldSprintId || "")) {
      void recordTaskEvent({ projectId: task.projectId, taskId: task._id.toString(), field: "sprint", from: oldSprintId, to: task.sprintId, by: req.userId! });
    }
    if (task.storyPoints !== oldStoryPoints) {
      void recordTaskEvent({ projectId: task.projectId, taskId: task._id.toString(), field: "storyPoints", from: oldStoryPoints, to: task.storyPoints, by: req.userId! });
    }
    if (task.priority !== oldPriority) {
      void recordTaskEvent({ projectId: task.projectId, taskId: task._id.toString(), field: "priority", from: oldPriority, to: task.priority, by: req.userId! });
    }

    if (columnId !== undefined && String(columnId || "") !== String(oldColumnId || "")) {
      await logAudit(req, task.projectId, "task_moved", `Moved ticket: "${task.title}"`, "PmxExecutionTask", task._id.toString());
    } else if (sprintId !== undefined && String(sprintId || "") !== String(oldSprintId || "")) {
      await logAudit(req, task.projectId, "task_moved", `Moved ticket: "${task.title}"`, "PmxExecutionTask", task._id.toString());
    } else if (status !== undefined && status !== oldStatus) {
      await logAudit(req, task.projectId, "task_status_changed", `Changed ticket state: "${task.title}" -> ${status}`, "PmxExecutionTask", task._id.toString());
    } else {
      await logAudit(req, task.projectId, "task_updated", `Modified sprint ticket attributes: "${task.title}"`, "PmxExecutionTask", task._id.toString());
    }

    // R1.4 Notify watchers on status changes
    if (task.status !== oldStatus) {
      const notifyWatcherIds = (task.watchers || []).filter((w: string) => w !== req.userId);
      for (const watcherId of notifyWatcherIds) {
        await notifyUser({
          projectId: task.projectId,
          userId: watcherId,
          type: "mention",
          title: `Task status changed: ${task.key || task.title}`,
          body: `Moved from ${oldStatus} to ${task.status}`,
          link: "/pmx/ops/board",
          entityType: "PmxExecutionTask",
          entityId: task._id.toString(),
        });
      }
    }

    // R1.7 Recurring tasks: When current one is marked done, create next copy
    if (task.status === "done" && oldStatus !== "done" && task.recurrence?.rule) {
      try {
        const nextDueDate = new Date();
        const interval = task.recurrence.intervalDays || 1;
        if (task.recurrence.rule === "daily") {
          nextDueDate.setDate(nextDueDate.getDate() + interval);
        } else if (task.recurrence.rule === "weekly") {
          nextDueDate.setDate(nextDueDate.getDate() + 7 * interval);
        } else if (task.recurrence.rule === "monthly") {
          nextDueDate.setMonth(nextDueDate.getMonth() + 1);
        } else if (task.recurrence.rule === "weekdays" || (task.recurrence.rule as string) === "custom_weekdays") {
          const day = nextDueDate.getDay();
          const addDays = day === 5 ? 3 : day === 6 ? 2 : 1;
          nextDueDate.setDate(nextDueDate.getDate() + addDays);
        } else {
          nextDueDate.setDate(nextDueDate.getDate() + interval);
        }
        const nextKey = await nextIssueKey(task.projectId);
        const [nextRank, nextBoardRnk] = await Promise.all([
          nextRankForGroup(task.projectId, task.sprintId),
          nextBoardRank(task.projectId, task.columnId || undefined),
        ]);
        await PmxExecutionTaskModel.create({
          projectId: task.projectId,
          userId: req.userId,
          title: task.title,
          description: task.description,
          type: task.type,
          department: task.department,
          priority: task.priority,
          status: "todo",
          timeEstimate: task.timeEstimate,
          assigneeUserId: task.assigneeUserId,
          reporterUserId: req.userId,
          labels: task.labels,
          sprintId: task.sprintId,
          rank: nextRank,
          boardRank: nextBoardRnk,
          dueDate: nextDueDate,
          checklists: (task.checklists || []).map((cl: any) => ({
            id: randomUUID(),
            name: cl.name,
            items: (cl.items || []).map((it: any) => ({
              id: randomUUID(),
              text: it.text,
              done: false,
              assigneeUserId: it.assigneeUserId,
            })),
          })),
          watchers: task.watchers,
          recurrence: task.recurrence,
          key: nextKey,
        });
      } catch (recErr) {
        console.error("Failed to spawn recurring task:", recErr);
      }
    }

    if (assigneeUserId !== undefined && assigneeUserId && assigneeUserId !== oldAssigneeUserId) {
      await logAudit(req, task.projectId, "task_assigned", `Assigned "${task.title}" to a team member`, "PmxExecutionTask", task._id.toString());
      await notifyUser({
        projectId: task.projectId,
        userId: assigneeUserId,
        type: "task_assigned",
        title: "You've been assigned a task",
        body: task.key ? `${task.key} — ${task.title}` : task.title,
        link: "/pmx/ops/board",
        entityType: "PmxExecutionTask",
        entityId: task._id.toString(),
      });
      const assigneeMember = await PmxWorkspaceMemberModel.findOne({ projectId: task.projectId, userId: assigneeUserId });
      if (assigneeMember?.notifyByEmail !== false) {
        const user = await UserModel.findOne({ clerkId: assigneeUserId });
        if (user?.email) {
          try {
            const assignerName = await displayNameForClerkId(req.userId!);
            await sendTaskAssignedEmail({
              toEmail: user.email,
              assignerName,
              taskTitle: task.key ? `${task.key} — ${task.title}` : task.title,
              dueDate: task.dueDate ? new Date(task.dueDate).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : undefined,
              openUrl: `${env.FRONTEND_ORIGIN}/pmx/ops/board`,
            });
          } catch {
            /* best-effort — the assignment itself already succeeded */
          }
        }
      }
    }
    if (task.teamId !== undefined && task.teamId !== oldTeamId) {
      await logAudit(req, task.projectId, "team_changed", `Moved "${task.title}" to a different team`, "PmxExecutionTask", task._id.toString());
    }

    // R3.1 Automation: trigger status_moved or field_changed
    if (task.status !== oldStatus) {
      dispatchAutomationEvent({
        projectId: task.projectId,
        triggerType: "status_moved",
        triggerPayload: { task, taskId: task._id.toString(), oldStatus, newStatus: task.status },
        actorUserId: req.userId,
      }).catch((err) => console.error("Automation error on status_moved:", err));
    } else {
      const after = task.toObject() as Record<string, any>;
      const changedFields = Object.keys(req.body || {}).filter(
        (k) => k in after && JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)
      );
      if (changedFields.length) {
        dispatchAutomationEvent({
          projectId: task.projectId,
          triggerType: "field_changed",
          triggerPayload: { task, taskId: task._id.toString(), field: changedFields[0], fields: changedFields },
          actorUserId: req.userId,
        }).catch((err) => console.error("Automation error on field_changed:", err));
      }
    }

    res.json({ success: true, data: task });
  } catch (err) {
    next(err);
  }
});

// The Wire conversations linked to one task, for its detail drawer —
// available to anyone who can see the task.
pmxRouter.get("/tasks/:id/linked-context", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const wireConversations = task.linkedWireConversationIds.length
      ? await WireConversationModel.find({ _id: { $in: task.linkedWireConversationIds } }, { name: 1, type: 1 })
      : [];

    res.json({
      success: true,
      data: {
        wireConversations: wireConversations.map((c) => ({ _id: c._id, name: c.name || (c.type === "dm" ? "Direct message" : "Conversation") })),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Keeps a member's default-team roster in sync with their workspace role —
// called on role change and on invite acceptance, so an Engineering member
// automatically lands in the "Engineering" PmxTeam without anyone manually
// re-adding them (which would otherwise make existing/new engineering
// members invisible to team-scoped Ops until an Owner/Admin staffed the
// team by hand).
async function syncDefaultTeamMembership(projectId: string, userId: string, oldRole: string | undefined, newRole: string, actorUserId: string) {
  const oldDept = oldRole ? Object.entries(DEFAULT_TEAM_ROLE).find(([, r]) => r === oldRole)?.[0] : undefined;
  const newDept = Object.entries(DEFAULT_TEAM_ROLE).find(([, r]) => r === newRole)?.[0];
  if (oldDept === newDept) return;
  if (oldDept) {
    await PmxTeamModel.updateOne({ projectId, name: oldDept }, { $pull: { memberUserIds: userId } });
  }
  if (newDept) {
    const teamId = await findOrCreateDefaultTeam(projectId, newDept, actorUserId);
    await PmxTeamModel.updateOne({ _id: teamId }, { $addToSet: { memberUserIds: userId } });
  }
}

// Delete task
pmxRouter.delete("/tasks/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const existing = await PmxExecutionTaskModel.findOne({ _id: req.params.id });
    if (!existing) return res.status(404).json({ success: false, error: "Task not found" });
    if (!canWrite(await getMemberRole(existing.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const childCount = await PmxExecutionTaskModel.countDocuments({ parentId: req.params.id, isDeleted: false });
    if (childCount > 0) {
      return res.status(409).json({
        success: false,
        error: `This issue has ${childCount} sub-item${childCount === 1 ? "" : "s"} — reassign or delete them first.`
      });
    }

    const task = await PmxExecutionTaskModel.findOneAndUpdate(
      { _id: req.params.id },
      { isDeleted: true },
      { new: true }
    );
    if (!task) return res.status(404).json({ success: false, error: "Task not found" });

    // Nothing in this codebase cascades on delete by default — without this,
    // a deleted task would leave a stale, unresolvable id sitting in every
    // other task's dependencyTaskIds (Ops / Timeline's dependency graph).
    await PmxExecutionTaskModel.updateMany(
      { projectId: task.projectId },
      { $pull: { dependencyTaskIds: task._id.toString() } }
    );

    await logAudit(req, task.projectId, "task_deleted", `Deleted sprint ticket: "${task.title}"`, "PmxExecutionTask", task._id.toString());
    res.json({ success: true, message: "Task deleted successfully." });
  } catch (err) {
    next(err);
  }
});

// ── Comments (Ops / Backlog issue detail) ──────────────────────────────
// These routes are keyed by task :id, not :projectId, so requireWorkspaceAccess
// (which resolves projectId from params/query/body) can't gate them directly —
// same manual-check pattern as PUT/DELETE /tasks/:id above.
pmxRouter.post("/tasks/:id/comments", async (req: AuthenticatedRequest, res, next) => {
  try {
    const { content } = req.body;
    if (!content || !String(content).trim()) {
      return res.status(400).json({ success: false, error: "Comment cannot be empty." });
    }
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const comment = { id: randomUUID(), author: req.userId!, content: String(content).trim(), createdAt: new Date() };
    task.comments.push(comment);
    if (!task.watchers) task.watchers = [];
    if (!task.watchers.includes(req.userId!)) {
      task.watchers.push(req.userId!);
    }
    await task.save();

    await logAudit(req, task.projectId, "task_commented", `Commented on: "${task.title}"`, "PmxExecutionTask", task._id.toString());

    // R1.4 Notify watchers of new comment
    const notifyWatcherIds = task.watchers.filter((w: string) => w !== req.userId);
    for (const watcherId of notifyWatcherIds) {
      await notifyUser({
        projectId: task.projectId,
        userId: watcherId,
        type: "mention",
        title: `New comment on ${task.key || task.title}`,
        body: String(content).trim().slice(0, 100),
        link: "/pmx/ops/board",
        entityType: "PmxExecutionTask",
        entityId: task._id.toString(),
      });
    }

    // R3.1 Automation: trigger comment_added
    dispatchAutomationEvent({
      projectId: task.projectId,
      triggerType: "comment_added",
      triggerPayload: { task, taskId: task._id.toString(), commentId: comment.id },
      actorUserId: req.userId,
    }).catch((err) => console.error("Automation error on comment_added:", err));

    res.json({ success: true, data: task.comments });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/tasks/:id/comments/:commentId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });

    const comment = task.comments.find((c) => c.id === req.params.commentId);
    if (!comment) return res.status(404).json({ success: false, error: "Comment not found." });
    const isAuthor = comment.author === req.userId;
    if (!isAuthor && !canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You can only delete your own comments." });
    }

    task.comments = task.comments.filter((c) => c.id !== req.params.commentId) as any;
    await task.save();

    res.json({ success: true, data: task.comments });
  } catch (err) {
    next(err);
  }
});

// ── Activity feed (Ops / Backlog issue detail) — reuses the audit log every
// task mutation already writes to, no new plumbing needed. ────────────────
pmxRouter.get("/tasks/:id/activity", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false }).select("projectId");
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    const activity = await PmxAuditLogModel.find({ projectId: task.projectId, entityType: "PmxExecutionTask", entityId: req.params.id })
      .sort({ createdAt: -1 })
      .limit(100);
    res.json({ success: true, data: activity });
  } catch (err) {
    next(err);
  }
});

// ── Checklists (Ops / Phase 1 - R1.1) ───────────────────────────────────
pmxRouter.put("/tasks/:id/checklists", async (req: AuthenticatedRequest, res, next) => {
  try {
    const { checklists } = req.body;
    if (!Array.isArray(checklists)) {
      return res.status(400).json({ success: false, error: "checklists must be an array" });
    }
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    task.checklists = checklists.map((cl: any) => ({
      id: cl.id || randomUUID(),
      name: cl.name || "Checklist",
      items: (cl.items || []).map((it: any) => ({
        id: it.id || randomUUID(),
        text: String(it.text || ""),
        done: Boolean(it.done),
        assigneeUserId: it.assigneeUserId || undefined,
        dueDate: it.dueDate ? new Date(it.dueDate) : undefined,
      })),
    }));

    await task.save();
    await logAudit(req, task.projectId, "task_updated", `Updated checklists on "${task.title}"`, "PmxExecutionTask", task._id.toString());
    res.json({ success: true, data: task.checklists });
  } catch (err) {
    next(err);
  }
});

const taskAttachmentUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// Files are only added and removed through these routes. Creating or editing a
// task ignores an "attachments" field, so nobody can point a task at a file
// that belongs to another workspace.
// ── Attachments (Ops / Phase 1 - R1.2, R1.3) ────────────────────────────
pmxRouter.post("/tasks/:id/attachments", taskAttachmentUpload.single("file"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const file = req.file;

    if (file) {
      const stored = await uploadFile("taskAttachments", file.buffer, file.originalname, file.mimetype, {
        taskId: task._id.toString(),
        projectId: task.projectId,
        uploadedBy: req.userId,
      });
      const newAtt = {
        id: randomUUID(),
        fileId: stored.fileId,
        name: file.originalname,
        mime: file.mimetype,
        size: stored.size,
        uploadedBy: req.userId!,
        createdAt: new Date(),
      };
      if (!task.attachments) task.attachments = [];
      task.attachments.push(newAtt);
    } else {
      return res.status(400).json({ success: false, error: "No file provided." });
    }

    await task.save();
    await logAudit(req, task.projectId, "task_updated", `Added attachment to "${task.title}"`, "PmxExecutionTask", task._id.toString());
    res.json({ success: true, data: task.attachments });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/tasks/:id/attachments/:attachmentId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const att = (task.attachments || []).find((a) => a.id === req.params.attachmentId);
    if (!att) return res.status(404).json({ success: false, error: "Attachment not found." });


    if (!att.fileId) return res.status(404).json({ success: false, error: "File not stored." });

    setUploadHeaders(res, att.name, att.mime);
    openFileDownloadStream("taskAttachments", att.fileId).pipe(res);
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/tasks/:id/attachments/:attachmentId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const att = (task.attachments || []).find((a) => a.id === req.params.attachmentId);
    if (!att) return res.status(404).json({ success: false, error: "Attachment not found." });

    if (att.fileId) {
      try {
        await deleteFile("taskAttachments", att.fileId);
      } catch {
        /* best-effort */
      }
    }

    task.attachments = task.attachments.filter((a) => a.id !== req.params.attachmentId);
    if (task.coverAttachmentId === req.params.attachmentId) {
      task.coverAttachmentId = undefined;
    }
    await task.save();
    await logAudit(req, task.projectId, "task_updated", `Removed attachment from "${task.title}"`, "PmxExecutionTask", task._id.toString());
    res.json({ success: true, data: task.attachments });
  } catch (err) {
    next(err);
  }
});

// ── Watchers (Ops / Phase 1 - R1.4) ─────────────────────────────────────
pmxRouter.get("/tasks/:id/watchers", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }
    const watchers = task.watchers || [];
    const members = await PmxWorkspaceMemberModel.find({ projectId: task.projectId, userId: { $in: watchers } });
    res.json({ success: true, data: watchers, members });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/tasks/:id/watchers/toggle", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    if (!task.watchers) task.watchers = [];
    const idx = task.watchers.indexOf(req.userId!);
    let watching = false;
    if (idx >= 0) {
      task.watchers.splice(idx, 1);
      watching = false;
    } else {
      task.watchers.push(req.userId!);
      watching = true;
    }

    await task.save();
    res.json({ success: true, watching, data: task.watchers });
  } catch (err) {
    next(err);
  }
});

// ── Issue Links (Ops / Phase 1 - R1.5) ──────────────────────────────────
pmxRouter.get("/tasks/:id/links", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const taskIdStr = task._id.toString();
    const rawLinks = await PmxIssueLinkModel.find({
      projectId: task.projectId,
      $or: [{ fromId: taskIdStr }, { toId: taskIdStr }],
    });

    const otherTaskIds = Array.from(new Set(rawLinks.map((l) => (l.fromId === taskIdStr ? l.toId : l.fromId))));
    const otherTasks = await PmxExecutionTaskModel.find(
      { _id: { $in: otherTaskIds }, isDeleted: false },
      { key: 1, title: 1, status: 1, priority: 1, issueType: 1 }
    );
    const otherMap = new Map(otherTasks.map((t) => [t._id.toString(), t]));

    const formattedLinks = rawLinks.map((l) => {
      const isOutward = l.fromId === taskIdStr;
      const counterpartId = isOutward ? l.toId : l.fromId;
      const counterpart = otherMap.get(counterpartId);

      let effectiveType: string = l.type;
      if (!isOutward) {
        if (l.type === "blocks") effectiveType = "is_blocked_by";
        else if (l.type === "is_blocked_by") effectiveType = "blocks";
        else if (l.type === "duplicates") effectiveType = "is_duplicated_by";
        else if (l.type === "is_duplicated_by") effectiveType = "duplicates";
        else if (l.type === "clones") effectiveType = "is_cloned_by";
      }

      return {
        _id: l._id,
        fromId: l.fromId,
        toId: l.toId,
        type: l.type,
        linkType: effectiveType,
        rawType: l.type,
        counterpartId,
        counterpart: counterpart || { key: "???", title: "Deleted task", status: "todo", priority: "medium", issueType: "task" },
        createdAt: l.createdAt,
      };
    });

    res.json({ success: true, data: formattedLinks });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/tasks/:id/links", async (req: AuthenticatedRequest, res, next) => {
  try {
    const { toId, type } = req.body;
    if (!toId || !type) return res.status(400).json({ success: false, error: "toId and type are required." });

    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Source task not found." });
    if (!canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const toTask = await PmxExecutionTaskModel.findOne({ _id: toId, projectId: task.projectId, isDeleted: false });
    if (!toTask) return res.status(404).json({ success: false, error: "Target task not found." });

    if (toId === req.params.id) {
      return res.status(400).json({ success: false, error: "A task cannot link to itself." });
    }

    const existing = await PmxIssueLinkModel.findOne({
      projectId: task.projectId,
      fromId: task._id.toString(),
      toId,
      type,
    });
    if (existing) {
      return res.json({ success: true, data: existing });
    }

    const link = await PmxIssueLinkModel.create({
      projectId: task.projectId,
      fromId: task._id.toString(),
      toId,
      type,
      createdBy: req.userId,
    });

    if (type === "blocks") {
      if (!toTask.dependencyTaskIds) toTask.dependencyTaskIds = [];
      if (!toTask.dependencyTaskIds.includes(task._id.toString())) {
        toTask.dependencyTaskIds.push(task._id.toString());
        await toTask.save();
      }
    } else if (type === "is_blocked_by") {
      if (!task.dependencyTaskIds) task.dependencyTaskIds = [];
      if (!task.dependencyTaskIds.includes(toId)) {
        task.dependencyTaskIds.push(toId);
        await task.save();
      }
    }

    await logAudit(req, task.projectId, "task_updated", `Linked "${task.title}" to "${toTask.title}" (${type})`, "PmxExecutionTask", task._id.toString());
    res.json({ success: true, data: link });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/tasks/:id/links/:linkId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const link = await PmxIssueLinkModel.findById(req.params.linkId);
    if (!link) return res.status(404).json({ success: false, error: "Link not found." });

    if (link.type === "blocks") {
      await PmxExecutionTaskModel.updateOne({ _id: link.toId }, { $pull: { dependencyTaskIds: link.fromId } });
    } else if (link.type === "is_blocked_by") {
      await PmxExecutionTaskModel.updateOne({ _id: link.fromId }, { $pull: { dependencyTaskIds: link.toId } });
    }

    await PmxIssueLinkModel.deleteOne({ _id: link._id });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ── Clone and Move (Ops / Phase 1 - R1.6) ────────────────────────────────
pmxRouter.post("/tasks/:id/clone", async (req: AuthenticatedRequest, res, next) => {
  try {
    const { includeSubtasks = true, includeChecklists = true, includeAttachments = true, title } = req.body;
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const [key, rank, boardRank] = await Promise.all([
      nextIssueKey(task.projectId),
      nextRankForGroup(task.projectId, task.sprintId),
      nextBoardRank(task.projectId, task.columnId || undefined),
    ]);

    const clonedChecklists = includeChecklists
      ? (task.checklists || []).map((cl) => ({
          id: randomUUID(),
          name: cl.name,
          items: (cl.items || []).map((it) => ({
            id: randomUUID(),
            text: it.text,
            done: false,
            assigneeUserId: it.assigneeUserId,
          })),
        }))
      : [];

    const clonedAttachments = includeAttachments
      ? (task.attachments || []).map((att) => ({
          ...att,
          id: randomUUID(),
          createdAt: new Date(),
        }))
      : [];

    const newTask = await PmxExecutionTaskModel.create({
      projectId: task.projectId,
      userId: req.userId,
      title: typeof title === "string" && title.trim() ? title.trim().slice(0, 500) : `${task.title} (Clone)`,
      description: task.description,
      type: task.type,
      department: task.department,
      milestone: task.milestone,
      sprintPlan: task.sprintPlan,
      priority: task.priority,
      status: "todo",
      timeEstimate: task.timeEstimate,
      assigneeUserId: task.assigneeUserId,
      reporterUserId: req.userId,
      labels: [...(task.labels || [])],
      sprintId: task.sprintId,
      rank,
      boardRank,
      columnId: task.columnId,
      dueDate: task.dueDate,
      milestoneId: task.milestoneId,
      key,
      issueType: task.issueType,
      checklists: clonedChecklists,
      attachments: clonedAttachments,
      coverAttachmentId: includeAttachments ? task.coverAttachmentId : undefined,
      coverColor: task.coverColor,
      watchers: [req.userId!],
    });

    await PmxIssueLinkModel.create({
      projectId: task.projectId,
      fromId: newTask._id.toString(),
      toId: task._id.toString(),
      type: "clones",
      createdBy: req.userId!,
    });

    if (includeSubtasks) {
      const subtasks = await PmxExecutionTaskModel.find({ parentId: task._id.toString(), isDeleted: false });
      for (const sub of subtasks) {
        const subKey = await nextIssueKey(task.projectId);
        await PmxExecutionTaskModel.create({
          projectId: task.projectId,
          userId: req.userId,
          title: sub.title,
          description: sub.description,
          type: sub.type,
          department: sub.department,
          priority: sub.priority,
          status: "todo",
          timeEstimate: sub.timeEstimate,
          assigneeUserId: sub.assigneeUserId,
          reporterUserId: req.userId,
          labels: [...(sub.labels || [])],
          sprintId: task.sprintId,
          key: subKey,
          issueType: "subtask",
          parentId: newTask._id.toString(),
          watchers: [req.userId!],
        });
      }
    }

    await logAudit(req, task.projectId, "task_created", `Cloned ticket "${task.title}" as "${newTask.title}"`, "PmxExecutionTask", newTask._id.toString());
    res.json({ success: true, data: newTask });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/tasks/:id/move", async (req: AuthenticatedRequest, res, next) => {
  try {
    const { targetProjectId } = req.body;
    if (!targetProjectId) return res.status(400).json({ success: false, error: "targetProjectId is required." });

    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to source workspace." });
    }
    if (!canWrite(await getMemberRole(targetProjectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have write access to target workspace." });
    }

    const newKey = await nextIssueKey(targetProjectId);
    const [newRank, newBoardRank] = await Promise.all([
      nextRankForGroup(targetProjectId, undefined),
      nextBoardRank(targetProjectId, undefined),
    ]);

    task.projectId = targetProjectId;
    task.key = newKey;
    task.sprintId = undefined;
    task.milestoneId = undefined;
    task.columnId = undefined;
    task.rank = newRank;
    task.boardRank = newBoardRank;
    await task.save();

    const subtasks = await PmxExecutionTaskModel.find({ parentId: task._id.toString(), isDeleted: false });
    for (const sub of subtasks) {
      sub.projectId = targetProjectId;
      sub.key = await nextIssueKey(targetProjectId);
      sub.sprintId = undefined;
      sub.milestoneId = undefined;
      sub.columnId = undefined;
      await sub.save();
    }

    await logAudit(req, targetProjectId, "task_moved", `Moved ticket "${task.title}" to project ${targetProjectId}`, "PmxExecutionTask", task._id.toString());
    res.json({ success: true, data: task });
  } catch (err) {
    next(err);
  }
});

// ── Templates (Ops / Phase 1 - R1.8) ────────────────────────────────────
const SYSTEM_WORKSPACE_TEMPLATES = [
  {
    _id: "sys-scrum",
    name: "Scrum Agile",
    description: "Iterative sprints with backlog, sprint planning, active development, and QA review.",
    kind: "workspace",
    isSystem: true,
    payload: {
      columns: [
        { name: "Backlog", category: "todo", color: "neutral" },
        { name: "Sprint Ready", category: "todo", color: "blue" },
        { name: "In Progress", category: "in_progress", color: "blue", wipLimit: 5 },
        { name: "In Review", category: "review", color: "purple", wipLimit: 3 },
        { name: "Done", category: "done", color: "green" },
      ],
      sampleTasks: [
        { title: "Define sprint goals and commitments", department: "Product", issueType: "story" },
        { title: "Setup automated CI pipeline", department: "Engineering", issueType: "task" },
      ],
    },
  },
  {
    _id: "sys-kanban",
    name: "Continuous Kanban",
    description: "Flow-based execution with strict WIP limits to identify and eliminate bottlenecks.",
    kind: "workspace",
    isSystem: true,
    payload: {
      columns: [
        { name: "To Do", category: "todo", color: "neutral" },
        { name: "In Development", category: "in_progress", color: "blue", wipLimit: 4 },
        { name: "Code Review", category: "review", color: "purple", wipLimit: 2 },
        { name: "Shipped", category: "done", color: "green" },
      ],
      sampleTasks: [],
    },
  },
  {
    _id: "sys-bug-tracking",
    name: "Bug Tracking & Triage",
    description: "Systematic intake, root-cause investigation, patch verification, and regression guard.",
    kind: "workspace",
    isSystem: true,
    payload: {
      columns: [
        { name: "Triage", category: "todo", color: "neutral" },
        { name: "Investigating", category: "in_progress", color: "blue" },
        { name: "In Fix", category: "in_progress", color: "purple" },
        { name: "Verification", category: "review", color: "blue" },
        { name: "Closed", category: "done", color: "green" },
      ],
      sampleTasks: [],
    },
  },
  {
    _id: "sys-launch-plan",
    name: "Product Launch Plan",
    description: "Launch readiness stages spanning design assets, staging testing, and go-live.",
    kind: "workspace",
    isSystem: true,
    payload: {
      columns: [
        { name: "Launch Prep", category: "todo", color: "neutral" },
        { name: "Asset Review", category: "todo", color: "blue" },
        { name: "Staging QA", category: "in_progress", color: "purple" },
        { name: "Production Go-Live", category: "review", color: "blue" },
        { name: "Post-Launch Monitor", category: "done", color: "green" },
      ],
      sampleTasks: [],
    },
  },
];

const SYSTEM_TASK_TEMPLATES = [
  {
    _id: "sys-task-bug",
    name: "Bug Report",
    description: "Structured bug template with repro steps, expected behavior, and verification checklist.",
    kind: "task",
    isSystem: true,
    payload: {
      issueType: "bug",
      priority: "high",
      description: "### Summary\n\n### Steps to Reproduce\n1. \n2. \n3. \n\n### Expected Behavior\n\n### Actual Behavior\n\n### Device / Environment\n- Browser / OS:\n- Account / Role:",
      checklists: [
        {
          name: "Verification & Quality",
          items: [
            { text: "Repro confirmed in staging" },
            { text: "Root cause identified" },
            { text: "Automated regression test added" },
            { text: "QA signed off" },
          ],
        },
      ],
    },
  },
  {
    _id: "sys-task-story",
    name: "User Story",
    description: "Standard agile user story format with acceptance criteria checklist.",
    kind: "task",
    isSystem: true,
    payload: {
      issueType: "story",
      priority: "medium",
      description: "### User Story\nAs a [role/user persona],\nI want [action/feature],\nSo that [value/outcome].\n\n### Non-Functional Requirements\n- Performance:\n- Mobile Responsiveness:\n- Error States:",
      checklists: [
        {
          name: "Acceptance Criteria",
          items: [
            { text: "Matches UX / Figma specification" },
            { text: "Edge cases and empty states handled" },
            { text: "Passes accessibility audit" },
            { text: "Telemetry / tracking events hooked up" },
          ],
        },
      ],
    },
  },
  {
    _id: "sys-task-release",
    name: "Production Release Readiness",
    description: "Launch checklist covering DB migrations, smoke testing, and telemetry health.",
    kind: "task",
    isSystem: true,
    payload: {
      issueType: "task",
      priority: "urgent",
      description: "### Deployment Scope\n\n### Pre-deploy Verification\n- DB migration script tested on staging\n- Secrets & environment variables verified\n\n### Rollback Plan\n- Steps to revert if errors occur",
      checklists: [
        {
          name: "Go-Live Checklist",
          items: [
            { text: "Database migrations successfully applied" },
            { text: "Feature flag enabled in production" },
            { text: "Production smoke test passed" },
            { text: "Error rate & Sentry monitored for 30m" },
          ],
        },
      ],
    },
  },
];

pmxRouter.get("/projects/:projectId/templates", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const kind = req.query.kind as string | undefined;

    const query: Record<string, any> = { projectId };
    if (kind) query.kind = kind;

    const customTemplates = await PmxTemplateModel.find(query).sort({ createdAt: -1 });

    let systemTemplates: any[] = [];
    if (!kind || kind === "workspace") systemTemplates = systemTemplates.concat(SYSTEM_WORKSPACE_TEMPLATES);
    if (!kind || kind === "task") systemTemplates = systemTemplates.concat(SYSTEM_TASK_TEMPLATES);

    res.json({ success: true, data: [...systemTemplates, ...customTemplates] });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/templates", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, description, kind, payload } = req.body;
    if (!name || !kind || !payload) {
      return res.status(400).json({ success: false, error: "name, kind, and payload are required." });
    }

    const template = await PmxTemplateModel.create({
      projectId,
      userId: req.userId!,
      name,
      description,
      kind,
      payload,
      isSystem: false,
    });

    res.json({ success: true, data: template });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/projects/:projectId/templates/:templateId", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const template = await PmxTemplateModel.findOne({ _id: req.params.templateId, projectId });
    if (!template) return res.status(404).json({ success: false, error: "Template not found." });

    await PmxTemplateModel.deleteOne({ _id: template._id });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/templates/:templateId/apply", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const templateId = req.params.templateId;

    let template = SYSTEM_WORKSPACE_TEMPLATES.find((t) => t._id === templateId);
    if (!template) {
      template = (await PmxTemplateModel.findOne({ _id: templateId, projectId })) as any;
    }
    if (!template) return res.status(404).json({ success: false, error: "Template not found." });

    if (template.kind === "workspace" && template.payload?.columns) {
      await PmxBoardColumnModel.deleteMany({ projectId });
      const newColumns = template.payload.columns.map((col: any, idx: number) => ({
        projectId,
        name: col.name,
        category: col.category,
        color: col.color || "neutral",
        wipLimit: col.wipLimit,
        order: idx,
      }));
      await PmxBoardColumnModel.insertMany(newColumns);

      if (Array.isArray(template.payload.sampleTasks) && template.payload.sampleTasks.length > 0) {
        for (const st of (template.payload.sampleTasks as any[])) {
          const key = await nextIssueKey(projectId);
          await PmxExecutionTaskModel.create({
            projectId,
            userId: req.userId!,
            title: st.title,
            description: st.description || st.title,
            department: (st.department || "Engineering") as PmxDepartment,
            type: "other",
            priority: "medium",
            status: "todo",
            key,
            issueType: (st.issueType || "task") as "epic" | "story" | "task" | "bug" | "subtask",
          });
        }
      }
    }

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// PHASE 2 — WORKFLOW, SEARCH AND REPORTS (JIRA PARITY: R2.1 - R2.9)
// ============================================================================

// ── R2.1 Custom Fields ──────────────────────────────────────────────────
pmxRouter.get("/projects/:projectId/fields", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const fields = await PmxCustomFieldModel.find({ projectId }).sort({ createdAt: 1 });
    res.json({ success: true, data: fields });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/fields", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, type, options, issueTypes, showOnCard, description, required } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "Field name is required." });
    }
    const validTypes = ["text", "number", "date", "single_select", "multi_select", "user", "url", "checkbox"];
    if (!validTypes.includes(type)) {
      return res.status(400).json({ success: false, error: `Invalid field type: ${type}` });
    }

    const field = await PmxCustomFieldModel.create({
      projectId,
      name: String(name).trim(),
      type,
      options: Array.isArray(options) ? options : [],
      issueTypes: Array.isArray(issueTypes) ? issueTypes : [],
      showOnCard: Boolean(showOnCard),
      description,
      required: Boolean(required),
      createdBy: req.userId!,
    });

    await logAudit(req, projectId, "custom_field_created", `Created custom field: "${field.name}" (${field.type})`, "PmxCustomField", field._id.toString());
    res.json({ success: true, data: field });
  } catch (err: any) {
    if (err.code === 11000) {
      return res.status(400).json({ success: false, error: "A custom field with that name already exists in this workspace." });
    }
    next(err);
  }
});

pmxRouter.put("/projects/:projectId/fields/:fieldId", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, fieldId } = req.params;
    const { name, type, options, issueTypes, showOnCard, description, required } = req.body;
    const field = await PmxCustomFieldModel.findOne({ _id: fieldId, projectId });
    if (!field) return res.status(404).json({ success: false, error: "Custom field not found." });

    if (name) field.name = String(name).trim();
    if (type) field.type = type;
    if (options !== undefined) field.options = options;
    if (issueTypes !== undefined) field.issueTypes = issueTypes;
    if (showOnCard !== undefined) field.showOnCard = showOnCard;
    if (description !== undefined) field.description = description;
    if (required !== undefined) field.required = required;

    await field.save();
    res.json({ success: true, data: field });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/projects/:projectId/fields/:fieldId", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const fieldId = req.params.fieldId as string;
    const field = await PmxCustomFieldModel.findOneAndDelete({ _id: fieldId, projectId });
    if (!field) return res.status(404).json({ success: false, error: "Custom field not found." });

    await logAudit(req, projectId, "custom_field_deleted", `Deleted custom field: "${field.name}"`, "PmxCustomField", field._id.toString());
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ── R2.2 Custom Statuses & Workflows ──────────────────────────────────
pmxRouter.get("/projects/:projectId/statuses", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    let statuses = await PmxStatusModel.find({ projectId }).sort({ order: 1 });

    // Seed defaults if workspace has none yet
    if (statuses.length === 0) {
      const defaultStatuses = [
        { projectId, name: "To Do", category: "todo", color: "slate", order: 0, isDefault: true },
        { projectId, name: "In Progress", category: "in_progress", color: "blue", order: 1, isDefault: false },
        { projectId, name: "In Review", category: "in_progress", color: "purple", order: 2, isDefault: false },
        { projectId, name: "Done", category: "done", color: "emerald", order: 3, isDefault: false },
      ];
      statuses = await PmxStatusModel.insertMany(defaultStatuses) as any;
    }

    res.json({ success: true, data: statuses });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/statuses", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, category, color, order } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "Status name is required." });
    }
    if (!["todo", "in_progress", "done"].includes(category)) {
      return res.status(400).json({ success: false, error: "Invalid status category. Must be 'todo', 'in_progress', or 'done'." });
    }

    const top = await PmxStatusModel.findOne({ projectId }).sort({ order: -1 });
    const status = await PmxStatusModel.create({
      projectId,
      name: String(name).trim(),
      category,
      color: color || "slate",
      order: order !== undefined ? Number(order) : (top?.order ?? 0) + 1,
    });

    await logAudit(req, projectId, "status_created", `Created custom status: "${status.name}" in category ${status.category}`, "PmxStatus", status._id.toString());
    res.json({ success: true, data: status });
  } catch (err) {
    next(err);
  }
});

pmxRouter.put("/projects/:projectId/statuses/:statusId", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, statusId } = req.params;
    const { name, category, color, order } = req.body;
    const status = await PmxStatusModel.findOne({ _id: statusId, projectId });
    if (!status) return res.status(404).json({ success: false, error: "Status not found." });

    if (name) status.name = String(name).trim();
    if (category && ["todo", "in_progress", "done"].includes(category)) status.category = category;
    if (color) status.color = color;
    if (order !== undefined) status.order = Number(order);

    await status.save();
    res.json({ success: true, data: status });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/projects/:projectId/statuses/:statusId", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, statusId } = req.params;
    const count = await PmxStatusModel.countDocuments({ projectId });
    if (count <= 1) {
      return res.status(400).json({ success: false, error: "Cannot delete the only status in the workspace." });
    }

    const status = await PmxStatusModel.findOneAndDelete({ _id: statusId, projectId });
    if (!status) return res.status(404).json({ success: false, error: "Status not found." });

    // Remap any tasks with this statusId to undefined so they fall back to category
    await PmxExecutionTaskModel.updateMany({ projectId, statusId }, { $unset: { statusId: "" } });

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/projects/:projectId/workflows", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const workflows = await PmxWorkflowModel.find({ projectId });
    res.json({ success: true, data: workflows });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/workflows", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { issueType, transitions } = req.body;
    const keyType = issueType || "all";

    const workflow = await PmxWorkflowModel.findOneAndUpdate(
      { projectId, issueType: keyType },
      {
        projectId,
        issueType: keyType,
        transitions: Array.isArray(transitions) ? transitions : [],
      },
      { upsert: true, new: true }
    );

    await logAudit(req, projectId, "workflow_updated", `Configured workflow for issue type: ${keyType}`, "PmxWorkflow", workflow._id.toString());
    res.json({ success: true, data: workflow });
  } catch (err) {
    next(err);
  }
});

// ── R2.3 Query Language & Saved Filters ─────────────────────────────────
pmxRouter.get("/projects/:projectId/search", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const q = (req.query.q as string) || "";
    const { mongoFilter, sort } = await parseOpsQuery(q, projectId, req.userId!);

    const tasks = await PmxExecutionTaskModel.find(mongoFilter).sort(sort).limit(150);
    res.json({ success: true, data: tasks, count: tasks.length });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/projects/:projectId/filters", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const filters = await PmxSavedFilterModel.find({
      projectId,
      $or: [{ ownerId: req.userId }, { isShared: true }],
    }).sort({ createdAt: -1 });

    res.json({ success: true, data: filters });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/filters", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, description, query, visualConfig, isShared } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "Filter name is required." });
    }
    if (!query || !String(query).trim()) {
      return res.status(400).json({ success: false, error: "Filter query is required." });
    }

    const filter = await PmxSavedFilterModel.create({
      projectId,
      name: String(name).trim(),
      description,
      query: String(query).trim(),
      visualConfig: visualConfig || null,
      ownerId: req.userId!,
      isShared: Boolean(isShared),
    });

    res.json({ success: true, data: filter });
  } catch (err) {
    next(err);
  }
});

pmxRouter.put("/projects/:projectId/filters/:filterId", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const filterId = req.params.filterId as string;
    const filter = await PmxSavedFilterModel.findOne({ _id: filterId, projectId });
    if (!filter) return res.status(404).json({ success: false, error: "Filter not found." });

    const role = await getMemberRole(projectId, req.userId!);
    if (filter.ownerId !== req.userId && role !== "owner" && role !== "admin") {
      return res.status(403).json({ success: false, error: "You cannot edit someone else's filter." });
    }

    const { name, description, query, visualConfig, isShared } = req.body;
    if (name) filter.name = String(name).trim();
    if (description !== undefined) filter.description = description;
    if (query) filter.query = String(query).trim();
    if (visualConfig !== undefined) filter.visualConfig = visualConfig;
    if (isShared !== undefined) filter.isShared = Boolean(isShared);

    await filter.save();
    res.json({ success: true, data: filter });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/projects/:projectId/filters/:filterId", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const filterId = req.params.filterId as string;
    const filter = await PmxSavedFilterModel.findOne({ _id: filterId, projectId });
    if (!filter) return res.status(404).json({ success: false, error: "Filter not found." });

    const role = await getMemberRole(projectId, req.userId!);
    if (filter.ownerId !== req.userId && role !== "owner" && role !== "admin") {
      return res.status(403).json({ success: false, error: "You cannot delete someone else's filter." });
    }

    await PmxSavedFilterModel.deleteOne({ _id: filterId });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ── R2.4 & R2.6 Agile Reports & Status History ─────────────────────────
pmxRouter.get("/projects/:projectId/reports/:kind", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const kind = req.params.kind as string;
    let data: any = null;

    switch (kind) {
      case "burndown": {
        const sprintId = req.query.sprintId as string;
        if (!sprintId) {
          // Default to latest active or planned sprint
          const sprint = await PmxSprintModel.findOne({ projectId, isDeleted: false, status: { $in: ["active", "planned"] } }).sort({ order: 1 });
          if (!sprint) {
            return res.json({ success: true, data: null, message: "No active sprint for burndown report." });
          }
          data = await getSprintBurndown(projectId, sprint._id.toString());
        } else {
          data = await getSprintBurndown(projectId, sprintId);
        }
        break;
      }
      case "burnup": {
        const entityType = ((req.query.entityType as string) || "release") as "release" | "epic";
        let entityId = req.query.entityId as string;
        if (!entityId) {
          if (entityType === "release") {
            const rel = await PmxReleaseModel.findOne({ projectId, isDeleted: false }).sort({ createdAt: -1 });
            if (!rel) return res.json({ success: true, data: null, message: "No releases found for burnup." });
            entityId = rel._id.toString();
          } else {
            const epic = await PmxExecutionTaskModel.findOne({ projectId, issueType: "epic", isDeleted: false }).sort({ createdAt: -1 });
            if (!epic) return res.json({ success: true, data: null, message: "No epics found for burnup." });
            entityId = epic._id.toString();
          }
        }
        data = await getBurnupReport(projectId, entityType, entityId);
        break;
      }
      case "velocity": {
        const limit = Number(req.query.limit) || 7;
        data = await getVelocityReport(projectId, limit);
        break;
      }
      case "cfd": {
        const days = Number(req.query.days) || 30;
        data = await getCFDReport(projectId, days);
        break;
      }
      case "cycle_time":
      case "cycle-lead-time":
      case "cycle_lead_time": {
        data = await getCycleLeadTimeReport(projectId);
        break;
      }
      case "time-tracking":
      case "time-reports": {
        const worklogs = await PmxWorklogModel.find({ projectId }).sort({ date: -1 }).lean();
        const tasks = await PmxExecutionTaskModel.find({ projectId, isDeleted: false }).select("_id key title sprintId assigneeUserId").lean();
        const taskMap = new Map(tasks.map((t) => [t._id.toString(), t]));
        const byUser: Record<string, number> = {};
        const bySprint: Record<string, number> = {};
        worklogs.forEach((w) => {
          byUser[w.userId] = (byUser[w.userId] || 0) + w.timeSpentMin;
          const t = taskMap.get(w.taskId);
          const sprintKey = t?.sprintId || "backlog";
          bySprint[sprintKey] = (bySprint[sprintKey] || 0) + w.timeSpentMin;
        });
        data = {
          totalLoggedMin: worklogs.reduce((sum, w) => sum + w.timeSpentMin, 0),
          byUser,
          bySprint,
          recentWorklogs: worklogs.slice(0, 50).map((w) => ({
            ...w,
            taskKey: taskMap.get(w.taskId)?.key,
            taskTitle: taskMap.get(w.taskId)?.title,
          })),
        };
        break;
      }
      default:
        return res.status(400).json({ success: false, error: `Unknown report kind: ${kind}` });
    }

    res.json({ success: true, data });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

pmxRouter.post("/projects/:projectId/reports/backfill", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const result = await backfillTaskEventsFromAudit(projectId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/tasks/:id/events", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    const role = await getMemberRole(task.projectId, req.userId!);
    if (!role) {
      return res.status(403).json({ success: false, error: "Access denied." });
    }

    const events = await PmxTaskEventModel.find({ taskId: req.params.id }).sort({ at: -1 }).limit(50);
    res.json({ success: true, data: events });
  } catch (err) {
    next(err);
  }
});

// ── R2.5 Dashboards ─────────────────────────────────────────────────────
pmxRouter.get("/projects/:projectId/dashboards", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    let dashboards = await PmxDashboardModel.find({
      projectId,
      $or: [{ ownerId: req.userId }, { isShared: true }],
    }).sort({ createdAt: 1 });

    // Seed default executive dashboard if empty
    if (dashboards.length === 0) {
      const defaultDashboard = await PmxDashboardModel.create({
        projectId,
        name: "Delivery Health Overview",
        description: "Core sprint metrics, status distribution, and velocity tracking",
        ownerId: req.userId!,
        isShared: true,
        widgets: [
          {
            id: randomUUID(),
            type: "report",
            title: "Sprint Burndown",
            config: { reportKind: "burndown" },
            width: "half",
          },
          {
            id: randomUUID(),
            type: "field_counts",
            title: "Work by Status",
            config: { groupByField: "status", chartType: "donut" },
            width: "half",
          },
          {
            id: randomUUID(),
            type: "report",
            title: "Velocity History",
            config: { reportKind: "velocity" },
            width: "half",
          },
          {
            id: randomUUID(),
            type: "two_dim_table",
            title: "Assignee vs Priority Matrix",
            config: { rowField: "assignee", colField: "priority" },
            width: "half",
          },
        ],
      });
      dashboards = [defaultDashboard];
    }

    res.json({ success: true, data: dashboards });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/dashboards", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, description, widgets, isShared } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "Dashboard name is required." });
    }

    const dashboard = await PmxDashboardModel.create({
      projectId,
      name: String(name).trim(),
      description,
      widgets: Array.isArray(widgets) ? widgets : [],
      ownerId: req.userId!,
      isShared: Boolean(isShared),
    });

    res.json({ success: true, data: dashboard });
  } catch (err) {
    next(err);
  }
});

pmxRouter.put("/projects/:projectId/dashboards/:id", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;
    const dashboard = await PmxDashboardModel.findOne({ _id: id, projectId });
    if (!dashboard) return res.status(404).json({ success: false, error: "Dashboard not found." });

    const role = await getMemberRole(projectId, req.userId!);
    if (dashboard.ownerId !== req.userId && role !== "owner" && role !== "admin") {
      return res.status(403).json({ success: false, error: "You cannot edit someone else's dashboard." });
    }

    const { name, description, widgets, isShared } = req.body;
    if (name) dashboard.name = String(name).trim();
    if (description !== undefined) dashboard.description = description;
    if (widgets !== undefined) dashboard.widgets = widgets;
    if (isShared !== undefined) dashboard.isShared = Boolean(isShared);

    await dashboard.save();
    res.json({ success: true, data: dashboard });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/projects/:projectId/dashboards/:id", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;
    const dashboard = await PmxDashboardModel.findOne({ _id: id, projectId });
    if (!dashboard) return res.status(404).json({ success: false, error: "Dashboard not found." });

    const role = await getMemberRole(projectId, req.userId!);
    if (dashboard.ownerId !== req.userId && role !== "owner" && role !== "admin") {
      return res.status(403).json({ success: false, error: "You cannot delete someone else's dashboard." });
    }

    await PmxDashboardModel.deleteOne({ _id: id });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ── R2.7 Time Tracking & Worklogs ───────────────────────────────────────
pmxRouter.get("/tasks/:id/worklogs", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    const role = await getMemberRole(task.projectId, req.userId!);
    if (!role) {
      return res.status(403).json({ success: false, error: "Access denied." });
    }

    const worklogs = await PmxWorklogModel.find({ taskId: req.params.id }).sort({ date: -1, createdAt: -1 });
    res.json({ success: true, data: worklogs });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/tasks/:id/worklogs", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "Access denied." });
    }

    const { timeSpentMin, remainingMin, date, note } = req.body;
    if (!timeSpentMin || Number(timeSpentMin) <= 0) {
      return res.status(400).json({ success: false, error: "Valid time spent in minutes is required." });
    }

    const worklog = await PmxWorklogModel.create({
      projectId: task.projectId,
      taskId: task._id.toString(),
      userId: req.userId!,
      timeSpentMin: Number(timeSpentMin),
      remainingMin: remainingMin !== undefined ? Number(remainingMin) : undefined,
      date: date ? new Date(date) : new Date(),
      note: note || undefined,
    });

    // Update total time spent and remaining on task
    const allWorklogs = await PmxWorklogModel.find({ taskId: task._id.toString() });
    task.timeSpentMin = allWorklogs.reduce((sum, w) => sum + w.timeSpentMin, 0);
    if (remainingMin !== undefined) {
      task.remainingMin = Number(remainingMin);
    } else if (task.remainingMin !== undefined) {
      task.remainingMin = Math.max(0, task.remainingMin - Number(timeSpentMin));
    }
    await task.save();

    res.json({ success: true, data: worklog });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/tasks/:id/worklogs/:worklogId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const task = await PmxExecutionTaskModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!task) return res.status(404).json({ success: false, error: "Task not found." });
    if (!canWrite(await getMemberRole(task.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "Access denied." });
    }

    const worklog = await PmxWorklogModel.findOne({ _id: req.params.worklogId, taskId: task._id.toString() });
    if (!worklog) return res.status(404).json({ success: false, error: "Worklog not found." });

    const role = await getMemberRole(task.projectId, req.userId!);
    if (worklog.userId !== req.userId && role !== "owner" && role !== "admin") {
      return res.status(403).json({ success: false, error: "You can only delete your own worklogs." });
    }

    await PmxWorklogModel.deleteOne({ _id: worklog._id });
    const allWorklogs = await PmxWorklogModel.find({ taskId: task._id.toString() });
    task.timeSpentMin = allWorklogs.reduce((sum, w) => sum + w.timeSpentMin, 0);
    await task.save();

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/projects/:projectId/time-reports", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const worklogs = await PmxWorklogModel.find({ projectId }).sort({ date: -1 }).lean();
    const tasks = await PmxExecutionTaskModel.find({ projectId, isDeleted: false })
      .select("_id key title sprintId assigneeUserId originalEstimateMin remainingMin")
      .lean();
    const taskMap = new Map(tasks.map((t) => [t._id.toString(), t]));

    const byUser: Record<string, { timeSpentMin: number; entriesCount: number }> = {};
    const bySprint: Record<string, number> = {};

    worklogs.forEach((w) => {
      const u = (byUser[w.userId] ||= { timeSpentMin: 0, entriesCount: 0 });
      u.timeSpentMin += w.timeSpentMin;
      u.entriesCount += 1;
      const t = taskMap.get(w.taskId);
      const sprintKey = t?.sprintId || "backlog";
      bySprint[sprintKey] = (bySprint[sprintKey] || 0) + w.timeSpentMin;
    });

    res.json({
      success: true,
      data: {
        totalLoggedMin: worklogs.reduce((sum, w) => sum + w.timeSpentMin, 0),
        totalOriginalEstimateMin: tasks.reduce((sum, t) => sum + (t.originalEstimateMin || 0), 0),
        totalRemainingMin: tasks.reduce((sum, t) => sum + (t.remainingMin || 0), 0),
        byUser,
        bySprint,
        recentWorklogs: worklogs.slice(0, 50).map((w) => ({
          ...w,
          taskKey: taskMap.get(w.taskId)?.key,
          taskTitle: taskMap.get(w.taskId)?.title,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ── R2.8 Releases as Records ───────────────────────────────────────────
pmxRouter.get("/projects/:projectId/releases", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const releases = await PmxReleaseModel.find({ projectId, isDeleted: false }).sort({ releaseDate: -1, createdAt: -1 });
    res.json({ success: true, data: releases });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/releases", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, description, startDate, releaseDate, status } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "Release name is required." });
    }

    const release = await PmxReleaseModel.create({
      projectId,
      name: String(name).trim(),
      description,
      startDate: startDate ? new Date(startDate) : undefined,
      releaseDate: releaseDate ? new Date(releaseDate) : undefined,
      status: status || "unreleased",
      createdBy: req.userId!,
    });

    await logAudit(req, projectId, "release_created", `Created release: "${release.name}"`, "PmxRelease", release._id.toString());
    res.json({ success: true, data: release });
  } catch (err) {
    next(err);
  }
});

pmxRouter.put("/projects/:projectId/releases/:id", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, id } = req.params;
    const release = await PmxReleaseModel.findOne({ _id: id, projectId, isDeleted: false });
    if (!release) return res.status(404).json({ success: false, error: "Release not found." });

    const { name, description, startDate, releaseDate, status, releaseNotes } = req.body;
    if (name) release.name = String(name).trim();
    if (description !== undefined) release.description = description;
    if (startDate !== undefined) release.startDate = startDate ? new Date(startDate) : undefined;
    if (releaseDate !== undefined) release.releaseDate = releaseDate ? new Date(releaseDate) : undefined;
    if (status) release.status = status;
    if (releaseNotes !== undefined) release.releaseNotes = releaseNotes;

    await release.save();
    res.json({ success: true, data: release });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/projects/:projectId/releases/:id", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, id } = req.params;
    const release = await PmxReleaseModel.findOneAndUpdate({ _id: id, projectId, isDeleted: false }, { isDeleted: true }, { new: true });
    if (!release) return res.status(404).json({ success: false, error: "Release not found." });

    // Unset fixVersionIds from associated tasks
    await PmxExecutionTaskModel.updateMany({ projectId, fixVersionIds: id }, { $pull: { fixVersionIds: id } });

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/releases/:id/release-notes", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, id } = req.params;
    const release = await PmxReleaseModel.findOne({ _id: id, projectId, isDeleted: false });
    if (!release) return res.status(404).json({ success: false, error: "Release not found." });

    const tasks = await PmxExecutionTaskModel.find({
      projectId,
      fixVersionIds: id,
      status: "done",
      isDeleted: false,
    }).sort({ issueType: 1, key: 1 });

    const features = tasks.filter((t) => t.issueType === "story" || t.issueType === "epic");
    const bugs = tasks.filter((t) => t.issueType === "bug");
    const others = tasks.filter((t) => t.issueType !== "story" && t.issueType !== "epic" && t.issueType !== "bug");

    let notes = `## ${release.name} Release Notes\n\n`;
    if (release.description) notes += `${release.description}\n\n`;

    if (features.length > 0) {
      notes += `### Features & Enhancements\n`;
      features.forEach((f) => {
        notes += `- **${f.key || "TASK"}**: ${f.title}\n`;
      });
      notes += `\n`;
    }

    if (bugs.length > 0) {
      notes += `### Bug Fixes\n`;
      bugs.forEach((b) => {
        notes += `- **${b.key || "BUG"}**: ${b.title}\n`;
      });
      notes += `\n`;
    }

    if (others.length > 0) {
      notes += `### Improvements & Other Tasks\n`;
      others.forEach((o) => {
        notes += `- **${o.key || "TASK"}**: ${o.title}\n`;
      });
      notes += `\n`;
    }

    if (tasks.length === 0) {
      notes += `*No completed tasks assigned to this release version yet.*`;
    }

    release.releaseNotes = notes;
    await release.save();

    res.json({ success: true, data: { releaseNotes: notes } });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/projects/:projectId/releases/:id/notes", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, id } = req.params;
    const release = await PmxReleaseModel.findOne({ _id: id, projectId, isDeleted: false });
    if (!release) return res.status(404).json({ success: false, error: "Release not found." });
    res.json({ success: true, data: { releaseNotes: release.releaseNotes || "" } });
  } catch (err) {
    next(err);
  }
});

// ── R2.9 Multiple Boards ────────────────────────────────────────────────
pmxRouter.get("/projects/:projectId/boards", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    let boards = await PmxBoardModel.find({ projectId }).sort({ isDefault: -1, createdAt: 1 });

    if (boards.length === 0) {
      // Seed default board from existing workspace columns
      const existingColumns = await PmxBoardColumnModel.find({ projectId }).sort({ order: 1 });
      const columnsConfig: Array<{ name: string; category: "todo" | "in_progress" | "review" | "done"; color?: string; wipLimit?: number }> =
        existingColumns.length > 0
          ? existingColumns.map((c) => ({
              name: c.name,
              category: c.category as "todo" | "in_progress" | "review" | "done",
              color: c.color,
              wipLimit: c.wipLimit != null ? c.wipLimit : undefined,
            }))
          : [
              { name: "To Do", category: "todo" as const, color: "slate" },
              { name: "In Progress", category: "in_progress" as const, color: "blue", wipLimit: 5 },
              { name: "In Review", category: "review" as const, color: "purple" },
              { name: "Done", category: "done" as const, color: "emerald" },
            ];

      const defaultBoard = await PmxBoardModel.create({
        projectId,
        name: "Main Delivery Board",
        description: "Primary workspace board for sprints and day-to-day delivery",
        columns: columnsConfig,
        swimlaneType: "none",
        createdBy: req.userId!,
        isDefault: true,
      });
      boards = [defaultBoard];
    }

    res.json({ success: true, data: boards });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/boards", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, description, filterId, query, columns, swimlaneType, swimlaneGroupBy } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "Board name is required." });
    }

    const defaultCols = [
      { name: "To Do", category: "todo", color: "slate" },
      { name: "In Progress", category: "in_progress", color: "blue", wipLimit: 5 },
      { name: "In Review", category: "review", color: "purple" },
      { name: "Done", category: "done", color: "emerald" },
    ];

    const board = await PmxBoardModel.create({
      projectId,
      name: String(name).trim(),
      description,
      filterId: filterId || undefined,
      query: query || undefined,
      columns: Array.isArray(columns) && columns.length > 0 ? columns : defaultCols,
      swimlaneType: swimlaneType || swimlaneGroupBy || "none",
      createdBy: req.userId!,
      isDefault: false,
    });

    await logAudit(req, projectId, "board_created", `Created board: "${board.name}"`, "PmxBoard", board._id.toString());
    res.json({ success: true, data: board });
  } catch (err) {
    next(err);
  }
});

pmxRouter.put("/projects/:projectId/boards/:id", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, id } = req.params;
    const board = await PmxBoardModel.findOne({ _id: id, projectId });
    if (!board) return res.status(404).json({ success: false, error: "Board not found." });

    const { name, description, filterId, query, columns, swimlaneType, isDefault } = req.body;
    if (name) board.name = String(name).trim();
    if (description !== undefined) board.description = description;
    if (filterId !== undefined) board.filterId = filterId;
    if (query !== undefined) board.query = query;
    if (columns !== undefined && Array.isArray(columns)) board.columns = columns;
    if (swimlaneType !== undefined) board.swimlaneType = swimlaneType;
    if (isDefault !== undefined) {
      if (isDefault) {
        await PmxBoardModel.updateMany({ projectId, _id: { $ne: id } }, { isDefault: false });
      }
      board.isDefault = Boolean(isDefault);
    }

    await board.save();
    res.json({ success: true, data: board });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/projects/:projectId/boards/:id", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, id } = req.params;
    const board = await PmxBoardModel.findOne({ _id: id, projectId });
    if (!board) return res.status(404).json({ success: false, error: "Board not found." });
    if (board.isDefault) {
      return res.status(400).json({ success: false, error: "Cannot delete the default board." });
    }

    await PmxBoardModel.deleteOne({ _id: id });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ── R3.1, R3.2, R3.3 Automations & Rule Engine (Ops / Phase 3) ────────────
pmxRouter.get("/projects/:projectId/automations", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const rules = await PmxAutomationRuleModel.find({ projectId }).sort({ createdAt: -1 });
    const usage = await canRunAutomation(projectId);

    res.json({
      success: true,
      data: rules,
      usage: {
        runsThisMonth: usage.used,
        monthlyLimit: usage.limit,
        isAllowed: usage.allowed,
      },
    });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/projects/:projectId/automations/templates", requireWorkspaceAccess(), async (_req: AuthenticatedRequest, res, next) => {
  try {
    res.json({ success: true, data: SYSTEM_AUTOMATION_TEMPLATES });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/projects/:projectId/automations/runs", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const ruleId = req.query.ruleId as string | undefined;
    const filter: Record<string, any> = { projectId };
    if (ruleId) filter.ruleId = ruleId;

    const runs = await PmxAutomationRunModel.find(filter).sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, data: runs });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/projects/:projectId/automations/:id", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, id } = req.params;
    const rule = await PmxAutomationRuleModel.findOne({ _id: id, projectId });
    if (!rule) return res.status(404).json({ success: false, error: "Automation rule not found." });
    res.json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/automations", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, description, trigger, conditions, actions, isEnabled } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "Rule name is required." });
    }
    if (!trigger || !trigger.type) {
      return res.status(400).json({ success: false, error: "Rule trigger is required." });
    }
    if (!actions || !Array.isArray(actions) || actions.length === 0) {
      return res.status(400).json({ success: false, error: "At least one action is required." });
    }

    const rule = await PmxAutomationRuleModel.create({
      projectId,
      name: String(name).trim(),
      description,
      trigger: {
        type: trigger.type,
        config: trigger.config || {},
      },
      conditions: Array.isArray(conditions) ? conditions : [],
      actions,
      isEnabled: isEnabled !== undefined ? Boolean(isEnabled) : true,
      isPaused: false,
      failureCount: 0,
      createdBy: req.userId!,
    });

    await logAudit(req, projectId, "automation_rule_created", `Created automation rule: "${rule.name}"`, "PmxAutomationRule", rule._id.toString());
    res.json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
});

pmxRouter.put("/projects/:projectId/automations/:id", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;
    const rule = await PmxAutomationRuleModel.findOne({ _id: id, projectId });
    if (!rule) return res.status(404).json({ success: false, error: "Automation rule not found." });

    const { name, description, trigger, conditions, actions, isEnabled, isPaused } = req.body;
    if (name) rule.name = String(name).trim();
    if (description !== undefined) rule.description = description;
    if (trigger) {
      if (trigger.type) rule.trigger.type = trigger.type;
      if (trigger.config !== undefined) rule.trigger.config = trigger.config;
    }
    if (conditions !== undefined && Array.isArray(conditions)) rule.conditions = conditions;
    if (actions !== undefined && Array.isArray(actions)) rule.actions = actions;
    if (isEnabled !== undefined) rule.isEnabled = Boolean(isEnabled);
    if (isPaused !== undefined) {
      rule.isPaused = Boolean(isPaused);
      if (!rule.isPaused) rule.failureCount = 0; // reset circuit breaker when resumed
    }

    await rule.save();
    res.json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/projects/:projectId/automations/:id", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;
    const rule = await PmxAutomationRuleModel.findOneAndDelete({ _id: id, projectId });
    if (!rule) return res.status(404).json({ success: false, error: "Automation rule not found." });

    await logAudit(req, projectId, "automation_rule_deleted", `Deleted automation rule: "${rule.name}"`, "PmxAutomationRule", rule._id.toString());
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/automations/:id/trigger", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;
    const { taskId } = req.body;
    const rule = await PmxAutomationRuleModel.findOne({ _id: id, projectId });
    if (!rule) return res.status(404).json({ success: false, error: "Automation rule not found." });

    let task = null;
    if (taskId) {
      task = await PmxExecutionTaskModel.findOne({ _id: taskId, projectId, isDeleted: false });
    } else {
      task = await PmxExecutionTaskModel.findOne({ projectId, isDeleted: false }).sort({ updatedAt: -1 });
    }

    await dispatchAutomationEvent({
      projectId,
      triggerType: rule.trigger.type,
      triggerPayload: { task, taskId: task?._id?.toString() },
      actorUserId: req.userId,
    });

    const latestRun = await PmxAutomationRunModel.findOne({ projectId, ruleId: rule._id.toString() }).sort({ createdAt: -1 });
    res.json({ success: true, run: latestRun });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/automations/scheduler/check", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const result = await runDueDatesAndScheduledAutomations(projectId);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

// ── Sprints (Ops / Backlog) ─────────────────────────────────────────────
pmxRouter.get("/sprints", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = (req.query.projectId as string) || "default";
    const sprints = await PmxSprintModel.find({ projectId, isDeleted: false }).sort({ order: 1 });
    res.json({ success: true, data: sprints });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/sprints", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, name, goal, startDate, endDate, capacityPoints } = req.body;
    if (!projectId || !name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "A sprint name is required." });
    }
    const top = await PmxSprintModel.findOne({ projectId, isDeleted: false }).sort({ order: -1 }).select("order");
    const sprint = await PmxSprintModel.create({
      projectId,
      name: String(name).trim(),
      goal,
      startDate,
      endDate,
      capacityPoints,
      order: (top?.order ?? 0) + 1,
      createdBy: req.userId
    });
    await logAudit(req, projectId, "sprint_created", `Created sprint: "${sprint.name}"`, "PmxSprint", sprint._id.toString());
    res.json({ success: true, data: sprint });
  } catch (err) {
    next(err);
  }
});

// Sprint lifecycle routes are keyed by sprint :id, not :projectId — same
// manual-check pattern as the task routes above.
pmxRouter.put("/sprints/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const { name, goal, startDate, endDate, capacityPoints, order } = req.body;
    const sprint = await PmxSprintModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!sprint) return res.status(404).json({ success: false, error: "Sprint not found." });
    if (!canWrite(await getMemberRole(sprint.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const updates: Record<string, any> = { name, goal, startDate, endDate, capacityPoints, order };
    for (const [k, v] of Object.entries(updates)) {
      if (v !== undefined) (sprint as any)[k] = v;
    }
    await sprint.save();
    await logAudit(req, sprint.projectId, "sprint_updated", `Updated sprint: "${sprint.name}"`, "PmxSprint", sprint._id.toString());
    res.json({ success: true, data: sprint });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/sprints/:id/start", async (req: AuthenticatedRequest, res, next) => {
  try {
    const sprint = await PmxSprintModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!sprint) return res.status(404).json({ success: false, error: "Sprint not found." });
    if (!canWrite(await getMemberRole(sprint.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const alreadyActive = await PmxSprintModel.findOne({
      projectId: sprint.projectId,
      status: "active",
      isDeleted: false,
      _id: { $ne: sprint._id }
    }).select("name");

    sprint.status = "active";
    if (!sprint.startDate) sprint.startDate = new Date();

    // R2.4 Burndown snapshot baseline
    const sprintTasks = await PmxExecutionTaskModel.find({
      projectId: sprint.projectId,
      sprintId: sprint._id.toString(),
      isDeleted: false,
    }).select("_id storyPoints");
    sprint.initialTaskIds = sprintTasks.map((t) => t._id.toString());
    sprint.initialScopePoints = sprintTasks.reduce((sum, t) => sum + (t.storyPoints || 1), 0);
    sprint.snapshotAt = new Date();

    await sprint.save();
    await logAudit(req, sprint.projectId, "sprint_started", `Started sprint: "${sprint.name}"`, "PmxSprint", sprint._id.toString());

    // R3.1 Automation: trigger sprint_started
    dispatchAutomationEvent({
      projectId: sprint.projectId,
      triggerType: "sprint_started",
      triggerPayload: { sprintId: sprint._id.toString() },
      actorUserId: req.userId,
    }).catch((err) => console.error("Automation error on sprint_started:", err));

    res.json({
      success: true,
      data: sprint,
      warning: alreadyActive ? `"${alreadyActive.name}" is also active.` : undefined
    });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/sprints/:id/complete", async (req: AuthenticatedRequest, res, next) => {
  try {
    const { moveIncompleteTo } = req.body; // "backlog" | a sprintId | undefined
    const sprint = await PmxSprintModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!sprint) return res.status(404).json({ success: false, error: "Sprint not found." });
    if (!canWrite(await getMemberRole(sprint.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    sprint.status = "completed";
    sprint.completedAt = new Date();
    await sprint.save();

    if (moveIncompleteTo !== undefined) {
      const targetSprintId = moveIncompleteTo === "backlog" ? null : moveIncompleteTo;
      await PmxExecutionTaskModel.updateMany(
        { projectId: sprint.projectId, sprintId: sprint._id.toString(), status: { $ne: "done" }, isDeleted: false },
        { sprintId: targetSprintId }
      );
    }

    await logAudit(req, sprint.projectId, "sprint_completed", `Completed sprint: "${sprint.name}"`, "PmxSprint", sprint._id.toString());

    // R3.1 Automation: trigger sprint_completed
    dispatchAutomationEvent({
      projectId: sprint.projectId,
      triggerType: "sprint_completed",
      triggerPayload: { sprintId: sprint._id.toString() },
      actorUserId: req.userId,
    }).catch((err) => console.error("Automation error on sprint_completed:", err));

    res.json({ success: true, data: sprint });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/sprints/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const existing = await PmxSprintModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!existing) return res.status(404).json({ success: false, error: "Sprint not found." });
    if (!canWrite(await getMemberRole(existing.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const sprint = await PmxSprintModel.findOneAndUpdate({ _id: req.params.id, isDeleted: false }, { isDeleted: true }, { new: true });
    if (!sprint) return res.status(404).json({ success: false, error: "Sprint not found." });

    await PmxExecutionTaskModel.updateMany(
      { projectId: sprint.projectId, sprintId: sprint._id.toString() },
      { sprintId: null }
    );

    await logAudit(req, sprint.projectId, "sprint_deleted", `Deleted sprint: "${sprint.name}"`, "PmxSprint", sprint._id.toString());
    res.json({ success: true, message: "Sprint deleted." });
  } catch (err) {
    next(err);
  }
});

// ── Milestones (Ops / Timeline) — decoupled from PmxExecutionPlan.milestones,
// see PmxMilestoneModel's own comment for the full rationale. ─────────────
pmxRouter.get("/projects/:projectId/milestones", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;

    const milestones = await PmxMilestoneModel.find({ projectId, isDeleted: false }).sort({ order: 1 });
    res.json({ success: true, data: milestones });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/milestones", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, description, ownerUserId, startDate, targetDate } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "A milestone name is required." });
    }
    const top = await PmxMilestoneModel.findOne({ projectId, isDeleted: false }).sort({ order: -1 }).select("order");
    const milestone = await PmxMilestoneModel.create({
      projectId,
      name: String(name).trim(),
      description,
      ownerUserId,
      startDate,
      targetDate,
      order: (top?.order ?? 0) + 1,
      createdBy: req.userId,
    });
    await logAudit(req, projectId, "milestone_created", `Created milestone: "${milestone.name}"`, "PmxMilestone", milestone._id.toString());
    res.json({ success: true, data: milestone });
  } catch (err) {
    next(err);
  }
});

// Bulk vertical-reorder after a drag — projectId is in the path so this can
// use requireWorkspaceAccess() directly, unlike the bare-:id routes below.
pmxRouter.patch("/projects/:projectId/milestones/reorder", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { order } = req.body as { order: Array<{ id: string; order: number }> };
    if (!Array.isArray(order)) return res.status(400).json({ success: false, error: "order must be an array." });

    await Promise.all(
      order.map(({ id, order: newOrder }) => PmxMilestoneModel.updateOne({ _id: id, projectId, isDeleted: false }, { $set: { order: newOrder } }))
    );
    const milestones = await PmxMilestoneModel.find({ projectId, isDeleted: false }).sort({ order: 1 });
    res.json({ success: true, data: milestones });
  } catch (err) {
    next(err);
  }
});

// Milestone edit/delete are keyed by milestone :id, not :projectId — same
// manual-check pattern as the sprint/task routes above.
pmxRouter.put("/milestones/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const { name, description, ownerUserId, startDate, targetDate, order } = req.body;
    const milestone = await PmxMilestoneModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!milestone) return res.status(404).json({ success: false, error: "Milestone not found." });
    if (!canWrite(await getMemberRole(milestone.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const updates: Record<string, any> = { name, description, ownerUserId, startDate, targetDate, order };
    for (const [k, v] of Object.entries(updates)) {
      if (v !== undefined) (milestone as any)[k] = v;
    }
    await milestone.save();
    await logAudit(req, milestone.projectId, "milestone_updated", `Updated milestone: "${milestone.name}"`, "PmxMilestone", milestone._id.toString());
    res.json({ success: true, data: milestone });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/milestones/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const existing = await PmxMilestoneModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!existing) return res.status(404).json({ success: false, error: "Milestone not found." });
    if (!canWrite(await getMemberRole(existing.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const milestone = await PmxMilestoneModel.findOneAndUpdate({ _id: req.params.id, isDeleted: false }, { isDeleted: true }, { new: true });
    if (!milestone) return res.status(404).json({ success: false, error: "Milestone not found." });

    // Unlink, never cascade-delete the underlying tasks — a milestone is a
    // planning grouping, not the tasks' owner.
    await PmxExecutionTaskModel.updateMany(
      { projectId: milestone.projectId, milestoneId: milestone._id.toString() },
      { $unset: { milestoneId: "" } }
    );

    await logAudit(req, milestone.projectId, "milestone_deleted", `Deleted milestone: "${milestone.name}"`, "PmxMilestone", milestone._id.toString());
    res.json({ success: true, message: "Milestone deleted." });
  } catch (err) {
    next(err);
  }
});

// ── Board columns (Ops / Execution Board) — see PmxBoardColumnModel's own
// comment for the full "why category" rationale. ───────────────────────────
pmxRouter.get("/projects/:projectId/board/columns", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    await ensureDefaultBoardColumns(projectId, req.userId!);
    const columns = await PmxBoardColumnModel.find({ projectId, isDeleted: false }).sort({ order: 1 });
    res.json({ success: true, data: columns });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/board/columns", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, category, color, wipLimit } = req.body;
    if (!name || !String(name).trim()) return res.status(400).json({ success: false, error: "A column name is required." });
    const validCategories: PmxBoardColumnCategory[] = ["todo", "in_progress", "review", "done"];
    const resolvedCategory: PmxBoardColumnCategory = validCategories.includes(category) ? category : "in_progress";

    const top = await PmxBoardColumnModel.findOne({ projectId, isDeleted: false }).sort({ order: -1 }).select("order");
    const column = await PmxBoardColumnModel.create({
      projectId,
      name: String(name).trim(),
      category: resolvedCategory,
      color: ["neutral", "blue", "purple", "green"].includes(color) ? color : "neutral",
      wipLimit: typeof wipLimit === "number" ? wipLimit : null,
      order: (top?.order ?? -1) + 1,
      createdBy: req.userId,
    });
    await logAudit(req, projectId, "board_column_created", `Added workflow stage: "${column.name}"`, "PmxBoardColumn", column._id.toString());
    res.json({ success: true, data: column });
  } catch (err) {
    next(err);
  }
});

pmxRouter.patch("/projects/:projectId/board/columns/reorder", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { order } = req.body as { order: Array<{ id: string; order: number }> };
    if (!Array.isArray(order)) return res.status(400).json({ success: false, error: "order must be an array." });

    await Promise.all(order.map(({ id, order: newOrder }) => PmxBoardColumnModel.updateOne({ _id: id, projectId, isDeleted: false }, { $set: { order: newOrder } })));
    const columns = await PmxBoardColumnModel.find({ projectId, isDeleted: false }).sort({ order: 1 });
    res.json({ success: true, data: columns });
  } catch (err) {
    next(err);
  }
});

// Column edit/archive are keyed by column :id, not :projectId — same
// manual-check pattern as the sprint/milestone/task routes above.
pmxRouter.put("/board/columns/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const { name, color, wipLimit, isCollapsed } = req.body;
    const column = await PmxBoardColumnModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!column) return res.status(404).json({ success: false, error: "Workflow stage not found." });
    if (!canWrite(await getMemberRole(column.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const updates: Record<string, any> = { name, color, wipLimit, isCollapsed };
    for (const [k, v] of Object.entries(updates)) {
      if (v !== undefined) (column as any)[k] = v;
    }
    await column.save();
    await logAudit(req, column.projectId, "board_column_updated", `Updated workflow stage: "${column.name}"`, "PmxBoardColumn", column._id.toString());
    res.json({ success: true, data: column });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/board/columns/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const targetColumnId = req.query.targetColumnId as string | undefined;
    const column = await PmxBoardColumnModel.findOne({ _id: req.params.id, isDeleted: false });
    if (!column) return res.status(404).json({ success: false, error: "Workflow stage not found." });
    if (!canWrite(await getMemberRole(column.projectId, req.userId!))) {
      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    }

    const remainingCount = await PmxBoardColumnModel.countDocuments({ projectId: column.projectId, isDeleted: false });
    if (remainingCount <= 1) {
      return res.status(400).json({ success: false, error: "A board must have at least one workflow stage." });
    }

    const taskCount = await PmxExecutionTaskModel.countDocuments({ projectId: column.projectId, columnId: column._id.toString(), isDeleted: false });
    if (taskCount > 0) {
      if (!targetColumnId) {
        return res.status(400).json({ success: false, error: "target_required", code: "target_required", taskCount });
      }
      if (targetColumnId === column._id.toString()) {
        return res.status(400).json({ success: false, error: "Choose a different stage to move these tasks to." });
      }
      const moved = await applyColumnMove(column.projectId, targetColumnId);
      if (!moved) return res.status(404).json({ success: false, error: "Target workflow stage not found." });
      await PmxExecutionTaskModel.updateMany(
        { projectId: column.projectId, columnId: column._id.toString(), isDeleted: false },
        { $set: { columnId: moved.columnId, status: moved.status } }
      );
    }

    column.isDeleted = true;
    column.archivedAt = new Date();
    await column.save();
    await logAudit(req, column.projectId, "board_column_archived", `Archived workflow stage: "${column.name}"`, "PmxBoardColumn", column._id.toString());
    res.json({ success: true, message: "Workflow stage archived." });
  } catch (err) {
    next(err);
  }
});

// Bulk move/assign/reprioritize — the multi-select action bar. `patch`
// deliberately never accepts a raw `status` (only `columnId`, routed through
// applyColumnMove) so a bulk caller can never write a status that disagrees
// with the task's column.
pmxRouter.patch("/projects/:projectId/board/tasks/bulk-update", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { taskIds, patch } = req.body as { taskIds: string[]; patch: { columnId?: string; assigneeUserId?: string; priority?: string } };
    if (!Array.isArray(taskIds) || taskIds.length === 0) {
      return res.status(400).json({ success: false, error: "No tasks selected." });
    }

    // Resolve the caller's workspace role once — same helper the single-task
    // PUT uses. If the role can't be determined the workspace doesn't exist
    // (or the caller isn't a member), which requireWorkspaceAccess already
    // handles above, but we need it for the movement gate below.
    const callerRole = await getMemberRole(projectId, req.userId!);
    const isOwnerOrAdmin = callerRole === "owner" || callerRole === "admin";

    // If the patch moves tasks to a new column, enforce the same
    // assignee-or-admin rule as PUT /tasks/:id. Fetch the task docs first
    // so we can check each one's assigneeUserId individually.
    const isColumnMove = !!patch?.columnId;
    if (isColumnMove && !isOwnerOrAdmin) {
      const taskDocs = await PmxExecutionTaskModel.find(
        { _id: { $in: taskIds }, projectId, isDeleted: false },
        { assigneeUserId: 1 }
      );
      // Find any task the caller does not have move-authority over.
      const unauthorized = taskDocs.filter((t) => {
        // Assigned task: caller must be the assignee.
        if (t.assigneeUserId) return t.assigneeUserId !== req.userId;
        // Unassigned task: only owner/admin (already handled above).
        return true;
      });
      if (unauthorized.length > 0) {
        return res.status(403).json({
          success: false,
          error: `You can only move tasks assigned to you. ${unauthorized.length} task(s) in your selection are assigned to someone else or are unassigned.`,
        });
      }
    }

    const fieldPatch: Record<string, any> = {};
    if (patch?.assigneeUserId !== undefined) fieldPatch.assigneeUserId = patch.assigneeUserId;
    if (patch?.priority !== undefined) fieldPatch.priority = patch.priority;
    if (patch?.columnId) {
      const moved = await applyColumnMove(projectId, patch.columnId);
      if (!moved) return res.status(404).json({ success: false, error: "Workflow stage not found." });
      fieldPatch.columnId = moved.columnId;
      fieldPatch.status = moved.status;
      fieldPatch.boardRank = await nextBoardRank(projectId, moved.columnId);
    }
    if (Object.keys(fieldPatch).length === 0) {
      return res.status(400).json({ success: false, error: "Nothing to update." });
    }

    const result = await PmxExecutionTaskModel.updateMany({ _id: { $in: taskIds }, projectId, isDeleted: false }, { $set: fieldPatch });
    const tasks = await PmxExecutionTaskModel.find({ _id: { $in: taskIds }, projectId, isDeleted: false });
    await logAudit(req, projectId, "task_bulk_updated", `Bulk-updated ${result.modifiedCount} ticket(s)`, "PmxExecutionTask");
    res.json({ success: true, data: { updated: result.modifiedCount, tasks } });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 10B. FORM SUBMISSIONS (Ops / Forms) — one fixed "team request" form.
// ==========================================

pmxRouter.post("/projects/:projectId/forms/submissions", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { submitterName, type, title, description } = req.body;

    if (!["bug", "feature", "question"].includes(type)) {
      return res.status(400).json({ success: false, error: "Invalid request type." });
    }
    if (!title || !String(title).trim()) {
      return res.status(400).json({ success: false, error: "A title is required." });
    }

    const submission = await PmxFormSubmissionModel.create({
      projectId,
      userId: req.userId,
      submitterName: typeof submitterName === "string" && submitterName.trim() ? submitterName.trim() : "Anonymous",
      type,
      title: String(title).trim(),
      description: typeof description === "string" ? description.trim() : ""
    });

    await logAudit(req, projectId, "form_submitted", `Submitted a ${type} request: "${submission.title}"`, "PmxFormSubmission", submission._id.toString());

    // R3.1 Automation: trigger form_submitted
    dispatchAutomationEvent({
      projectId,
      triggerType: "form_submitted",
      triggerPayload: { formSubmissionId: submission._id.toString(), title: submission.title },
      actorUserId: req.userId,
    }).catch((err) => console.error("Automation error on form_submitted:", err));

    res.json({ success: true, data: submission });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/projects/:projectId/forms/submissions", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const submissions = await PmxFormSubmissionModel.find({ projectId, isDeleted: false }).sort({ createdAt: -1 });
    res.json({ success: true, data: submissions });
  } catch (err) {
    next(err);
  }
});

pmxRouter.patch(
  "/projects/:projectId/forms/submissions/:id",
  requireWorkspaceAccess("member"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { projectId, id } = req.params as { projectId: string; id: string };
      const { status } = req.body;
      if (!["open", "resolved"].includes(status)) {
        return res.status(400).json({ success: false, error: "Invalid status." });
      }
      const submission = await PmxFormSubmissionModel.findOneAndUpdate(
        { _id: id, projectId, isDeleted: false },
        { status },
        { new: true }
      );
      if (!submission) return res.status(404).json({ success: false, error: "Submission not found." });
      res.json({ success: true, data: submission });
    } catch (err) {
      next(err);
    }
  }
);

// ==========================================
// 10C. FORM ASSIGNMENT
// ==========================================
// Assigning a submission is the one place a form gets a canonical, real
// person + due date. It creates (or updates, if already assigned once)
// exactly one PmxExecutionTask — reusing the same assigneeUserId field Board/
// Backlog already resolve against real members — so the assignment shows up
// in Ops, the assignee's calendar, and their "My work" for free.
const DEPARTMENT_FOR_ROLE: Partial<Record<PmxWorkspaceRole, PmxDepartment>> = {
  engineering: "Engineering",
  designer: "Design",
  qa: "QA",
  support: "Support",
  product_manager: "Product",
};

// Forms use a simpler 3-tier priority than the task board's 5-tier one —
// map onto the board's middle three rather than ever guessing "highest"/"lowest".
const PRIORITY_TO_TASK: Record<"low" | "medium" | "high", "low" | "medium" | "high"> = {
  low: "low",
  medium: "medium",
  high: "high",
};

pmxRouter.patch(
  "/projects/:projectId/forms/:formId/assign",
  requireWorkspaceAccess("member"),
  async (req: WorkspaceScopedRequest, res, next) => {
    try {
      const { projectId, formId } = req.params as { projectId: string; formId: string };
      const { assigneeUserId, dueDate, priority } = req.body as {
        assigneeUserId?: string; dueDate?: string; priority?: "low" | "medium" | "high";
      };
      if (!assigneeUserId) {
        return res.status(400).json({ success: false, error: "assigneeUserId is required." });
      }

      const submission = await PmxFormSubmissionModel.findOne({ _id: formId, projectId, isDeleted: false });
      if (!submission) return res.status(404).json({ success: false, error: "Submission not found." });

      const assigneeRole = await getMemberRole(projectId, assigneeUserId);
      if (!assigneeRole) {
        return res.status(400).json({ success: false, error: "The assignee is not a member of this workspace." });
      }

      // Same assignment hierarchy as tasks: Owner/Admin can assign to
      // anyone; a Team Lead can only assign to a member of a team they
      // lead; a plain member can't assign forms to other people at all.
      if (req.workspaceRole !== "owner" && req.workspaceRole !== "admin") {
        const assigneeTeams = await PmxTeamModel.find({ projectId, $or: [{ memberUserIds: assigneeUserId }, { leadUserIds: assigneeUserId }] });
        const leadsOneOfThem = assigneeTeams.some((t) => t.leadUserIds.includes(req.userId!));
        if (!leadsOneOfThem) {
          return res.status(403).json({ success: false, error: "You can only assign this to someone on a team you lead." });
        }
      }

      const parsedDueDate = dueDate ? new Date(dueDate) : undefined;
      submission.assigneeUserId = assigneeUserId;
      submission.dueDate = parsedDueDate;
      submission.priority = priority;

      let task;
      if (submission.linkedTaskId) {
        task = await PmxExecutionTaskModel.findOneAndUpdate(
          { _id: submission.linkedTaskId, projectId, isDeleted: false },
          { assigneeUserId, dueDate: parsedDueDate, priority: priority ? PRIORITY_TO_TASK[priority] : undefined },
          { new: true }
        );
      }
      if (!task) {
        task = await PmxExecutionTaskModel.create({
          projectId,
          userId: req.userId,
          title: submission.title,
          description: submission.description,
          type: "other",
          department: DEPARTMENT_FOR_ROLE[assigneeRole] || "Engineering",
          issueType: submission.type === "bug" ? "bug" : "task",
          priority: priority ? PRIORITY_TO_TASK[priority] : "medium",
          assigneeUserId,
          dueDate: parsedDueDate,
          formSubmissionId: submission._id.toString(),
        });
        submission.linkedTaskId = task._id.toString();
      }

      await submission.save();

      const assignerName = await displayNameForClerkId(req.userId!);
      await notifyUser({
        projectId,
        userId: assigneeUserId,
        type: "form_assigned",
        title: "You have been assigned a new request",
        body: submission.title,
        link: `/pmx/ops/forms`,
        entityType: "PmxFormSubmission",
        entityId: submission._id.toString(),
      });

      const assigneeMember = await UserModel.findOne({ clerkId: assigneeUserId });
      const notifyPref = await PmxWorkspaceMemberModel.findOne({ projectId, userId: assigneeUserId }, { notifyByEmail: 1 });
      if (assigneeMember?.email && notifyPref?.notifyByEmail !== false) {
        try {
          const workspace = await PmxUnderstandingModel.findOne({ projectId, isDeleted: false }, { workspaceName: 1, "productSummary.name": 1 });
          await sendFormAssignedEmail({
            toEmail: assigneeMember.email,
            workspaceName: workspace?.workspaceName || workspace?.productSummary?.name || "your workspace",
            assignerName,
            formTitle: submission.title,
            dueDate: parsedDueDate ? parsedDueDate.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : undefined,
            openUrl: `${env.FRONTEND_ORIGIN}/pmx/ops/forms`,
          });
        } catch {
          /* best-effort — the assignment itself already succeeded */
        }
      }

      await logAudit(req, projectId, "form_assigned", `Assigned request "${submission.title}" to a team member`, "PmxFormSubmission", submission._id.toString());
      res.json({ success: true, data: { submission, task } });
    } catch (err) {
      next(err);
    }
  }
);

// ==========================================
// 10D. NOTIFICATIONS
// ==========================================

pmxRouter.get("/projects/:projectId/notifications", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const limit = Math.min(parseInt(String(req.query.limit || "50"), 10) || 50, 100);
    const notifications = await PmxNotificationModel.find({ projectId, userId: req.userId })
      .sort({ createdAt: -1 })
      .limit(limit);
    const unreadCount = await PmxNotificationModel.countDocuments({ projectId, userId: req.userId, read: false });
    res.json({ success: true, data: notifications, meta: { unreadCount } });
  } catch (err) {
    next(err);
  }
});

pmxRouter.patch("/projects/:projectId/notifications/read-all", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    await PmxNotificationModel.updateMany({ projectId, userId: req.userId, read: false }, { read: true });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

pmxRouter.patch("/projects/:projectId/notifications/:notifId/read", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, notifId } = req.params as { projectId: string; notifId: string };
    // Scoped to req.userId — a user can only ever mark their own notifications read.
    const notif = await PmxNotificationModel.findOneAndUpdate(
      { _id: notifId, projectId, userId: req.userId },
      { read: true },
      { new: true }
    );
    if (!notif) return res.status(404).json({ success: false, error: "Notification not found." });
    res.json({ success: true, data: notif });
  } catch (err) {
    next(err);
  }
});

pmxRouter.patch("/projects/:projectId/members/me/notify-pref", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { notifyByEmail } = req.body as { notifyByEmail?: boolean };
    const member = await PmxWorkspaceMemberModel.findOneAndUpdate(
      { projectId, userId: req.userId },
      { notifyByEmail: !!notifyByEmail },
      { new: true }
    );
    if (!member) return res.status(404).json({ success: false, error: "Membership not found." });
    await logAudit(req, projectId, "member_notify_pref_changed", `Set email notifications to ${!!notifyByEmail}`, "PmxWorkspaceMember", member._id.toString());
    res.json({ success: true, data: { notifyByEmail: member.notifyByEmail } });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 10F. PERSONAL AGGREGATIONS ("Me") — read-only merges over data that
// already exists elsewhere (Ops tasks, forms).
// Nothing here is a new source of truth; every row is tagged with `source`
// so the frontend can route back to the real page it lives on.
// ==========================================

pmxRouter.get("/projects/:projectId/me/work", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const userId = req.userId!;

    const [tasks, forms] = await Promise.all([
      PmxExecutionTaskModel.find({ projectId, assigneeUserId: userId, isDeleted: false, status: { $ne: "done" } })
        .select("title status priority dueDate department sprintId columnId issueType key")
        .sort({ dueDate: 1 }),
      PmxFormSubmissionModel.find({ projectId, assigneeUserId: userId, isDeleted: false, status: "open" })
        .select("title type priority dueDate"),
    ]);

    const work = [
      ...tasks.map((t) => ({ source: "task" as const, id: t._id.toString(), title: t.title, status: t.status, priority: t.priority, dueDate: t.dueDate, meta: { department: t.department, sprintId: t.sprintId, columnId: t.columnId, issueType: t.issueType, key: t.key } })),
      ...forms.map((f) => ({ source: "form" as const, id: f._id.toString(), title: f.title, status: "open", priority: f.priority, dueDate: f.dueDate, meta: { type: f.type } })),
    ];

    res.json({ success: true, data: work });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/projects/:projectId/me/calendar", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const userId = req.userId!;

    const [tasks, forms] = await Promise.all([
      PmxExecutionTaskModel.find({ projectId, assigneeUserId: userId, isDeleted: false, dueDate: { $ne: null } })
        .select("title dueDate"),
      PmxFormSubmissionModel.find({ projectId, assigneeUserId: userId, isDeleted: false, dueDate: { $ne: null } })
        .select("title dueDate"),
    ]);

    const items = [
      ...tasks.map((t) => ({ source: "task" as const, title: t.title, date: t.dueDate })),
      ...forms.map((f) => ({ source: "form" as const, title: f.title, date: f.dueDate })),
    ].sort((a, b) => new Date(a.date as Date).getTime() - new Date(b.date as Date).getTime());

    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 10G. TEAMS (Ops) — real, assignable teams independent of workspace role.
// CRUD is Owner/Admin only (creating/editing teams is workspace
// administration, distinct from a lead managing their own team's work).
// ==========================================

pmxRouter.get("/projects/:projectId/teams", requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    await ensureDefaultTeamsExist(projectId, req.userId!);
    const teams = await PmxTeamModel.find({ projectId }).sort({ isDefault: -1, name: 1 });
    res.json({ success: true, data: teams });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/teams", requireWorkspaceAccess("member"), requireCapability(canManageWorkspace), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, description } = req.body as { name?: string; description?: string };
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "A team name is required." });
    }
    const team = await PmxTeamModel.create({
      projectId,
      name: String(name).trim(),
      description: description?.trim(),
      leadUserIds: [],
      memberUserIds: [],
      isDefault: false,
      createdBy: req.userId,
    });
    await logAudit(req, projectId, "team_created", `Created team "${team.name}"`, "PmxTeam", team._id.toString());
    res.json({ success: true, data: team });
  } catch (err: any) {
    if (err?.code === 11000) return res.status(409).json({ success: false, error: "A team with that name already exists." });
    next(err);
  }
});

pmxRouter.patch("/projects/:projectId/teams/:teamId", requireWorkspaceAccess("member"), requireCapability(canManageWorkspace), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, teamId } = req.params as { projectId: string; teamId: string };
    const { name, description, leadUserIds, memberUserIds } = req.body as {
      name?: string; description?: string; leadUserIds?: string[]; memberUserIds?: string[];
    };
    const team = await PmxTeamModel.findOne({ _id: teamId, projectId });
    if (!team) return res.status(404).json({ success: false, error: "Team not found." });

    if (name !== undefined) team.name = String(name).trim();
    if (description !== undefined) team.description = description;
    // A lead must also be a member — keep the two arrays consistent rather
    // than allowing a "lead" who isn't even on the roster.
    if (memberUserIds !== undefined) {
      team.memberUserIds = [...new Set(memberUserIds)];
    }
    if (leadUserIds !== undefined) {
      team.leadUserIds = [...new Set(leadUserIds)];
      team.memberUserIds = [...new Set([...team.memberUserIds, ...team.leadUserIds])];
    }
    await team.save();
    await logAudit(req, projectId, "team_updated", `Updated team "${team.name}"`, "PmxTeam", team._id.toString());
    res.json({ success: true, data: team });
  } catch (err) {
    next(err);
  }
});

pmxRouter.delete("/projects/:projectId/teams/:teamId", requireWorkspaceAccess("member"), requireCapability(canManageWorkspace), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, teamId } = req.params as { projectId: string; teamId: string };
    const team = await PmxTeamModel.findOne({ _id: teamId, projectId });
    if (!team) return res.status(404).json({ success: false, error: "Team not found." });
    await team.deleteOne();
    await logAudit(req, projectId, "team_deleted", `Deleted team "${team.name}"`, "PmxTeam", teamId);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// Team-scoped calendar (§12) — same merge shape as /me/calendar, filtered to
// one team's tasks. Owner/Admin/PM (i.e.
// canLeadWork-tier) can view any team; everyone else only a team they belong
// to.
pmxRouter.get("/projects/:projectId/teams/:teamId/calendar", requireWorkspaceAccess("member"), async (req: WorkspaceScopedRequest, res, next) => {
  try {
    const { projectId, teamId } = req.params as { projectId: string; teamId: string };
    const team = await PmxTeamModel.findOne({ _id: teamId, projectId });
    if (!team) return res.status(404).json({ success: false, error: "Team not found." });
    if (!canLeadWork(req.workspaceRole ?? null) && !isTeamMember(req.userId!, team)) {
      return res.status(403).json({ success: false, error: "You do not have access to this team." });
    }

    const tasks = await PmxExecutionTaskModel.find(
      { projectId, isDeleted: false, dueDate: { $ne: null }, $or: [{ teamId: team._id.toString() }, { teamId: { $in: [null, undefined] }, department: team.name }] } as any,
      { title: 1, dueDate: 1 }
    );

    const items = [
      ...tasks.map((t) => ({ source: "task" as const, title: t.title, date: t.dueDate })),
    ].sort((a, b) => new Date(a.date as Date).getTime() - new Date(b.date as Date).getTime());

    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

// Per-team completion % for the board's progress bar, plus which teams are
// waiting on a cross-team dependency. Pure aggregation over task data.
pmxRouter.get("/projects/:projectId/product-progress", requireWorkspaceAccess("member"), requireCapability(canLeadWork), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const tasks = await PmxExecutionTaskModel.find({ projectId, isDeleted: false });
    const teams = await PmxTeamModel.find({ projectId });
    const teamNameById = new Map(teams.map((t) => [(t._id as any).toString(), t.name]));

    const byTeam = new Map<string, { total: number; done: number }>();
    for (const t of tasks) {
      const name = (t.teamId && teamNameById.get(t.teamId)) || t.department;
      const bucket = byTeam.get(name) || { total: 0, done: 0 };
      bucket.total += 1;
      if (t.status === "done") bucket.done += 1;
      byTeam.set(name, bucket);
    }
    const teamProgress = [...byTeam.entries()].map(([name, { total, done }]) => ({
      teamName: name, total, done, percent: total > 0 ? Math.round((done / total) * 100) : 0,
    }));

    const myTaskIds = new Set(tasks.map((t) => (t._id as any).toString()));
    const externalDepIds = [...new Set(tasks.flatMap((t) => t.dependencyTaskIds || []).filter((id) => !myTaskIds.has(id)))];
    const waitingOnTasks = externalDepIds.length
      ? await PmxExecutionTaskModel.find({ _id: { $in: externalDepIds }, isDeleted: false, status: { $ne: "done" } }, { title: 1, teamId: 1, department: 1, status: 1 })
      : [];
    const waitingOn = waitingOnTasks.map((t) => ({
      taskId: (t._id as any).toString(),
      title: t.title,
      teamName: (t.teamId && teamNameById.get(t.teamId)) || t.department,
      status: t.status,
    }));

    res.json({ success: true, data: { teams: teamProgress, waitingOn } });
  } catch (err) {
    next(err);
  }
});

// Owner/Admin "All Work" (§36) — every task, unfiltered, teamId/teamName
// populated. Filters (team/project/status/assignee/priority/deadline) are
// client-side over this one payload at this data scale.
pmxRouter.get("/projects/:projectId/all-work", requireWorkspaceAccess("member"), requireCapability(canManageWorkspace), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const [tasks, teams] = await Promise.all([
      PmxExecutionTaskModel.find({ projectId, isDeleted: false }).sort({ priority: 1 }),
      PmxTeamModel.find({ projectId }),
    ]);
    const teamNameById = new Map(teams.map((t) => [(t._id as any).toString(), t.name]));
    const data = tasks.map((t) => ({
      ...t.toObject(),
      teamName: (t.teamId && teamNameById.get(t.teamId)) || t.department,
    }));
    res.json({ success: true, data, meta: { teams: teams.map((t) => ({ _id: t._id, name: t.name })) } });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 15. TEAM & MEMBERSHIP
// ==========================================

// List members of a workspace, enriched with display info from UserModel
// (PmxWorkspaceMember only stores the Clerk id).
pmxRouter.get("/projects/:projectId/members", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const members = await PmxWorkspaceMemberModel.find({ projectId }).sort({ joinedAt: 1 });
    const users = await UserModel.find(
      { clerkId: { $in: members.map((m) => m.userId) } },
      { clerkId: 1, email: 1, username: 1, firstName: 1, lastName: 1, avatar: 1 }
    );
    const userByClerkId = new Map(users.map((u) => [u.clerkId, u]));

    const data = members.map((m) => {
      const u = userByClerkId.get(m.userId);
      return {
        _id: m._id.toString(),
        userId: m.userId,
        role: m.role,
        joinedAt: m.joinedAt,
        invitedBy: m.invitedBy,
        name: u ? [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username : "Unknown user",
        email: u?.email || "",
        avatar: u?.avatar || "",
        notifyByEmail: m.notifyByEmail,
      };
    });

    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Lightweight profile summary for a team member — real, derivable data only
// (open task count, current sprint if any). No "Status: Available"-style
// presence field is included; no presence system exists in this codebase.
pmxRouter.get("/projects/:projectId/members/:memberId/summary", requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const memberId = req.params.memberId as string;
    const target = await PmxWorkspaceMemberModel.findOne({ _id: memberId, projectId });
    if (!target) return res.status(404).json({ success: false, error: "Member not found" });

    const openTasks = await PmxExecutionTaskModel.find(
      { projectId, assigneeUserId: target.userId, isDeleted: false, status: { $ne: "done" } },
      { sprintId: 1 }
    );
    const sprintIds = [...new Set(openTasks.map((t) => t.sprintId).filter((id): id is string => !!id))];
    let currentSprintName: string | null = null;
    if (sprintIds.length > 0) {
      const activeSprint = await PmxSprintModel.findOne({ projectId, _id: { $in: sprintIds }, status: "active" });
      currentSprintName = activeSprint?.name || null;
    }

    res.json({ success: true, data: { openTaskCount: openTasks.length, currentSprintName } });
  } catch (err) {
    next(err);
  }
});

// Change a member's role. Only the owner may promote a member to admin or
// change/remove an existing admin's role — an admin actor may only change
// plain-member rows. Nobody can set role to "owner" through this route, and
// the current owner's own row can never be targeted (no ownership transfer
// flow exists).
pmxRouter.patch("/projects/:projectId/members/:memberId", requireWorkspaceAccess("admin"), async (req: WorkspaceScopedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const memberId = req.params.memberId as string;
    const { role } = req.body;
    const assignableRoles: string[] = [...PMX_INVITE_ROLES];
    if (!assignableRoles.includes(role)) {
      return res.status(400).json({ success: false, error: `Role must be one of: ${assignableRoles.join(", ")}` });
    }

    const target = await PmxWorkspaceMemberModel.findOne({ _id: memberId, projectId });
    if (!target) return res.status(404).json({ success: false, error: "Member not found" });
    if (target.role === "owner") {
      return res.status(400).json({ success: false, error: "The workspace owner's role cannot be changed." });
    }
    if (target.role === "admin" && req.workspaceRole !== "owner") {
      return res.status(403).json({ success: false, error: "Only the owner can change an admin's role." });
    }

    const previousRole = target.role;
    target.role = role;
    await target.save();
    await syncDefaultTeamMembership(projectId, target.userId, previousRole, role, req.userId!);

    await logAudit(req, projectId, "member_role_changed", `Changed a team member's role to "${role}"`, "PmxWorkspaceMember", target._id.toString());
    res.json({ success: true, data: target });
  } catch (err) {
    next(err);
  }
});

// Everything that has to happen when someone stops being a member, whether
// an admin removed them or they left on their own. Their authored content
// (docs, comments, inputs) deliberately stays; only live assignments and
// per-user state are cleared, so nothing on the board points at a person
// who can no longer see it.
async function detachMember(projectId: string, member: { _id: unknown; userId: string; deleteOne: () => Promise<unknown> }) {
  const userId = member.userId;
  await member.deleteOne();
  await Promise.all([
    // Off every team roster and lead list.
    PmxTeamModel.updateMany({ projectId }, { $pull: { memberUserIds: userId, leadUserIds: userId } }),
    // Open work goes back to the unassigned pool; finished work keeps its
    // assignee as a historical record.
    PmxExecutionTaskModel.updateMany(
      { projectId, assigneeUserId: userId, status: { $ne: "done" } },
      { $unset: { assigneeUserId: 1 } }
    ),
    PmxMilestoneModel.updateMany({ projectId, ownerUserId: userId }, { $unset: { ownerUserId: 1 } }),
    // Their bell for this workspace is meaningless now.
    PmxNotificationModel.deleteMany({ projectId, userId }),
  ]);
  // Any of their open tabs on this workspace bounce out instead of hitting
  // 403s on the next refetch, and stop getting its live events.
  broadcastToUser(userId, { type: "pmx:access-revoked", projectId });
  evictUserFromProject(userId, projectId);
}

// Leave a workspace. Any non-owner may leave, viewers included — so this
// can't use requireWorkspaceAccess, which blocks every viewer write. Must
// be registered before DELETE /members/:memberId, which would otherwise
// swallow "me" and 403 anyone below admin.
pmxRouter.delete("/projects/:projectId/members/me", async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const self = await PmxWorkspaceMemberModel.findOne({ projectId, userId: req.userId });
    if (!self) return res.status(404).json({ success: false, error: "You're not a member of this workspace." });
    if (self.role === "owner") {
      return res.status(400).json({ success: false, error: "The owner can't leave the workspace. Delete it instead." });
    }

    const memberId = self._id.toString();
    await detachMember(projectId, self);
    await logAudit(req, projectId, "member_left", `Left the workspace`, "PmxWorkspaceMember", memberId);

    // Tell the people who manage the roster.
    const [managers, me] = await Promise.all([
      PmxWorkspaceMemberModel.find({ projectId, role: { $in: ["owner", "admin"] } }, { userId: 1 }),
      UserModel.findOne({ clerkId: req.userId }, { firstName: 1, lastName: 1, username: 1, email: 1 }),
    ]);
    const name = (me && ([me.firstName, me.lastName].filter(Boolean).join(" ") || me.username || me.email)) || "A member";
    await notifyUsers(managers.map((m) => m.userId), {
      projectId,
      type: "member_left",
      title: `${name} left the workspace`,
      body: "Their open tasks are now unassigned.",
      link: "/pmx/settings?tab=team",
      entityType: "PmxWorkspaceMember",
      entityId: memberId,
    });

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// Remove a member. An admin actor may remove plain members but not other
// admins or the owner; only the owner may remove an admin. The owner cannot
// be removed (no ownership-transfer flow exists yet).
pmxRouter.delete("/projects/:projectId/members/:memberId", requireWorkspaceAccess("admin"), async (req: WorkspaceScopedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const memberId = req.params.memberId as string;

    const target = await PmxWorkspaceMemberModel.findOne({ _id: memberId, projectId });
    if (!target) return res.status(404).json({ success: false, error: "Member not found" });
    if (target.role === "owner") {
      return res.status(400).json({ success: false, error: "The workspace owner cannot be removed." });
    }
    if (target.role === "admin" && req.workspaceRole !== "owner") {
      return res.status(403).json({ success: false, error: "Only the owner can remove an admin." });
    }

    await detachMember(projectId, target);
    await logAudit(req, projectId, "member_removed", `Removed a team member from the workspace`, "PmxWorkspaceMember", memberId);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 15B. WORKSPACE INVITE CODES (current invite mechanism)
// ==========================================
// Multiple simultaneous, independently revocable, role-specific codes per
// workspace — an "Engineering Invite", a "Marketing Invite", a "Viewer
// Invite" can all be live at once. Supersedes the old single-active-code
// model (/invite-codes/generate|revoke|current below are no longer called
// by the frontend but are left in place, unused — same zero-risk-legacy
// convention as /tasks/generate elsewhere in this file).

// List every non-revoked code for a workspace — label, role, usage/expiry
// metadata. Never the plaintext code or its hash.
pmxRouter.get("/projects/:projectId/invite-codes", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const codes = await PmxWorkspaceInviteCodeModel.find({ projectId, revoked: false }).sort({ createdAt: -1 });
    res.json({
      success: true,
      data: codes.map((c) => ({
        _id: c._id.toString(),
        label: c.label || "",
        role: c.role,
        createdAt: c.createdAt,
        expiresAt: c.expiresAt,
        maxUses: c.maxUses,
        usageCount: c.usageCount,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Create an additional invite code for a workspace — does not touch any
// existing codes. Only this response ever carries the plaintext code; it is
// never stored or returned again.
pmxRouter.post("/projects/:projectId/invite-codes", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { role, label, expiresAt, maxUses } = req.body as { role?: string; label?: string; expiresAt?: string; maxUses?: number };
    if (!role || !(PMX_INVITE_ROLES as readonly string[]).includes(role)) {
      return res.status(400).json({ success: false, error: `Role must be one of: ${PMX_INVITE_ROLES.join(", ")}` });
    }

    let plaintext = "";
    let created;
    for (let attempt = 0; attempt < 3 && !created; attempt++) {
      plaintext = generateInviteCodePlaintext();
      try {
        created = await PmxWorkspaceInviteCodeModel.create({
          projectId,
          codeHash: hashInviteCode(plaintext),
          role: role as typeof PMX_INVITE_ROLES[number],
          label: label?.trim() || undefined,
          createdBy: req.userId,
          expiresAt: expiresAt ? new Date(expiresAt) : null,
          maxUses: typeof maxUses === "number" && maxUses > 0 ? maxUses : null,
        });
      } catch (err: any) {
        // Duplicate codeHash — astronomically unlikely (30^8 combinations),
        // but retry with a freshly generated code rather than fail outright.
        if (err?.code !== 11000) throw err;
      }
    }
    if (!created) return res.status(500).json({ success: false, error: "Couldn't generate a unique invite code. Try again." });

    await logAudit(req, projectId, "invite_code_generated", `Generated a new "${PMX_ROLE_LABELS[role as PmxWorkspaceRole]}" invite code${label ? ` ("${label}")` : ""}`, "PmxWorkspaceInviteCode", created._id.toString());
    res.json({
      success: true,
      data: {
        _id: created._id.toString(),
        code: plaintext,
        label: created.label || "",
        role: created.role,
        createdAt: created.createdAt,
        maxUses: created.maxUses,
        expiresAt: created.expiresAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Revoke one specific code by id.
pmxRouter.post("/projects/:projectId/invite-codes/:codeId/revoke", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const codeId = req.params.codeId as string;
    const result = await PmxWorkspaceInviteCodeModel.updateOne({ _id: codeId, projectId, revoked: false }, { revoked: true, revokedAt: new Date() });
    if (result.modifiedCount > 0) {
      await logAudit(req, projectId, "invite_code_revoked", "Revoked a workspace invite code", "PmxWorkspaceInviteCode", codeId);
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ── Legacy single-code routes (no longer called by the frontend) ──────────
pmxRouter.post("/projects/:projectId/invite-codes/generate", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    await PmxWorkspaceInviteCodeModel.updateMany({ projectId, revoked: false }, { revoked: true, revokedAt: new Date() });

    let plaintext = "";
    let created;
    for (let attempt = 0; attempt < 3 && !created; attempt++) {
      plaintext = generateInviteCodePlaintext();
      try {
        created = await PmxWorkspaceInviteCodeModel.create({
          projectId,
          codeHash: hashInviteCode(plaintext),
          role: "viewer",
          createdBy: req.userId,
        });
      } catch (err: any) {
        if (err?.code !== 11000) throw err;
      }
    }
    if (!created) return res.status(500).json({ success: false, error: "Couldn't generate a unique invite code. Try again." });

    await logAudit(req, projectId, "invite_code_generated", "Generated a new workspace invite code", "PmxWorkspaceInviteCode", created._id.toString());
    res.json({
      success: true,
      data: { code: plaintext, createdAt: created.createdAt, maxUses: created.maxUses, expiresAt: created.expiresAt },
    });
  } catch (err) {
    next(err);
  }
});

pmxRouter.post("/projects/:projectId/invite-codes/revoke", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const result = await PmxWorkspaceInviteCodeModel.updateMany({ projectId, revoked: false }, { revoked: true, revokedAt: new Date() });
    if (result.modifiedCount > 0) {
      await logAudit(req, projectId, "invite_code_revoked", "Revoked the active workspace invite code", "PmxWorkspaceInviteCode");
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

pmxRouter.get("/projects/:projectId/invite-codes/current", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const active = await PmxWorkspaceInviteCodeModel.findOne({ projectId, revoked: false }).sort({ createdAt: -1 });
    if (!active) return res.json({ success: true, data: { exists: false } });
    res.json({
      success: true,
      data: {
        exists: true,
        createdAt: active.createdAt,
        usageCount: active.usageCount,
        maxUses: active.maxUses,
        expiresAt: active.expiresAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Shared validation for resolve/accept — deliberately re-run in full by
// accept() rather than trusting a prior resolve() call, since time passes
// (and the code's state can change) between the two requests.
async function checkInviteCode(rawCode: string, userId: string): Promise<
  | { status: "invalid" }
  | { status: "revoked" | "expired" | "limit_reached"; code: any }
  | { status: "already_member" | "valid"; code: any; workspace: any }
> {
  const normalized = normalizeInviteCode(rawCode || "");
  if (normalized.length !== 9) return { status: "invalid" }; // "XXXX-XXXX"

  const targetHash = hashInviteCode(normalized);
  const candidate = await PmxWorkspaceInviteCodeModel.findOne({ codeHash: targetHash });
  if (!candidate || !hashesMatch(candidate.codeHash, targetHash)) return { status: "invalid" };

  if (candidate.revoked) return { status: "revoked", code: candidate };
  if (candidate.expiresAt && candidate.expiresAt.getTime() < Date.now()) return { status: "expired", code: candidate };
  if (candidate.maxUses !== null && candidate.usageCount >= candidate.maxUses) return { status: "limit_reached", code: candidate };

  const workspace = await PmxUnderstandingModel.findOne({ projectId: candidate.projectId, isDeleted: false });
  if (!workspace) return { status: "invalid" };
  // Workspace-level "allow people to join via invite code" toggle (Settings
  // → Workspace) — from the joiner's side this reads the same as the code
  // itself being revoked, so it reuses that status/message rather than
  // needing a distinct one the spec doesn't otherwise call for.
  if (workspace.inviteLinksEnabled === false) return { status: "revoked", code: candidate };

  const existingRole = await getMemberRole(candidate.projectId, userId);
  if (existingRole) return { status: "already_member", code: candidate, workspace };

  return { status: "valid", code: candidate, workspace };
}

const INVITE_CODE_ERROR_MESSAGE: Record<string, string> = {
  invalid: "That invite code isn't valid.",
  expired: "This invite code has expired.",
  revoked: "This invite code has been revoked.",
  limit_reached: "This invite code is no longer available.",
};

// Failed-attempt visibility (security requirement): a code that resolves to
// a real, known workspace but fails validation gets logged against that
// workspace's own audit trail so an owner/admin can see join attempts
// against their revoked/expired/exhausted codes. "invalid" has no
// projectId to log against (the code doesn't match anything real), so it's
// a server-side warning only — still visible in logs, just not per-workspace.
async function logFailedInviteAttempt(req: AuthenticatedRequest, result: Awaited<ReturnType<typeof checkInviteCode>>) {
  if (result.status === "invalid") {
    console.warn(`[Invite Code] Invalid code attempt by user ${req.userId}`);
    return;
  }
  if (result.status === "already_member") return;
  await logAudit(req, result.code.projectId, "invite_join_failed", `A join attempt failed (${result.status})`, "PmxWorkspaceInviteCode", result.code._id.toString());
}

async function buildWorkspacePreview(workspace: any) {
  const workspaceName = workspace.workspaceName || workspace.productSummary?.name || "Workspace";
  const [memberCount, sourceCount] = await Promise.all([
    PmxWorkspaceMemberModel.countDocuments({ projectId: workspace.projectId }),
    PmxInputModel.countDocuments({ projectId: workspace.projectId, isDeleted: false }),
  ]);
  return { workspaceName, memberCount, sourceCount };
}

// Resolve a code without consuming it — powers the confirm-before-join
// preview screen. Any authenticated user (never a workspace member yet, by
// definition), rate-limited against brute-force guessing.
pmxRouter.post("/invite-codes/resolve", inviteCodeLimiter, async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await checkInviteCode(req.body?.code, req.userId!);
    switch (result.status) {
      case "invalid":
      case "expired":
      case "revoked":
      case "limit_reached":
        await logFailedInviteAttempt(req, result);
        return res.json({ success: true, data: { status: result.status, message: INVITE_CODE_ERROR_MESSAGE[result.status] } });
      case "already_member": {
        const { workspaceName } = await buildWorkspacePreview(result.workspace);
        return res.json({ success: true, data: { status: "already_member", projectId: result.code.projectId, workspaceName } });
      }
      case "valid": {
        const { workspaceName, memberCount, sourceCount } = await buildWorkspacePreview(result.workspace);
        return res.json({
          success: true,
          data: {
            status: "valid",
            workspaceName,
            memberCount,
            sourceCount,
            role: result.code.role,
            roleLabel: PMX_ROLE_LABELS[result.code.role as PmxWorkspaceRole],
          },
        });
      }
    }
  } catch (err) {
    next(err);
  }
});

// Actually join — re-validates from scratch, then atomically grants
// membership at the role the redeemed code was created with.
pmxRouter.post("/invite-codes/accept", inviteCodeLimiter, async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await checkInviteCode(req.body?.code, req.userId!);
    switch (result.status) {
      case "invalid":
      case "expired":
      case "revoked":
      case "limit_reached":
        await logFailedInviteAttempt(req, result);
        return res.status(400).json({ success: false, error: INVITE_CODE_ERROR_MESSAGE[result.status] });
      case "already_member": {
        const { workspaceName } = await buildWorkspacePreview(result.workspace);
        return res.json({ success: true, data: { alreadyMember: true, projectId: result.code.projectId, workspaceName } });
      }
      case "valid": {
        const { workspaceName } = await buildWorkspacePreview(result.workspace);

        // Plan-limited: enforce the owning account's per-workspace member cap
        // (a hard cap on Free) before the seat is taken.
        const currentMembers = await PmxWorkspaceMemberModel.countDocuments({ projectId: result.code.projectId });
        await assertCanInviteMember(result.code.projectId, currentMembers);

        await PmxWorkspaceMemberModel.findOneAndUpdate(
          { projectId: result.code.projectId, userId: req.userId },
          { $setOnInsert: { projectId: result.code.projectId, userId: req.userId, role: result.code.role, invitedBy: result.code.createdBy, joinedAt: new Date() } },
          { upsert: true }
        );
        await syncDefaultTeamMembership(result.code.projectId, req.userId!, undefined, result.code.role, req.userId!);
        await PmxWorkspaceInviteCodeModel.updateOne({ _id: result.code._id }, { $inc: { usageCount: 1 } });

        await logAudit(req, result.code.projectId, "member_joined", `A new member joined the workspace as "${PMX_ROLE_LABELS[result.code.role as PmxWorkspaceRole]}" via invite code`, "PmxWorkspaceMember", req.userId);
        // URL says "invite…"; tell clients it was the roster that changed.
        markPmxChanged(req, result.code.projectId, "members");
        return res.json({ success: true, data: { projectId: result.code.projectId, workspaceName, role: result.code.role } });
      }
    }
  } catch (err) {
    next(err);
  }
});

// Accept an invite token (legacy) — any signed-in user, no workspace-membership
// check (that's the whole point). Always grants "member", never anything
// higher, and is idempotent if the caller is already a member.
pmxRouter.post("/invite/:token/accept", async (req: AuthenticatedRequest, res, next) => {
  try {
    const invite = await PmxWorkspaceInviteModel.findOne({ token: req.params.token, revoked: false });
    if (!invite) return res.status(404).json({ success: false, error: "This invite link is no longer active." });

    const workspace = await PmxUnderstandingModel.findOne({ projectId: invite.projectId, isDeleted: false });
    if (!workspace) return res.status(404).json({ success: false, error: "This workspace no longer exists." });
    if (workspace.inviteLinksEnabled === false) {
      return res.status(403).json({ success: false, error: "This workspace is not currently accepting new members." });
    }

    const alreadyMember = await PmxWorkspaceMemberModel.exists({ projectId: invite.projectId, userId: req.userId });
    if (!alreadyMember) {
      const currentMembers = await PmxWorkspaceMemberModel.countDocuments({ projectId: invite.projectId });
      await assertCanInviteMember(invite.projectId, currentMembers);
    }

    await PmxWorkspaceMemberModel.findOneAndUpdate(
      { projectId: invite.projectId, userId: req.userId },
      { $setOnInsert: { projectId: invite.projectId, userId: req.userId, role: "member", invitedBy: invite.createdBy, joinedAt: new Date() } },
      { upsert: true }
    );

    await logAudit(req, invite.projectId, "member_joined", "A new member joined via invite link", "PmxWorkspaceMember", req.userId);
    // URL says "invite…"; tell clients it was the roster that changed.
    markPmxChanged(req, invite.projectId, "members");
    res.json({ success: true, data: { projectId: invite.projectId, workspaceName: workspace.workspaceName || workspace.productSummary?.name || "Workspace" } });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// 15C. EMAIL INVITES
// ==========================================
// The second, complementary way to add people (alongside the anonymous,
// shareable invite codes above): bound to one specific email address, so
// only that identity can accept it. Public preview before sign-in lives at
// GET /api/pmx-invite-email/:token (api/routes/pmxEmailInvite.ts, mirrors
// pmxInvite.ts's role for the legacy token link) — everything below is
// authenticated (pmxRouter.use(authMiddleware) above).

function generateEmailInviteToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

async function displayNameForClerkId(clerkId: string): Promise<string> {
  const u = await UserModel.findOne({ clerkId });
  if (!u) return "A workspace admin";
  return [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username || u.email;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Invite one or more emails at once — per-email results so the UI can show
// a clear batch summary ("3 sent, 1 already a member, 1 already pending").
// Creating the invitation row never fails because the email itself failed
// to send (SMTP down/unconfigured) — same reasoning as the rest of this
// codebase's best-effort email sends; the UI falls back to "copy this link".
pmxRouter.post("/projects/:projectId/invites/email", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { emails, role } = req.body as { emails?: string[]; role?: string };
    if (!Array.isArray(emails) || emails.length === 0) {
      return res.status(400).json({ success: false, error: "At least one email address is required" });
    }
    if (!role || !(PMX_INVITE_ROLES as readonly string[]).includes(role)) {
      return res.status(400).json({ success: false, error: `Role must be one of: ${PMX_INVITE_ROLES.join(", ")}` });
    }

    const inviterName = await displayNameForClerkId(req.userId!);
    const workspace = await PmxUnderstandingModel.findOne({ projectId, isDeleted: false });
    const workspaceName = workspace?.workspaceName || workspace?.productSummary?.name || "Workspace";
    const roleLabel = PMX_ROLE_LABELS[role as PmxWorkspaceRole];

    const results: Array<{ email: string; status: "sent" | "already_member" | "already_pending" | "invalid"; emailSent?: boolean }> = [];

    for (const raw of emails) {
      const email = String(raw || "").trim().toLowerCase();
      if (!email || !EMAIL_RE.test(email)) {
        results.push({ email: String(raw || ""), status: "invalid" });
        continue;
      }

      const existingUser = await UserModel.findOne({ email });
      if (existingUser && (await getMemberRole(projectId, existingUser.clerkId))) {
        results.push({ email, status: "already_member" });
        continue;
      }

      const existingInvite = await PmxWorkspaceEmailInviteModel.findOne({ projectId, email, status: "pending" });
      if (existingInvite) {
        results.push({ email, status: "already_pending" });
        continue;
      }

      const token = generateEmailInviteToken();
      const created = await PmxWorkspaceEmailInviteModel.create({
        projectId,
        email,
        role: role as typeof PMX_INVITE_ROLES[number],
        token,
        invitedBy: req.userId,
        status: "pending",
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });

      let emailSent = true;
      try {
        await sendWorkspaceInviteEmail({
          toEmail: email,
          workspaceName,
          inviterName,
          roleLabel,
          acceptUrl: `${env.FRONTEND_ORIGIN}/pmx/invite/${token}`,
        });
      } catch (err) {
        emailSent = false;
        console.error(`[Email Invite] Failed to send to ${email}:`, err);
      }

      await logAudit(req, projectId, "invite_email_sent", `Invited "${email}" as ${roleLabel}`, "PmxWorkspaceEmailInvite", created._id.toString());
      results.push({ email, status: "sent", emailSent });
    }

    res.json({ success: true, data: results });
  } catch (err) {
    next(err);
  }
});

// List pending invitations for the Settings → Team "Pending Invitations" section.
pmxRouter.get("/projects/:projectId/invites/email", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const invites = await PmxWorkspaceEmailInviteModel.find({ projectId, status: "pending" }).sort({ createdAt: -1 });
    const data = await Promise.all(
      invites.map(async (i) => ({
        _id: i._id.toString(),
        email: i.email,
        role: i.role,
        status: i.status,
        invitedByName: await displayNameForClerkId(i.invitedBy),
        createdAt: i.createdAt,
        expiresAt: i.expiresAt,
      }))
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Resend — extends the expiry and re-sends the same-token email.
pmxRouter.post("/projects/:projectId/invites/email/:inviteId/resend", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const invite = await PmxWorkspaceEmailInviteModel.findOne({ _id: req.params.inviteId, projectId, status: "pending" });
    if (!invite) return res.status(404).json({ success: false, error: "Invitation not found" });

    invite.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await invite.save();

    const inviterName = await displayNameForClerkId(req.userId!);
    const workspace = await PmxUnderstandingModel.findOne({ projectId, isDeleted: false });
    const workspaceName = workspace?.workspaceName || workspace?.productSummary?.name || "Workspace";

    let emailSent = true;
    try {
      await sendWorkspaceInviteEmail({
        toEmail: invite.email,
        workspaceName,
        inviterName,
        roleLabel: PMX_ROLE_LABELS[invite.role as PmxWorkspaceRole],
        acceptUrl: `${env.FRONTEND_ORIGIN}/pmx/invite/${invite.token}`,
      });
    } catch (err) {
      emailSent = false;
      console.error(`[Email Invite] Resend failed for ${invite.email}:`, err);
    }

    await logAudit(req, projectId, "invite_email_resent", `Resent invitation to "${invite.email}"`, "PmxWorkspaceEmailInvite", invite._id.toString());
    res.json({ success: true, data: { emailSent } });
  } catch (err) {
    next(err);
  }
});

// Revoke a pending invitation.
pmxRouter.post("/projects/:projectId/invites/email/:inviteId/revoke", requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const result = await PmxWorkspaceEmailInviteModel.updateOne(
      { _id: req.params.inviteId, projectId, status: "pending" },
      { status: "revoked" }
    );
    if (result.modifiedCount > 0) {
      await logAudit(req, projectId, "invite_email_revoked", "Revoked a pending email invitation", "PmxWorkspaceEmailInvite", req.params.inviteId as string);
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

type EmailInviteCheck =
  | { status: "invalid" }
  | { status: "revoked" | "expired"; invite: any }
  | { status: "already_member" | "valid" | "email_mismatch"; invite: any; workspace: any };

// Shared validation for the authenticated resolve/accept routes below —
// deliberately re-run in full by accept() rather than trusting a prior
// resolve() call, mirroring checkInviteCode's pattern for the code flow.
async function checkEmailInvite(token: string, userId: string, userEmail: string): Promise<EmailInviteCheck> {
  const invite = await PmxWorkspaceEmailInviteModel.findOne({ token });
  if (!invite) return { status: "invalid" };
  if (invite.status === "revoked") return { status: "revoked", invite };
  if (invite.status !== "accepted" && invite.expiresAt.getTime() < Date.now()) {
    return { status: "expired", invite };
  }

  const workspace = await PmxUnderstandingModel.findOne({ projectId: invite.projectId, isDeleted: false });
  if (!workspace) return { status: "invalid" };

  const normalizedUserEmail = (userEmail || "").trim().toLowerCase();

  if (invite.status === "accepted") {
    // Revisiting an already-consumed link — fine if it's the same person
    // (idempotent), otherwise this specific invitation is no longer usable.
    if (normalizedUserEmail === invite.email) return { status: "already_member", invite, workspace };
    return { status: "invalid" };
  }

  // Hard rule: an invitation can only ever be accepted by the identity it
  // was sent to — no exception, per the security requirement.
  if (normalizedUserEmail !== invite.email) return { status: "email_mismatch", invite, workspace };

  if (await getMemberRole(invite.projectId, userId)) return { status: "already_member", invite, workspace };

  return { status: "valid", invite, workspace };
}

// Authenticated resolve — adds the email-match/already-member checks the
// public preview (GET /api/pmx-invite-email/:token) can't do without
// knowing who's asking.
pmxRouter.get("/invites/email/resolve/:token", async (req: AuthenticatedRequest, res, next) => {
  try {
    const me = await UserModel.findOne({ clerkId: req.userId });
    const result = await checkEmailInvite(req.params.token as string, req.userId!, me?.email || "");
    switch (result.status) {
      case "invalid":
      case "revoked":
      case "expired":
        return res.json({ success: true, data: { status: result.status } });
      case "email_mismatch":
        return res.json({
          success: true,
          data: { status: "email_mismatch", workspaceName: result.workspace.workspaceName || result.workspace.productSummary?.name || "Workspace", invitedEmail: result.invite.email },
        });
      case "already_member":
        return res.json({
          success: true,
          data: { status: "already_member", projectId: result.invite.projectId, workspaceName: result.workspace.workspaceName || result.workspace.productSummary?.name || "Workspace" },
        });
      case "valid":
        return res.json({
          success: true,
          data: {
            status: "valid",
            workspaceName: result.workspace.workspaceName || result.workspace.productSummary?.name || "Workspace",
            invitedByName: await displayNameForClerkId(result.invite.invitedBy),
            role: result.invite.role,
            roleLabel: PMX_ROLE_LABELS[result.invite.role as PmxWorkspaceRole],
          },
        });
    }
  } catch (err) {
    next(err);
  }
});

// Accept — idempotent (upsert keyed on {projectId, userId}, exactly like
// the code-accept route), grants exactly invite.role (never anything from
// the request body), and hard-blocks on email mismatch.
pmxRouter.post("/invites/email/accept/:token", async (req: AuthenticatedRequest, res, next) => {
  try {
    const me = await UserModel.findOne({ clerkId: req.userId });
    const result = await checkEmailInvite(req.params.token as string, req.userId!, me?.email || "");
    switch (result.status) {
      case "invalid":
        return res.status(400).json({ success: false, error: "Invalid invitation" });
      case "revoked":
        return res.status(400).json({ success: false, error: "This invitation has been revoked" });
      case "expired":
        return res.status(400).json({ success: false, error: "This invitation has expired" });
      case "email_mismatch":
        return res.status(403).json({ success: false, error: `This invitation was sent to ${result.invite.email} — sign in with that email to accept it.` });
      case "already_member": {
        const workspaceName = result.workspace.workspaceName || result.workspace.productSummary?.name || "Workspace";
        return res.json({ success: true, data: { alreadyMember: true, projectId: result.invite.projectId, workspaceName } });
      }
      case "valid": {
        const workspaceName = result.workspace.workspaceName || result.workspace.productSummary?.name || "Workspace";

        const currentMembers = await PmxWorkspaceMemberModel.countDocuments({ projectId: result.invite.projectId });
        await assertCanInviteMember(result.invite.projectId, currentMembers);

        await PmxWorkspaceMemberModel.findOneAndUpdate(
          { projectId: result.invite.projectId, userId: req.userId },
          { $setOnInsert: { projectId: result.invite.projectId, userId: req.userId, role: result.invite.role, invitedBy: result.invite.invitedBy, joinedAt: new Date() } },
          { upsert: true }
        );
        await syncDefaultTeamMembership(result.invite.projectId, req.userId!, undefined, result.invite.role, req.userId!);
        await PmxWorkspaceEmailInviteModel.updateOne({ _id: result.invite._id }, { status: "accepted", acceptedAt: new Date() });

        await logAudit(req, result.invite.projectId, "member_joined", `A new member joined the workspace as "${PMX_ROLE_LABELS[result.invite.role as PmxWorkspaceRole]}" via email invitation`, "PmxWorkspaceMember", req.userId);
        // URL says "invite…"; tell clients it was the roster that changed.
        markPmxChanged(req, result.invite.projectId, "members");
        return res.json({ success: true, data: { projectId: result.invite.projectId, workspaceName, role: result.invite.role } });
      }
    }
  } catch (err) {
    next(err);
  }
});

// Pending invitations addressed to the signed-in user's own (synced) email,
// across every workspace — powers JoinWorkspaceModal's "Accept an
// invitation" tab so a signed-in user doesn't have to dig through email.
pmxRouter.get("/invites/email/pending-for-me", async (req: AuthenticatedRequest, res, next) => {
  try {
    const me = await UserModel.findOne({ clerkId: req.userId });
    if (!me?.email) return res.json({ success: true, data: [] });

    const invites = await PmxWorkspaceEmailInviteModel.find({
      email: me.email.toLowerCase(),
      status: "pending",
      expiresAt: { $gt: new Date() },
    }).sort({ createdAt: -1 });

    const workspaces = await PmxUnderstandingModel.find(
      { projectId: { $in: invites.map((i) => i.projectId) }, isDeleted: false },
      { projectId: 1, workspaceName: 1, productSummary: 1 }
    );
    const workspaceByProject = new Map(workspaces.map((w) => [w.projectId, w]));

    const data = await Promise.all(
      invites
        .filter((i) => workspaceByProject.has(i.projectId))
        .map(async (i) => {
          const w = workspaceByProject.get(i.projectId)!;
          return {
            token: i.token,
            workspaceName: w.workspaceName || w.productSummary?.name || "Workspace",
            role: i.role,
            roleLabel: PMX_ROLE_LABELS[i.role as PmxWorkspaceRole],
            invitedByName: await displayNameForClerkId(i.invitedBy),
          };
        })
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Router-level error handler: every route above funnels its catch block
// into next(err). Limits answer 402; everything else goes to errorHandler.
pmxRouter.use((err: any, _req: AuthenticatedRequest, res: any, next: any) => {
  if (err instanceof LimitError) {
    return res.status(402).json({ success: false, code: err.code, error: err.userMessage, meta: err.meta });
  }
  next(err);
});
