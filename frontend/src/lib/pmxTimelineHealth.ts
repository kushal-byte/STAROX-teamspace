import type { PmxExecutionTask, PmxMilestone } from "./pmxStore";
import { isTaskBlocked, isTaskOverdue } from "./pmxExecutionHealth";

export type MilestoneStatus = "Planned" | "On track" | "At risk" | "Blocked" | "Complete";

export const MILESTONE_STATUS_STYLES: Record<MilestoneStatus, { dot: string; text: string }> = {
  Planned: { dot: "bg-muted-foreground/40", text: "text-muted-foreground" },
  "On track": { dot: "bg-sky-400", text: "text-sky-400" },
  "At risk": { dot: "bg-amber-400", text: "text-amber-400" },
  Blocked: { dot: "bg-red-400", text: "text-red-400" },
  Complete: { dot: "bg-emerald-400", text: "text-emerald-400" },
};

// A task is "effectively blocked" for milestone-health purposes if it's
// either explicitly flagged (task.isBlocked, a human decision with a
// reason — Jira's "flagged" pattern) or computed-blocked by an incomplete
// dependency (isTaskBlocked, pmxExecutionHealth.ts's existing formula).
// Combines the human-set flag with the computed dependency-block — reused
// as-is by Ops/Board's card so "blocked" means the same thing everywhere.
export function isEffectivelyBlocked(task: PmxExecutionTask, allTasks: PmxExecutionTask[]): boolean {
  return !!task.isBlocked || isTaskBlocked(task, allTasks);
}

// A blocked task is "critical" to its milestone (escalates the milestone
// from At-risk to Blocked, not just At-risk) if some OTHER task anywhere in
// the project depends on it — i.e. it's not just stalled, it's actively
// holding up other work. This is a deliberate, documented v1 scope line:
// a shallow "is this a dependency for something else" check, not full
// critical-path graph analysis.
function isCriticalBlocker(task: PmxExecutionTask, allTasks: PmxExecutionTask[]): boolean {
  return allTasks.some((t) => t.dependencyTaskIds?.includes(task._id));
}

export interface MilestoneHealth {
  status: MilestoneStatus;
  progressPct: number;
  totalCount: number;
  doneCount: number;
  blockedCount: number;
  atRiskReason?: string;
}

const RISK_WINDOW_DAYS = 7;

export function computeMilestoneHealth(milestone: Pick<PmxMilestone, "targetDate">, tasks: PmxExecutionTask[], allTasks: PmxExecutionTask[]): MilestoneHealth {
  const total = tasks.length;
  const doneCount = tasks.filter((t) => t.status === "done").length;
  const progressPct = total > 0 ? Math.round((doneCount / total) * 100) : 0;

  if (total === 0) return { status: "Planned", progressPct: 0, totalCount: 0, doneCount: 0, blockedCount: 0 };
  if (doneCount === total) return { status: "Complete", progressPct: 100, totalCount: total, doneCount, blockedCount: 0 };

  const nonDone = tasks.filter((t) => t.status !== "done");
  const blocked = nonDone.filter((t) => isEffectivelyBlocked(t, allTasks));
  const blockedCount = blocked.length;

  if (blocked.some((t) => isCriticalBlocker(t, allTasks))) {
    return { status: "Blocked", progressPct, totalCount: total, doneCount, blockedCount, atRiskReason: "A blocked item is holding up other work." };
  }
  if (blockedCount > 0) {
    return { status: "At risk", progressPct, totalCount: total, doneCount, blockedCount, atRiskReason: `${blockedCount} item${blockedCount === 1 ? " is" : "s are"} blocked.` };
  }

  const overdueCount = nonDone.filter((t) => isTaskOverdue(t)).length;
  if (overdueCount > 0) {
    return { status: "At risk", progressPct, totalCount: total, doneCount, blockedCount: 0, atRiskReason: `${overdueCount} item${overdueCount === 1 ? " is" : "s are"} overdue.` };
  }

  if (milestone.targetDate) {
    const daysLeft = Math.ceil((new Date(milestone.targetDate).getTime() - Date.now()) / 86_400_000);
    if (daysLeft <= RISK_WINDOW_DAYS && progressPct < 70) {
      return { status: "At risk", progressPct, totalCount: total, doneCount, blockedCount: 0, atRiskReason: `Target date is ${daysLeft <= 0 ? "past" : `in ${daysLeft}d`} with ${progressPct}% complete.` };
    }
  }

  const started = tasks.some((t) => t.status !== "todo");
  return { status: started ? "On track" : "Planned", progressPct, totalCount: total, doneCount, blockedCount: 0 };
}

// Direct upstream only — for the per-task "cannot start until X" label.
export function getDirectBlockers(task: PmxExecutionTask, allTasks: PmxExecutionTask[]): PmxExecutionTask[] {
  if (!task.dependencyTaskIds?.length) return [];
  const byId = new Map(allTasks.map((t) => [t._id, t]));
  return task.dependencyTaskIds.map((id) => byId.get(id)).filter((t): t is PmxExecutionTask => !!t && t.status !== "done");
}

// Bounded DFS (depth-capped, cycle-safe by construction) checking whether
// adding `newDepId` as a dependency of `taskId` would create a cycle — i.e.
// whether newDepId's own dependency chain already reaches back to taskId.
export function wouldCreateCycle(taskId: string, newDepId: string, allTasks: PmxExecutionTask[], depth = 50): boolean {
  if (taskId === newDepId) return true;
  const byId = new Map(allTasks.map((t) => [t._id, t]));
  const visited = new Set<string>();
  const walk = (currentId: string, remaining: number): boolean => {
    if (remaining <= 0 || visited.has(currentId)) return false;
    visited.add(currentId);
    const current = byId.get(currentId);
    if (!current) return false;
    for (const depId of current.dependencyTaskIds || []) {
      if (depId === taskId) return true;
      if (walk(depId, remaining - 1)) return true;
    }
    return false;
  };
  return walk(newDepId, depth);
}
