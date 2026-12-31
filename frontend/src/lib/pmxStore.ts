import { create } from "zustand";
import { toast } from "@/components/ui/use-toast";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

export async function getPmxHeaders(opts?: { fresh?: boolean }) {
  const token = await (window as any).Clerk?.session?.getToken(opts?.fresh ? { skipCache: true } : undefined);
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`
  };
}

/**
 * fetch with the signed-in user's token. If the token had expired by the
 * time the request arrived (401), gets a fresh one and retries once.
 */
export async function authedFetch(url: string, opts: RequestInit = {}): Promise<Response> {
  const send = async (fresh: boolean) => {
    const headers = await getPmxHeaders({ fresh });
    return fetch(url, { ...opts, headers: { ...headers, ...(opts.headers as Record<string, string> | undefined) } });
  };
  const res = await send(false);
  return res.status === 401 ? send(true) : res;
}

// Shared fetch wrapper: adds the auth headers and always returns JSON.
export async function pmxFetch(url: string, options: RequestInit = {}) {
  const res = await authedFetch(url, options);
  return res.json().catch(() => ({ success: false, error: "Request failed" }));
}

export interface PmxInput {
  _id: string;
  name: string;
  type: string;
  url?: string;
  content?: string;
  summary?: string;
  status: string;
  isArchived?: boolean;
  createdAt: string;
  updatedAt?: string;
}

/** The workspace profile: name, description and whether invite links are on. */
export interface PmxUnderstanding {
  productSummary: { name: string; oneLiner: string; category: string; stage: string };
  version: number;
  workspaceName?: string;
  workspaceDescription?: string;
  inviteLinksEnabled?: boolean;
}

export interface PmxProblem {
  _id: string;
  title: string;
  description: string;
  type: "ux" | "growth" | "retention" | "tech_debt" | "feature_gap" | "business_risk";
  evidence: string[];
  confidence: number;
  severity: "critical" | "high" | "medium" | "low";
  businessImpact: string;
  userImpact: string;
  suggestedFix: string;
  affectedFeatures: string[];
}

export const PMX_DEPARTMENTS = [
  "Product", "Design", "Engineering", "QA", "DevOps", "Security",
  "Marketing", "Sales", "Customer Success", "Support", "Leadership",
] as const;
export type PmxDepartment = typeof PMX_DEPARTMENTS[number];

export interface PmxTaskComment {
  id: string;
  author: string;
  avatar?: string;
  content: string;
  createdAt: string;
}

// createTask's payload — deliberately requires a real `description` string
// (never "", undefined, or omitted) at the type level, since the backend
// model's `required: true` on that field means a caller sending "" used to
// produce "PmxExecutionTask validation failed: description: Path
// `description` is required." — Mongoose's required-string check rejects
// empty string the same as unset. The backend also carries a schema-level
// fallback as a last resort, but this type is what stops a new call site
// from reintroducing the bug in the first place.
export interface PmxCreateTaskPayload {
  title: string;
  description: string;
  [key: string]: any;
}

export interface PmxChecklistItem {
  id: string;
  text: string;
  done: boolean;
  assigneeUserId?: string;
  dueDate?: string;
}

export interface PmxChecklist {
  id: string;
  name: string;
  items: PmxChecklistItem[];
}

export interface PmxTaskAttachment {
  id: string;
  fileId?: string;
  name: string;
  mime: string;
  size: number;
  uploadedBy: string;
  createdAt: string;
}

export interface PmxTaskRecurrence {
  rule: "daily" | "weekly" | "monthly" | "weekdays" | "custom";
  intervalDays?: number;
  daysOfWeek?: number[];
  nextAt?: string;
}

export interface PmxIssueLink {
  _id: string;
  fromId?: string;
  toId?: string;
  type?: string;
  linkType: string;
  rawType: string;
  counterpartId: string;
  counterpart: {
    _id?: string;
    key: string;
    title: string;
    status: string;
    priority: string;
    issueType: string;
  };
  createdAt: string;
}

export interface PmxTemplate {
  _id: string;
  name: string;
  description?: string;
  kind: "task" | "workspace";
  payload: any;
  isSystem?: boolean;
  createdAt?: string;
}

// ── Phase 2 Types ────────────────────────────────────────────────────────
export type PmxCustomFieldType =
  | "text"
  | "number"
  | "date"
  | "single_select"
  | "multi_select"
  | "user"
  | "url"
  | "checkbox";

export interface PmxCustomField {
  _id: string;
  name: string;
  type: PmxCustomFieldType;
  options?: string[];
  issueTypes?: string[];
  showOnCard?: boolean;
  description?: string;
  required?: boolean;
  createdBy?: string;
}

export interface PmxStatus {
  _id: string;
  name: string;
  category: "todo" | "in_progress" | "done";
  color: string;
  order: number;
  isDefault?: boolean;
}

export interface PmxWorkflowTransition {
  id: string;
  fromStatusId: string;
  toStatusId: string;
  name?: string;
  requiredFields?: string[];
}

export interface PmxWorkflow {
  _id: string;
  issueType: string;
  transitions: PmxWorkflowTransition[];
}

export interface PmxSavedFilter {
  _id: string;
  name: string;
  description?: string;
  query: string;
  visualConfig?: any;
  ownerId: string;
  isShared: boolean;
  createdAt: string;
}

export interface PmxWorklog {
  _id: string;
  taskId: string;
  userId: string;
  timeSpentMin: number;
  remainingMin?: number;
  date: string;
  note?: string;
  createdAt: string;
}

export interface PmxRelease {
  _id: string;
  name: string;
  description?: string;
  startDate?: string;
  releaseDate?: string;
  status: "unreleased" | "released" | "archived";
  releaseNotes?: string;
  createdBy: string;
  createdAt: string;
}

export interface PmxBoardColumnConfig {
  name: string;
  category: "todo" | "in_progress" | "review" | "done";
  color?: string;
  wipLimit?: number;
}

export interface PmxBoard {
  _id: string;
  name: string;
  description?: string;
  filterId?: string;
  query?: string;
  columns: PmxBoardColumnConfig[];
  swimlaneType?: "none" | "assignee" | "epic" | "priority" | "team" | "label";
  isDefault?: boolean;
  createdBy: string;
}

export interface PmxDashboardWidget {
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
    limit?: number;
  };
  width?: "half" | "full";
}

export interface PmxDashboard {
  _id: string;
  name: string;
  description?: string;
  widgets: PmxDashboardWidget[];
  ownerId: string;
  isShared: boolean;
  createdAt: string;
}

// ── Automations (Ops / Phase 3 - R3.1, R3.2, R3.3) ───────────────────────────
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

export interface PmxAutomationTrigger {
  type: PmxAutomationTriggerType;
  config?: Record<string, any>;
}

export interface PmxAutomationCondition {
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

export interface PmxAutomationAction {
  type: PmxAutomationActionType;
  config: Record<string, any>;
}

export interface PmxAutomationRule {
  _id: string;
  projectId: string;
  name: string;
  description?: string;
  trigger: PmxAutomationTrigger;
  conditions: PmxAutomationCondition[];
  actions: PmxAutomationAction[];
  isEnabled: boolean;
  isPaused: boolean;
  failureCount: number;
  lastRunAt?: string;
  lastRunStatus?: "success" | "failed" | "skipped";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PmxAutomationRun {
  _id: string;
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
  createdAt: string;
}

export interface PmxAutomationTemplate {
  _id: string;
  name: string;
  description: string;
  trigger: {
    type: PmxAutomationTriggerType;
    config?: Record<string, any>;
  };
  conditions: PmxAutomationCondition[];
  actions: PmxAutomationAction[];
  isSystem: boolean;
}

export interface PmxAutomationUsage {
  runsThisMonth: number;
  monthlyLimit: number | null;
  isAllowed: boolean;
}

// ── Phase 4: Feedback to Roadmap (Productboard Parity) ──────────────────────
export type PmxFeatureKind = "product" | "component" | "feature" | "sub_feature";
export type PmxFeatureStatus = "idea" | "evaluating" | "planned" | "in_progress" | "released" | "archived";
export type PmxRoadmapColumn = "now" | "next" | "later";

export interface PmxFeatureScores {
  reach?: number;
  impact?: number;
  confidence?: number;
  effort?: number;
  rice?: number;
  value?: number;
  effortScore?: number;
  custom?: Record<string, number>;
}

export interface PmxFeature {
  _id: string;
  projectId: string;
  parentId?: string | null;
  kind: PmxFeatureKind;
  title: string;
  description?: string;
  status: PmxFeatureStatus;
  roadmapColumn?: PmxRoadmapColumn | null;
  targetQuarter?: string;
  targetReleaseId?: string;
  ownerUserId?: string;
  linkedTaskIds: string[];
  objectiveIds: string[];
  scores?: PmxFeatureScores;
  userImpactScore?: number;
  deliveryProgress?: {
    totalTasks: number;
    doneTasks: number;
    percent: number;
  };
  isPublicOnPortal?: boolean;
  portalVoteCount?: number;
  rank?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PmxInsightLink {
  featureId: string;
  highlight: string;
  importance: "nice_to_have" | "important" | "critical";
  aiSuggested?: boolean;
  status?: "accepted" | "rejected";
}

export interface PmxInsight {
  _id: string;
  projectId: string;
  source: "intercom" | "zendesk" | "canny" | "slack" | "form" | "email" | "manual" | "widget";
  title?: string;
  rawText: string;
  customerId?: string;
  companyId?: string;
  customerName?: string;
  customerEmail?: string;
  customerMrr?: number;
  customerSegment?: "enterprise" | "mid_market" | "smb" | "startup";
  links: PmxInsightLink[];
  status: "new" | "processed" | "archived";
  createdAt: string;
  updatedAt: string;
}

export interface PmxKeyResult {
  id: string;
  description: string;
  currentVal: number;
  targetVal: number;
  unit?: string;
}

export interface PmxObjective {
  _id: string;
  projectId: string;
  name: string;
  description?: string;
  timeframe?: string;
  ownerUserId?: string;
  progress: number;
  status: "on_track" | "at_risk" | "behind" | "achieved";
  keyResults: PmxKeyResult[];
  linkedFeatureCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PmxPortal {
  _id: string;
  projectId: string;
  publicToken: string;
  name: string;
  headerText?: string;
  isPublished: boolean;
  allowedFeatureIds?: string[];
  captureEmail?: string;
  widgetToken?: string;
  createdAt: string;
}

export interface PmxExecutionTask {
  _id: string;
  planId?: string;
  title: string;
  description: string;
  type: "frontend" | "backend" | "infra" | "testing" | "deployment" | "ux" | "other";
  department: PmxDepartment;
  sprintPlan: string; // legacy — superseded by sprintId
  sprintNumber?: number; // legacy — superseded by sprintId
  milestone?: string;
  milestoneOrder?: number;
  priority: "highest" | "high" | "medium" | "low" | "lowest";
  status: "todo" | "in_progress" | "review" | "done";
  timeEstimate: string;
  assignee?: string; // legacy free-text "suggested owner role" — superseded by assigneeUserId
  dueWeek?: number;
  dueDate?: string;
  prdSectionLink?: string;
  acceptanceCriteria: string[];
  implementationNotes?: string;
  dependencies: string[];
  dependencyTaskIds: string[];
  diffStatus?: "added" | "updated";
  diffSummary?: string;
  // Ops / Phase 1 additions (R1.1 - R1.7)
  checklists?: PmxChecklist[];
  attachments?: PmxTaskAttachment[];
  coverAttachmentId?: string;
  coverColor?: string;
  watchers?: string[];
  recurrence?: PmxTaskRecurrence;
  // Ops / Phase 2 additions (R2.1 - R2.8)
  customFields?: Record<string, any>;
  statusId?: string;
  resolution?: string;
  originalEstimateMin?: number;
  remainingMin?: number;
  timeSpentMin?: number;
  fixVersionIds?: string[];
  // Ops / Backlog
  key?: string;
  issueType: "epic" | "story" | "task" | "bug" | "subtask";
  parentId?: string;
  storyPoints?: number;
  assigneeUserId?: string;
  reporterUserId?: string;
  labels: string[];
  sprintId?: string | null;
  rank: number;
  comments: PmxTaskComment[];
  // Ops / Timeline
  milestoneId?: string | null;
  startDate?: string;
  isBlocked?: boolean;
  blockedReason?: string;
  blockedAt?: string;
  // Ops / Execution Board
  columnId?: string | null;
  boardRank?: number;
  // Team scoping (additive) — see PmxTeamModel
  teamId?: string;
  handoffStatus?: "in_progress" | "ready_for_next" | "delivered";
  sourceCommentId?: string;
  // Development links (additive) — see the Engineering Command Center pass
  linkedPrUrls: string[];
  linkedCommitShas: string[];
  linkedBranchNames: string[];
  linkedWireConversationIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PmxTeam {
  _id: string;
  projectId: string;
  name: string;
  description?: string;
  leadUserIds: string[];
  memberUserIds: string[];
  isDefault: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PmxCrossTeamDependency {
  taskId: string;
  title: string;
  teamName: string;
  status: string;
  dueDate?: string;
}

export type PmxBoardColumnCategory = "todo" | "in_progress" | "review" | "done";
export type PmxBoardColumnColor = "neutral" | "blue" | "purple" | "green";

export interface PmxBoardColumn {
  _id: string;
  projectId: string;
  name: string;
  category: PmxBoardColumnCategory;
  color: PmxBoardColumnColor;
  order: number;
  wipLimit?: number | null;
  isDefault: boolean;
  isCollapsed: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PmxSprint {
  _id: string;
  projectId: string;
  name: string;
  goal?: string;
  status: "planned" | "active" | "completed";
  startDate?: string;
  endDate?: string;
  capacityPoints?: number;
  order: number;
  completedAt?: string;
  createdBy: string;
}

export interface PmxMilestone {
  _id: string;
  projectId: string;
  name: string;
  description?: string;
  ownerUserId?: string;
  startDate?: string;
  targetDate?: string;
  order: number;
  legacyName?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PmxAuditLog {
  _id: string;
  action: string;
  details: string;
  entityType: string;
  createdAt: string;
}

export const PMX_WORKSPACE_ROLES = [
  "owner", "admin", "member",
  "product_manager", "engineering", "designer", "qa", "marketing", "sales", "support", "viewer",
] as const;
export type PmxWorkspaceRole = typeof PMX_WORKSPACE_ROLES[number];

// Roles an invite code may grant — everything except "owner" (never
// invite-granted) and the legacy generic "member" (new codes always pick a
// named role).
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

export interface PmxWorkspaceSummary {
  projectId: string;
  name: string;
  sourceCount: number;
  isProject: boolean;
  primarySource: { _id: string; name: string; url?: string; type: string } | null;
  updatedAt: string;
  role: PmxWorkspaceRole;
  memberCount: number;
  joinedAt: string;
  // Set at creation from WORKSPACE_PURPOSES (onboarding / CreateWorkspaceModal);
  // absent on workspaces created before purpose was asked for.
  purpose?: string;
}

export interface PmxInviteCode {
  _id: string;
  label: string;
  role: PmxInviteRole;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  usageCount: number;
}

export type PmxInviteResolveStatus = "valid" | "already_member" | "invalid" | "expired" | "revoked" | "limit_reached";

export interface PmxInviteResolveResult {
  status: PmxInviteResolveStatus;
  message?: string;
  workspaceName?: string;
  projectId?: string;
  memberCount?: number;
  sourceCount?: number;
  role?: PmxInviteRole;
  roleLabel?: string;
}

// ── Invite by email — second, complementary way to add people. Bound to a
// specific email address, unlike the anonymous, shareable invite codes above.
export interface PmxEmailInvite {
  _id: string;
  email: string;
  role: PmxInviteRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  invitedByName: string;
  createdAt: string;
  expiresAt: string;
}

export interface PmxEmailInviteSendResult {
  email: string;
  status: "sent" | "already_member" | "already_pending" | "invalid";
  emailSent?: boolean;
}

export type PmxEmailInviteResolveStatus = "valid" | "accepted" | "already_member" | "invalid" | "expired" | "revoked" | "email_mismatch";

export interface PmxEmailInviteResolveResult {
  status: PmxEmailInviteResolveStatus;
  workspaceName?: string;
  projectId?: string;
  role?: PmxInviteRole;
  roleLabel?: string;
  invitedByName?: string;
  invitedEmail?: string;
}

export interface PmxPendingInviteForMe {
  token: string;
  workspaceName: string;
  role: PmxInviteRole;
  roleLabel: string;
  invitedByName: string;
}

export interface PmxWorkspaceMember {
  _id: string;
  userId: string;
  role: PmxWorkspaceRole;
  joinedAt: string;
  invitedBy?: string;
  name: string;
  email: string;
  avatar: string;
  notifyByEmail?: boolean;
}

export interface PmxNotification {
  _id: string;
  type: "task_assigned" | "form_assigned" | "deadline_reminder" | "mention" | "invite" | "role_changed" | "meeting_invite" | "member_left" | "crm_follow_up";
  title: string;
  body: string;
  link?: string;
  entityType?: string;
  entityId?: string;
  read: boolean;
  createdAt: string;
}

const ACTIVE_PROJECT_KEY = "pmx_active_project_id";
const OPEN_TABS_KEY = "pmx_open_tabs";

// Deliberately does NOT force the currently-active projectId into the
// returned list. Doing so used to mean an ephemeral, never-promoted "Home"
// workspace (see startFreshWorkspace) got treated as a real open tab the
// moment the page reloaded — since ACTIVE_PROJECT_KEY persists across
// reloads but a fresh workspace is intentionally never added to
// pmx_open_tabs until promoteToTab actually promotes it. Only the
// genuinely-persisted tab list should ever count as "open."
function loadOpenTabs(): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(OPEN_TABS_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveOpenTabs(ids: string[]) {
  if (typeof localStorage !== "undefined") localStorage.setItem(OPEN_TABS_KEY, JSON.stringify(ids));
}

interface PmxStore {
  projectId: string;
  openTabIds: string[];
  closeWorkspaceTab: (id: string) => void;
  inputs: PmxInput[];
  understanding: PmxUnderstanding | null;
  problems: PmxProblem[];
  tasks: PmxExecutionTask[];
  history: PmxAuditLog[];
  sprints: PmxSprint[];
  milestones: PmxMilestone[];
  boardColumns: PmxBoardColumn[];

  loading: {
    inputs: boolean;
    understanding: boolean;
    tasks: boolean;
    history: boolean;
  };

  workspaces: PmxWorkspaceSummary[];
  workspacesLoading: boolean;
  /** The last request for the list failed, so an empty list means nothing. */
  workspacesFailed: boolean;
  // The active workspace's role for the signed-in user — derived from
  // `workspaces` each time it's refetched (see fetchWorkspaces), mirroring
  // how `understanding` tracks `projectId`. Null until workspaces load, or
  // if the active projectId isn't a real/joined workspace yet.
  role: PmxWorkspaceRole | null;

  members: PmxWorkspaceMember[];
  membersLoading: boolean;
  fetchMembers: (opts?: PmxFetchOpts) => Promise<void>;
  changeMemberRole: (memberId: string, role: PmxWorkspaceRole) => Promise<boolean>;
  removeMember: (memberId: string) => Promise<boolean>;
  setNotifyByEmail: (notifyByEmail: boolean) => Promise<boolean>;

  // Notification center — polled, not a live socket (see NotificationBell.tsx).
  notifications: PmxNotification[];
  notificationsUnreadCount: number;
  fetchNotifications: (opts?: PmxFetchOpts) => Promise<void>;
  markNotificationRead: (notifId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;

  // My Space — private-by-default personal notes/tasks/files.

  // Forms assignment
  assignFormSubmission: (formId: string, opts: { assigneeUserId: string; dueDate?: string; priority?: "low" | "medium" | "high" }) => Promise<boolean>;

  // Legacy link-based invite accept — kept only so an already-distributed
  // /pmx/join/<uuid> link still works (see PmxJoin.tsx). Nothing generates
  // new links anymore; use the invite-code actions below for that.
  acceptInvite: (token: string) => Promise<{ projectId: string; workspaceName: string } | null>;

  // Current invite-code mechanism — multiple simultaneous, named,
  // role-specific codes per workspace (an "Engineering Invite", a
  // "Marketing Invite", etc. can coexist). Plaintext is only ever present
  // right after createInviteCode() returns it — the server never re-exposes
  // it, so a fresh page load shows codes without their plaintext.
  inviteCodes: PmxInviteCode[];
  inviteCodesLoading: boolean;
  lastCreatedCode: { codeId: string; plaintext: string } | null;
  fetchInviteCodes: () => Promise<void>;
  createInviteCode: (opts: { role: PmxInviteRole; label?: string; expiresAt?: string; maxUses?: number }) => Promise<string | null>;
  revokeInviteCodeById: (codeId: string) => Promise<void>;
  resolveInviteCode: (code: string) => Promise<PmxInviteResolveResult | null>;
  acceptInviteCode: (code: string) => Promise<{ alreadyMember?: boolean; projectId: string; workspaceName: string; role?: PmxInviteRole } | null>;

  // Invite by email — workspace-scoped list (Settings → Team) plus three
  // actions that aren't tied to the active projectId (the accept page and
  // JoinWorkspaceModal's "Accept an invitation" tab operate purely off a
  // token, same shape as the invite-code resolve/accept pair above).
  emailInvites: PmxEmailInvite[];
  emailInvitesLoading: boolean;
  fetchEmailInvites: () => Promise<void>;
  sendEmailInvites: (opts: { emails: string[]; role: PmxInviteRole; projectId?: string }) => Promise<PmxEmailInviteSendResult[] | null>;
  resendEmailInvite: (inviteId: string) => Promise<boolean>;
  revokeEmailInviteById: (inviteId: string) => Promise<void>;
  resolveEmailInvite: (token: string) => Promise<PmxEmailInviteResolveResult | null>;
  acceptEmailInvite: (token: string) => Promise<{ alreadyMember?: boolean; projectId: string; workspaceName: string; role?: PmxInviteRole } | null>;
  fetchPendingInvitesForMe: () => Promise<PmxPendingInviteForMe[]>;

  setProjectId: (id: string) => void;
  // Switches to a brand-new, not-yet-real workspace context — no backend
  // call, and deliberately not added to openTabIds. It only becomes a real
  // workspace (and gets a tab) the moment an idea is generated or a source
  // is connected under it — see promoteToTab.
  startFreshWorkspace: () => void;
  fetchWorkspaces: () => Promise<void>;
  createWorkspace: (name?: string, purpose?: string) => Promise<string>;
  renameWorkspace: (projectId: string, name: string) => Promise<boolean>;
  fetchInputs: () => Promise<void>;
  fetchUnderstanding: () => Promise<void>;
  fetchTasks: (opts?: PmxFetchOpts) => Promise<void>;
  crossTeamDependencies: PmxCrossTeamDependency[];

  // Teams (Ops) — real, assignable teams independent of workspace role.
  teams: PmxTeam[];
  teamsLoading: boolean;
  fetchTeams: (opts?: PmxFetchOpts) => Promise<void>;
  createTeam: (opts: { name: string; description?: string }) => Promise<boolean>;
  updateTeam: (teamId: string, opts: { name?: string; description?: string; leadUserIds?: string[]; memberUserIds?: string[] }) => Promise<boolean>;
  deleteTeam: (teamId: string) => Promise<boolean>;
  fetchAllWork: () => Promise<any[]>;
  createTask: (payload: PmxCreateTaskPayload) => Promise<PmxExecutionTask | null>;
  createTaskOptimistic: (payload: PmxCreateTaskPayload) => Promise<PmxExecutionTask | null>;
  updateTask: (id: string, payload: Record<string, any>) => Promise<PmxExecutionTask | null>;
  // Timeline-only: writes the patch into local state BEFORE the network call
  // resolves (real optimistic UI for drag/resize/schedule), rolling back to
  // the exact pre-mutation task object on failure. Deliberately separate
  // from updateTask, which every other caller (Backlog's drawer, Board's
  // Kanban) still expects to only update local state after server success —
  // that contract is untouched.
  updateTaskOptimistic: (id: string, payload: Record<string, any>) => Promise<{ ok: boolean; task: PmxExecutionTask | null }>;
  deleteTask: (id: string) => Promise<boolean>;
  addComment: (taskId: string, content: string) => Promise<PmxTaskComment[] | null>;
  deleteComment: (taskId: string, commentId: string) => Promise<PmxTaskComment[] | null>;
  uploadTaskAttachment: (taskId: string, file: File) => Promise<PmxTaskAttachment[] | null>;
  deleteTaskAttachment: (taskId: string, attachmentId: string) => Promise<PmxTaskAttachment[] | null>;
  toggleTaskWatcher: (taskId: string) => Promise<{ watching: boolean; watchers: string[] } | null>;
  fetchTaskWatchers: (taskId: string) => Promise<{ watchers: string[]; members: PmxWorkspaceMember[] } | null>;
  fetchTaskLinks: (taskId: string) => Promise<PmxIssueLink[]>;
  createTaskLink: (taskId: string, toId: string, type: string) => Promise<boolean>;
  deleteTaskLink: (taskId: string, linkId: string) => Promise<boolean>;
  cloneTask: (taskId: string, options?: { title?: string; includeSubtasks?: boolean; includeChecklists?: boolean; includeAttachments?: boolean }) => Promise<PmxExecutionTask | null>;
  moveTaskToProject: (taskId: string, targetProjectId: string) => Promise<boolean>;
  templates: PmxTemplate[];
  fetchTemplates: (kind?: "task" | "workspace") => Promise<PmxTemplate[]>;
  createTemplate: (template: { name: string; description?: string; kind: "task" | "workspace"; payload: any }) => Promise<PmxTemplate | null>;
  deleteTemplate: (templateId: string) => Promise<boolean>;
  applyWorkspaceTemplate: (templateId: string) => Promise<boolean>;

  // Phase 2 state & actions
  customFields: PmxCustomField[];
  customStatuses: PmxStatus[];
  workflows: PmxWorkflow[];
  savedFilters: PmxSavedFilter[];
  releases: PmxRelease[];
  boards: PmxBoard[];
  activeBoardId: string | null;
  dashboards: PmxDashboard[];
  automationRules: PmxAutomationRule[];
  automationRuns: PmxAutomationRun[];
  automationTemplates: PmxAutomationTemplate[];
  automationUsage: PmxAutomationUsage | null;

  fetchCustomFields: () => Promise<PmxCustomField[]>;
  createCustomField: (field: Partial<PmxCustomField>) => Promise<PmxCustomField | null>;
  updateCustomField: (id: string, patch: Partial<PmxCustomField>) => Promise<boolean>;
  deleteCustomField: (id: string) => Promise<boolean>;

  fetchCustomStatuses: () => Promise<PmxStatus[]>;
  createCustomStatus: (status: Partial<PmxStatus>) => Promise<PmxStatus | null>;
  updateCustomStatus: (id: string, patch: Partial<PmxStatus>) => Promise<boolean>;
  deleteCustomStatus: (id: string) => Promise<boolean>;

  fetchWorkflows: () => Promise<PmxWorkflow[]>;
  saveWorkflow: (issueType: string, transitions: PmxWorkflowTransition[]) => Promise<boolean>;

  fetchSavedFilters: () => Promise<PmxSavedFilter[]>;
  createSavedFilter: (filter: Partial<PmxSavedFilter>) => Promise<PmxSavedFilter | null>;
  deleteSavedFilter: (id: string) => Promise<boolean>;
  runOpsSearch: (query: string) => Promise<PmxExecutionTask[]>;

  fetchTaskWorklogs: (taskId: string) => Promise<PmxWorklog[]>;
  addTaskWorklog: (taskId: string, worklog: { timeSpentMin: number; remainingMin?: number; date?: string; note?: string }) => Promise<PmxWorklog | null>;
  deleteTaskWorklog: (taskId: string, worklogId: string) => Promise<boolean>;
  fetchTimeReports: () => Promise<any>;

  fetchReleases: () => Promise<PmxRelease[]>;
  createRelease: (rel: Partial<PmxRelease>) => Promise<PmxRelease | null>;
  updateRelease: (id: string, patch: Partial<PmxRelease>) => Promise<boolean>;
  generateReleaseNotes: (id: string) => Promise<string | null>;

  fetchBoards: () => Promise<PmxBoard[]>;
  createBoard: (board: Partial<PmxBoard>) => Promise<PmxBoard | null>;
  deleteBoard: (id: string) => Promise<boolean>;

  fetchReport: (kind: string, params?: Record<string, any>) => Promise<any>;

  fetchDashboards: () => Promise<PmxDashboard[]>;
  createDashboard: (dash: Partial<PmxDashboard>) => Promise<PmxDashboard | null>;
  updateDashboard: (id: string, patch: Partial<PmxDashboard>) => Promise<boolean>;
  deleteDashboard: (id: string) => Promise<boolean>;

  fetchAutomationRules: () => Promise<PmxAutomationRule[]>;
  createAutomationRule: (rule: Partial<PmxAutomationRule>) => Promise<PmxAutomationRule | null>;
  updateAutomationRule: (id: string, patch: Partial<PmxAutomationRule>) => Promise<boolean>;
  deleteAutomationRule: (id: string) => Promise<boolean>;
  testTriggerAutomationRule: (id: string, taskId?: string) => Promise<PmxAutomationRun | null>;
  fetchAutomationRuns: (ruleId?: string) => Promise<PmxAutomationRun[]>;
  fetchAutomationTemplates: () => Promise<PmxAutomationTemplate[]>;

  // Phase 4: Feedback to Roadmap (Productboard Parity)
  features: PmxFeature[];
  insights: PmxInsight[];
  objectives: PmxObjective[];
  portal: PmxPortal | null;

  fetchFeatures: (params?: Record<string, any>) => Promise<PmxFeature[]>;
  createFeature: (feat: Partial<PmxFeature>) => Promise<PmxFeature | null>;
  updateFeature: (id: string, patch: Partial<PmxFeature>) => Promise<boolean>;
  deleteFeature: (id: string) => Promise<boolean>;

  fetchInsights: (params?: Record<string, any>) => Promise<PmxInsight[]>;
  createInsight: (insight: Partial<PmxInsight>) => Promise<PmxInsight | null>;
  updateInsight: (id: string, patch: Partial<PmxInsight>) => Promise<boolean>;
  deleteInsight: (id: string) => Promise<boolean>;
  linkInsightToFeature: (insightId: string, featureId: string, highlight: string, importance?: string) => Promise<boolean>;
  suggestFeatureLinks: (insightId: string) => Promise<any[]>;


  fetchObjectives: () => Promise<PmxObjective[]>;
  createObjective: (obj: Partial<PmxObjective>) => Promise<PmxObjective | null>;
  updateObjective: (id: string, patch: Partial<PmxObjective>) => Promise<boolean>;
  deleteObjective: (id: string) => Promise<boolean>;

  fetchPortalConfig: () => Promise<PmxPortal | null>;
  fetchHistory: () => Promise<void>;
  fetchSprints: (opts?: PmxFetchOpts) => Promise<void>;
  createSprint: (payload: { name: string; goal?: string; startDate?: string; endDate?: string; capacityPoints?: number }) => Promise<PmxSprint | null>;
  updateSprint: (id: string, payload: Record<string, any>) => Promise<PmxSprint | null>;
  startSprint: (id: string) => Promise<{ sprint: PmxSprint; warning?: string } | null>;
  completeSprint: (id: string, moveIncompleteTo?: "backlog" | string) => Promise<PmxSprint | null>;
  deleteSprint: (id: string) => Promise<boolean>;
  fetchMilestones: (opts?: PmxFetchOpts) => Promise<void>;
  createMilestone: (payload: { name: string; description?: string; ownerUserId?: string; startDate?: string; targetDate?: string }) => Promise<PmxMilestone | null>;
  updateMilestone: (id: string, payload: Record<string, any>) => Promise<PmxMilestone | null>;
  deleteMilestone: (id: string) => Promise<boolean>;
  reorderMilestones: (order: Array<{ id: string; order: number }>) => Promise<void>;
  fetchBoardColumns: (opts?: PmxFetchOpts) => Promise<void>;
  createBoardColumn: (payload: { name: string; category: PmxBoardColumnCategory; color?: PmxBoardColumnColor; wipLimit?: number | null }) => Promise<PmxBoardColumn | null>;
  updateBoardColumn: (id: string, payload: Record<string, any>) => Promise<PmxBoardColumn | null>;
  reorderBoardColumns: (order: Array<{ id: string; order: number }>) => Promise<void>;
  archiveBoardColumn: (id: string, targetColumnId?: string) => Promise<{ ok: boolean; needsTarget?: boolean; taskCount?: number }>;
  bulkUpdateTasks: (taskIds: string[], patch: { columnId?: string; assigneeUserId?: string; priority?: string }) => Promise<boolean>;
  /** skipWorkspaces: the caller is fetching the workspace list itself. */
  fetchAll: (opts?: { skipWorkspaces?: boolean }) => Promise<void>;
  deleteProject: (projectId?: string) => Promise<boolean>;
  /** Leave a workspace you were invited to (any role but owner). Returns an
   *  error message on failure, null on success. */
  leaveWorkspace: (projectId: string) => Promise<string | null>;
  /** Drop a workspace this user no longer belongs to from local state —
   *  tabs, the switcher list, and the active selection. */
  forgetWorkspace: (projectId: string) => void;
}

/** `silent` skips loading flags — used by live-sync background refetches so
 *  a teammate's edit doesn't flash every page back to its skeleton. */
export interface PmxFetchOpts { silent?: boolean }

// The access-revoked socket event for a leave this tab started can beat
// the HTTP response; live sync checks this so it doesn't toast "you no
// longer have access" on top of the "you left" confirmation.
const leavingIds = new Set<string>();
export function isLeavingWorkspace(projectId: string): boolean {
  return leavingIds.has(projectId);
}

const initialProjectId = (typeof localStorage !== "undefined" && localStorage.getItem(ACTIVE_PROJECT_KEY)) || "default";

let workspacesInFlight: Promise<void> | null = null;

export const usePmxStore = create<PmxStore>((set, get) => ({
  projectId: initialProjectId,
  openTabIds: loadOpenTabs(),
  closeWorkspaceTab: (id) => {
    const tabs = get().openTabIds;
    const next = tabs.filter((t) => t !== id);
    saveOpenTabs(next);
    set({ openTabIds: next });
    if (get().projectId === id && next.length > 0) {
      // Closing the active tab falls back to another open tab. Closing the
      // last one leaves projectId alone — the workspace still exists, it
      // just has no tab — and PmxLayout navigates to /pmx/products, the
      // workspace manager, rather than minting an ephemeral workspace.
      get().setProjectId(next[next.length - 1]);
    }
  },
  workspaces: [],
  workspacesLoading: false,
  workspacesFailed: false,
  role: null,
  members: [],
  membersLoading: false,
  notifications: [],
  notificationsUnreadCount: 0,
  crossTeamDependencies: [],
  teams: [],
  teamsLoading: false,
  inviteCodes: [],
  inviteCodesLoading: false,
  lastCreatedCode: null,
  emailInvites: [],
  emailInvitesLoading: false,
  inputs: [],
  understanding: null,
  problems: [],
  tasks: [],
  history: [],
  sprints: [],
  milestones: [],
  boardColumns: [],

  loading: {
    inputs: false,
    understanding: false,
    tasks: false,
    history: false,
  },

  setProjectId: (id) => {
    localStorage.setItem(ACTIVE_PROJECT_KEY, id);
    const tabs = get().openTabIds;
    if (!tabs.includes(id)) {
      const next = [...tabs, id];
      saveOpenTabs(next);
      set({ projectId: id, openTabIds: next });
    } else {
      set({ projectId: id });
    }
    get().fetchAll();
  },

  startFreshWorkspace: () => {
    const id = crypto.randomUUID();
    localStorage.setItem(ACTIVE_PROJECT_KEY, id);
    set({ projectId: id });
    get().fetchAll();
  },

  fetchWorkspaces: async () => {
    // App.tsx and PmxLayout both ask on mount; share one request.
    if (workspacesInFlight) return workspacesInFlight;
    workspacesInFlight = (async () => {
    set({ workspacesLoading: true });
    let failed = true;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects`, { headers });
      const json = await res.json();
      if (json.success) {
        failed = false;
        const workspaces = json.data as PmxWorkspaceSummary[];
        const active = workspaces.find((w) => w.projectId === get().projectId);
        set({ workspaces, role: active?.role ?? null });
        // Drop any open tabs pointing at workspaces that no longer exist
        // (e.g. deleted from another session), but never drop the last one.
        const liveIds = new Set(workspaces.map((w) => w.projectId));
        const tabs = get().openTabIds;
        const pruned = tabs.filter((id) => liveIds.has(id) || id === get().projectId);
        if (pruned.length && pruned.length !== tabs.length) {
          saveOpenTabs(pruned);
          set({ openTabIds: pruned });
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      set({ workspacesLoading: false, workspacesFailed: failed });
      workspacesInFlight = null;
    }
    })();
    return workspacesInFlight;
  },

  createWorkspace: async (name, purpose) => {
    const headers = await getPmxHeaders();
    const res = await fetch(`${API_URL}/pmx/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name, purpose }),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || "Failed to create workspace");
    await get().fetchWorkspaces();
    return json.data.projectId as string;
  },

  renameWorkspace: async (projectId, name) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(projectId)}/rename`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ name }),
      });
      const json = await res.json();
      if (!json.success) return false;
      await get().fetchWorkspaces();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchInputs: async () => {
    set((state) => ({ loading: { ...state.loading, inputs: true } }));
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${get().projectId}/inputs`, { headers });
      const json = await res.json();
      if (json.success) set({ inputs: json.data });
    } catch (err) {
      console.error(err);
    } finally {
      set((state) => ({ loading: { ...state.loading, inputs: false } }));
    }
  },

  fetchUnderstanding: async () => {
    set((state) => ({ loading: { ...state.loading, understanding: true } }));
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/understanding?projectId=${get().projectId}`, { headers });
      const json = await res.json();
      if (json.success) set({ understanding: json.data });
    } catch (err) {
      console.error(err);
    } finally {
      set((state) => ({ loading: { ...state.loading, understanding: false } }));
    }
  },

  fetchTasks: async (opts) => {
    // Captured so a response for a workspace the user already switched away
    // from (or a slow live-sync refetch) never overwrites the current one.
    const pid = get().projectId;
    if (!opts?.silent) set((state) => ({ loading: { ...state.loading, tasks: true } }));
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks?projectId=${pid}`, { headers });
      const json = await res.json();
      if (get().projectId !== pid) return;
      // Keep optimistic quick-create rows that haven't landed yet — dropping
      // them would orphan createTaskOptimistic's temp→real swap.
      if (json.success) set((state) => ({
        tasks: [...json.data, ...state.tasks.filter((t) => String(t._id).startsWith("temp-"))],
        crossTeamDependencies: json.meta?.crossTeamDependencies || [],
      }));
    } catch (err) {
      console.error(err);
    } finally {
      if (!opts?.silent) set((state) => ({ loading: { ...state.loading, tasks: false } }));
    }
  },

  createTask: async (payload) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks`, {
        method: "POST",
        headers,
        body: JSON.stringify({ projectId: get().projectId, ...payload }),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ tasks: [...state.tasks, json.data] }));
        return json.data;
      }
      toast({ variant: "destructive", title: "Couldn't create issue", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      toast({ variant: "destructive", title: "Couldn't create issue — check your connection" });
      return null;
    }
  },

  // Quick-create's fast path: the issue appears in the backlog the instant
  // Enter is pressed, not after the round trip. A temp id placeholder is
  // spliced in immediately, swapped for the real server doc on success, and
  // removed (with a compact error) on failure — never leaves a phantom row
  // behind. Defaults here mirror POST /tasks's own server-side defaults
  // exactly, so the optimistic card never visibly "changes" once the real
  // one lands.
  createTaskOptimistic: async (payload) => {
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const optimisticTask: PmxExecutionTask = {
      title: payload.title,
      description: payload.description,
      type: "other",
      department: "Engineering",
      sprintPlan: "Backlog",
      priority: "medium",
      status: "todo",
      timeEstimate: "1d",
      acceptanceCriteria: [],
      dependencies: [],
      dependencyTaskIds: [],
      issueType: "task",
      labels: [],
      sprintId: null,
      rank: 0,
      comments: [],
      ...payload,
      _id: tempId,
    } as PmxExecutionTask;

    set((state) => ({ tasks: [...state.tasks, optimisticTask] }));

    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks`, {
        method: "POST",
        headers,
        body: JSON.stringify({ projectId: get().projectId, ...payload }),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ tasks: state.tasks.map((t) => (t._id === tempId ? json.data : t)) }));
        return json.data;
      }
      set((state) => ({ tasks: state.tasks.filter((t) => t._id !== tempId) }));
      toast({ variant: "destructive", title: "Couldn't create issue", description: json.error });
      return null;
    } catch (err) {
      set((state) => ({ tasks: state.tasks.filter((t) => t._id !== tempId) }));
      console.error(err);
      toast({ variant: "destructive", title: "Couldn't create issue — check your connection" });
      return null;
    }
  },

  updateTask: async (id, payload) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${id}`, { method: "PUT", headers, body: JSON.stringify(payload) });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ tasks: state.tasks.map((t) => (t._id === id ? json.data : t)) }));
        return json.data;
      }
      toast({ variant: "destructive", title: "Couldn't update issue", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      toast({ variant: "destructive", title: "Couldn't update issue — check your connection" });
      return null;
    }
  },

  updateTaskOptimistic: async (id, payload) => {
    const prevTask = get().tasks.find((t) => t._id === id);
    if (!prevTask) return { ok: false, task: null };
    const optimisticTask = { ...prevTask, ...payload };
    set((state) => ({ tasks: state.tasks.map((t) => (t._id === id ? optimisticTask : t)) }));
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${id}`, { method: "PUT", headers, body: JSON.stringify(payload) });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ tasks: state.tasks.map((t) => (t._id === id ? json.data : t)) }));
        return { ok: true, task: json.data };
      }
      set((state) => ({ tasks: state.tasks.map((t) => (t._id === id ? prevTask : t)) }));
      return { ok: false, task: null };
    } catch (err) {
      console.error(err);
      set((state) => ({ tasks: state.tasks.map((t) => (t._id === id ? prevTask : t)) }));
      return { ok: false, task: null };
    }
  },

  deleteTask: async (id) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${id}`, { method: "DELETE", headers });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ tasks: state.tasks.filter((t) => t._id !== id) }));
        return true;
      }
      toast({ variant: "destructive", title: "Couldn't delete issue", description: json.error });
      return false;
    } catch (err) {
      console.error(err);
      toast({ variant: "destructive", title: "Couldn't delete issue — check your connection" });
      return false;
    }
  },

  addComment: async (taskId, content) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/comments`, { method: "POST", headers, body: JSON.stringify({ content }) });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ tasks: state.tasks.map((t) => (t._id === taskId ? { ...t, comments: json.data } : t)) }));
        return json.data;
      }
      toast({ variant: "destructive", title: "Couldn't add comment", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  deleteComment: async (taskId, commentId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/comments/${commentId}`, { method: "DELETE", headers });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ tasks: state.tasks.map((t) => (t._id === taskId ? { ...t, comments: json.data } : t)) }));
        return json.data;
      }
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  uploadTaskAttachment: async (taskId, file) => {
    try {
      const token = await (window as any).Clerk?.session?.getToken();
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/attachments`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ tasks: state.tasks.map((t) => (t._id === taskId ? { ...t, attachments: json.data } : t)) }));
        return json.data;
      }
      toast({ variant: "destructive", title: "Failed to upload attachment", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      toast({ variant: "destructive", title: "Attachment upload error" });
      return null;
    }
  },

  deleteTaskAttachment: async (taskId, attachmentId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/attachments/${attachmentId}`, { method: "DELETE", headers });
      const json = await res.json();
      if (json.success) {
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t._id === taskId ? { ...t, attachments: json.data, ...(t.coverAttachmentId === attachmentId ? { coverAttachmentId: undefined } : {}) } : t
          ),
        }));
        return json.data;
      }
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  toggleTaskWatcher: async (taskId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/watchers/toggle`, { method: "POST", headers });
      const json = await res.json();
      if (json.success) {
        set((state) => ({
          tasks: state.tasks.map((t) => (t._id === taskId ? { ...t, watchers: json.data } : t)),
        }));
        return { watching: json.watching, watchers: json.data };
      }
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  fetchTaskWatchers: async (taskId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/watchers`, { headers });
      const json = await res.json();
      if (json.success) {
        return { watchers: json.data, members: json.members || [] };
      }
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  fetchTaskLinks: async (taskId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/links`, { headers });
      const json = await res.json();
      if (json.success) {
        return json.data || [];
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createTaskLink: async (taskId, toId, type) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/links`, {
        method: "POST",
        headers,
        body: JSON.stringify({ toId, type }),
      });
      const json = await res.json();
      if (json.success) {
        toast({ title: "Issue linked" });
        return true;
      }
      toast({ variant: "destructive", title: "Could not link issue", description: json.error });
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  deleteTaskLink: async (taskId, linkId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/links/${linkId}`, { method: "DELETE", headers });
      const json = await res.json();
      return !!json.success;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  cloneTask: async (taskId, options = {}) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/clone`, {
        method: "POST",
        headers,
        body: JSON.stringify(options),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ tasks: [json.data, ...state.tasks] }));
        toast({ title: "Issue cloned successfully" });
        return json.data;
      }
      toast({ variant: "destructive", title: "Could not clone issue", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      toast({ variant: "destructive", title: "Error cloning issue" });
      return null;
    }
  },

  moveTaskToProject: async (taskId, targetProjectId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/move`, {
        method: "POST",
        headers,
        body: JSON.stringify({ targetProjectId }),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ tasks: state.tasks.filter((t) => t._id !== taskId) }));
        toast({ title: "Issue moved to workspace" });
        return true;
      }
      toast({ variant: "destructive", title: "Could not move issue", description: json.error });
      return false;
    } catch (err) {
      console.error(err);
      toast({ variant: "destructive", title: "Error moving issue" });
      return false;
    }
  },

  fetchTemplates: async (kind) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const url = kind ? `${API_URL}/pmx/projects/${pid}/templates?kind=${kind}` : `${API_URL}/pmx/projects/${pid}/templates`;
      const res = await fetch(url, { headers });
      const json = await res.json();
      if (json.success) {
        const list: PmxTemplate[] = json.data || [];
        if (get().projectId === pid) {
          // A kind-filtered fetch only replaces that kind's slice of the list.
          set((state) => ({ templates: kind ? [...state.templates.filter((t) => t.kind !== kind), ...list] : list }));
        }
        return list;
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createTemplate: async (template) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${pid}/templates`, {
        method: "POST",
        headers,
        body: JSON.stringify(template),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ templates: [...state.templates, json.data] }));
        toast({ title: "Template saved" });
        return json.data;
      }
      toast({ variant: "destructive", title: "Could not save template", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  deleteTemplate: async (templateId) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${pid}/templates/${templateId}`, { method: "DELETE", headers });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ templates: state.templates.filter((t) => t._id !== templateId) }));
        toast({ title: "Template deleted" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  applyWorkspaceTemplate: async (templateId) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${pid}/templates/${templateId}/apply`, {
        method: "POST",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        await Promise.all([get().fetchBoardColumns(), get().fetchTasks()]);
        toast({ title: "Workspace template applied" });
        return true;
      }
      toast({ variant: "destructive", title: "Could not apply template", description: json.error });
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchSprints: async (opts) => {
    // Captured so a response for a workspace the user already switched away
    // from (or a slow live-sync refetch) never overwrites the current one.
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/sprints?projectId=${pid}`, { headers });
      const json = await res.json();
      if (get().projectId !== pid) return;
      if (json.success) set({ sprints: json.data });
    } catch (err) {
      console.error(err);
    }
  },

  createSprint: async (payload) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/sprints`, {
        method: "POST",
        headers,
        body: JSON.stringify({ projectId: get().projectId, ...payload }),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ sprints: [...state.sprints, json.data] }));
        return json.data;
      }
      toast({ variant: "destructive", title: "Couldn't create sprint", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  updateSprint: async (id, payload) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/sprints/${id}`, { method: "PUT", headers, body: JSON.stringify(payload) });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ sprints: state.sprints.map((s) => (s._id === id ? json.data : s)) }));
        return json.data;
      }
      toast({ variant: "destructive", title: "Couldn't update sprint", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  startSprint: async (id) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/sprints/${id}/start`, { method: "POST", headers });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ sprints: state.sprints.map((s) => (s._id === id ? json.data : s)) }));
        return { sprint: json.data, warning: json.warning };
      }
      toast({ variant: "destructive", title: "Couldn't start sprint", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  completeSprint: async (id, moveIncompleteTo) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/sprints/${id}/complete`, {
        method: "POST",
        headers,
        body: JSON.stringify({ moveIncompleteTo }),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ sprints: state.sprints.map((s) => (s._id === id ? json.data : s)) }));
        await get().fetchTasks();
        return json.data;
      }
      toast({ variant: "destructive", title: "Couldn't complete sprint", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  deleteSprint: async (id) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/sprints/${id}`, { method: "DELETE", headers });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ sprints: state.sprints.filter((s) => s._id !== id) }));
        await get().fetchTasks();
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchMilestones: async (opts) => {
    // Captured so a response for a workspace the user already switched away
    // from (or a slow live-sync refetch) never overwrites the current one.
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${pid}/milestones`, { headers });
      const json = await res.json();
      if (get().projectId !== pid) return;
      if (json.success) set({ milestones: json.data });
    } catch (err) {
      console.error(err);
    }
  },

  createMilestone: async (payload) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${get().projectId}/milestones`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ milestones: [...state.milestones, json.data] }));
        return json.data;
      }
      toast({ variant: "destructive", title: "Couldn't create milestone", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  updateMilestone: async (id, payload) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/milestones/${id}`, { method: "PUT", headers, body: JSON.stringify(payload) });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ milestones: state.milestones.map((m) => (m._id === id ? json.data : m)) }));
        return json.data;
      }
      toast({ variant: "destructive", title: "Couldn't update milestone", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  deleteMilestone: async (id) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/milestones/${id}`, { method: "DELETE", headers });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ milestones: state.milestones.filter((m) => m._id !== id) }));
        await get().fetchTasks();
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  reorderMilestones: async (order) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${get().projectId}/milestones/reorder`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ order }),
      });
      const json = await res.json();
      if (json.success) set({ milestones: json.data });
    } catch (err) {
      console.error(err);
    }
  },

  fetchBoardColumns: async (opts) => {
    // Captured so a response for a workspace the user already switched away
    // from (or a slow live-sync refetch) never overwrites the current one.
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${pid}/board/columns`, { headers });
      const json = await res.json();
      if (get().projectId !== pid) return;
      if (json.success) set({ boardColumns: json.data });
    } catch (err) {
      console.error(err);
    }
  },

  createBoardColumn: async (payload) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${get().projectId}/board/columns`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ boardColumns: [...state.boardColumns, json.data] }));
        return json.data;
      }
      toast({ variant: "destructive", title: "Couldn't add workflow stage", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  updateBoardColumn: async (id, payload) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/board/columns/${id}`, { method: "PUT", headers, body: JSON.stringify(payload) });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ boardColumns: state.boardColumns.map((c) => (c._id === id ? json.data : c)) }));
        return json.data;
      }
      toast({ variant: "destructive", title: "Couldn't update workflow stage", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  reorderBoardColumns: async (order) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${get().projectId}/board/columns/reorder`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ order }),
      });
      const json = await res.json();
      if (json.success) set({ boardColumns: json.data });
    } catch (err) {
      console.error(err);
    }
  },

  archiveBoardColumn: async (id, targetColumnId) => {
    try {
      const headers = await getPmxHeaders();
      const qs = targetColumnId ? `?targetColumnId=${targetColumnId}` : "";
      const res = await fetch(`${API_URL}/pmx/board/columns/${id}${qs}`, { method: "DELETE", headers });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ boardColumns: state.boardColumns.filter((c) => c._id !== id) }));
        await get().fetchTasks();
        return { ok: true };
      }
      if (json.code === "target_required") return { ok: false, needsTarget: true, taskCount: json.taskCount };
      toast({ variant: "destructive", title: "Couldn't archive workflow stage", description: json.error });
      return { ok: false };
    } catch (err) {
      console.error(err);
      return { ok: false };
    }
  },

  bulkUpdateTasks: async (taskIds, patch) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${get().projectId}/board/tasks/bulk-update`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ taskIds, patch }),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({
          tasks: state.tasks.map((t) => {
            const updated = json.data.tasks.find((u: PmxExecutionTask) => u._id === t._id);
            return updated || t;
          }),
        }));
        return true;
      }
      toast({ variant: "destructive", title: "Couldn't update tasks", description: json.error });
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchHistory: async () => {
    set((state) => ({ loading: { ...state.loading, history: true } }));
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/history?projectId=${get().projectId}`, { headers });
      const json = await res.json();
      if (json.success) set({ history: json.data });
    } catch (err) {
      console.error(err);
    } finally {
      set((state) => ({ loading: { ...state.loading, history: false } }));
    }
  },

  fetchAll: async (opts) => {
    const s = get();
    const core = [
      opts?.skipWorkspaces ? null : s.fetchWorkspaces(),
      s.fetchInputs(),
      s.fetchUnderstanding(),
    ];
    // Ops lists. Wire never reads these on first paint, so there they wait
    // until the core lands, or extra requests queue ahead of the chat itself.
    const secondary = () =>
      Promise.all([s.fetchTasks(), s.fetchHistory(), s.fetchSprints(), s.fetchMilestones(), s.fetchBoardColumns()]);
    const onWire = typeof window !== "undefined" && /^\/pmx\/(?:[^/]+\/)?wire(\/|$)/.test(window.location.pathname);
    if (!onWire) {
      await Promise.all([...core, secondary()]);
      return;
    }
    await Promise.all(core);
    setTimeout(() => { void secondary(); }, 800);
  },

  deleteProject: async (projectId) => {
    const id = projectId || get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers
      });
      const json = await res.json();
      if (json.success) {
        set({
          inputs: [],
          understanding: null,
          problems: [],
          tasks: [],
          history: [],
        });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  leaveWorkspace: async (projectId) => {
    leavingIds.add(projectId);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(projectId)}/members/me`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (!json.success) return json.error || "Couldn't leave the workspace.";
      get().forgetWorkspace(projectId);
      return null;
    } catch (err) {
      console.error(err);
      return "Couldn't leave the workspace.";
    } finally {
      leavingIds.delete(projectId);
    }
  },

  forgetWorkspace: (projectId) => {
    const workspaces = get().workspaces.filter((w) => w.projectId !== projectId);
    const tabs = get().openTabIds.filter((id) => id !== projectId);
    saveOpenTabs(tabs);
    set({ workspaces, openTabIds: tabs });
    if (get().projectId === projectId) {
      // Prefer another open tab, then any remaining workspace. With none
      // left, PmxLayout sees an empty list and routes to onboarding.
      const next = tabs[tabs.length - 1] || workspaces[0]?.projectId;
      if (next) get().setProjectId(next);
      else get().startFreshWorkspace();
    }
    get().fetchWorkspaces();
  },

  fetchMembers: async (opts) => {
    // Captured so a response for a workspace the user already switched away
    // from (or a slow live-sync refetch) never overwrites the current one.
    const pid = get().projectId;
    if (!opts?.silent) set({ membersLoading: true });
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/members`, { headers });
      const json = await res.json();
      if (get().projectId !== pid) return;
      if (json.success) set({ members: json.data });
    } catch (err) {
      console.error(err);
    } finally {
      if (!opts?.silent) set({ membersLoading: false });
    }
  },

  changeMemberRole: async (memberId, role) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/members/${memberId}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ role }),
      });
      const json = await res.json();
      if (!json.success) return false;
      await get().fetchMembers();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  removeMember: async (memberId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/members/${memberId}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (!json.success) return false;
      await get().fetchMembers();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  setNotifyByEmail: async (notifyByEmail) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/members/me/notify-pref`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ notifyByEmail }),
      });
      const json = await res.json();
      if (!json.success) return false;
      await get().fetchMembers();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchNotifications: async (opts) => {
    // Captured so a response for a workspace the user already switched away
    // from (or a slow live-sync refetch) never overwrites the current one.
    const pid = get().projectId;
    try {
      const res = await authedFetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/notifications`);
      const json = await res.json();
      if (get().projectId !== pid) return;
      if (json.success) set({ notifications: json.data, notificationsUnreadCount: json.meta?.unreadCount ?? 0 });
    } catch (err) {
      console.error(err);
    }
  },

  markNotificationRead: async (notifId) => {
    try {
      const headers = await getPmxHeaders();
      await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/notifications/${notifId}/read`, {
        method: "PATCH",
        headers,
      });
      set((state) => ({
        notifications: state.notifications.map((n) => (n._id === notifId ? { ...n, read: true } : n)),
        notificationsUnreadCount: Math.max(0, state.notificationsUnreadCount - 1),
      }));
    } catch (err) {
      console.error(err);
    }
  },

  markAllNotificationsRead: async () => {
    try {
      const headers = await getPmxHeaders();
      await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/notifications/read-all`, {
        method: "PATCH",
        headers,
      });
      set((state) => ({
        notifications: state.notifications.map((n) => ({ ...n, read: true })),
        notificationsUnreadCount: 0,
      }));
    } catch (err) {
      console.error(err);
    }
  },

  assignFormSubmission: async (formId, opts) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/forms/${formId}/assign`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(opts),
      });
      const json = await res.json();
      return !!json.success;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchTeams: async (opts) => {
    // Captured so a response for a workspace the user already switched away
    // from (or a slow live-sync refetch) never overwrites the current one.
    const pid = get().projectId;
    if (!opts?.silent) set({ teamsLoading: true });
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/teams`, { headers });
      const json = await res.json();
      if (get().projectId !== pid) return;
      if (json.success) set({ teams: json.data });
    } catch (err) {
      console.error(err);
    } finally {
      if (!opts?.silent) set({ teamsLoading: false });
    }
  },

  createTeam: async ({ name, description }) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/teams`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name, description }),
      });
      const json = await res.json();
      if (!json.success) return false;
      await get().fetchTeams();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  updateTeam: async (teamId, opts) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/teams/${teamId}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(opts),
      });
      const json = await res.json();
      if (!json.success) return false;
      await get().fetchTeams();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  deleteTeam: async (teamId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/teams/${teamId}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (!json.success) return false;
      await get().fetchTeams();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchAllWork: async () => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/all-work`, { headers });
      const json = await res.json();
      return json.success ? json.data : [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  fetchInviteCodes: async () => {
    set({ inviteCodesLoading: true });
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/invite-codes`, { headers });
      const json = await res.json();
      if (json.success) set({ inviteCodes: json.data });
    } catch (err) {
      console.error(err);
    } finally {
      set({ inviteCodesLoading: false });
    }
  },

  createInviteCode: async ({ role, label, expiresAt, maxUses }) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/invite-codes`, {
        method: "POST",
        headers,
        body: JSON.stringify({ role, label, expiresAt, maxUses }),
      });
      const json = await res.json();
      if (!json.success) {
        toast({ variant: "destructive", title: "Couldn't create invite code", description: json.error });
        return null;
      }
      set({ lastCreatedCode: { codeId: json.data._id, plaintext: json.data.code } });
      await get().fetchInviteCodes();
      return json.data.code as string;
    } catch (err) {
      console.error(err);
      toast({ variant: "destructive", title: "Couldn't create invite code — check your connection" });
      return null;
    }
  },

  revokeInviteCodeById: async (codeId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/invite-codes/${codeId}/revoke`, {
        method: "POST",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        if (get().lastCreatedCode?.codeId === codeId) set({ lastCreatedCode: null });
        await get().fetchInviteCodes();
      }
    } catch (err) {
      console.error(err);
    }
  },

  resolveInviteCode: async (code) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/invite-codes/resolve`, {
        method: "POST",
        headers,
        body: JSON.stringify({ code }),
      });
      const json = await res.json();
      return json.success ? json.data : null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  acceptInviteCode: async (code) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/invite-codes/accept`, {
        method: "POST",
        headers,
        body: JSON.stringify({ code }),
      });
      const json = await res.json();
      if (!json.success) return null;
      get().setProjectId(json.data.projectId);
      return json.data;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  fetchEmailInvites: async () => {
    set({ emailInvitesLoading: true });
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/invites/email`, { headers });
      const json = await res.json();
      if (json.success) set({ emailInvites: json.data });
    } catch (err) {
      console.error(err);
    } finally {
      set({ emailInvitesLoading: false });
    }
  },

  sendEmailInvites: async ({ emails, role, projectId }) => {
    try {
      const targetProjectId = projectId || get().projectId;
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(targetProjectId)}/invites/email`, {
        method: "POST",
        headers,
        body: JSON.stringify({ emails, role }),
      });
      const json = await res.json();
      if (!json.success) {
        toast({ variant: "destructive", title: "Couldn't send invitations", description: json.error });
        return null;
      }
      if (targetProjectId === get().projectId) {
        await get().fetchEmailInvites();
      }
      return json.data as PmxEmailInviteSendResult[];
    } catch (err) {
      console.error(err);
      toast({ variant: "destructive", title: "Couldn't send invitations — check your connection" });
      return null;
    }
  },

  resendEmailInvite: async (inviteId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/invites/email/${inviteId}/resend`, {
        method: "POST",
        headers,
      });
      const json = await res.json();
      return !!json.success;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  revokeEmailInviteById: async (inviteId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(get().projectId)}/invites/email/${inviteId}/revoke`, {
        method: "POST",
        headers,
      });
      const json = await res.json();
      if (json.success) await get().fetchEmailInvites();
    } catch (err) {
      console.error(err);
    }
  },

  resolveEmailInvite: async (token) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/invites/email/resolve/${token}`, { headers });
      const json = await res.json();
      return json.success ? json.data : null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  acceptEmailInvite: async (token) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/invites/email/accept/${token}`, { method: "POST", headers });
      const json = await res.json();
      if (!json.success) return null;
      get().setProjectId(json.data.projectId);
      return json.data;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  fetchPendingInvitesForMe: async () => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/invites/email/pending-for-me`, { headers });
      const json = await res.json();
      return json.success ? json.data : [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  acceptInvite: async (token) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/invite/${token}/accept`, { method: "POST", headers });
      const json = await res.json();
      if (!json.success) return null;
      get().setProjectId(json.data.projectId);
      return json.data;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  // ── Phase 2 Store Implementations ────────────────────────────────────────
  customFields: [],
  customStatuses: [],
  templates: [],
  workflows: [],
  savedFilters: [],
  releases: [],
  boards: [],
  activeBoardId: null,
  dashboards: [],
  automationRules: [],
  automationRuns: [],
  automationTemplates: [],
  automationUsage: null,
  features: [],
  insights: [],
  objectives: [],
  portal: null,

  fetchCustomFields: async () => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/fields`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ customFields: json.data || [] });
        return json.data;
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createCustomField: async (field) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/fields`, {
        method: "POST",
        headers,
        body: JSON.stringify(field),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ customFields: [...state.customFields, json.data] }));
        toast({ title: "Custom field created" });
        return json.data;
      }
      toast({ variant: "destructive", title: "Could not create field", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  updateCustomField: async (id, patch) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/fields/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ customFields: state.customFields.map((f) => (f._id === id ? json.data : f)) }));
        toast({ title: "Field updated" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  deleteCustomField: async (id) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/fields/${id}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ customFields: state.customFields.filter((f) => f._id !== id) }));
        toast({ title: "Field deleted" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchCustomStatuses: async () => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/statuses`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ customStatuses: json.data || [] });
        return json.data;
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createCustomStatus: async (status) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/statuses`, {
        method: "POST",
        headers,
        body: JSON.stringify(status),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ customStatuses: [...state.customStatuses, json.data] }));
        toast({ title: "Custom status created" });
        return json.data;
      }
      toast({ variant: "destructive", title: "Could not create status", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  updateCustomStatus: async (id, patch) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/statuses/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ customStatuses: state.customStatuses.map((s) => (s._id === id ? json.data : s)) }));
        toast({ title: "Status updated" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  deleteCustomStatus: async (id) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/statuses/${id}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ customStatuses: state.customStatuses.filter((s) => s._id !== id) }));
        toast({ title: "Status deleted" });
        return true;
      }
      toast({ variant: "destructive", title: "Error deleting status", description: json.error });
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchWorkflows: async () => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/workflows`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ workflows: json.data || [] });
        return json.data;
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  saveWorkflow: async (issueType, transitions) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/workflows`, {
        method: "POST",
        headers,
        body: JSON.stringify({ issueType, transitions }),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({
          workflows: [...state.workflows.filter((w) => w.issueType !== issueType), json.data],
        }));
        toast({ title: "Workflow saved" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchSavedFilters: async () => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/filters`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ savedFilters: json.data || [] });
        return json.data;
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createSavedFilter: async (filter) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/filters`, {
        method: "POST",
        headers,
        body: JSON.stringify(filter),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ savedFilters: [json.data, ...state.savedFilters] }));
        toast({ title: "Filter saved" });
        return json.data;
      }
      toast({ variant: "destructive", title: "Could not save filter", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  deleteSavedFilter: async (id) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/filters/${id}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ savedFilters: state.savedFilters.filter((f) => f._id !== id) }));
        toast({ title: "Filter deleted" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  runOpsSearch: async (query) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/search?q=${encodeURIComponent(query)}`, { headers });
      const json = await res.json();
      if (json.success) {
        return json.data || [];
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  fetchTaskWorklogs: async (taskId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/worklogs`, { headers });
      const json = await res.json();
      if (json.success) return json.data || [];
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  addTaskWorklog: async (taskId, worklog) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/worklogs`, {
        method: "POST",
        headers,
        body: JSON.stringify(worklog),
      });
      const json = await res.json();
      if (json.success) {
        // Refresh tasks to get updated timeSpentMin
        void get().fetchTasks({ silent: true });
        toast({ title: "Work logged" });
        return json.data;
      }
      toast({ variant: "destructive", title: "Error logging work", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  deleteTaskWorklog: async (taskId, worklogId) => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/worklogs/${worklogId}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        void get().fetchTasks({ silent: true });
        toast({ title: "Worklog deleted" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchTimeReports: async () => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/time-reports`, { headers });
      const json = await res.json();
      return json.success ? json.data : null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  fetchReleases: async () => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/releases`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ releases: json.data || [] });
        return json.data;
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createRelease: async (rel) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/releases`, {
        method: "POST",
        headers,
        body: JSON.stringify(rel),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ releases: [json.data, ...state.releases] }));
        toast({ title: "Release created" });
        return json.data;
      }
      toast({ variant: "destructive", title: "Could not create release", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  updateRelease: async (id, patch) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/releases/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ releases: state.releases.map((r) => (r._id === id ? json.data : r)) }));
        toast({ title: "Release updated" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  generateReleaseNotes: async (id) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/releases/${id}/release-notes`, {
        method: "POST",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        const notes = json.data?.releaseNotes || "";
        set((state) => ({
          releases: state.releases.map((r) => (r._id === id ? { ...r, releaseNotes: notes } : r)),
        }));
        toast({ title: "Release notes generated" });
        return notes;
      }
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  fetchBoards: async () => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/boards`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ boards: json.data || [] });
        return json.data;
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createBoard: async (board) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/boards`, {
        method: "POST",
        headers,
        body: JSON.stringify(board),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ boards: [...state.boards, json.data] }));
        toast({ title: "Board created" });
        return json.data;
      }
      toast({ variant: "destructive", title: "Could not create board", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  deleteBoard: async (id) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/boards/${id}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({
          boards: state.boards.filter((b) => b._id !== id),
          activeBoardId: state.activeBoardId === id ? null : state.activeBoardId,
        }));
        toast({ title: "Board deleted" });
        return true;
      }
      toast({ variant: "destructive", title: "Could not delete board", description: json.error });
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchReport: async (kind, params = {}) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const queryStr = new URLSearchParams(params).toString();
      const url = `${API_URL}/pmx/projects/${encodeURIComponent(pid)}/reports/${encodeURIComponent(kind)}${queryStr ? `?${queryStr}` : ""}`;
      const res = await fetch(url, { headers });
      const json = await res.json();
      return json.success ? json.data : null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  fetchDashboards: async () => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/dashboards`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ dashboards: json.data || [] });
        return json.data;
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createDashboard: async (dash) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/dashboards`, {
        method: "POST",
        headers,
        body: JSON.stringify(dash),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ dashboards: [...state.dashboards, json.data] }));
        toast({ title: "Dashboard created" });
        return json.data;
      }
      toast({ variant: "destructive", title: "Could not create dashboard", description: json.error });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  updateDashboard: async (id, patch) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/dashboards/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ dashboards: state.dashboards.map((d) => (d._id === id ? json.data : d)) }));
        toast({ title: "Dashboard updated" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  deleteDashboard: async (id) => {
    const pid = get().projectId;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/dashboards/${id}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({ dashboards: state.dashboards.filter((d) => d._id !== id) }));
        toast({ title: "Dashboard deleted" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchAutomationRules: async () => {
    const pid = get().projectId;
    if (!pid) return [];
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/automations`, { headers });
      const json = await res.json();
      if (json.success) {
        set({
          automationRules: json.data || json.rules || [],
          automationUsage: json.usage || null,
        });
        return json.data || json.rules || [];
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createAutomationRule: async (rule) => {
    const pid = get().projectId;
    if (!pid) return null;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/automations`, {
        method: "POST",
        headers,
        body: JSON.stringify(rule),
      });
      const json = await res.json();
      const createdRule = json.data || json.rule;
      if (json.success && createdRule) {
        set((state) => ({ automationRules: [createdRule, ...state.automationRules] }));
        toast({ title: "Automation rule created" });
        return createdRule;
      } else {
        toast({ title: "Failed to create automation rule", description: json.error, variant: "destructive" });
        return null;
      }
    } catch (err) {
      console.error(err);
      toast({ title: "Failed to create automation rule", variant: "destructive" });
      return null;
    }
  },

  updateAutomationRule: async (id, patch) => {
    const pid = get().projectId;
    if (!pid) return false;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/automations/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      const updatedRule = json.data || json.rule;
      if (json.success && updatedRule) {
        set((state) => ({
          automationRules: state.automationRules.map((r) => (r._id === id ? updatedRule : r)),
        }));
        toast({ title: "Automation rule updated" });
        return true;
      }
      toast({ title: "Failed to update rule", description: json.error, variant: "destructive" });
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  deleteAutomationRule: async (id) => {
    const pid = get().projectId;
    if (!pid) return false;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/automations/${id}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({
          automationRules: state.automationRules.filter((r) => r._id !== id),
        }));
        toast({ title: "Automation rule deleted" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  testTriggerAutomationRule: async (id, taskId) => {
    const pid = get().projectId;
    if (!pid) return null;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/automations/${id}/trigger`, {
        method: "POST",
        headers,
        body: JSON.stringify({ taskId }),
      });
      const json = await res.json();
      if (json.success && json.run) {
        set((state) => ({
          automationRuns: [json.run, ...state.automationRuns],
        }));
        if (json.run.status === "success") {
          toast({ title: "Automation executed successfully" });
        } else if (json.run.status === "skipped") {
          toast({ title: "Automation skipped (conditions not met)", description: json.run.skipReason || json.run.error });
        } else {
          toast({ title: "Automation failed", description: json.run.error, variant: "destructive" });
        }
        return json.run;
      }
      toast({ title: "Trigger failed", description: json.error, variant: "destructive" });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  fetchAutomationRuns: async (ruleId) => {
    const pid = get().projectId;
    if (!pid) return [];
    try {
      const headers = await getPmxHeaders();
      const q = ruleId ? `?ruleId=${encodeURIComponent(ruleId)}` : "";
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/automations/runs${q}`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ automationRuns: json.data || json.runs || [] });
        return json.data || json.runs || [];
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  fetchAutomationTemplates: async () => {
    const pid = get().projectId;
    if (!pid) return [];
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/automations/templates`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ automationTemplates: json.data || json.templates || [] });
        return json.data || json.templates || [];
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  // ── Phase 4 Implementations ──────────────────────────────────────────────
  fetchFeatures: async (params) => {
    const pid = get().projectId;
    if (!pid) return [];
    try {
      const headers = await getPmxHeaders();
      const q = params ? "?" + new URLSearchParams(params).toString() : "";
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/features${q}`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ features: json.features || [] });
        return json.features || [];
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createFeature: async (feat) => {
    const pid = get().projectId;
    if (!pid) return null;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/features`, {
        method: "POST",
        headers,
        body: JSON.stringify(feat),
      });
      const json = await res.json();
      if (json.success && json.feature) {
        set((state) => ({ features: [json.feature, ...state.features] }));
        toast({ title: "Feature created" });
        return json.feature;
      }
      toast({ title: "Failed to create feature", description: json.error, variant: "destructive" });
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  updateFeature: async (id, patch) => {
    const pid = get().projectId;
    if (!pid) return false;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/features/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (json.success && json.feature) {
        set((state) => ({
          features: state.features.map((f) => (f._id === id ? { ...f, ...json.feature } : f)),
        }));
        toast({ title: "Feature updated" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  deleteFeature: async (id) => {
    const pid = get().projectId;
    if (!pid) return false;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/features/${id}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({
          features: state.features.filter((f) => f._id !== id),
        }));
        toast({ title: "Feature deleted" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchInsights: async (params) => {
    const pid = get().projectId;
    if (!pid) return [];
    try {
      const headers = await getPmxHeaders();
      const q = params ? "?" + new URLSearchParams(params).toString() : "";
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/insights${q}`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ insights: json.insights || [] });
        return json.insights || [];
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createInsight: async (insight) => {
    const pid = get().projectId;
    if (!pid) return null;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/insights`, {
        method: "POST",
        headers,
        body: JSON.stringify(insight),
      });
      const json = await res.json();
      if (json.success && json.insight) {
        set((state) => ({ insights: [json.insight, ...state.insights] }));
        toast({ title: "Insight captured" });
        return json.insight;
      }
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  updateInsight: async (id, patch) => {
    const pid = get().projectId;
    if (!pid) return false;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/insights/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (json.success && json.insight) {
        set((state) => ({
          insights: state.insights.map((ins) => (ins._id === id ? { ...ins, ...json.insight } : ins)),
        }));
        toast({ title: "Insight updated" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  deleteInsight: async (id) => {
    const pid = get().projectId;
    if (!pid) return false;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/insights/${id}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({
          insights: state.insights.filter((ins) => ins._id !== id),
        }));
        toast({ title: "Insight removed" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  linkInsightToFeature: async (insightId, featureId, highlight, importance) => {
    const pid = get().projectId;
    if (!pid) return false;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/insights/${insightId}/link`, {
        method: "POST",
        headers,
        body: JSON.stringify({ featureId, highlight, importance }),
      });
      const json = await res.json();
      if (json.success && json.insight) {
        set((state) => ({
          insights: state.insights.map((ins) => (ins._id === insightId ? { ...ins, ...json.insight } : ins)),
        }));
        toast({ title: "Linked to feature successfully" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  suggestFeatureLinks: async (insightId) => {
    const pid = get().projectId;
    if (!pid) return [];
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/insights/${insightId}/suggest-links`, {
        method: "POST",
        headers,
      });
      const json = await res.json();
      return json.success ? json.suggestions || [] : [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  fetchObjectives: async () => {
    const pid = get().projectId;
    if (!pid) return [];
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/objectives`, { headers });
      const json = await res.json();
      if (json.success) {
        set({ objectives: json.objectives || [] });
        return json.objectives || [];
      }
      return [];
    } catch (err) {
      console.error(err);
      return [];
    }
  },

  createObjective: async (obj) => {
    const pid = get().projectId;
    if (!pid) return null;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/objectives`, {
        method: "POST",
        headers,
        body: JSON.stringify(obj),
      });
      const json = await res.json();
      if (json.success && json.objective) {
        set((state) => ({ objectives: [json.objective, ...state.objectives] }));
        toast({ title: "Objective created" });
        return json.objective;
      }
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },

  updateObjective: async (id, patch) => {
    const pid = get().projectId;
    if (!pid) return false;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/objectives/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (json.success && json.objective) {
        set((state) => ({
          objectives: state.objectives.map((o) => (o._id === id ? { ...o, ...json.objective } : o)),
        }));
        toast({ title: "Objective updated" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  deleteObjective: async (id) => {
    const pid = get().projectId;
    if (!pid) return false;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/objectives/${id}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (json.success) {
        set((state) => ({
          objectives: state.objectives.filter((o) => o._id !== id),
        }));
        toast({ title: "Objective deleted" });
        return true;
      }
      return false;
    } catch (err) {
      console.error(err);
      return false;
    }
  },

  fetchPortalConfig: async () => {
    const pid = get().projectId;
    if (!pid) return null;
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${encodeURIComponent(pid)}/portal`, { headers });
      const json = await res.json();
      if (json.success && json.portal) {
        set({ portal: json.portal });
        return json.portal;
      }
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  },
}));
