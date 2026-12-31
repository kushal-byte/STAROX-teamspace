import { useEffect, useRef, useState } from "react";
import { ChevronRight, ChevronDown, CheckCircle2, Circle, ShieldAlert, GripVertical, AlertTriangle } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";
import type { PmxExecutionTask, PmxMilestone, PmxWorkspaceMember } from "@/lib/pmxStore";
import { computeMilestoneHealth, MILESTONE_STATUS_STYLES, getDirectBlockers } from "@/lib/pmxTimelineHealth";
import { STATUS_META } from "../backlog/utils";
import { taskRange, formatShort, isOverdue } from "./timelineUtils";
import { useTimelineDragCtx } from "./TimelineDragContext";

export const LABEL_WIDTH = 240;

interface MilestoneRowProps {
  milestone: PmxMilestone;
  tasks: PmxExecutionTask[];
  allTasks: PmxExecutionTask[];
  members: PmxWorkspaceMember[];
  dateToX: (d: Date) => number;
  pxPerDay: number;
  trackWidth: number;
  expanded: boolean;
  onToggleExpand: () => void;
  onOpenMilestone: (m: PmxMilestone) => void;
  onOpenTask: (t: PmxExecutionTask) => void;
  onRenameTask: (id: string, title: string) => void;
  onEditTaskDate: (id: string, field: "startDate" | "dueDate", value: string) => void;
  highlighted?: boolean;
}

export default function MilestoneRow({
  milestone,
  tasks,
  allTasks,
  members,
  dateToX,
  pxPerDay,
  trackWidth,
  expanded,
  onToggleExpand,
  onOpenMilestone,
  onOpenTask,
  onRenameTask,
  onEditTaskDate,
  highlighted,
}: MilestoneRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: milestone._id });
  const sortableStyle = { transform: CSS.Transform.toString(transform), transition };
  const { dragState, registerRow, startBarDrag } = useTimelineDragCtx();

  const health = computeMilestoneHealth(milestone, tasks, allTasks);
  const style = MILESTONE_STATUS_STYLES[health.status];

  const milestoneStart = milestone.startDate ? new Date(milestone.startDate) : null;
  const milestoneEnd = milestone.targetDate ? new Date(milestone.targetDate) : null;
  const barX = milestoneStart ? dateToX(milestoneStart) : undefined;
  const barW = milestoneStart && milestoneEnd ? Math.max(4, dateToX(milestoneEnd) - dateToX(milestoneStart)) : undefined;

  const isDropTarget = dragState?.currentMilestoneId === milestone._id && dragState.originMilestoneId !== milestone._id;
  const rowTint = isDropTarget ? "bg-sky-500/[0.06]" : highlighted ? "bg-sky-500/[0.04]" : undefined;

  return (
    <div
      ref={(el) => {
        setNodeRef(el);
        registerRow(milestone._id, el);
      }}
      style={sortableStyle}
      className={cn("border-b border-border/20", isDragging && "opacity-40 relative z-10")}
    >
      {/* Milestone header row */}
      <div className={cn("flex items-stretch hover:bg-muted/5 transition-colors", rowTint)}>
        <div className={cn("shrink-0 flex items-center gap-1.5 py-2 pr-2 sticky left-0 z-10 bg-background", rowTint)} style={{ width: LABEL_WIDTH }}>
          <button {...attributes} {...listeners} className="p-0.5 text-muted-foreground/30 hover:text-muted-foreground/70 cursor-grab active:cursor-grabbing shrink-0">
            <GripVertical className="h-3 w-3" />
          </button>
          <button onClick={onToggleExpand} className="p-0.5 text-muted-foreground/50 hover:text-foreground shrink-0">
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          <button onClick={() => onOpenMilestone(milestone)} className="min-w-0 text-left flex-1">
            <p className="text-[11.5px] font-semibold uppercase tracking-wide text-foreground/90 truncate">{milestone.name}</p>
            <span className={cn("flex items-center gap-1 text-[9.5px]", style.text)}>
              <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
              {health.status} · {health.progressPct}%
            </span>
          </button>
        </div>
        <div className="relative flex-1 min-w-0 py-2" style={{ width: trackWidth }}>
          {barX !== undefined && (
            <div
              onClick={() => onOpenMilestone(milestone)}
              className="absolute top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-muted/40 overflow-hidden cursor-pointer"
              style={{ left: barX, width: barW ?? 80 }}
              title={`${milestone.name} · ${health.progressPct}%`}
            >
              <div className={cn("h-full", health.status === "Blocked" ? "bg-red-500/70" : health.status === "At risk" ? "bg-amber-500/70" : health.status === "Complete" ? "bg-emerald-500/70" : "bg-sky-500/70")} style={{ width: `${health.progressPct}%` }} />
            </div>
          )}
        </div>
      </div>

      {/* Work item sub-rows */}
      {expanded &&
        tasks
          .slice()
          .sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""))
          .map((task) => (
            <TaskSubRow
              key={task._id}
              task={task}
              allTasks={allTasks}
              members={members}
              milestone={milestone}
              dateToX={dateToX}
              pxPerDay={pxPerDay}
              trackWidth={trackWidth}
              onOpenTask={onOpenTask}
              onRenameTask={onRenameTask}
              onEditTaskDate={onEditTaskDate}
              rowTint={rowTint}
              startBarDrag={startBarDrag}
              dragState={dragState}
            />
          ))}
    </div>
  );
}

function TaskSubRow({
  task,
  allTasks,
  dateToX,
  pxPerDay,
  trackWidth,
  onOpenTask,
  onRenameTask,
  onEditTaskDate,
  rowTint,
  startBarDrag,
  dragState,
  milestone,
}: {
  task: PmxExecutionTask;
  allTasks: PmxExecutionTask[];
  members: PmxWorkspaceMember[];
  milestone: PmxMilestone;
  dateToX: (d: Date) => number;
  pxPerDay: number;
  trackWidth: number;
  onOpenTask: (t: PmxExecutionTask) => void;
  onRenameTask: (id: string, title: string) => void;
  onEditTaskDate: (id: string, field: "startDate" | "dueDate", value: string) => void;
  rowTint?: string;
  startBarDrag: ReturnType<typeof useTimelineDragCtx>["startBarDrag"];
  dragState: ReturnType<typeof useTimelineDragCtx>["dragState"];
}) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(task.title);
  const [editingDate, setEditingDate] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingName) nameInputRef.current?.focus();
  }, [editingName]);

  const range = taskRange(task);
  const isDragging = dragState?.taskId === task._id;
  const dragOffsetPx = isDragging && (dragState!.mode === "move" || dragState!.mode.startsWith("resize")) ? dragState!.dayDelta * pxPerDay : 0;
  const blockers = getDirectBlockers(task, allTasks);
  const overdue = isOverdue(task);
  const statusMeta = STATUS_META[task.status] || STATUS_META.todo;
  const barWidthPx = range ? Math.max(6, dateToX(range.end) - dateToX(range.start)) : 90;

  const commitName = () => {
    setEditingName(false);
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== task.title) onRenameTask(task._id, trimmed);
    else setNameDraft(task.title);
  };

  return (
    <div className={cn("flex items-stretch hover:bg-muted/5 transition-colors group", rowTint)}>
      <div className={cn("shrink-0 flex items-center gap-1.5 py-1.5 pl-8 pr-2 sticky left-0 z-10 bg-background", rowTint)} style={{ width: LABEL_WIDTH }}>
        {task.status === "done" ? (
          <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
        ) : task.isBlocked ? (
          <ShieldAlert className="h-3 w-3 text-red-400 shrink-0" />
        ) : overdue ? (
          <AlertTriangle className="h-3 w-3 text-orange-400 shrink-0" />
        ) : (
          <Circle className="h-3 w-3 text-muted-foreground/40 shrink-0" />
        )}

        <div className="min-w-0 flex-1">
          {editingName ? (
            <input
              ref={nameInputRef}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitName();
                if (e.key === "Escape") {
                  setEditingName(false);
                  setNameDraft(task.title);
                }
              }}
              className="w-full bg-background border border-sky-500/40 rounded px-1 text-[11.5px] text-foreground outline-none"
            />
          ) : (
            <button
              onClick={() => onOpenTask(task)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditingName(true);
              }}
              className="min-w-0 w-full text-left group/name"
              title={blockers.length > 0 ? `Blocked by ${blockers[0].title}` : overdue ? "Overdue" : undefined}
            >
              <span className="text-[11.5px] text-foreground/85 truncate block">{task.title}</span>
              <span className="hidden group-hover/name:block text-[9px] text-muted-foreground/50">└─ Drag to reschedule</span>
            </button>
          )}
        </div>

        <span className={cn("hidden sm:flex items-center gap-1 text-[9.5px] shrink-0", overdue ? "text-orange-400" : "text-muted-foreground")}>
          <span className={cn("h-1.5 w-1.5 rounded-full", overdue ? "bg-orange-400" : statusMeta.dot)} />
          {overdue ? "overdue" : statusMeta.label}
        </span>

        {editingDate ? (
          <input
            type="date"
            autoFocus
            defaultValue={task.dueDate ? task.dueDate.slice(0, 10) : ""}
            onBlur={(e) => {
              setEditingDate(false);
              if (e.target.value) onEditTaskDate(task._id, "dueDate", e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setEditingDate(false);
            }}
            className="shrink-0 w-24 h-6 bg-background border border-sky-500/40 rounded px-1 text-[10px] text-foreground outline-none"
          />
        ) : (
          <button onDoubleClick={() => setEditingDate(true)} className="shrink-0 text-[10.5px] text-muted-foreground/70 hover:text-foreground transition-colors w-14 text-right">
            {task.dueDate ? formatShort(task.dueDate) : "—"}
          </button>
        )}
      </div>

      <div className="relative flex-1 min-w-0 py-1.5" style={{ width: trackWidth }}>
        {/* Ghost — faint outline at the pre-drag position, origin row only */}
        {isDragging && dragState?.originRange && (
          <div
            className="absolute top-1/2 -translate-y-1/2 h-2.5 rounded-full border border-dashed border-sky-400/30"
            style={{ left: dateToX(dragState.originRange.start), width: Math.max(6, dateToX(dragState.originRange.end) - dateToX(dragState.originRange.start)) }}
          />
        )}
        {range && (
          <div
            onClick={() => onOpenTask(task)}
            className={cn(
              "absolute top-1/2 -translate-y-1/2 h-2.5 rounded-full cursor-grab active:cursor-grabbing flex items-center group/bar",
              isDragging && "opacity-70",
              task.isBlocked ? "bg-red-500/60" : overdue ? "bg-orange-500/60" : task.status === "done" ? "bg-emerald-500/50" : "bg-sky-500/60"
            )}
            style={{ left: dateToX(range.start) + dragOffsetPx, width: barWidthPx }}
            onPointerDown={startBarDrag(task._id, "move", milestone._id, range, barWidthPx)}
            title={`${task.title}${task.dueDate ? ` · due ${formatShort(task.dueDate)}` : ""}`}
          >
            <span
              onPointerDown={startBarDrag(task._id, "resize-start", milestone._id, range, barWidthPx)}
              className="mr-auto -ml-1 h-full w-1.5 rounded-full bg-black/20 opacity-0 group-hover/bar:opacity-100 cursor-ew-resize"
            />
            <span
              onPointerDown={startBarDrag(task._id, "resize-end", milestone._id, range, barWidthPx)}
              className="ml-auto -mr-1 h-full w-1.5 rounded-full bg-black/20 opacity-0 group-hover/bar:opacity-100 cursor-ew-resize"
            />
          </div>
        )}
      </div>
    </div>
  );
}
