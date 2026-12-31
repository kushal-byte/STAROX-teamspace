import { useEffect, useRef, useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ChevronDown, ChevronRight, MoreHorizontal, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PmxExecutionTask, PmxSprint, PmxWorkspaceMember } from "@/lib/pmxStore";
import IssueRow, { ChildIssueRow } from "./IssueRow";
import InlineCreateRow from "./InlineCreateRow";
import { formatShortDate, groupIssuesForDisplay, sumStoryPoints } from "./utils";

interface SprintSectionProps {
  sprint: PmxSprint;
  tasks: PmxExecutionTask[];
  members: PmxWorkspaceMember[];
  onOpenIssue: (task: PmxExecutionTask) => void;
  onDeleteIssue: (task: PmxExecutionTask) => void;
  onUpdateStatus: (id: string, status: string) => void;
  onCreateIssue: (title: string) => Promise<void>;
  onStart: () => void;
  onComplete: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export default function SprintSection({
  sprint,
  tasks,
  members,
  onOpenIssue,
  onDeleteIssue,
  onUpdateStatus,
  onCreateIssue,
  onStart,
  onComplete,
  onEdit,
  onDelete,
}: SprintSectionProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [expandedParents, setExpandedParents] = useState<Set<string>>(new Set());
  const menuRef = useRef<HTMLDivElement>(null);
  const { setNodeRef, isOver } = useDroppable({ id: `sprint:${sprint._id}` });

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [menuOpen]);

  const grouped = groupIssuesForDisplay(tasks);
  const points = sumStoryPoints(tasks);
  const overCapacity = !!sprint.capacityPoints && points > sprint.capacityPoints;
  const dateRange =
    sprint.startDate || sprint.endDate
      ? `${sprint.startDate ? formatShortDate(sprint.startDate) : "?"} → ${sprint.endDate ? formatShortDate(sprint.endDate) : "?"}`
      : null;

  return (
    <section className="border-b border-border/30">
      <div className={cn("flex items-center gap-2 px-3 py-2.5 flex-wrap", isOver && "bg-sky-500/[0.06]")}>
        <button onClick={() => setCollapsed((c) => !c)} className="p-0.5 text-muted-foreground/60 hover:text-foreground shrink-0">
          {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-[13px] font-semibold text-foreground">{sprint.name}</h3>
            {sprint.status === "active" && (
              <span className="text-[9px] uppercase font-mono text-sky-400 bg-sky-500/10 border border-sky-500/20 px-1.5 py-0.5 rounded">
                Active
              </span>
            )}
            <span className="text-[11px] text-muted-foreground">
              {tasks.length} issue{tasks.length === 1 ? "" : "s"} · {points} pts
            </span>
            {overCapacity && (
              <span className="flex items-center gap-1 text-[10.5px] text-amber-400">
                <AlertTriangle className="h-3 w-3" /> {points} / {sprint.capacityPoints} pts — over capacity
              </span>
            )}
          </div>
          {dateRange && <p className="text-[10.5px] text-muted-foreground/70 mt-0.5">{dateRange}</p>}
        </div>

        {sprint.status === "planned" && (
          <button
            onClick={onStart}
            className="px-2.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-[11px] font-semibold text-black transition-colors shrink-0"
          >
            Start sprint
          </button>
        )}
        {sprint.status === "active" && (
          <button
            onClick={onComplete}
            className="px-2.5 py-1.5 rounded-lg border border-border/50 hover:bg-muted/30 text-[11px] font-medium text-foreground transition-colors shrink-0"
          >
            Complete sprint
          </button>
        )}

        <div className="relative shrink-0" ref={menuRef}>
          <button onClick={() => setMenuOpen((o) => !o)} className="p-1.5 rounded-md text-muted-foreground hover:bg-muted/30 hover:text-foreground transition-colors">
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-full mt-1 w-44 rounded-lg border border-border/40 bg-card shadow-xl z-50 py-1">
              <button
                onClick={() => {
                  setMenuOpen(false);
                  onEdit();
                }}
                className="w-full flex items-center px-3 py-1.5 text-[12px] text-foreground/85 hover:bg-muted/30 transition-colors text-left"
              >
                Edit sprint
              </button>
              <div className="h-px bg-border/30 my-1" />
              <button
                onClick={() => {
                  setMenuOpen(false);
                  onDelete();
                }}
                className="w-full flex items-center px-3 py-1.5 text-[12px] text-red-400 hover:bg-red-500/10 transition-colors text-left"
              >
                Delete sprint
              </button>
            </div>
          )}
        </div>
      </div>

      {!collapsed && (
        <div ref={setNodeRef} className={cn("min-h-[8px]", isOver && "bg-sky-500/[0.03]")}>
          {tasks.length === 0 ? (
            <p className="text-[11.5px] text-muted-foreground/70 px-3 py-3">Drag issues here, or create one below.</p>
          ) : (
            <SortableContext items={grouped.map((g) => g.task._id)} strategy={verticalListSortingStrategy}>
              {grouped.map(({ task, children }) => (
                <div key={task._id}>
                  <IssueRow
                    task={task}
                    members={members}
                    childCount={children.length}
                    expanded={expandedParents.has(task._id)}
                    onToggleExpand={() =>
                      setExpandedParents((prev) => {
                        const next = new Set(prev);
                        if (next.has(task._id)) next.delete(task._id);
                        else next.add(task._id);
                        return next;
                      })
                    }
                    onOpen={onOpenIssue}
                    onDelete={onDeleteIssue}
                    onUpdateStatus={onUpdateStatus}
                  />
                  {expandedParents.has(task._id) &&
                    children.map((child) => <ChildIssueRow key={child._id} task={child} onOpen={onOpenIssue} />)}
                </div>
              ))}
            </SortableContext>
          )}
          <InlineCreateRow onCreate={onCreateIssue} />
        </div>
      )}
    </section>
  );
}
