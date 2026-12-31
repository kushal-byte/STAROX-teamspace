import type { PmxExecutionTask, PmxMilestone, PmxSprint } from "@/lib/pmxStore";
import { addDays, startOfDay } from "./useTimelineScale";

// Work items render as a bar; a task with only a dueDate (no startDate) gets
// a short synthetic width ending at dueDate for RENDERING ONLY — never
// written back, so this never becomes a fake persisted date.
export function taskRange(task: PmxExecutionTask): { start: Date; end: Date } | null {
  if (task.startDate && task.dueDate) return { start: new Date(task.startDate), end: new Date(task.dueDate) };
  if (task.dueDate) return { start: addDays(new Date(task.dueDate), -1), end: new Date(task.dueDate) };
  if (task.startDate) return { start: new Date(task.startDate), end: addDays(new Date(task.startDate), 1) };
  return null;
}

export function isUnscheduled(task: PmxExecutionTask): boolean {
  return !task.dueDate && !task.startDate;
}

export function isOverdue(task: PmxExecutionTask): boolean {
  return !!task.dueDate && task.status !== "done" && new Date(task.dueDate).getTime() < Date.now();
}

export function tasksForMilestone(milestone: PmxMilestone, tasks: PmxExecutionTask[]): PmxExecutionTask[] {
  return tasks.filter((t) => t.milestoneId === milestone._id || (!t.milestoneId && t.milestone === (milestone.legacyName || milestone.name)));
}

export type TimeControl = "today" | "week" | "month" | "quarter";

export function rangeForControl(control: TimeControl, anchor: Date): { start: Date; end: Date } {
  const start = startOfDay(anchor);
  if (control === "today") return { start: addDays(start, -1), end: addDays(start, 6) };
  if (control === "week") return { start, end: addDays(start, 7) };
  if (control === "quarter") return { start, end: addDays(start, 90) };
  return { start, end: addDays(start, 30) };
}

export type QuickFilter = "all" | "my_work" | "milestones" | "releases" | "blocked" | "due_soon" | "unscheduled";

export function matchesQuickFilter(task: PmxExecutionTask, filter: QuickFilter, myUserId?: string): boolean {
  switch (filter) {
    case "my_work":
      return task.assigneeUserId === myUserId;
    case "blocked":
      return !!task.isBlocked;
    case "due_soon": {
      if (!task.dueDate || task.status === "done") return false;
      const days = (new Date(task.dueDate).getTime() - Date.now()) / 86_400_000;
      return days >= 0 && days <= 7;
    }
    case "unscheduled":
      return isUnscheduled(task);
    default:
      return true;
  }
}

export function formatShort(d: Date | string): string {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function sprintForTask(task: PmxExecutionTask, sprints: PmxSprint[]): PmxSprint | null {
  return task.sprintId ? sprints.find((s) => s._id === task.sprintId) || null : null;
}
