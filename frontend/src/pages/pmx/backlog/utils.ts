import type { PmxExecutionTask } from "@/lib/pmxStore";

export { formatShortDate, formatRelativeTime, formatDateTime } from "../sources/utils";

// Midpoint rank for a drag-drop landing between two rows. `null` sentinels
// mean "top of list" / "bottom of list". The server re-spaces the whole
// group if this ever lands too close to a neighbor to stay useful.
export function midpointRank(before: number | null, after: number | null): number {
  if (before === null && after === null) return 1000;
  if (before === null) return after! / 2;
  if (after === null) return before + 1000;
  return (before + after) / 2;
}

export function sumStoryPoints(tasks: PmxExecutionTask[]): number {
  return tasks.reduce((sum, t) => sum + (t.storyPoints || 0), 0);
}

// Top-level issues (rank-ordered, draggable) each paired with their direct
// children (subtasks or, for an epic, its stories/tasks/bugs) — rendered
// nested/indented but not independently draggable in the row list (their
// full editing lives in the parent's detail drawer, per the 2-level cap).
export function groupIssuesForDisplay(tasks: PmxExecutionTask[]): Array<{ task: PmxExecutionTask; children: PmxExecutionTask[] }> {
  const byParent = new Map<string, PmxExecutionTask[]>();
  for (const t of tasks) {
    if (!t.parentId) continue;
    if (!byParent.has(t.parentId)) byParent.set(t.parentId, []);
    byParent.get(t.parentId)!.push(t);
  }
  return tasks
    .filter((t) => !t.parentId)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .map((task) => ({ task, children: byParent.get(task._id) || [] }));
}

export const PRIORITY_ORDER = ["highest", "high", "medium", "low", "lowest"] as const;
export const PRIORITY_META: Record<string, { label: string; color: string }> = {
  highest: { label: "Highest", color: "text-red-400 bg-red-500/10 border-red-500/20" },
  high: { label: "High", color: "text-orange-400 bg-orange-500/10 border-orange-500/20" },
  medium: { label: "Medium", color: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
  low: { label: "Low", color: "text-sky-400 bg-sky-500/10 border-sky-500/20" },
  lowest: { label: "Lowest", color: "text-muted-foreground bg-muted/20 border-border/30" },
};

// NOTE: intentionally shows only the 4 legacy status labels, not any custom
// Ops/Board workflow columns — Backlog's own status editor is deliberately
// scoped to the always-correct `status` field, not per-project column data
// it doesn't otherwise fetch. See board/BoardShell.tsx's own column model.
export const STATUS_META: Record<string, { label: string; dot: string }> = {
  todo: { label: "To do", dot: "bg-zinc-500" },
  in_progress: { label: "In progress", dot: "bg-blue-400" },
  review: { label: "In review", dot: "bg-purple-400" },
  done: { label: "Done", dot: "bg-emerald-400" },
};

export const ISSUE_TYPE_META: Record<string, { label: string }> = {
  epic: { label: "Epic" },
  story: { label: "Story" },
  task: { label: "Task" },
  bug: { label: "Bug" },
  subtask: { label: "Sub-task" },
};
