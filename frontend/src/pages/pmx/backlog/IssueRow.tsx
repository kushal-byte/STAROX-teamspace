import { useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, ChevronRight, ChevronDown, Trash2, Move as MoveIcon, CheckSquare, Paperclip, Repeat } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PmxExecutionTask, PmxWorkspaceMember } from "@/lib/pmxStore";
import { getIssueIcon } from "@/lib/pmxTaskDisplay";
import { PRIORITY_META, STATUS_META, formatShortDate } from "./utils";
import StatusMovePopover from "./StatusMovePopover";
import { usePmxStore } from "@/lib/pmxStore";

interface IssueRowProps {
  task: PmxExecutionTask;
  members: PmxWorkspaceMember[];
  depth?: number;
  childCount?: number;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onOpen: (task: PmxExecutionTask) => void;
  onDelete: (task: PmxExecutionTask) => void;
  onUpdateStatus: (id: string, status: string) => void;
}

export default function IssueRow({ task, members, depth = 0, childCount = 0, expanded, onToggleExpand, onOpen, onDelete, onUpdateStatus }: IssueRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task._id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const [moveOpen, setMoveOpen] = useState(false);
  const sprints = usePmxStore((s) => s.sprints);

  const assignee = task.assigneeUserId ? members.find((m) => m.userId === task.assigneeUserId) : null;
  const priorityMeta = PRIORITY_META[task.priority] || PRIORITY_META.medium;
  const statusMeta = STATUS_META[task.status] || STATUS_META.todo;

  const totalChecklistItems = (task.checklists || []).reduce((acc, c) => acc + (c.items?.length || 0), 0);
  const doneChecklistItems = (task.checklists || []).reduce(
    (acc, c) => acc + (c.items || []).filter((i) => i.done).length,
    0
  );

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "group flex items-center gap-2 border-b border-border/20 last:border-0 hover:bg-muted/10 transition-colors cursor-pointer",
        isDragging && "opacity-40 z-10 relative"
      )}
      onClick={() => onOpen(task)}
    >
      <button
        {...attributes}
        {...listeners}
        onClick={(e) => e.stopPropagation()}
        className="p-2 text-muted-foreground/30 hover:text-muted-foreground/70 cursor-grab active:cursor-grabbing shrink-0"
        style={{ marginLeft: depth * 20 }}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>

      {childCount > 0 ? (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand?.();
          }}
          className="p-0.5 text-muted-foreground/50 hover:text-foreground shrink-0"
        >
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
      ) : (
        <span className="w-4 shrink-0" />
      )}

      <span className="shrink-0">{getIssueIcon(task)}</span>

      <span className="text-[10.5px] font-mono text-muted-foreground/70 shrink-0 w-12 sm:w-16">{task.key || "—"}</span>

      <span className="text-[12.5px] text-foreground/90 truncate flex-1 min-w-0 py-2.5 flex items-center gap-2">
        <span className="truncate">{task.title}</span>
        {childCount > 0 && <span className="text-[10px] text-muted-foreground/50 shrink-0">({childCount})</span>}
        {totalChecklistItems > 0 && (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted/40 text-muted-foreground shrink-0 border border-border/30">
            <CheckSquare className="h-3 w-3 text-sky-400" />
            {doneChecklistItems}/{totalChecklistItems}
          </span>
        )}
        {task.recurrence?.rule && (
          <span className="inline-flex items-center text-muted-foreground/80 hover:text-sky-400 shrink-0" title={`Repeats ${task.recurrence.rule}`}>
            <Repeat className="h-3 w-3 text-sky-400" />
          </span>
        )}
        {(task.attachments?.length || 0) > 0 && (
          <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground/70 shrink-0">
            <Paperclip className="h-3 w-3" />
            {task.attachments!.length}
          </span>
        )}
      </span>

      {task.labels?.length > 0 && (
        <div className="hidden md:flex items-center gap-1 shrink-0">
          {task.labels.slice(0, 2).map((l) => (
            <span key={l} className="text-[9px] px-1.5 py-0.5 rounded border border-border/40 text-muted-foreground/80 bg-muted/20">
              {l}
            </span>
          ))}
        </div>
      )}

      <span className={cn("hidden sm:inline-block text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0 w-16 text-center", priorityMeta.color)}>
        {priorityMeta.label}
      </span>

      <span className="hidden sm:flex items-center gap-1 shrink-0 w-20" title={assignee?.name || "Unassigned"}>
        {assignee ? (
          assignee.avatar ? (
            <img src={assignee.avatar} alt="" className="h-5 w-5 rounded-full object-cover" />
          ) : (
            <span className="h-5 w-5 rounded-full bg-sky-500/15 border border-sky-500/25 flex items-center justify-center text-[9px] font-bold text-sky-400">
              {assignee.name?.[0]?.toUpperCase() || "?"}
            </span>
          )
        ) : (
          <span className="h-5 w-5 rounded-full border border-dashed border-border/50" />
        )}
      </span>

      <span className="hidden md:flex items-center gap-1 shrink-0 w-24 text-[10.5px] text-muted-foreground">
        <span className={cn("h-1.5 w-1.5 rounded-full", statusMeta.dot)} />
        {statusMeta.label}
      </span>

      {task.dueDate && (
        <span className="hidden lg:block shrink-0 text-[10.5px] text-muted-foreground/70 w-14 text-right tabular-nums">
          {formatShortDate(task.dueDate)}
        </span>
      )}

      <span className="shrink-0 text-[11px] font-mono text-muted-foreground/70 w-8 text-right">
        {task.storyPoints ?? ""}
      </span>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0"
      >
        <StatusMovePopover
          open={moveOpen}
          onOpenChange={setMoveOpen}
          currentStatus={task.status}
          onMove={(status) => onUpdateStatus(task._id, status)}
          sprints={sprints}
          currentSprintId={task.sprintId || null}
          onMoveSprint={(sprintId) => { void usePmxStore.getState().updateTask(task._id, { sprintId }); }}
          trigger={
            <button className="p-1.5 rounded-md text-muted-foreground/50 hover:text-sky-400 transition-colors" title="Move: change status or sprint">
              <MoveIcon className="h-3.5 w-3.5" />
            </button>
          }
        />
        <button
          onClick={() => onDelete(task)}
          className="p-1.5 mr-2 rounded-md text-muted-foreground/50 hover:text-red-400 hover:bg-red-500/10 transition-all"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

// A child (subtask, or an epic's story/task/bug) rendered nested under its
// parent — display/navigate only, not part of the drag-sortable order or
// independently editable inline (full editing lives in its own drawer).
export function ChildIssueRow({ task, onOpen }: { task: PmxExecutionTask; onOpen: (task: PmxExecutionTask) => void }) {
  const statusMeta = STATUS_META[task.status] || STATUS_META.todo;
  return (
    <div
      onClick={() => onOpen(task)}
      className="flex items-center gap-2 py-2 pl-11 border-b border-border/10 last:border-0 hover:bg-muted/10 cursor-pointer transition-colors"
    >
      <span className="shrink-0">{getIssueIcon(task)}</span>
      <span className="text-[10px] font-mono text-muted-foreground/60 shrink-0 w-14">{task.key || "—"}</span>
      <span className="text-[12px] text-foreground/80 truncate flex-1 min-w-0">{task.title}</span>
      <span className="flex items-center gap-1 shrink-0 text-[10px] text-muted-foreground">
        <span className={cn("h-1.5 w-1.5 rounded-full", statusMeta.dot)} />
        {statusMeta.label}
      </span>
    </div>
  );
}
