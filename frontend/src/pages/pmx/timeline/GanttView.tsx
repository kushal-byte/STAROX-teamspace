import { cn } from "@/lib/utils";
import type { PmxExecutionTask, PmxMilestone, PmxWorkspaceMember } from "@/lib/pmxStore";
import { useTimelineScale } from "./useTimelineScale";
import { useDragReschedule, type DragMode } from "./useDragReschedule";
import DateAxisHeader from "./DateAxisHeader";
import TodayMarker from "./TodayMarker";
import { taskRange, formatShort } from "./timelineUtils";

const LABEL_WIDTH = 340;

interface GanttViewProps {
  tasks: PmxExecutionTask[];
  milestones: PmxMilestone[];
  members: PmxWorkspaceMember[];
  rangeStart: Date;
  rangeEnd: Date;
  onOpenTask: (t: PmxExecutionTask) => void;
  onReschedule: (task: PmxExecutionTask, mode: DragMode, dayDelta: number) => void;
}

// A flat Work/Owner/Status/Start/End table + bar chart — deliberately a
// different density/layout from the milestone-grouped TimelineView (per the
// spec treating them as genuinely distinct views), sharing only the
// date-axis math and drag-reschedule hook.
export default function GanttView({ tasks, milestones, members, rangeStart, rangeEnd, onOpenTask, onReschedule }: GanttViewProps) {
  const { containerRef, pxPerDay, totalDays } = useTimelineScale(rangeStart, rangeEnd);
  const dateToX = (d: Date) => ((d.getTime() - rangeStart.getTime()) / 86_400_000) * pxPerDay;

  const handleCommit = (id: string, mode: DragMode, dayDelta: number) => {
    const task = tasks.find((t) => t._id === id);
    if (task) onReschedule(task, mode, dayDelta);
  };
  const { dragState, startDrag } = useDragReschedule(pxPerDay, handleCommit);

  const scheduled = tasks.filter((t) => t.dueDate || t.startDate).sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""));
  const milestoneById = new Map(milestones.map((m) => [m._id, m]));

  if (scheduled.length === 0) return <p className="text-[12px] text-muted-foreground py-8 text-center">No scheduled work items to show.</p>;

  return (
    <div className="overflow-x-auto">
      <div className="flex sticky top-0 z-20 bg-background border-b border-border/30">
        <div className="shrink-0 grid grid-cols-[1fr_100px_90px] gap-2 px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70" style={{ width: LABEL_WIDTH }}>
          <span>Work</span>
          <span>Owner</span>
          <span>Status</span>
        </div>
        <div ref={containerRef} className="relative flex-1 min-w-[500px]">
          <DateAxisHeader rangeStart={rangeStart} rangeEnd={rangeEnd} pxPerDay={pxPerDay} />
        </div>
      </div>

      <div className="relative">
        <div className="absolute inset-0 pointer-events-none" style={{ left: LABEL_WIDTH }}>
          <TodayMarker x={dateToX(new Date())} />
        </div>

        {scheduled.map((task) => {
          const range = taskRange(task);
          const assignee = task.assigneeUserId ? members.find((m) => m.userId === task.assigneeUserId) : null;
          const milestone = task.milestoneId ? milestoneById.get(task.milestoneId) : null;
          const isDragging = dragState?.id === task._id;
          const dragOffsetPx = isDragging ? dragState!.dayDelta * pxPerDay : 0;

          return (
            <div key={task._id} className="flex items-stretch border-b border-border/20 hover:bg-muted/5 transition-colors">
              <div className="shrink-0 grid grid-cols-[1fr_100px_90px] gap-2 items-center px-2 py-2" style={{ width: LABEL_WIDTH }}>
                <button onClick={() => onOpenTask(task)} className="text-left min-w-0">
                  <span className="text-[12px] text-foreground/85 truncate block">{task.title}</span>
                  {milestone && <span className="text-[9.5px] text-muted-foreground/60 truncate block">{milestone.name}</span>}
                </button>
                <span className="text-[11px] text-muted-foreground truncate">{assignee?.name || "—"}</span>
                <span className={cn("text-[10.5px]", task.status === "done" ? "text-emerald-400" : "text-muted-foreground")}>{task.status.replace("_", " ")}</span>
              </div>
              <div className="relative flex-1 min-w-0 py-2">
                {range && (
                  <div
                    onClick={() => onOpenTask(task)}
                    onPointerDown={startDrag(task._id, "move")}
                    className={cn("absolute top-1/2 -translate-y-1/2 h-3 rounded cursor-grab active:cursor-grabbing", task.isBlocked ? "bg-red-500/60" : task.status === "done" ? "bg-emerald-500/50" : "bg-sky-500/60")}
                    style={{ left: dateToX(range.start) + dragOffsetPx, width: Math.max(6, dateToX(range.end) - dateToX(range.start)) }}
                    title={task.dueDate ? `Due ${formatShort(task.dueDate)}` : undefined}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
