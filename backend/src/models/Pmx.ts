import mongoose, { Schema, Document } from "mongoose";

// ==========================================
// 1. INPUT NODE MODEL (Stage 1)
// ==========================================
export interface IPmxInput extends Document {
  projectId: string;
  userId: string;
  name: string;
  type: string; // url, repo, text, file, support, interview, survey, analytics, report
  url?: string;
  content?: string;
  metadata?: Record<string, any>;
  status: "pending" | "processing" | "completed" | "failed";
  processingState?: string;
  summary?: string;
  isArchived: boolean;
  isDeleted: boolean;
  history: Array<{
    status: string;
    updatedAt: Date;
    note?: string;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const PmxInputSchema = new Schema<IPmxInput>(
  {
    projectId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    type: { type: String, required: true },
    url: { type: String },
    content: { type: String },
    metadata: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ["pending", "processing", "completed", "failed"], default: "pending" },
    processingState: { type: String },
    summary: { type: String },
    isArchived: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false },
    history: [
      {
        status: { type: String },
        updatedAt: { type: Date, default: Date.now },
        note: { type: String },
      },
    ],
  },
  { timestamps: true }
);

export const PmxInputModel = mongoose.model<IPmxInput>("PmxInput", PmxInputSchema);

// ==========================================
// WORKSPACE PROFILE. One row per workspace; the row is what makes it exist
// ==========================================
export interface IPmxUnderstanding extends Document {
  projectId: string;
  userId: string;
  productSummary: {
    name: string;
    oneLiner: string;
    category: string;
    stage: string;
  };
  version: number;
  isDeleted: boolean;
  history: Array<{
    updatedAt: Date;
    updatedBy: string;
    understandingData: Record<string, any>;
  }>;
  // What the team calls the workspace, and why it exists.
  workspaceName?: string;
  workspaceDescription?: string;
  workspacePurpose?: string;
  inviteLinksEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxUnderstandingSchema = new Schema<IPmxUnderstanding>(
  {
    projectId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    productSummary: {
      name: { type: String, default: "" },
      oneLiner: { type: String, default: "" },
      category: { type: String, default: "" },
      stage: { type: String, default: "idea" },
    },
    version: { type: Number, default: 1 },
    isDeleted: { type: Boolean, default: false },
    history: [
      {
        updatedAt: { type: Date, default: Date.now },
        updatedBy: { type: String },
        understandingData: { type: Schema.Types.Mixed },
      },
    ],
    workspaceName: { type: String },
    workspaceDescription: { type: String },
    workspacePurpose: { type: String, default: "" },
    inviteLinksEnabled: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const PmxUnderstandingModel = mongoose.model<IPmxUnderstanding>("PmxUnderstanding", PmxUnderstandingSchema);

// ==========================================
// 2B. WORKSPACE MEMBERSHIP MODEL
// ==========================================
// Membership in a workspace (projectId) is what actually governs access to
// every PMX collection now — see requireWorkspaceAccess/getMemberRole in
// workspaces/pmx/middleware/workspaceAccess.ts. The `userId` field on other
// PMX documents remains creator/actor provenance only, not an access filter.
//
// "member" is kept for backward compatibility (existing rows, and the
// legacy /invite/:token/accept link) but new invite codes grant one of the
// named roles below instead — see PMX_INVITE_ROLES. Every non-owner/admin
// role (including plain "member") gets standard read-write access for now;
// "viewer" is the one role with a hard, centrally-enforced restriction (see
// assertCanWrite in workspaceAccess.ts) — read-only, everywhere. Per-section
// write scoping between the other named roles is
// a deliberately separate, later pass.
export const PMX_WORKSPACE_ROLES = [
  "owner", "admin", "member",
  "product_manager", "engineering", "designer", "qa", "marketing", "sales", "support", "viewer",
] as const;
export type PmxWorkspaceRole = typeof PMX_WORKSPACE_ROLES[number];

// Roles an invite code may grant — everything except "owner" (never
// invite-granted) and the legacy generic "member" (new codes always pick a
// named role now; "member" only still exists on old rows/the legacy link).
export const PMX_INVITE_ROLES = [
  "admin", "member", "product_manager", "engineering", "designer", "qa", "marketing", "sales", "support", "viewer",
] as const;
export type PmxInviteRole = typeof PMX_INVITE_ROLES[number];

export const PMX_ROLE_LABELS: Record<PmxWorkspaceRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  product_manager: "Product Manager",
  engineering: "Engineering",
  designer: "Designer",
  qa: "QA",
  marketing: "Marketing",
  sales: "Sales",
  support: "Support",
  viewer: "Viewer",
};

export interface IPmxWorkspaceMember extends Document {
  projectId: string;
  userId: string; // Clerk id
  role: PmxWorkspaceRole;
  invitedBy?: string;
  joinedAt: Date;
  notifyByEmail: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxWorkspaceMemberSchema = new Schema<IPmxWorkspaceMember>(
  {
    projectId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    role: { type: String, enum: PMX_WORKSPACE_ROLES, required: true },
    invitedBy: { type: String },
    joinedAt: { type: Date, default: Date.now },
    notifyByEmail: { type: Boolean, default: true },
  },
  { timestamps: true }
);
PmxWorkspaceMemberSchema.index({ projectId: 1, userId: 1 }, { unique: true });

// requireWorkspaceAccess caches "projectId:userId" -> role for a few seconds
// (a page load fires ~10 parallel requests that all need it). Any write to
// a membership row drops the whole cache, so joins, role changes and
// removals take effect immediately on this instance.
export const memberRoleCache = new Map<string, { at: number; role: PmxWorkspaceRole }>();
const clearMemberRoleCache = () => memberRoleCache.clear();
PmxWorkspaceMemberSchema.post("save", clearMemberRoleCache);
PmxWorkspaceMemberSchema.post("insertMany", clearMemberRoleCache);
PmxWorkspaceMemberSchema.post("bulkWrite" as any, clearMemberRoleCache);
for (const op of ["updateOne", "updateMany", "deleteOne", "deleteMany", "findOneAndUpdate", "findOneAndDelete", "findOneAndReplace", "replaceOne"] as const) {
  PmxWorkspaceMemberSchema.post(op as any, clearMemberRoleCache);
}
PmxWorkspaceMemberSchema.post("deleteOne", { document: true, query: false }, clearMemberRoleCache);

export const PmxWorkspaceMemberModel = mongoose.model<IPmxWorkspaceMember>("PmxWorkspaceMember", PmxWorkspaceMemberSchema);

// ==========================================
// 2C. WORKSPACE INVITE MODEL (legacy — link-based)
// ==========================================
// DEPRECATED: superseded by PmxWorkspaceInviteCodeModel below. Kept
// unmodified, with its accept-by-token route still live, purely so any
// already-distributed /pmx/join/<uuid> link keeps resolving and joining —
// nothing in the app generates new rows here anymore. One standing,
// revocable link per workspace. `role` is hard-pinned to "member" — an
// invite link can never grant elevated access.
export interface IPmxWorkspaceInvite extends Document {
  projectId: string;
  token: string;
  role: "member";
  createdBy: string;
  revoked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxWorkspaceInviteSchema = new Schema<IPmxWorkspaceInvite>(
  {
    projectId: { type: String, required: true, index: true },
    token: { type: String, required: true, unique: true, index: true },
    role: { type: String, enum: ["member"], default: "member" },
    createdBy: { type: String, required: true },
    revoked: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const PmxWorkspaceInviteModel = mongoose.model<IPmxWorkspaceInvite>("PmxWorkspaceInvite", PmxWorkspaceInviteSchema);

// ==========================================
// 2D. WORKSPACE INVITE CODE MODEL
// ==========================================
// Current invite mechanism — a short human-enterable code (XXXX-XXXX)
// instead of a link. Only `codeHash` (sha256 of the normalized code) is
// stored, never the plaintext — the plaintext is generated, returned once
// in the generate response, and never persisted server-side.
// Multiple simultaneous, independently revocable codes per workspace are
// supported (e.g. an "Engineering Invite" and a "Marketing Invite" coexist)
// — `label` distinguishes them in the Settings UI, and `role` is whatever
// the creator picked from PMX_INVITE_ROLES, granted to whoever redeems it.
export interface IPmxWorkspaceInviteCode extends Document {
  projectId: string;
  codeHash: string;
  createdBy: string;
  label?: string;
  role: PmxInviteRole;
  expiresAt: Date | null;
  maxUses: number | null;
  usageCount: number;
  revoked: boolean;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PmxWorkspaceInviteCodeSchema = new Schema<IPmxWorkspaceInviteCode>(
  {
    projectId: { type: String, required: true, index: true },
    codeHash: { type: String, required: true, unique: true, index: true },
    createdBy: { type: String, required: true },
    label: { type: String },
    role: { type: String, enum: PMX_INVITE_ROLES, required: true },
    expiresAt: { type: Date, default: null },
    maxUses: { type: Number, default: null },
    usageCount: { type: Number, default: 0 },
    revoked: { type: Boolean, default: false },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const PmxWorkspaceInviteCodeModel = mongoose.model<IPmxWorkspaceInviteCode>("PmxWorkspaceInviteCode", PmxWorkspaceInviteCodeSchema);

// ==========================================
// 2E. WORKSPACE EMAIL INVITE MODEL
// ==========================================
// The second, complementary way to add people (alongside the anonymous,
// shareable PmxWorkspaceInviteCodeModel above): bound to one specific email
// address, so only that identity can accept it. `token` is a long,
// cryptographically random opaque string used in the accept link
// (/pmx/invite/<token>) — stored in plaintext like the legacy
// PmxWorkspaceInviteModel.token, not hashed like the short human-typed
// codes, since it isn't brute-forceable the way an 8-character code is.
export interface IPmxWorkspaceEmailInvite extends Document {
  projectId: string;
  email: string; // lowercased/trimmed
  role: PmxInviteRole;
  token: string;
  invitedBy: string; // Clerk id
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: Date;
  acceptedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PmxWorkspaceEmailInviteSchema = new Schema<IPmxWorkspaceEmailInvite>(
  {
    projectId: { type: String, required: true, index: true },
    email: { type: String, required: true, index: true },
    role: { type: String, enum: PMX_INVITE_ROLES, required: true },
    token: { type: String, required: true, unique: true, index: true },
    invitedBy: { type: String, required: true },
    status: { type: String, enum: ["pending", "accepted", "revoked", "expired"], default: "pending", index: true },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
// One active (pending) invitation per email per workspace — the DB-level
// half of "prevent duplicate active invitations for the same email/
// workspace combination" (the route also pre-checks and returns a friendlier
// message before ever hitting this constraint).
PmxWorkspaceEmailInviteSchema.index(
  { projectId: 1, email: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } }
);

export const PmxWorkspaceEmailInviteModel = mongoose.model<IPmxWorkspaceEmailInvite>("PmxWorkspaceEmailInvite", PmxWorkspaceEmailInviteSchema);

// ==========================================
// 9. EXECUTION TICKET MODEL (Stage 9)
// ==========================================
export const PMX_DEPARTMENTS = [
  "Product", "Design", "Engineering", "QA", "DevOps", "Security",
  "Marketing", "Sales", "Customer Success", "Support", "Leadership",
] as const;
export type PmxDepartment = typeof PMX_DEPARTMENTS[number];

// ==========================================
// 8B. TEAM MODEL — a real, assignable team, independent of workspace role.
// ==========================================
// Bridges to the role system rather than replacing it: 6 "default" teams
// (one per PMX_DEPARTMENTS value that already has a 1:1 role, see
// DEPARTMENT_TO_ROLES above) are auto-created and kept in sync with
// PmxWorkspaceMember.role changes (see the member role-change/invite-accept
// routes). Owner/Admin can also create arbitrary custom teams (Research,
// Data, Security, ...) with no matching role at all. Membership/leadership
// are plain arrays, not a join collection — teams are small at this scale.
export interface IPmxTeam extends Document {
  projectId: string;
  name: string;
  description?: string;
  leadUserIds: string[];
  memberUserIds: string[];
  isDefault: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const PmxTeamSchema = new Schema<IPmxTeam>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String },
    leadUserIds: [{ type: String }],
    memberUserIds: [{ type: String }],
    isDefault: { type: Boolean, default: false },
    createdBy: { type: String, required: true },
  },
  { timestamps: true }
);
PmxTeamSchema.index({ projectId: 1, name: 1 }, { unique: true });

export const PmxTeamModel = mongoose.model<IPmxTeam>("PmxTeam", PmxTeamSchema);

// The 6 PMX_DEPARTMENTS values that already have a natural 1:1 workspace
// role, used to seed/sync default teams. Departments with no dedicated role
// (DevOps, Security, Customer Success, Product, Leadership) get no default
// team — an Owner/Admin creates a custom one if they want it.
export const DEFAULT_TEAM_ROLE: Record<string, PmxWorkspaceRole> = {
  Engineering: "engineering",
  Design: "designer",
  QA: "qa",
  Support: "support",
  Marketing: "marketing",
  Sales: "sales",
};

export interface IPmxExecutionTaskComment {
  id: string;
  author: string; // Clerk userId
  avatar?: string;
  content: string;
  createdAt: Date;
}

export interface IPmxChecklistItem {
  id: string;
  text: string;
  done: boolean;
  assigneeUserId?: string;
  dueDate?: Date;
}

export interface IPmxChecklist {
  id: string;
  name: string;
  items: IPmxChecklistItem[];
}

export interface IPmxTaskAttachment {
  id: string;
  fileId?: string;
  name: string;
  mime: string;
  size: number;
  uploadedBy: string;
  createdAt: Date;
}

export interface IPmxTaskRecurrence {
  rule: "daily" | "weekly" | "monthly" | "weekdays" | "custom";
  intervalDays?: number;
  daysOfWeek?: number[];
  nextAt?: Date;
}

export interface IPmxExecutionTask extends Document {
  projectId: string;
  userId: string;
  planId?: string;
  title: string;
  description: string;
  type: "frontend" | "backend" | "infra" | "testing" | "deployment" | "ux" | "other";
  department: PmxDepartment;
  sprintPlan: string; // e.g. Sprint 1 — legacy, AI-generated boards only; superseded by sprintId below
  sprintNumber?: number; // legacy — superseded by sprintId below
  milestone?: string;
  milestoneOrder?: number;
  priority: "highest" | "high" | "medium" | "low" | "lowest";
  status: "todo" | "in_progress" | "review" | "done";
  timeEstimate: string; // e.g. "2h", "1d", "3d"
  assignee?: string; // legacy free-text "suggested owner role" — superseded by assigneeUserId below
  dueWeek?: number;
  dueDate?: Date;
  prdSectionLink?: string;
  acceptanceCriteria: string[];
  implementationNotes?: string;
  dependencies: string[]; // human-readable dependency titles
  dependencyTaskIds: string[]; // resolved task _ids, for graph/Gantt use
  diffStatus?: "added" | "updated";
  diffSummary?: string;
  sourceInputIds?: string[];
  isDeleted: boolean;

  // ── Phase 1 additions (R1.1 - R1.7) ──────────────────────────────────
  checklists: IPmxChecklist[];
  attachments: IPmxTaskAttachment[];
  coverAttachmentId?: string;
  coverColor?: string;
  watchers: string[];
  recurrence?: IPmxTaskRecurrence;

  // ── Phase 2 additions (R2.1 - R2.8) ──────────────────────────────────
  customFields?: Record<string, any>;
  statusId?: string;
  resolution?: string;
  originalEstimateMin?: number;
  remainingMin?: number;
  timeSpentMin?: number;
  fixVersionIds?: string[];

  // ── Backlog fields (Ops / Backlog) — all additive, the Board (Kanban)
  // never reads or writes any of these. ──────────────────────────────────
  key?: string; // human-readable "STAR-124", backfilled lazily on read for old tasks
  issueType: "epic" | "story" | "task" | "bug" | "subtask"; // Jira-style kind — distinct from `type` above (implementation discipline)
  parentId?: string; // epic -> issue, or issue -> subtask (single field, depth capped at the route layer)
  storyPoints?: number;
  assigneeUserId?: string; // Clerk id, real member — resolved against PmxWorkspaceMemberModel/UserModel
  reporterUserId?: string; // Clerk id, defaults to creator
  labels: string[];
  sprintId?: string; // ref PmxSprint; absent/null = Backlog
  rank: number; // manual ordering within {projectId, sprintId}
  comments: IPmxExecutionTaskComment[];

  // ── Timeline fields (Ops / Timeline) — all additive, Board/Backlog/
  // Development never read or write any of these. ────────────────────────
  milestoneId?: string; // ref PmxMilestone; new tasks/reschedules write this. Legacy tasks (no milestoneId) keep
  // resolving via the old `milestone` string name match — see PmxMilestoneModel's comment for the migration story.
  startDate?: Date; // work items render as a date-range bar on Timeline/Gantt; optional, dueDate is still the only required date
  isBlocked?: boolean; // orthogonal to `status` — a task can be in_progress AND blocked (Jira "flagged" pattern)
  blockedReason?: string;
  blockedAt?: Date;
  formSubmissionId?: string; // set only when created via a Forms assignment — the one canonical task for that submission, see PmxFormSubmissionModel.linkedTaskId
  sourceCommentId?: string; // dedupe key for the above — re-invoking "Create task" on the same comment updates this task, never creates a second one

  // ── Team scoping (additive) — `department` above is untouched and still
  // drives AI generation exactly as before; `teamId` is the real,
  // assignable team a task belongs to, resolved against PmxTeamModel.
  // Legacy tasks with no teamId are matched at read time by comparing
  // `department` to the viewing team's `name` (see team-scoped list routes).
  teamId?: string;
  handoffStatus?: "in_progress" | "ready_for_next" | "delivered"; // a label the owning team sets, not a workflow engine

  // ── Development links (additive, PMX-owned metadata — §27) — populated
  // only by an explicit user action (POST .../development/links), never
  // auto-written. The Unlinked Work view's heuristic PR-title match is a
  // suggestion the user confirms into one of these, never a silent write.
  /** Jira issue this task is mirrored to, when the workspace has a Jira
   *  project linked (see PmxJiraProjectLink / services/jiraSync.ts). */
  jiraIssueKey?: string;
  jiraIssueId?: string;
  linkedPrUrls: string[];
  linkedCommitShas: string[];
  linkedBranchNames: string[];
  linkedWireConversationIds: string[];

  /** Set only on tasks created by a one-time connector import (see
   *  services/connectorImport). `externalId` is the dedupe key, so
   *  re-running an import updates the task instead of creating a second
   *  one. Deleting the import deletes every task carrying its importId. */
  importSource?: { importId: string; connectorId: string; externalId: string; externalKey?: string; url?: string };

  // ── Board fields (Ops / Execution Board) — all additive. `status` stays
  // the source of truth for every existing reader (Backlog, Timeline,
  // Sprints, the AI regen "done" gate, PDF export); `columnId` is a real
  // reference kept in lockstep with it by applyColumnMove() so a custom
  // user-named column never breaks anything that only knows the 4 legacy
  // status strings. See PmxBoardColumnModel's own comment for the full
  // rationale. ─────────────────────────────────────────────────────────────
  columnId?: string; // ref PmxBoardColumn; null/absent falls back to matching status -> column.category
  boardRank?: number; // manual ordering within {projectId, columnId} — deliberately separate from `rank` above,
  // which is owned by Backlog's {projectId, sprintId} grouping; reusing one field for both would let a drag in
  // either feature silently corrupt the other's order.

  createdAt: Date;
  updatedAt: Date;
}

const PmxExecutionTaskSchema = new Schema<IPmxExecutionTask>(
  {
    projectId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    planId: { type: String },
    title: { type: String, required: true },
    description: { type: String, required: true },
    type: {
      type: String,
      enum: ["frontend", "backend", "infra", "testing", "deployment", "ux", "other"],
      required: true,
      index: true,
    },
    department: { type: String, enum: PMX_DEPARTMENTS, default: "Engineering", index: true },
    sprintPlan: { type: String, default: "Backlog" },
    sprintNumber: { type: Number },
    milestone: { type: String },
    milestoneOrder: { type: Number },
    priority: { type: String, enum: ["highest", "high", "medium", "low", "lowest"], default: "medium" },
    status: { type: String, enum: ["todo", "in_progress", "review", "done"], default: "todo" },
    timeEstimate: { type: String, default: "1d" },
    assignee: { type: String },
    dueWeek: { type: Number },
    dueDate: { type: Date },
    prdSectionLink: { type: String },
    acceptanceCriteria: [{ type: String }],
    implementationNotes: { type: String },
    dependencies: [{ type: String }],
    dependencyTaskIds: [{ type: String }],
    diffStatus: { type: String, enum: ["added", "updated"] },
    diffSummary: { type: String },
    sourceInputIds: [{ type: String }],
    isDeleted: { type: Boolean, default: false },

    key: { type: String },
    issueType: { type: String, enum: ["epic", "story", "task", "bug", "subtask"], default: "task", index: true },
    parentId: { type: String, index: true },
    storyPoints: { type: Number },
    assigneeUserId: { type: String },
    reporterUserId: { type: String },
    labels: [{ type: String }],
    sprintId: { type: String, index: true },
    rank: { type: Number, default: 0 },
    milestoneId: { type: String, index: true },
    startDate: { type: Date },
    isBlocked: { type: Boolean },
    blockedReason: { type: String },
    blockedAt: { type: Date },
    formSubmissionId: { type: String, index: true },
    sourceCommentId: { type: String },
    teamId: { type: String, index: true },
    handoffStatus: { type: String, enum: ["in_progress", "ready_for_next", "delivered"] },
    jiraIssueKey: { type: String },
    jiraIssueId: { type: String },
    linkedPrUrls: [{ type: String }],
    linkedCommitShas: [{ type: String }],
    linkedBranchNames: [{ type: String }],
    linkedWireConversationIds: [{ type: String }],
    importSource: {
      type: new Schema(
        {
          importId: { type: String, required: true },
          connectorId: { type: String, required: true },
          externalId: { type: String, required: true },
          externalKey: { type: String },
          url: { type: String },
        },
        { _id: false }
      ),
      default: undefined,
    },
    columnId: { type: String, index: true },
    boardRank: { type: Number },
    checklists: [
      {
        id: { type: String, required: true },
        name: { type: String, required: true },
        items: [
          {
            id: { type: String, required: true },
            text: { type: String, required: true },
            done: { type: Boolean, default: false },
            assigneeUserId: { type: String },
            dueDate: { type: Date },
          },
        ],
      },
    ],
    attachments: [
      {
        id: { type: String, required: true },
        fileId: { type: String },
        name: { type: String, required: true },
        mime: { type: String, default: "application/octet-stream" },
        size: { type: Number, default: 0 },
        uploadedBy: { type: String, required: true },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    coverAttachmentId: { type: String },
    coverColor: { type: String },
    watchers: [{ type: String }],
    recurrence: {
      type: new Schema(
        {
          rule: { type: String, enum: ["daily", "weekly", "monthly", "custom"] },
          intervalDays: { type: Number },
          daysOfWeek: [{ type: Number }],
          nextAt: { type: Date },
        },
        { _id: false }
      ),
      default: undefined,
    },
    comments: [
      {
        id: { type: String, required: true },
        author: { type: String, required: true },
        avatar: { type: String },
        content: { type: String, required: true },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    // ── Phase 2 additions ──
    customFields: { type: Schema.Types.Mixed, default: {} },
    statusId: { type: String, index: true },
    resolution: { type: String },
    originalEstimateMin: { type: Number },
    remainingMin: { type: Number },
    timeSpentMin: { type: Number, default: 0 },
    fixVersionIds: [{ type: String }],
  },
  { timestamps: true }
);
PmxExecutionTaskSchema.index({ projectId: 1, key: 1 }, { unique: true, sparse: true });
PmxExecutionTaskSchema.index({ projectId: 1, sprintId: 1, rank: 1 });
PmxExecutionTaskSchema.index({ projectId: 1, columnId: 1, boardRank: 1 });
// Idempotent connector imports — one task per external issue per workspace.
PmxExecutionTaskSchema.index(
  { projectId: 1, "importSource.connectorId": 1, "importSource.externalId": 1 },
  { unique: true, partialFilterExpression: { "importSource.externalId": { $exists: true } } }
);
PmxExecutionTaskSchema.index({ "importSource.importId": 1 }, { sparse: true });

// The real, final backstop against "description: Path `description` is
// required" — Mongoose's built-in required-string validator treats "" the
// same as null/undefined (a String path only satisfies `required` by type,
// but a required check specifically rejects empty string), so any caller
// that ever sends description: "" — quick-create, a form assignment whose
// submission left Details blank —
// would otherwise fail validation. Every creation path (create/save/
// insertMany all run "validate" middleware) gets a real, meaningful
// fallback here instead, so the schema's `required: true` stays honest
// without every call site having to remember to guard it by hand.
PmxExecutionTaskSchema.pre("validate", function () {
  if (typeof this.title === "string") this.title = this.title.trim();
  const providedDescription = typeof this.description === "string" ? this.description.trim() : "";
  this.description = providedDescription || this.title || "No description provided";
});

export const PmxExecutionTaskModel = mongoose.model<IPmxExecutionTask>("PmxExecutionTask", PmxExecutionTaskSchema);

// ==========================================
// 9A-1. ISSUE LINKS (Ops / Phase 1 - R1.5)
// ==========================================
export type PmxIssueLinkType =
  | "blocks"
  | "is_blocked_by"
  | "relates_to"
  | "duplicates"
  | "is_duplicated_by"
  | "clones";

export interface IPmxIssueLink extends Document {
  projectId: string;
  fromId: string;
  toId: string;
  type: PmxIssueLinkType;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const PmxIssueLinkSchema = new Schema<IPmxIssueLink>(
  {
    projectId: { type: String, required: true, index: true },
    fromId: { type: String, required: true, index: true },
    toId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: ["blocks", "is_blocked_by", "relates_to", "duplicates", "is_duplicated_by", "clones"],
      required: true,
      index: true,
    },
    createdBy: { type: String, required: true },
  },
  { timestamps: true }
);
PmxIssueLinkSchema.index({ fromId: 1, toId: 1, type: 1 }, { unique: true });

export const PmxIssueLinkModel = mongoose.model<IPmxIssueLink>("PmxIssueLink", PmxIssueLinkSchema);

// ==========================================
// 9A-2. TEMPLATES (Ops / Phase 1 - R1.8)
// ==========================================
export interface IPmxTemplate extends Document {
  projectId: string;
  userId: string;
  name: string;
  description?: string;
  kind: "task" | "workspace";
  payload: any;
  isSystem?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxTemplateSchema = new Schema<IPmxTemplate>(
  {
    projectId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String },
    kind: { type: String, enum: ["task", "workspace"], required: true, index: true },
    payload: { type: Schema.Types.Mixed, required: true },
    isSystem: { type: Boolean, default: false },
  },
  { timestamps: true }
);
PmxTemplateSchema.index({ projectId: 1, kind: 1 });

export const PmxTemplateModel = mongoose.model<IPmxTemplate>("PmxTemplate", PmxTemplateSchema);

// ==========================================
// 9A-3. CUSTOM FIELDS (Ops / Phase 2 - R2.1)
// ==========================================
export type PmxCustomFieldType =
  | "text"
  | "number"
  | "date"
  | "single_select"
  | "multi_select"
  | "user"
  | "url"
  | "checkbox";

export interface IPmxCustomField extends Document {
  projectId: string;
  name: string;
  type: PmxCustomFieldType;
  options?: string[];
  issueTypes?: string[]; // empty means all issue types
  showOnCard?: boolean;
  description?: string;
  required?: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const PmxCustomFieldSchema = new Schema<IPmxCustomField>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    type: {
      type: String,
      enum: ["text", "number", "date", "single_select", "multi_select", "user", "url", "checkbox"],
      required: true,
    },
    options: [{ type: String }],
    issueTypes: [{ type: String }],
    showOnCard: { type: Boolean, default: false },
    description: { type: String },
    required: { type: Boolean, default: false },
    createdBy: { type: String, required: true },
  },
  { timestamps: true }
);
PmxCustomFieldSchema.index({ projectId: 1, name: 1 }, { unique: true });

export const PmxCustomFieldModel = mongoose.model<IPmxCustomField>("PmxCustomField", PmxCustomFieldSchema);

// ==========================================
// 9A-4. CUSTOM STATUSES & WORKFLOWS (Ops / Phase 2 - R2.2)
// ==========================================
export type PmxStatusCategory = "todo" | "in_progress" | "done";

export interface IPmxStatus extends Document {
  projectId: string;
  name: string;
  category: PmxStatusCategory;
  color: string;
  order: number;
  isDefault?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxStatusSchema = new Schema<IPmxStatus>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    category: { type: String, enum: ["todo", "in_progress", "done"], required: true },
    color: { type: String, default: "slate" },
    order: { type: Number, default: 0 },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true }
);
PmxStatusSchema.index({ projectId: 1, order: 1 });

export const PmxStatusModel = mongoose.model<IPmxStatus>("PmxStatus", PmxStatusSchema);

export interface IPmxWorkflowTransition {
  id: string;
  fromStatusId: string; // "*" matches any status
  toStatusId: string;
  name?: string;
  requiredFields?: string[]; // e.g. ["resolution", "assigneeUserId"]
}

export interface IPmxWorkflow extends Document {
  projectId: string;
  issueType: string; // "all" or specific issueType ("epic", "story", "task", "bug", "subtask")
  transitions: IPmxWorkflowTransition[];
  createdAt: Date;
  updatedAt: Date;
}

const PmxWorkflowSchema = new Schema<IPmxWorkflow>(
  {
    projectId: { type: String, required: true, index: true },
    issueType: { type: String, required: true, default: "all" },
    transitions: [
      {
        id: { type: String, required: true },
        fromStatusId: { type: String, required: true },
        toStatusId: { type: String, required: true },
        name: { type: String },
        requiredFields: [{ type: String }],
      },
    ],
  },
  { timestamps: true }
);
PmxWorkflowSchema.index({ projectId: 1, issueType: 1 }, { unique: true });

export const PmxWorkflowModel = mongoose.model<IPmxWorkflow>("PmxWorkflow", PmxWorkflowSchema);

// ==========================================
// 9A-5. SAVED FILTERS & QUERY (Ops / Phase 2 - R2.3)
// ==========================================
export interface IPmxSavedFilter extends Document {
  projectId: string;
  name: string;
  description?: string;
  query: string;
  visualConfig?: any;
  ownerId: string;
  isShared: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxSavedFilterSchema = new Schema<IPmxSavedFilter>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String },
    query: { type: String, required: true },
    visualConfig: { type: Schema.Types.Mixed },
    ownerId: { type: String, required: true },
    isShared: { type: Boolean, default: false },
  },
  { timestamps: true }
);
PmxSavedFilterSchema.index({ projectId: 1, name: 1 });

export const PmxSavedFilterModel = mongoose.model<IPmxSavedFilter>("PmxSavedFilter", PmxSavedFilterSchema);

// ==========================================
// 9A-6. TASK EVENTS & STATUS HISTORY (Ops / Phase 2 - R2.6)
// ==========================================
export interface IPmxTaskEvent extends Document {
  projectId: string;
  taskId: string;
  field: "status" | "assignee" | "sprint" | "storyPoints" | "priority";
  from: any;
  to: any;
  at: Date;
  by: string;
}

const PmxTaskEventSchema = new Schema<IPmxTaskEvent>(
  {
    projectId: { type: String, required: true, index: true },
    taskId: { type: String, required: true, index: true },
    field: {
      type: String,
      enum: ["status", "assignee", "sprint", "storyPoints", "priority"],
      required: true,
      index: true,
    },
    from: { type: Schema.Types.Mixed },
    to: { type: Schema.Types.Mixed },
    at: { type: Date, default: Date.now, index: true },
    by: { type: String, required: true },
  },
  { timestamps: false }
);
PmxTaskEventSchema.index({ projectId: 1, at: 1 });

export const PmxTaskEventModel = mongoose.model<IPmxTaskEvent>("PmxTaskEvent", PmxTaskEventSchema);

// ==========================================
// 9A-7. WORKLOGS & TIME TRACKING (Ops / Phase 2 - R2.7)
// ==========================================
export interface IPmxWorklog extends Document {
  projectId: string;
  taskId: string;
  userId: string;
  timeSpentMin: number;
  remainingMin?: number;
  date: Date;
  note?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PmxWorklogSchema = new Schema<IPmxWorklog>(
  {
    projectId: { type: String, required: true, index: true },
    taskId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    timeSpentMin: { type: Number, required: true },
    remainingMin: { type: Number },
    date: { type: Date, required: true },
    note: { type: String },
  },
  { timestamps: true }
);
PmxWorklogSchema.index({ projectId: 1, taskId: 1, date: 1 });

export const PmxWorklogModel = mongoose.model<IPmxWorklog>("PmxWorklog", PmxWorklogSchema);

// ==========================================
// 9A-8. RELEASES AS RECORDS (Ops / Phase 2 - R2.8)
// ==========================================
export interface IPmxRelease extends Document {
  projectId: string;
  name: string;
  description?: string;
  startDate?: Date;
  releaseDate?: Date;
  status: "unreleased" | "released" | "archived";
  releaseNotes?: string;
  createdBy: string;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxReleaseSchema = new Schema<IPmxRelease>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String },
    startDate: { type: Date },
    releaseDate: { type: Date },
    status: { type: String, enum: ["unreleased", "released", "archived"], default: "unreleased", index: true },
    releaseNotes: { type: String },
    createdBy: { type: String, required: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);
PmxReleaseSchema.index({ projectId: 1, status: 1 });

export const PmxReleaseModel = mongoose.model<IPmxRelease>("PmxRelease", PmxReleaseSchema);

// ==========================================
// 9A-9. MULTIPLE BOARDS (Ops / Phase 2 - R2.9)
// ==========================================
export interface IPmxBoardColumnConfig {
  name: string;
  category: "todo" | "in_progress" | "review" | "done";
  color?: string;
  wipLimit?: number;
}

export interface IPmxBoard extends Document {
  projectId: string;
  name: string;
  description?: string;
  filterId?: string;
  query?: string;
  columns: IPmxBoardColumnConfig[];
  swimlaneType?: "none" | "assignee" | "epic" | "priority" | "team" | "label";
  createdBy: string;
  isDefault?: boolean;
  publicToken?: string;
  isPublic?: boolean;
  publicConfig?: { hideComments?: boolean; hideAssignees?: boolean };
  createdAt: Date;
  updatedAt: Date;
}

const PmxBoardSchema = new Schema<IPmxBoard>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String },
    filterId: { type: String },
    query: { type: String },
    columns: [
      {
        name: { type: String, required: true },
        category: { type: String, enum: ["todo", "in_progress", "review", "done"], required: true },
        color: { type: String, default: "slate" },
        wipLimit: { type: Number },
      },
    ],
    swimlaneType: {
      type: String,
      enum: ["none", "assignee", "epic", "priority", "team", "label"],
      default: "none",
    },
    createdBy: { type: String, required: true },
    isDefault: { type: Boolean, default: false },
    publicToken: { type: String, index: true },
    isPublic: { type: Boolean, default: false },
    publicConfig: {
      hideComments: { type: Boolean, default: true },
      hideAssignees: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);
PmxBoardSchema.index({ projectId: 1, name: 1 });

export const PmxBoardModel = mongoose.model<IPmxBoard>("PmxBoard", PmxBoardSchema);

// ==========================================
// 9A-10. DASHBOARDS (Ops / Phase 2 - R2.5)
// ==========================================
export interface IPmxDashboardWidget {
  id: string;
  type: "report" | "filter_list" | "field_counts" | "two_dim_table";
  title: string;
  config: {
    reportKind?: string;
    sprintId?: string;
    filterId?: string;
    query?: string;
    groupByField?: string;
    rowField?: string;
    colField?: string;
    chartType?: "bar" | "pie" | "donut" | "line";
  };
  width?: "half" | "full";
}

export interface IPmxDashboard extends Document {
  projectId: string;
  name: string;
  description?: string;
  widgets: IPmxDashboardWidget[];
  ownerId: string;
  isShared: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxDashboardSchema = new Schema<IPmxDashboard>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String },
    widgets: [
      {
        id: { type: String, required: true },
        type: { type: String, enum: ["report", "filter_list", "field_counts", "two_dim_table"], required: true },
        title: { type: String, required: true },
        config: { type: Schema.Types.Mixed, default: {} },
        width: { type: String, enum: ["half", "full"], default: "full" },
      },
    ],
    ownerId: { type: String, required: true },
    isShared: { type: Boolean, default: false },
  },
  { timestamps: true }
);
PmxDashboardSchema.index({ projectId: 1, name: 1 });

export const PmxDashboardModel = mongoose.model<IPmxDashboard>("PmxDashboard", PmxDashboardSchema);

// ==========================================
// 9A-11. AUTOMATIONS (Ops / Phase 3 - R3.1, R3.2)
// ==========================================
export type PmxAutomationTriggerType =
  | "task_created"
  | "field_changed"
  | "status_moved"
  | "comment_added"
  | "due_date_reached"
  | "sprint_started"
  | "sprint_completed"
  | "pr_merged"
  | "form_submitted"
  | "schedule";

export interface IPmxAutomationTrigger {
  type: PmxAutomationTriggerType;
  config?: Record<string, any>;
}

export interface IPmxAutomationCondition {
  type: "field_comparison" | "saved_filter" | "issue_type" | "actor";
  field?: string;
  op?: "=" | "!=" | ">" | "<" | ">=" | "<=" | "contains" | "in" | "not_in";
  value?: any;
  filterId?: string;
  issueTypes?: string[];
  actorUserIds?: string[];
}

export type PmxAutomationActionType =
  | "set_field"
  | "move_status"
  | "assign"
  | "add_label"
  | "add_comment"
  | "create_subtask"
  | "create_linked_task"
  | "post_wire_message"
  | "send_email"
  | "call_webhook";

export interface IPmxAutomationAction {
  type: PmxAutomationActionType;
  config: Record<string, any>;
}

export interface IPmxAutomationRule extends Document {
  projectId: string;
  name: string;
  description?: string;
  trigger: IPmxAutomationTrigger;
  conditions: IPmxAutomationCondition[];
  actions: IPmxAutomationAction[];
  isEnabled: boolean;
  isPaused: boolean;
  failureCount: number;
  lastRunAt?: Date;
  lastRunStatus?: "success" | "failed" | "skipped";
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const PmxAutomationRuleSchema = new Schema<IPmxAutomationRule>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String },
    trigger: {
      type: {
        type: String,
        required: true,
        enum: [
          "task_created",
          "field_changed",
          "status_moved",
          "comment_added",
          "due_date_reached",
          "sprint_started",
          "sprint_completed",
          "pr_merged",
          "form_submitted",
          "schedule",
        ],
      },
      config: { type: Schema.Types.Mixed, default: {} },
    },
    conditions: [
      {
        type: { type: String, enum: ["field_comparison", "saved_filter", "issue_type", "actor"], required: true },
        field: { type: String },
        op: { type: String },
        value: { type: Schema.Types.Mixed },
        filterId: { type: String },
        issueTypes: [{ type: String }],
        actorUserIds: [{ type: String }],
      },
    ],
    actions: [
      {
        type: {
          type: String,
          required: true,
          enum: [
            "set_field",
            "move_status",
            "assign",
            "add_label",
            "add_comment",
            "create_subtask",
            "create_linked_task",
            "post_wire_message",
            "send_email",
            "call_webhook",
          ],
        },
        config: { type: Schema.Types.Mixed, default: {} },
      },
    ],
    isEnabled: { type: Boolean, default: true },
    isPaused: { type: Boolean, default: false },
    failureCount: { type: Number, default: 0 },
    lastRunAt: { type: Date },
    lastRunStatus: { type: String, enum: ["success", "failed", "skipped"] },
    createdBy: { type: String, required: true },
  },
  { timestamps: true }
);

PmxAutomationRuleSchema.index({ projectId: 1, isEnabled: 1, isPaused: 1 });
PmxAutomationRuleSchema.index({ projectId: 1, "trigger.type": 1 });

export const PmxAutomationRuleModel = mongoose.model<IPmxAutomationRule>("PmxAutomationRule", PmxAutomationRuleSchema);

export interface IPmxAutomationRun extends Document {
  projectId: string;
  ruleId: string;
  ruleName: string;
  triggerType: string;
  taskId?: string;
  taskKey?: string;
  taskTitle?: string;
  actorUserId?: string;
  status: "success" | "failed" | "skipped";
  error?: string;
  executedActions: Array<{
    actionType: string;
    status: "success" | "failed";
    result?: any;
    error?: string;
  }>;
  durationMs: number;
  createdAt: Date;
}

const PmxAutomationRunSchema = new Schema<IPmxAutomationRun>(
  {
    projectId: { type: String, required: true, index: true },
    ruleId: { type: String, required: true, index: true },
    ruleName: { type: String, required: true },
    triggerType: { type: String, required: true },
    taskId: { type: String },
    taskKey: { type: String },
    taskTitle: { type: String },
    actorUserId: { type: String },
    status: { type: String, enum: ["success", "failed", "skipped"], required: true },
    error: { type: String },
    executedActions: [
      {
        actionType: { type: String, required: true },
        status: { type: String, enum: ["success", "failed"], required: true },
        result: { type: Schema.Types.Mixed },
        error: { type: String },
      },
    ],
    durationMs: { type: Number, default: 0 },
  },
  { timestamps: true }
);

PmxAutomationRunSchema.index({ projectId: 1, createdAt: -1 });
PmxAutomationRunSchema.index({ projectId: 1, ruleId: 1, createdAt: -1 });

export const PmxAutomationRunModel = mongoose.model<IPmxAutomationRun>("PmxAutomationRun", PmxAutomationRunSchema);

// ==========================================
// 9A-12. FEEDBACK TO ROADMAP (Ops / Phase 4 - Productboard Parity)
// ==========================================

// R4.1 Feature Hierarchy (products > components > features > sub-features)
export type PmxFeatureKind = "product" | "component" | "feature" | "sub_feature";
export type PmxFeatureStatus = "idea" | "evaluating" | "planned" | "in_progress" | "released" | "archived";
export type PmxRoadmapColumn = "now" | "next" | "later";

export interface IPmxFeatureScores {
  reach?: number; // Estimated users / reach
  impact?: number; // 0.25 to 3
  confidence?: number; // 0% to 100%
  effort?: number; // Person-weeks or points
  rice?: number; // (reach * impact * confidence) / effort
  value?: number; // 1 - 10
  effortScore?: number; // 1 - 10
  custom?: Record<string, number>;
}

export interface IPmxFeature extends Document {
  projectId: string;
  parentId?: string | null;
  kind: PmxFeatureKind;
  title: string;
  description?: string;
  status: PmxFeatureStatus;
  roadmapColumn?: PmxRoadmapColumn | null;
  targetQuarter?: string; // e.g. "2026-Q4"
  targetReleaseId?: string;
  ownerUserId?: string;
  linkedTaskIds: string[];
  objectiveIds: string[];
  scores: IPmxFeatureScores;
  userImpactScore: number;
  isPublicOnPortal: boolean;
  portalVoteCount: number;
  rank: number;
  /** When it last became "released". Unset for features shipped before this was tracked. */
  releasedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PmxFeatureSchema = new Schema<IPmxFeature>(
  {
    projectId: { type: String, required: true, index: true },
    parentId: { type: String, default: null, index: true },
    kind: { type: String, enum: ["product", "component", "feature", "sub_feature"], default: "feature" },
    title: { type: String, required: true },
    description: { type: String },
    status: { type: String, enum: ["idea", "evaluating", "planned", "in_progress", "released", "archived"], default: "idea" },
    roadmapColumn: { type: String, enum: ["now", "next", "later"], default: null },
    targetQuarter: { type: String },
    targetReleaseId: { type: String },
    ownerUserId: { type: String },
    linkedTaskIds: [{ type: String }],
    objectiveIds: [{ type: String }],
    scores: {
      reach: { type: Number },
      impact: { type: Number },
      confidence: { type: Number },
      effort: { type: Number },
      rice: { type: Number },
      value: { type: Number },
      effortScore: { type: Number },
      custom: { type: Schema.Types.Mixed, default: {} },
    },
    userImpactScore: { type: Number, default: 0 },
    isPublicOnPortal: { type: Boolean, default: false },
    portalVoteCount: { type: Number, default: 0 },
    rank: { type: Number, default: 0 },
    releasedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

PmxFeatureSchema.pre("save", function () {
  if (this.isModified("status")) this.releasedAt = this.status === "released" ? new Date() : null;
});

PmxFeatureSchema.index({ projectId: 1, kind: 1 });
PmxFeatureSchema.index({ projectId: 1, roadmapColumn: 1 });
PmxFeatureSchema.index({ projectId: 1, parentId: 1 });

export const PmxFeatureModel = mongoose.model<IPmxFeature>("PmxFeature", PmxFeatureSchema);

// R4.3 Customers & Companies
export interface IPmxCompany extends Document {
  projectId: string;
  name: string;
  domain?: string;
  plan?: string;
  mrr: number;
  segment: "enterprise" | "mid_market" | "smb" | "startup";
  createdAt: Date;
  updatedAt: Date;
}

const PmxCompanySchema = new Schema<IPmxCompany>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    domain: { type: String },
    plan: { type: String, default: "standard" },
    mrr: { type: Number, default: 0 },
    segment: { type: String, enum: ["enterprise", "mid_market", "smb", "startup"], default: "smb" },
  },
  { timestamps: true }
);

PmxCompanySchema.index({ projectId: 1, name: 1 });
export const PmxCompanyModel = mongoose.model<IPmxCompany>("PmxCompany", PmxCompanySchema);

export interface IPmxCustomer extends Document {
  projectId: string;
  companyId?: string;
  name: string;
  email: string;
  role?: string;
  mrr: number;
  segment: "enterprise" | "mid_market" | "smb" | "startup";
  /** Where the record came from. Synced rows can be re-synced; manual rows are never overwritten by a sync. */
  source?: "manual" | "stripe" | "hubspot";
  /** The provider's id for this customer (Stripe cus_..., HubSpot contact id). */
  externalId?: string;
  plan?: string;
  company?: string;
  lastSyncedAt?: Date;
  /** Who agreed to copy this provider's customer data in, and to which consent text. */
  syncConsent?: { by: string; at: Date; version: string };
  phone?: string;
  /** Unset means "work it out from what they pay". */
  status?: "lead" | "customer" | "past";
  ownerUserId?: string;
  lastContactedAt?: Date;
  /** Calendar day, "YYYY-MM-DD". */
  nextFollowUpOn?: string | null;
  nextFollowUpNote?: string;
  remindAt?: Date | null;
  remindedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PmxCustomerSchema = new Schema<IPmxCustomer>(
  {
    projectId: { type: String, required: true, index: true },
    companyId: { type: String, index: true },
    name: { type: String, required: true },
    // Empty for someone you only have a name or phone number for.
    email: { type: String, default: "" },
    role: { type: String },
    mrr: { type: Number, default: 0 },
    segment: { type: String, enum: ["enterprise", "mid_market", "smb", "startup"], default: "smb" },
    source: { type: String, enum: ["manual", "stripe", "hubspot"], default: "manual" },
    externalId: { type: String },
    plan: { type: String },
    company: { type: String },
    lastSyncedAt: { type: Date },
    syncConsent: {
      by: { type: String },
      at: { type: Date },
      version: { type: String },
    },
    phone: { type: String },
    status: { type: String, enum: ["lead", "customer", "past"] },
    ownerUserId: { type: String },
    lastContactedAt: { type: Date },
    nextFollowUpOn: { type: String, default: null },
    nextFollowUpNote: { type: String },
    remindAt: { type: Date, default: null },
    remindedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

PmxCustomerSchema.index({ projectId: 1, nextFollowUpOn: 1 });
PmxCustomerSchema.index({ remindAt: 1 }, { partialFilterExpression: { remindAt: { $type: "date" } } });
PmxCustomerSchema.index({ projectId: 1, email: 1 });
export const PmxCustomerModel = mongoose.model<IPmxCustomer>("PmxCustomer", PmxCustomerSchema);

// R4.2 Insights Inbox & Highlight Linking
export interface IPmxInsightLink {
  featureId: string;
  highlight: string;
  importance: "nice_to_have" | "important" | "critical";
  aiSuggested?: boolean;
  status?: "accepted" | "rejected";
}

export interface IPmxInsight extends Document {
  projectId: string;
  source: "intercom" | "zendesk" | "canny" | "slack" | "form" | "email" | "manual" | "widget";
  title?: string;
  rawText: string;
  customerId?: string;
  companyId?: string;
  links: IPmxInsightLink[];
  status: "new" | "processed" | "archived";
  /** When someone answered the person who wrote it. */
  repliedAt?: Date | null;
  sourceMetadata?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

const PmxInsightSchema = new Schema<IPmxInsight>(
  {
    projectId: { type: String, required: true, index: true },
    source: {
      type: String,
      enum: ["intercom", "zendesk", "canny", "slack", "form", "email", "manual", "widget"],
      default: "manual",
    },
    title: { type: String },
    rawText: { type: String, required: true },
    customerId: { type: String, index: true },
    companyId: { type: String, index: true },
    links: [
      {
        featureId: { type: String, required: true },
        highlight: { type: String, required: true },
        importance: { type: String, enum: ["nice_to_have", "important", "critical"], default: "important" },
        aiSuggested: { type: Boolean, default: false },
        status: { type: String, enum: ["accepted", "rejected"], default: "accepted" },
      },
    ],
    status: { type: String, enum: ["new", "processed", "archived"], default: "new" },
    repliedAt: { type: Date, default: null },
    sourceMetadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

PmxInsightSchema.index({ projectId: 1, status: 1 });
export const PmxInsightModel = mongoose.model<IPmxInsight>("PmxInsight", PmxInsightSchema);

// R4.5 Objectives & OKRs
export interface IPmxKeyResult {
  id: string;
  description: string;
  currentVal: number;
  targetVal: number;
  unit?: string;
}

export interface IPmxObjective extends Document {
  projectId: string;
  name: string;
  description?: string;
  timeframe?: string; // e.g. "Q1 2027"
  ownerUserId?: string;
  progress: number; // 0 - 100
  status: "on_track" | "at_risk" | "behind" | "achieved";
  keyResults: IPmxKeyResult[];
  createdAt: Date;
  updatedAt: Date;
}

const PmxObjectiveSchema = new Schema<IPmxObjective>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String },
    timeframe: { type: String },
    ownerUserId: { type: String },
    progress: { type: Number, default: 0 },
    status: { type: String, enum: ["on_track", "at_risk", "behind", "achieved"], default: "on_track" },
    keyResults: [
      {
        id: { type: String, required: true },
        description: { type: String, required: true },
        currentVal: { type: Number, default: 0 },
        targetVal: { type: Number, default: 100 },
        unit: { type: String, default: "%" },
      },
    ],
  },
  { timestamps: true }
);

PmxObjectiveSchema.index({ projectId: 1, status: 1 });
export const PmxObjectiveModel = mongoose.model<IPmxObjective>("PmxObjective", PmxObjectiveSchema);

// R4.7 Customer Portal with Voting
export interface IPmxPortal extends Document {
  projectId: string;
  publicToken: string;
  name: string;
  headerText?: string;
  isPublished: boolean;
  allowedFeatureIds?: string[];
  captureEmail?: string;
  widgetToken?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PmxPortalSchema = new Schema<IPmxPortal>(
  {
    projectId: { type: String, required: true, unique: true },
    publicToken: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    headerText: { type: String },
    isPublished: { type: Boolean, default: true },
    allowedFeatureIds: [{ type: String }],
    captureEmail: { type: String },
    widgetToken: { type: String, index: true },
  },
  { timestamps: true }
);

export const PmxPortalModel = mongoose.model<IPmxPortal>("PmxPortal", PmxPortalSchema);

export interface IPmxVote extends Document {
  portalId: string;
  featureId: string;
  voterEmail: string;
  voterName?: string;
  comment?: string;
  createdAt: Date;
}

const PmxVoteSchema = new Schema<IPmxVote>(
  {
    portalId: { type: String, required: true, index: true },
    featureId: { type: String, required: true, index: true },
    voterEmail: { type: String, required: true },
    voterName: { type: String },
    comment: { type: String },
  },
  { timestamps: true }
);

PmxVoteSchema.index({ portalId: 1, featureId: 1, voterEmail: 1 }, { unique: true });
export const PmxVoteModel = mongoose.model<IPmxVote>("PmxVote", PmxVoteSchema);

// ==========================================
// 9B. SPRINTS (Ops / Backlog) — decoupled from PmxExecutionPlan.sprints,
// which is wholesale-overwritten by the AI generate/regenerate routes below
// and has no per-sprint identity. This is a real, independently-addressable
// entity so a user-created/started/completed sprint can never be silently
// wiped by an AI regeneration run.
// ==========================================
export interface IPmxSprint extends Document {
  projectId: string;
  name: string;
  goal?: string;
  status: "planned" | "active" | "completed";
  startDate?: Date;
  endDate?: Date;
  capacityPoints?: number;
  order: number;
  completedAt?: Date;
  createdBy: string;
  isDeleted: boolean;
  // Burndown baseline snapshot (R2.4)
  initialScopePoints?: number;
  initialTaskIds?: string[];
  snapshotAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PmxSprintSchema = new Schema<IPmxSprint>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    goal: { type: String },
    status: { type: String, enum: ["planned", "active", "completed"], default: "planned", index: true },
    startDate: { type: Date },
    endDate: { type: Date },
    capacityPoints: { type: Number },
    order: { type: Number, default: 0 },
    completedAt: { type: Date },
    createdBy: { type: String, required: true },
    isDeleted: { type: Boolean, default: false },
    initialScopePoints: { type: Number },
    initialTaskIds: [{ type: String }],
    snapshotAt: { type: Date },
  },
  { timestamps: true }
);
PmxSprintSchema.index({ projectId: 1, order: 1 });

export const PmxSprintModel = mongoose.model<IPmxSprint>("PmxSprint", PmxSprintSchema);

// ==========================================
// 9D. MILESTONES (Ops / Timeline) — decoupled from PmxExecutionPlan.milestones
// for the exact same reason PmxSprintModel was decoupled from
// PmxExecutionPlan.sprints: the embedded array is wholesale-overwritten by
// the AI plan-generate/regenerate routes, which would silently wipe a
// human-set owner/date/order if those lived there. Status and progress are
// deliberately NOT stored here — Timeline/Releases always compute them from
// live linked-task state (see Frontend/src/lib/pmxTimelineHealth.ts) so they
// can never drift into a stale, manually-maintained lie.
//
// `legacyName` is a one-time migration aid: rows created by the lazy
// migration from PmxExecutionPlan.milestones (see GET /projects/:id/milestones)
// or by the AI-regenerate reconciliation step carry the original embedded
// milestone's name here so IPmxExecutionTask.milestone (the old string-name
// field, still used by tasks that predate milestoneId) keeps resolving.
// ==========================================
export interface IPmxMilestone extends Document {
  projectId: string;
  name: string;
  description?: string;
  ownerUserId?: string; // raw Clerk id, hydrated client-side against workspace members — same convention as assigneeUserId
  startDate?: Date;
  targetDate?: Date;
  order: number;
  legacyName?: string;
  createdBy: string;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxMilestoneSchema = new Schema<IPmxMilestone>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String },
    ownerUserId: { type: String },
    startDate: { type: Date },
    targetDate: { type: Date },
    order: { type: Number, default: 0 },
    legacyName: { type: String },
    createdBy: { type: String, required: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);
PmxMilestoneSchema.index({ projectId: 1, order: 1 });

export const PmxMilestoneModel = mongoose.model<IPmxMilestone>("PmxMilestone", PmxMilestoneSchema);

// ==========================================
// 9E. BOARD COLUMNS (Ops / Execution Board) — decoupled, user-configurable
// Kanban workflow stages. The board's own 4 default columns (To Do / In
// Progress / In Review / Completed) are lazily seeded per project on first
// read (see GET /projects/:id/board/columns), and users can add/rename/
// recolor/reorder/archive their own on top.
//
// `category` is the load-bearing field: IPmxExecutionTask.status is a
// hard-enforced 4-value Mongoose enum that ~15 places across this codebase
// (the AI regenerate diff's "never touch a done task" safety gate above all)
// read via an exact-string comparison. A custom column cannot be allowed to
// produce a `status` outside that enum. Every column instead DECLARES which
// of the 4 legacy buckets it "is" via `category`; the shared applyColumnMove()
// helper (routes/pmx.ts) sets BOTH task.columnId AND task.status = column
// .category on every column-moving write, so status stays perpetually
// correct and every existing reader — the AI gate included — needs zero
// awareness that columns exist at all. Two custom columns can both be
// category "done" (e.g. "Done" and "Shipped") — both are still correctly
// protected from AI regeneration, by design, not by accident.
// ==========================================
export type PmxBoardColumnCategory = "todo" | "in_progress" | "review" | "done";
export type PmxBoardColumnColor = "neutral" | "blue" | "purple" | "green";

export interface IPmxBoardColumn extends Document {
  projectId: string;
  name: string;
  category: PmxBoardColumnCategory;
  color: PmxBoardColumnColor;
  order: number;
  wipLimit?: number | null;
  isDefault: boolean;
  isCollapsed: boolean;
  createdBy: string;
  isDeleted: boolean;
  archivedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PmxBoardColumnSchema = new Schema<IPmxBoardColumn>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    category: { type: String, enum: ["todo", "in_progress", "review", "done"], required: true },
    color: { type: String, enum: ["neutral", "blue", "purple", "green"], default: "neutral" },
    order: { type: Number, default: 0 },
    wipLimit: { type: Number, default: null },
    isDefault: { type: Boolean, default: false },
    isCollapsed: { type: Boolean, default: false },
    createdBy: { type: String, required: true },
    isDeleted: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
PmxBoardColumnSchema.index({ projectId: 1, order: 1 });
PmxBoardColumnSchema.index({ projectId: 1, isDeleted: 1 });

export const PmxBoardColumnModel = mongoose.model<IPmxBoardColumn>("PmxBoardColumn", PmxBoardColumnSchema);

// ==========================================
// 9C. ISSUE KEY COUNTER (Ops / Backlog) — one atomic per-project sequence
// for human-readable keys like "STAR-124". `prefix` is computed once (from
// the workspace's display name, which lives on PmxUnderstandingModel — there
// is no separate Project/Workspace model in this codebase to cache it on)
// and is immutable thereafter, so a later workspace rename never changes
// already-issued keys' prefix.
// ==========================================
export interface IPmxCounter extends Document {
  projectId: string;
  seq: number;
  prefix: string;
}

const PmxCounterSchema = new Schema<IPmxCounter>({
  projectId: { type: String, required: true, unique: true },
  seq: { type: Number, default: 0 },
  prefix: { type: String, required: true },
});

export const PmxCounterModel = mongoose.model<IPmxCounter>("PmxCounter", PmxCounterSchema);

// ==========================================
// 11. AUDIT LOG / ACTIVITY TIMELINE
// ==========================================
export interface IPmxAuditLog extends Document {
  projectId: string;
  userId: string;
  action: string; // input_created, understanding_updated, evidence_added, decision_made, task_updated, etc.
  details: string;
  entityType: string; // PmxInput, PmxUnderstanding, etc.
  entityId?: string;
  createdAt: Date;
}

const PmxAuditLogSchema = new Schema<IPmxAuditLog>(
  {
    projectId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    action: { type: String, required: true },
    details: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const PmxAuditLogModel = mongoose.model<IPmxAuditLog>("PmxAuditLog", PmxAuditLogSchema);

// ==========================================
// 11B. NOTIFICATIONS
// ==========================================
// Per-user, per-workspace notification rows — task/form assignment, deadline
// reminders, invites, mentions. Deliberately separate from PmxAuditLogModel:
// audit log is a workspace-wide activity feed anyone with History access can
// see; notifications are addressed to exactly one recipient and are read/
// unread. `entityType`/`entityId` let a create-caller de-dupe (e.g. only one
// "task_assigned" notification per task reassignment, not one per PATCH).
export interface IPmxNotification extends Document {
  projectId: string;
  userId: string; // recipient (Clerk id)
  type: "task_assigned" | "form_assigned" | "deadline_reminder" | "mention" | "invite" | "role_changed" | "meeting_invite" | "member_left" | "access_request" | "wire_reminder" | "wire_scheduled_failed" | "crm_follow_up";
  title: string;
  body: string;
  link?: string;
  entityType?: string;
  entityId?: string;
  read: boolean;
  createdAt: Date;
}

const PmxNotificationSchema = new Schema<IPmxNotification>(
  {
    projectId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: ["task_assigned", "form_assigned", "deadline_reminder", "mention", "invite", "role_changed", "meeting_invite", "member_left", "access_request", "wire_reminder", "wire_scheduled_failed", "crm_follow_up"],
      required: true,
    },
    title: { type: String, required: true },
    body: { type: String, default: "" },
    link: { type: String },
    entityType: { type: String },
    entityId: { type: String },
    read: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
PmxNotificationSchema.index({ projectId: 1, userId: 1, read: 1, createdAt: -1 });

export const PmxNotificationModel = mongoose.model<IPmxNotification>("PmxNotification", PmxNotificationSchema);

// ==========================================
// 14. GITHUB OAUTH CONNECTION MODEL
// ==========================================
export interface IPmxGithubConnection extends Document {
  userId: string;
  accessToken: string;
  githubId: number;
  githubLogin: string;
  avatarUrl?: string;
  scope?: string;
  connectedAt: Date;
}

const PmxGithubConnectionSchema = new Schema<IPmxGithubConnection>(
  {
    userId: { type: String, required: true, unique: true, index: true },
    accessToken: { type: String, required: true },
    githubId: { type: Number, required: true },
    githubLogin: { type: String, required: true },
    avatarUrl: { type: String },
    scope: { type: String },
    connectedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const PmxGithubConnectionModel = mongoose.model<IPmxGithubConnection>("PmxGithubConnection", PmxGithubConnectionSchema);

// ==========================================
// 14B. GITHUB SYNC CACHE (Ops / Development) — a fetch-through cache, one
// doc per connected repo ({projectId, inputId}). No cron/scheduler exists in
// this backend, so this is what lets Development avoid re-fetching a repo's
// full PR/commit/deployment/release/vulnerability history from GitHub on
// every page load: a request serves this cache if it's fresh enough (see
// getOrSyncRepoData in services/githubSync.ts), otherwise refreshes it.
// Bounded window, not full history — see that service for the exact caps.
// ==========================================
export interface IPmxGithubSync extends Document {
  projectId: string;
  inputId: string;
  owner: string;
  repo: string;
  pullRequests: any[];
  commits: any[];
  deployments: any[];
  releases: any[];
  dependabotAlerts: any[];
  // Branches (§15/Branch view) — synced alongside the rest, same convention.
  branches: any[];
  // Per-PR files/checks/commits — expensive/rarely-needed detail, so this is
  // populated lazily (the first time a PR's detail/Files/Graph view actually
  // asks for it) rather than eagerly for every PR on every sync (see the
  // File Change Explorer / Checks panel's perf principle). Keyed by PR
  // number (string, Mixed/JSON keys are always strings).
  prDetailsCache?: Record<string, { files: any[]; checks: any[]; commits: any[]; fetchedAt: Date }>;
  // False once a fetch returns a scope/permission 403 for this specific
  // repo (org perms are independent of the connection's OAuth scope) —
  // drives a distinct, honest empty state rather than showing "0 alerts".
  dependabotAccessible: boolean;
  // Sticky true once any deployment record has ever been observed for this
  // repo — lets Development tell "this repo doesn't use GitHub Deployments"
  // apart from "no deployments in the selected range" (see developmentMetrics.ts).
  everHadDeployments: boolean;
  rateLimitedAt?: Date;
  lastSyncedAt?: Date;
  lastSyncError?: string;
  // AI-generated content is expensive to regenerate — cached here per repo
  // and only refreshed on an explicit user "Regenerate" action, never on a
  // plain page load. `null` (not absent) records "generated, not confident
  // enough to show" so a GET doesn't re-trigger AI every time.
  cachedInsight?: { text: string; generatedAt: Date } | null;
  cachedSuggestions?: { items: any[]; generatedAt: Date } | null;
  // PR merge-readiness AI assessments, keyed by PR number (string, since
  // Mixed/JSON keys are always strings) — computed on-demand when a PR
  // drawer opens, reused until that PR's own `updated_at` changes.
  prAssessments?: Record<string, { text: string; computedAt: Date; prUpdatedAt: string }>;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxGithubSyncSchema = new Schema<IPmxGithubSync>(
  {
    projectId: { type: String, required: true, index: true },
    inputId: { type: String, required: true },
    owner: { type: String, required: true },
    repo: { type: String, required: true },
    pullRequests: { type: Schema.Types.Mixed, default: [] },
    commits: { type: Schema.Types.Mixed, default: [] },
    deployments: { type: Schema.Types.Mixed, default: [] },
    releases: { type: Schema.Types.Mixed, default: [] },
    dependabotAlerts: { type: Schema.Types.Mixed, default: [] },
    branches: { type: Schema.Types.Mixed, default: [] },
    prDetailsCache: { type: Schema.Types.Mixed, default: {} },
    dependabotAccessible: { type: Boolean, default: true },
    everHadDeployments: { type: Boolean, default: false },
    rateLimitedAt: { type: Date },
    lastSyncedAt: { type: Date },
    lastSyncError: { type: String },
    cachedInsight: { type: Schema.Types.Mixed, default: null },
    cachedSuggestions: { type: Schema.Types.Mixed, default: null },
    prAssessments: { type: Schema.Types.Mixed, default: {} },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);
PmxGithubSyncSchema.index({ projectId: 1, inputId: 1 }, { unique: true });

export const PmxGithubSyncModel = mongoose.model<IPmxGithubSync>("PmxGithubSync", PmxGithubSyncSchema);

// ==========================================
// 21. FORM SUBMISSIONS (Ops / Forms)
// ==========================================
// A single fixed "team request" form — not a form-builder. Submitters ask
// for something (bug/feature/question); a workspace member can mark it
// resolved. Deliberately minimal — see Ops/Forms in the frontend.
export interface IPmxFormSubmission extends Document {
  projectId: string;
  userId: string;
  submitterName: string;
  type: "bug" | "feature" | "question";
  title: string;
  description: string;
  status: "open" | "resolved";
  isDeleted: boolean;
  // ── Assignment (additive) — assigning a submission creates/updates
  // exactly one PmxExecutionTask (linkedTaskId), see PATCH .../forms/:id/assign.
  assigneeUserId?: string;
  dueDate?: Date;
  priority?: "low" | "medium" | "high";
  linkedTaskId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PmxFormSubmissionSchema = new Schema<IPmxFormSubmission>(
  {
    projectId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    submitterName: { type: String, required: true },
    type: { type: String, enum: ["bug", "feature", "question"], required: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    status: { type: String, enum: ["open", "resolved"], default: "open" },
    isDeleted: { type: Boolean, default: false },
    assigneeUserId: { type: String, index: true },
    dueDate: { type: Date },
    priority: { type: String, enum: ["low", "medium", "high"] },
    linkedTaskId: { type: String },
  },
  { timestamps: true }
);
PmxFormSubmissionSchema.index({ projectId: 1, isDeleted: 1, createdAt: -1 });

export const PmxFormSubmissionModel = mongoose.model<IPmxFormSubmission>("PmxFormSubmission", PmxFormSubmissionSchema);

// ==========================================
// COMPOSIO CONNECTORS
// ==========================================
// Composio is the auth backend for every connector except GitHub (see
// lib/composio.ts for why). Two collections:
//
//  - PmxComposioAuthConfig: one row per toolkit for the whole project,
//    created lazily on the first connect. Project-level, not per-user —
//    the auth config is the OAuth app / credential scheme definition, and
//    holds no user credentials.
//  - PmxComposioConnection: one row per user per connector, holding only
//    the Composio connected-account id. No provider tokens or API keys are
//    ever stored here; Composio owns them.
export interface IPmxComposioAuthConfig extends Document {
  toolkitSlug: string;
  authConfigId: string;
  authScheme: string;
  isManaged: boolean;
}

const PmxComposioAuthConfigSchema = new Schema<IPmxComposioAuthConfig>(
  {
    toolkitSlug: { type: String, required: true, unique: true, index: true },
    authConfigId: { type: String, required: true },
    authScheme: { type: String, required: true },
    isManaged: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const PmxComposioAuthConfigModel = mongoose.model<IPmxComposioAuthConfig>(
  "PmxComposioAuthConfig",
  PmxComposioAuthConfigSchema
);

export interface IPmxComposioConnection extends Document {
  userId: string;
  /** PMX connector id as the UI knows it ("slack", "ga4", "clarity"). */
  connectorId: string;
  /** Composio toolkit slug ("slack", "google_analytics", "microsoft_clarity"). */
  toolkitSlug: string;
  connectedAccountId: string;
  authConfigId: string;
  authScheme: string;
  /** INITIATED until the user finishes the hosted OAuth session. */
  status: string;
  label?: string;
  connectedAt: Date;
}

const PmxComposioConnectionSchema = new Schema<IPmxComposioConnection>(
  {
    userId: { type: String, required: true, index: true },
    connectorId: { type: String, required: true, index: true },
    toolkitSlug: { type: String, required: true },
    connectedAccountId: { type: String, required: true, index: true },
    authConfigId: { type: String, required: true },
    authScheme: { type: String, required: true },
    status: { type: String, default: "INITIATED" },
    label: { type: String },
    connectedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);
PmxComposioConnectionSchema.index({ userId: 1, connectorId: 1 }, { unique: true });

export const PmxComposioConnectionModel = mongoose.model<IPmxComposioConnection>(
  "PmxComposioConnection",
  PmxComposioConnectionSchema
);

// ==========================================
// JIRA TWO-WAY SYNC
// ==========================================
// Two collections, mirroring the GitHub precedent's split between identity
// and mapping (PmxGithubConnection vs PmxGithubSync) but for a surface that
// writes as well as reads:
//
//  - PmxJiraProjectLink: which Jira project a workspace mirrors to, and
//    WHOSE Composio connection does the syncing. Deliberately project-scoped
//    even though Composio connections are per-user — a Jira project is shared
//    team state, so one member's connection acts for the workspace and is
//    recorded explicitly rather than resolved per-request (the limitation
//    services/githubSync.ts:30 calls out for repos).
//  - PmxJiraLink: one row per mirrored task. `remoteUpdatedAt` is the
//    last-seen Jira `fields.updated`, used as the invalidation token for
//    conflict resolution — the same trick prAssessments[n].prUpdatedAt uses.
export interface IPmxJiraProjectLink extends Document {
  projectId: string;
  jiraProjectKey: string;
  jiraProjectName?: string;
  /** The Composio connected account all sync calls run as. */
  connectedAccountId: string;
  /** Who owns that connection — shown in the UI so it is clear whose access
   *  the sync depends on, and who to ask when it breaks. */
  syncUserId: string;
  /** Composio trigger instance ids for the inbound webhook subscription. */
  triggerInstanceIds: string[];
  lastSyncedAt?: Date;
  lastSyncError?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PmxJiraProjectLinkSchema = new Schema<IPmxJiraProjectLink>(
  {
    projectId: { type: String, required: true, unique: true, index: true },
    jiraProjectKey: { type: String, required: true },
    jiraProjectName: { type: String },
    connectedAccountId: { type: String, required: true },
    syncUserId: { type: String, required: true },
    triggerInstanceIds: [{ type: String }],
    lastSyncedAt: { type: Date },
    lastSyncError: { type: String },
  },
  { timestamps: true }
);

export const PmxJiraProjectLinkModel = mongoose.model<IPmxJiraProjectLink>(
  "PmxJiraProjectLink",
  PmxJiraProjectLinkSchema
);

export interface IPmxJiraLink extends Document {
  projectId: string;
  taskId: string;
  jiraIssueKey: string;
  jiraIssueId?: string;
  /** Jira's own `fields.updated` at the last sync in either direction. An
   *  inbound event carrying an older value is a replay and is ignored. */
  remoteUpdatedAt?: Date;
  /** Our task's `updatedAt` at the last push, so an inbound change can tell
   *  "the board moved on since" from "this is the echo of our own write". */
  localUpdatedAt?: Date;
  lastSyncedAt?: Date;
  lastSyncError?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PmxJiraLinkSchema = new Schema<IPmxJiraLink>(
  {
    projectId: { type: String, required: true, index: true },
    // Indexed by the unique compound declaration below, not here — declaring
    // both produces a duplicate-index warning at boot.
    taskId: { type: String, required: true },
    jiraIssueKey: { type: String, required: true },
    jiraIssueId: { type: String },
    remoteUpdatedAt: { type: Date },
    localUpdatedAt: { type: Date },
    lastSyncedAt: { type: Date },
    lastSyncError: { type: String },
  },
  { timestamps: true }
);
PmxJiraLinkSchema.index({ projectId: 1, jiraIssueKey: 1 }, { unique: true });
PmxJiraLinkSchema.index({ taskId: 1 }, { unique: true });

export const PmxJiraLinkModel = mongoose.model<IPmxJiraLink>("PmxJiraLink", PmxJiraLinkSchema);

// ==========================================
// CONNECTOR IMPORTS (one-time data import)
// ==========================================
// Task tools (Jira, Linear, Asana, ClickUp, Monday) and a Slack export file
// bring their data in once instead of being read live. See
// services/connectorImport.
//
//  - PmxConnectorImport: one row per import run — progress, a resumable
//    cursor (this backend has no job runner, so an import interrupted by a
//    restart is resumed by the user, not by a scheduler), the consent the
//    importing user gave, and what the import created.
//  - PmxImportedItem: the imported records themselves, normalized.

export type PmxImportKind = "tasks" | "chat";
export type PmxImportStatus = "queued" | "running" | "completed" | "partial" | "failed" | "interrupted";

export interface IPmxConnectorImport extends Document {
  projectId: string;
  userId: string;
  connectorId: string;
  kind: PmxImportKind;
  /** What the user picked (projects, boards, channels). Empty = everything the importer covers. */
  resources: Array<{ id: string; name?: string }>;
  status: PmxImportStatus;
  phase: string;
  counts: { fetched: number; created: number; updated: number; skipped: number; failed: number };
  /** Importer-owned resume point. Opaque to everything else. */
  cursor?: Record<string, any>;
  problems: string[];
  /** The workspace source record this import feeds. */
  inputId?: string;
  /** Wire channels created by a chat import, deleted with the import. */
  wireConversationIds: string[];
  consent: { acceptedAt: Date; version: string; userId: string };
  /** Revoke the Composio connection once the import finishes. */
  disconnectAfter: boolean;
  disconnectedAt?: Date;
  /** Written while running; a stale heartbeat on a "running" job means the
   *  process died mid-import (it is then reported as "interrupted"). */
  heartbeatAt?: Date;
  startedAt?: Date;
  finishedAt?: Date;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxConnectorImportSchema = new Schema<IPmxConnectorImport>(
  {
    projectId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    connectorId: { type: String, required: true },
    kind: { type: String, enum: ["tasks", "chat"], required: true },
    resources: [{ _id: false, id: { type: String, required: true }, name: { type: String } }],
    status: {
      type: String,
      enum: ["queued", "running", "completed", "partial", "failed", "interrupted"],
      default: "queued",
    },
    phase: { type: String, default: "Queued" },
    counts: {
      fetched: { type: Number, default: 0 },
      created: { type: Number, default: 0 },
      updated: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
    cursor: { type: Schema.Types.Mixed },
    problems: { type: [String], default: [] },
    inputId: { type: String },
    wireConversationIds: { type: [String], default: [] },
    consent: {
      acceptedAt: { type: Date, required: true },
      version: { type: String, required: true },
      userId: { type: String, required: true },
    },
    disconnectAfter: { type: Boolean, default: true },
    disconnectedAt: { type: Date },
    heartbeatAt: { type: Date },
    startedAt: { type: Date },
    finishedAt: { type: Date },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);
PmxConnectorImportSchema.index({ projectId: 1, isDeleted: 1, createdAt: -1 });

export const PmxConnectorImportModel = mongoose.model<IPmxConnectorImport>("PmxConnectorImport", PmxConnectorImportSchema);

export type PmxImportedItemType = "issue" | "conversation" | "post" | "metric" | "message";

export interface IPmxImportedItem extends Document {
  projectId: string;
  importId: string;
  connectorId: string;
  itemType: PmxImportedItemType;
  externalId: string;
  title?: string;
  /** Normalized, length-capped text. */
  text: string;
  status?: string;
  priority?: string;
  labels: string[];
  url?: string;
  /** Channel/project/board the item came from. */
  container?: string;
  remoteCreatedAt?: Date;
  remoteUpdatedAt?: Date;
  meta?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

const PmxImportedItemSchema = new Schema<IPmxImportedItem>(
  {
    projectId: { type: String, required: true },
    importId: { type: String, required: true, index: true },
    connectorId: { type: String, required: true },
    itemType: { type: String, enum: ["issue", "conversation", "post", "metric", "message"], required: true },
    externalId: { type: String, required: true },
    title: { type: String },
    text: { type: String, default: "" },
    status: { type: String },
    priority: { type: String },
    labels: { type: [String], default: [] },
    url: { type: String },
    container: { type: String },
    remoteCreatedAt: { type: Date },
    remoteUpdatedAt: { type: Date },
    meta: { type: Schema.Types.Mixed },
  },
  { timestamps: true }
);
// Re-importing the same tool into the same workspace updates rows in place.
PmxImportedItemSchema.index({ projectId: 1, connectorId: 1, itemType: 1, externalId: 1 }, { unique: true });

export const PmxImportedItemModel = mongoose.model<IPmxImportedItem>("PmxImportedItem", PmxImportedItemSchema);


// ══════════════════════════════════════════════════════════════════════
// Ops Calendar: per person, per workspace — whether teammates may see this
// person's connected calendars as "Busy" blocks (never titles).
export interface IPmxCalendarShare extends Document {
  projectId: string;
  userId: string;
  shareBusy: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PmxCalendarShareSchema = new Schema<IPmxCalendarShare>(
  {
    projectId: { type: String, required: true },
    userId: { type: String, required: true },
    shareBusy: { type: Boolean, default: false },
  },
  { timestamps: true }
);
PmxCalendarShareSchema.index({ projectId: 1, userId: 1 }, { unique: true });
export const PmxCalendarShareModel = mongoose.model<IPmxCalendarShare>("PmxCalendarShare", PmxCalendarShareSchema);
