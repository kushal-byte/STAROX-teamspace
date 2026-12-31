import { useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PmxExecutionTask, PmxWorkspaceMember } from "@/lib/pmxStore";
import IssueRow, { ChildIssueRow } from "./IssueRow";
import InlineCreateRow from "./InlineCreateRow";
import { groupIssuesForDisplay, sumStoryPoints } from "./utils";

interface BacklogSectionProps {
  tasks: PmxExecutionTask[];
  members: PmxWorkspaceMember[];
  onOpenIssue: (task: PmxExecutionTask) => void;
  onDeleteIssue: (task: PmxExecutionTask) => void;
  onUpdateStatus: (id: string, status: string) => void;
  onCreateIssue: (title: string) => Promise<void>;
  /** A search or filter is hiding some issues. */
  filtering?: boolean;
}

export const BACKLOG_DROPPABLE_ID = "backlog";

export default function BacklogSection({ tasks, members, onOpenIssue, onDeleteIssue, onUpdateStatus, onCreateIssue, filtering }: BacklogSectionProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [expandedParents, setExpandedParents] = useState<Set<string>>(new Set());
  const { setNodeRef, isOver } = useDroppable({ id: BACKLOG_DROPPABLE_ID });

  const grouped = groupIssuesForDisplay(tasks);
  const points = sumStoryPoints(tasks);

  return (
    <section>
      <div className={cn("flex items-center gap-2 px-3 py-2.5 flex-wrap", isOver && "bg-sky-500/[0.06]")}>
        <button onClick={() => setCollapsed((c) => !c)} className="p-0.5 text-muted-foreground/60 hover:text-foreground shrink-0">
          {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
        <h3 className="text-[13px] font-semibold text-foreground">Not in a sprint</h3>
        <span className="text-[11px] text-muted-foreground">
          {tasks.length} issue{tasks.length === 1 ? "" : "s"} · {points} pts
        </span>
      </div>

      {!collapsed && (
        <div ref={setNodeRef} className={cn("min-h-[8px]", isOver && "bg-sky-500/[0.03]")}>
          {tasks.length === 0 ? (
            <p className="text-[11.5px] text-muted-foreground/70 px-3 py-3">{filtering ? "No backlog issues match this search or filter." : "No work has been created yet. Create your first issue below."}</p>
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
