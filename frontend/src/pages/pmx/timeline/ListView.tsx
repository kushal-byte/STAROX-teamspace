import { useState } from "react";
import { cn } from "@/lib/utils";
import type { PmxExecutionTask, PmxWorkspaceMember } from "@/lib/pmxStore";
import { STATUS_META } from "../backlog/utils";

type SortKey = "title" | "status" | "due";

export default function ListView({ tasks, members, onOpenTask }: { tasks: PmxExecutionTask[]; members: PmxWorkspaceMember[]; onOpenTask: (t: PmxExecutionTask) => void }) {
  const [sortKey, setSortKey] = useState<SortKey>("due");

  const sorted = [...tasks].sort((a, b) => {
    if (sortKey === "title") return a.title.localeCompare(b.title);
    if (sortKey === "status") return a.status.localeCompare(b.status);
    return (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
  });

  const th = (key: SortKey, label: string) => (
    <button onClick={() => setSortKey(key)} className={cn("text-left hover:text-foreground transition-colors", sortKey === key && "text-foreground")}>
      {label}
    </button>
  );

  if (tasks.length === 0) return <p className="text-[12px] text-muted-foreground py-8 text-center">No work items to show.</p>;

  // Below sm the fixed columns alone outgrow a phone and squeeze the title
  // column to nothing — drop Owner (it's in the detail drawer) and narrow
  // the rest so the title always gets the remaining width.
  return (
    <div className="rounded-lg border border-border/40 overflow-hidden">
      <div className="grid grid-cols-[minmax(0,1fr)_84px_52px] sm:grid-cols-[minmax(0,1fr)_120px_120px_100px] gap-2 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 border-b border-border/30">
        {th("title", "Work item")}
        {th("status", "Status")}
        <span className="hidden sm:block">Owner</span>
        {th("due", "Due")}
      </div>
      {sorted.map((t) => {
        const assignee = t.assigneeUserId ? members.find((m) => m.userId === t.assigneeUserId) : null;
        const statusMeta = STATUS_META[t.status] || STATUS_META.todo;
        return (
          <button key={t._id} onClick={() => onOpenTask(t)} className="w-full grid grid-cols-[minmax(0,1fr)_84px_52px] sm:grid-cols-[minmax(0,1fr)_120px_120px_100px] gap-2 px-3 py-2 border-b border-border/20 last:border-0 hover:bg-muted/10 transition-colors text-left">
            <span className="text-[12.5px] text-foreground/90 truncate">{t.title}</span>
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className={cn("h-1.5 w-1.5 rounded-full", statusMeta.dot)} />
              {statusMeta.label}
            </span>
            <span className="hidden sm:block text-[11px] text-muted-foreground truncate">{assignee?.name || "Unassigned"}</span>
            <span className="text-[11px] text-muted-foreground">{t.dueDate ? new Date(t.dueDate).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—"}</span>
          </button>
        );
      })}
    </div>
  );
}
