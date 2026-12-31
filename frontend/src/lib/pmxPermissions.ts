import type { PmxWorkspaceRole, PmxTeam, PmxExecutionTask } from "./pmxStore";

// Mirrors backend/src/workspaces/pmx/permissions.ts. This copy only decides
// what to render — the backend module is what's actually enforced. Keep the
// two in sync by hand (same convention as PMX_ROLE_LABELS already being
// duplicated between frontend and backend).

export function canManageWorkspace(role: PmxWorkspaceRole | null): boolean {
  return role === "owner" || role === "admin";
}

export function canLeadWork(role: PmxWorkspaceRole | null): boolean {
  return role === "owner" || role === "admin" || role === "product_manager";
}

export function canAccessSettings(role: PmxWorkspaceRole | null): boolean {
  return role === "owner" || role === "admin";
}

export function isTeamLead(userId: string | undefined | null, team: Pick<PmxTeam, "leadUserIds">): boolean {
  return !!userId && team.leadUserIds.includes(userId);
}

export function canManageTeamWork(role: PmxWorkspaceRole | null, userId: string | undefined | null, team: Pick<PmxTeam, "leadUserIds">): boolean {
  if (role === "owner" || role === "admin") return true;
  return isTeamLead(userId, team);
}

// Is this user a lead of ANY team? Used to branch a role overview between
// its "lead" and "member" section sets (§32) without a separate page.
export function isLeadOfAnyTeam(userId: string | undefined | null, teams: PmxTeam[]): boolean {
  return !!userId && teams.some((t) => t.leadUserIds.includes(userId));
}

// ── Task status/column movement permission ────────────────────────────────
//
// Mirrors the backend guard added to PUT /tasks/:id for status and columnId
// changes. Owner/Admin can always move any task. For all other roles:
//   - If the task is assigned, only the assignee may move it.
//   - If the task is unassigned, only owner/admin may move it.
//
// This is a UI-only mirror — the backend enforces the same rule and is the
// actual source of truth. Never trust this alone for security.
export function canMoveTask(
  role: PmxWorkspaceRole | null,
  userId: string | undefined | null,
  task: Pick<PmxExecutionTask, "assigneeUserId">
): boolean {
  if (role === "owner" || role === "admin") return true;
  if (!userId) return false;
  // Assigned task: only the assignee may move it
  if (task.assigneeUserId) return task.assigneeUserId === userId;
  // Unassigned task: only owner/admin (covered above) may move it
  return false;
}
