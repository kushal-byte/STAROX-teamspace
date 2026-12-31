import { Response, NextFunction } from "express";
import { WorkspaceScopedRequest, WorkspaceRole } from "./middleware/workspaceAccess";
import { IPmxTeam } from "../../models/Pmx";

// Centralized capability checks — every protected action in PMX should read
// its permission from here rather than inlining a role comparison at the
// call site. These are pure functions of a role; the actual enforcement
// happens via requireCapability() below, chained after requireWorkspaceAccess
// (which resolves and attaches req.workspaceRole).

export function canManageWorkspace(role: WorkspaceRole | null): boolean {
  return role === "owner" || role === "admin";
}

export function canLeadWork(role: WorkspaceRole | null): boolean {
  return role === "owner" || role === "admin" || role === "product_manager";
}

// ── Team-scoped capabilities — take the actual PmxTeam doc, not just a
// role, since leadership is per-team membership, independent of a person's
// global workspace role (see PmxTeamModel). Owner/Admin always pass,
// matching their "global privilege" principle everywhere else.

export function isTeamLead(userId: string, team: Pick<IPmxTeam, "leadUserIds">): boolean {
  return team.leadUserIds.includes(userId);
}

export function isTeamMember(userId: string, team: Pick<IPmxTeam, "memberUserIds" | "leadUserIds">): boolean {
  return team.memberUserIds.includes(userId) || team.leadUserIds.includes(userId);
}

// Deliberately narrow: this gates only the *assignment* mutation (setting/
// changing a task's assigneeUserId, and the forms-assign route) — not
// general task editing (status/priority/comments stay under the existing
// canWrite rank check, unchanged).
export function canManageTeamWork(role: WorkspaceRole | null, userId: string, team: Pick<IPmxTeam, "leadUserIds">): boolean {
  if (role === "owner" || role === "admin") return true;
  return isTeamLead(userId, team);
}

// Express middleware factory — chain AFTER requireWorkspaceAccess(...) on a
// route so req.workspaceRole is already populated. 403s if the resolved role
// doesn't satisfy the given capability predicate.
export function requireCapability(check: (role: WorkspaceRole | null) => boolean) {
  return (req: WorkspaceScopedRequest, res: Response, next: NextFunction) => {
    if (!check(req.workspaceRole ?? null)) {
      return res.status(403).json({ success: false, error: "You do not have access to this." });
    }
    next();
  };
}
