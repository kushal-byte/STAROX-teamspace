import type { PmxBoardColumn, PmxExecutionTask } from "@/lib/pmxStore";

export function tasksForColumn(column: PmxBoardColumn, tasks: PmxExecutionTask[]): PmxExecutionTask[] {
  return tasks
    .filter((t) => (t.columnId ? t.columnId === column._id : t.status === column.category))
    .sort((a, b) => (a.boardRank ?? 0) - (b.boardRank ?? 0));
}

export const COLUMN_COLOR_STYLES: Record<string, { dot: string; text: string }> = {
  neutral: { dot: "bg-zinc-500", text: "text-muted-foreground" },
  blue: { dot: "bg-blue-400", text: "text-blue-400" },
  purple: { dot: "bg-purple-400", text: "text-purple-400" },
  green: { dot: "bg-emerald-400", text: "text-emerald-400" },
};

export function isOverWipLimit(column: PmxBoardColumn, count: number): boolean {
  return typeof column.wipLimit === "number" && column.wipLimit > 0 && count >= column.wipLimit;
}

export type GroupBy = "none" | "team" | "assignee" | "epic" | "priority" | "label" | "department" | "source" | "milestone";

// Client-side-only reshuffle for swimlane rows — never touches status/columnId.
export function groupTasks(
  tasks: PmxExecutionTask[],
  groupBy: GroupBy,
  members: { userId: string; name: string }[] = [],
  allTasks: PmxExecutionTask[] = []
): Array<{ key: string; label: string; tasks: PmxExecutionTask[] }> {
  if (groupBy === "none") return [{ key: "all", label: "All Work", tasks }];
  const buckets = new Map<string, { label: string; tasks: PmxExecutionTask[] }>();

  const memberMap = new Map(members.map((m) => [m.userId, m.name]));
  const taskMap = new Map(allTasks.map((t) => [t._id, t]));

  for (const t of tasks) {
    if (groupBy === "label") {
      const labels = (t.labels && t.labels.length > 0) ? t.labels : ["No label"];
      for (const lbl of labels) {
        if (!buckets.has(lbl)) buckets.set(lbl, { label: `Label: ${lbl}`, tasks: [] });
        buckets.get(lbl)!.tasks.push(t);
      }
      continue;
    }

    let key = "other";
    let label = "Other";

    switch (groupBy) {
      case "assignee": {
        key = t.assigneeUserId || "unassigned";
        label = t.assigneeUserId ? (memberMap.get(t.assigneeUserId) || "Unknown User") : "Unassigned";
        break;
      }
      case "epic": {
        const parent = t.parentId ? taskMap.get(t.parentId) : null;
        key = parent ? parent._id : "no_epic";
        label = parent ? (parent.title ? `Epic: ${parent.title}` : `Epic: ${parent.key}`) : "No Epic";
        break;
      }
      case "priority": {
        key = t.priority || "medium";
        label = `Priority: ${key.toUpperCase()}`;
        break;
      }
      case "team": {
        key = t.teamId || t.department || "no_team";
        label = t.teamId || t.department || "No Team";
        break;
      }
      case "department": {
        key = t.department || "unassigned";
        label = t.department ? `Department: ${t.department}` : "No Department";
        break;
      }
      case "milestone": {
        key = t.milestone || "no_milestone";
        label = t.milestone ? `Milestone: ${t.milestone}` : "No Milestone";
        break;
      }
      default:
        key = "all";
        label = "All Work";
    }

    if (!buckets.has(key)) buckets.set(key, { label, tasks: [] });
    buckets.get(key)!.tasks.push(t);
  }

  return Array.from(buckets.entries()).map(([key, data]) => ({
    key,
    label: data.label,
    tasks: data.tasks,
  }));
}
