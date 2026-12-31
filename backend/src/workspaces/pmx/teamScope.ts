import { PmxTeamModel, PmxWorkspaceMemberModel, DEFAULT_TEAM_ROLE, IPmxTeam } from "../../models/Pmx";
import { WorkspaceRole } from "./middleware/workspaceAccess";
import { canLeadWork } from "./permissions";

// One-time, self-healing bootstrap: a workspace that already has role-
// assigned members but predates the Team feature has zero PmxTeam rows —
// without this, team-scoped filtering would show non-PM-tier roles nothing
// at all the first time they load a team-scoped view.
export async function ensureDefaultTeamsExist(projectId: string, actorUserId: string): Promise<void> {
  const any = await PmxTeamModel.exists({ projectId });
  if (any) return;
  await Promise.all(Object.keys(DEFAULT_TEAM_ROLE).map((dept) => findOrCreateDefaultTeam(projectId, dept, actorUserId)));
}

// Find-or-create the PmxTeam row matching a `department` tag (e.g. a
// generated task's department, or one of DEFAULT_TEAM_ROLE's keys), so
// every generated task gets a real, assignable teamId — not just the
// free-text department string. Departments with no natural role (DevOps,
// Security, Customer Success, Product, Leadership) still get a team row
// (so teamId is never left unset), just with an empty roster until an
// Owner/Admin staffs it.
export async function findOrCreateDefaultTeam(projectId: string, department: string, userId: string): Promise<string> {
  const existing = await PmxTeamModel.findOne({ projectId, name: department });
  if (existing) return (existing._id as any).toString();

  const role = DEFAULT_TEAM_ROLE[department];
  const memberUserIds = role
    ? (await PmxWorkspaceMemberModel.find({ projectId, role }, { userId: 1 })).map((m) => m.userId)
    : [];

  const created = await PmxTeamModel.create({
    projectId,
    name: department,
    isDefault: !!role,
    leadUserIds: [],
    memberUserIds,
    createdBy: userId,
  });
  return (created._id as any).toString();
}

export async function getUserTeams(projectId: string, userId: string): Promise<IPmxTeam[]> {
  await ensureDefaultTeamsExist(projectId, userId);
  return PmxTeamModel.find({ projectId, $or: [{ memberUserIds: userId }, { leadUserIds: userId }] });
}

// The one, shared team-scope predicate for PmxExecutionTaskModel queries —
// used by GET /tasks (pmx.ts) and every team-sensitive query in
// development.ts (resolveCrossLinks, buildSignalsContext, and the new
// Development routes), so "what tasks can this person see" is answered the
// same way everywhere rather than re-derived per call site. Owner/Admin/PM
// (canLeadWork-tier) get no filter — `{}`, meaning "see everything," matching
// their existing global-visibility principle. Everyone else is restricted
// to tasks belonging to a team they're on, with a department-name fallback
// for legacy tasks with no teamId.
export async function buildTeamScopedTaskFilter(projectId: string, role: WorkspaceRole | null, userId: string): Promise<Record<string, any>> {
  if (canLeadWork(role)) return {};
  const myTeams = await getUserTeams(projectId, userId);
  const myTeamIds = myTeams.map((t) => (t._id as any).toString());
  const myTeamNames = myTeams.map((t) => t.name);
  return {
    $or: [
      { teamId: { $in: myTeamIds } },
      { teamId: { $in: [null, undefined] }, department: { $in: myTeamNames } },
    ],
  };
}
