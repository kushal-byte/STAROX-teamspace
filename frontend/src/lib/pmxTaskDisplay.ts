import { Layout, Server, Terminal, Cpu, Award, Zap, Bookmark, Bug, CheckSquare } from "lucide-react";
import { createElement, type ReactElement } from "react";

export function getPriorityStyle(p: string): string {
  if (p === "high") return "text-red-400 bg-red-500/10 border-red-500/20";
  if (p === "medium") return "text-yellow-400 bg-yellow-500/10 border-yellow-500/20";
  return "text-zinc-400 bg-zinc-800 border-zinc-700/50";
}

export function getTypeIcon(type: string): ReactElement {
  switch (type) {
    case "frontend":
      return createElement(Layout, { className: "h-3.5 w-3.5 text-blue-400" });
    case "backend":
      return createElement(Server, { className: "h-3.5 w-3.5 text-green-400" });
    case "infra":
      return createElement(Terminal, { className: "h-3.5 w-3.5 text-purple-400" });
    case "testing":
      return createElement(Cpu, { className: "h-3.5 w-3.5 text-orange-400" });
    case "ux":
      return createElement(Layout, { className: "h-3.5 w-3.5 text-pink-400" });
    default:
      return createElement(Award, { className: "h-3.5 w-3.5 text-muted-foreground" });
  }
}

/**
 * The icon for an issue: its kind (epic, story, task, bug) first, as in Jira,
 * so a bug never looks like a task. Falls back to the discipline icon
 * (frontend/backend/...) for tasks that have no kind.
 */
export function getIssueIcon(task: { issueType?: string | null; type?: string | null }): ReactElement {
  switch (task.issueType) {
    case "epic":
      return createElement(Zap, { className: "h-3.5 w-3.5 text-purple-400", "aria-label": "Epic" });
    case "story":
      return createElement(Bookmark, { className: "h-3.5 w-3.5 text-emerald-400", "aria-label": "Story" });
    case "bug":
      return createElement(Bug, { className: "h-3.5 w-3.5 text-red-400", "aria-label": "Bug" });
    case "task":
      return createElement(CheckSquare, { className: "h-3.5 w-3.5 text-sky-400", "aria-label": "Task" });
    default:
      return getTypeIcon(task.type || "");
  }
}

export function getDiffRing(diffStatus?: "added" | "updated"): string {
  if (diffStatus === "added") return "ring-2 ring-emerald-400/50";
  if (diffStatus === "updated") return "ring-2 ring-amber-400/50";
  return "";
}
