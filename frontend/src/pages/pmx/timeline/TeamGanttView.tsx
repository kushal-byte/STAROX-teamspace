import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { PmxExecutionTask, PmxMilestone, PmxWorkspaceMember, PmxTeam } from "@/lib/pmxStore";
import { DEPARTMENT_COLORS, DEPARTMENT_DOT } from "@/lib/pmxExecutionHealth";
import { useTimelineScale } from "./useTimelineScale";
import { useDragReschedule, type DragMode } from "./useDragReschedule";
import DateAxisHeader from "./DateAxisHeader";
import TodayMarker from "./TodayMarker";
import { taskRange, formatShort, isOverdue } from "./timelineUtils";
import { ChevronDown, ChevronRight, AlertTriangle, ShieldAlert, CheckCircle2, Circle } from "lucide-react";

export const LABEL_WIDTH = 220;

// ── Status bar color ─────────────────────────────────────────────────────────
function barClass(task: PmxExecutionTask): string {
  if (task.isBlocked) return "bg-red-500/70";
  if (isOverdue(task)) return "bg-orange-500/70";
  if (task.status === "done") return "bg-emerald-500/60";
  if (task.status === "in_progress" || task.status === "review") return "bg-sky-500/70";
  return "bg-muted-foreground/30";
}

// Progress fill within a bar — based on status only (no separate % field).
function barProgress(task: PmxExecutionTask): number {
  if (task.status === "done") return 100;
  if (task.status === "review") return 80;
  if (task.status === "in_progress") return 45;
  return 0;
}

// ── Tooltip ──────────────────────────────────────────────────────────────────
function BarTooltip({ task, member, x, barW }: {
  task: PmxExecutionTask;
  member: PmxWorkspaceMember | null;
  x: number;
  barW: number;
}) {
  const statusLabel: Record<string, string> = {
    todo: "To do", in_progress: "In progress", review: "In review", done: "Done",
  };
  const priorityLabel: Record<string, string> = {
    highest: "Highest", high: "High", medium: "Medium", low: "Low", lowest: "Lowest",
  };

  return (
    <div
      className="absolute z-50 bottom-full mb-2 bg-card border border-border/60 rounded-lg shadow-xl p-3 w-52 text-left pointer-events-none"
      style={{ left: Math.max(0, x + barW / 2 - 104) }}
    >
      <p className="text-[12px] font-semibold text-foreground leading-snug line-clamp-2">{task.title}</p>
      <div className="mt-2 space-y-1">
        {member && (
          <div className="flex justify-between text-[11px]">
            <span className="text-muted-foreground">Owner</span>
            <span className="text-foreground font-medium truncate ml-2 max-w-[110px]">{member.name}</span>
          </div>
        )}
        <div className="flex justify-between text-[11px]">
          <span className="text-muted-foreground">Status</span>
          <span className={cn("font-medium", task.status === "done" ? "text-emerald-400" : task.isBlocked ? "text-red-400" : "text-foreground")}>
            {statusLabel[task.status] ?? task.status}
          </span>
        </div>
        <div className="flex justify-between text-[11px]">
          <span className="text-muted-foreground">Priority</span>
          <span className="text-foreground font-medium">{priorityLabel[task.priority] ?? task.priority}</span>
        </div>
        {task.dueDate && (
          <div className="flex justify-between text-[11px]">
            <span className="text-muted-foreground">Due</span>
            <span className={cn("font-medium", isOverdue(task) ? "text-orange-400" : "text-foreground")}>
              {formatShort(task.dueDate)}
            </span>
          </div>
        )}
        <div className="flex justify-between text-[11px]">
          <span className="text-muted-foreground">Progress</span>
          <span className="text-foreground font-medium">{barProgress(task)}%</span>
        </div>
      </div>
    </div>
  );
}

// ── Milestone diamond marker ─────────────────────────────────────────────────
function MilestoneDiamond({ milestone, x, onClick }: {
  milestone: PmxMilestone;
  x: number;
  onClick: () => void;
}) {
  const overdue = milestone.targetDate && new Date(milestone.targetDate) < new Date();
  return (
    <div
      className="absolute top-1/2 -translate-y-1/2 z-10 group/diamond"
      style={{ left: x - 6 }}
    >
      <button
        onClick={onClick}
        title={milestone.name}
        className={cn(
          "h-3 w-3 rotate-45 border-2 transition-all",
          overdue ? "bg-red-500/70 border-red-400" : "bg-sky-500/80 border-sky-400",
          "group-hover/diamond:scale-125"
        )}
      />
      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 whitespace-nowrap text-[9.5px] font-semibold text-foreground/70 opacity-0 group-hover/diamond:opacity-100 transition-opacity pointer-events-none bg-card border border-border/50 px-1.5 py-0.5 rounded shadow-sm">
        ◆ {milestone.name}
        {milestone.targetDate && ` · ${formatShort(milestone.targetDate)}`}
      </div>
    </div>
  );
}

// ── Single task bar row ───────────────────────────────────────────────────────
function TaskRow({
  task, allTasks, member, dateToX, pxPerDay, trackWidth, compact,
  onOpenTask, onReschedule,
}: {
  task: PmxExecutionTask;
  allTasks: PmxExecutionTask[];
  member: PmxWorkspaceMember | null;
  dateToX: (d: Date) => number;
  pxPerDay: number;
  trackWidth: number;
  compact: boolean;
  onOpenTask: (t: PmxExecutionTask) => void;
  onReschedule: (t: PmxExecutionTask, mode: DragMode, delta: number) => void;
}) {
  const [hovered, setHovered] = useState(false);

  const handleCommit = (id: string, mode: DragMode, delta: number) => {
    onReschedule(task, mode, delta);
  };
  const { dragState, startDrag } = useDragReschedule(pxPerDay, handleCommit);

  const range = taskRange(task);
  const overdue = isOverdue(task);
  const isDragging = dragState?.id === task._id;
  const dragOffsetPx = isDragging ? dragState!.dayDelta * pxPerDay : 0;

  const barLeft = range ? dateToX(range.start) + dragOffsetPx : null;
  const barW = range ? Math.max(8, dateToX(range.end) - dateToX(range.start)) : null;
  const rowH = compact ? "h-6" : "h-8";

  return (
    <div
      className={cn("flex items-stretch border-b border-border/[0.12] hover:bg-muted/[0.06] transition-colors group/row", isDragging && "opacity-70")}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Label side */}
      <div
        className={cn("shrink-0 flex items-center gap-1.5 pl-8 pr-2 sticky left-0 z-10 bg-background", rowH)}
        style={{ width: LABEL_WIDTH }}
      >
        {task.status === "done" ? (
          <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
        ) : task.isBlocked ? (
          <ShieldAlert className="h-3 w-3 text-red-400 shrink-0" />
        ) : overdue ? (
          <AlertTriangle className="h-3 w-3 text-orange-400 shrink-0" />
        ) : (
          <Circle className="h-3 w-3 text-muted-foreground/30 shrink-0" />
        )}
        <button
          onClick={() => onOpenTask(task)}
          className="flex-1 min-w-0 text-left"
        >
          <span className={cn("text-[11.5px] text-foreground/80 truncate block", compact ? "leading-tight" : "")}>
            {task.title}
          </span>
        </button>
        {!compact && (
          <span className="text-[10px] text-muted-foreground/40 shrink-0 tabular-nums">
            {task.dueDate ? formatShort(task.dueDate) : "—"}
          </span>
        )}
      </div>

      {/* Bar track */}
      <div className={cn("relative flex-1 min-w-0", rowH)} style={{ width: trackWidth }}>
        {barLeft !== null && barW !== null && range && (
          <>
            {/* Ghost outline on drag */}
            {isDragging && (
              <div
                className="absolute top-1/2 -translate-y-1/2 h-2.5 rounded-full border border-dashed border-sky-400/25"
                style={{ left: dateToX(range.start), width: barW }}
              />
            )}

            {/* Main bar */}
            <div
              onClick={() => onOpenTask(task)}
              onPointerDown={startDrag(task._id, "move")}
              className={cn(
                "absolute top-1/2 -translate-y-1/2 rounded-sm cursor-grab active:cursor-grabbing overflow-hidden",
                compact ? "h-2" : "h-3",
                barClass(task)
              )}
              style={{ left: barLeft, width: barW }}
              title={`${task.title}${task.dueDate ? ` · due ${formatShort(task.dueDate)}` : ""}`}
            >
              {/* Progress fill */}
              <div
                className="h-full bg-white/15 rounded-sm"
                style={{ width: `${barProgress(task)}%` }}
              />
            </div>

            {/* Resize handles */}
            {!compact && (
              <>
                <div
                  onPointerDown={startDrag(task._id, "resize-start")}
                  className="absolute top-1/2 -translate-y-1/2 h-3 w-1.5 rounded-l-sm bg-black/20 cursor-ew-resize opacity-0 group-hover/row:opacity-100 transition-opacity"
                  style={{ left: barLeft }}
                />
                <div
                  onPointerDown={startDrag(task._id, "resize-end")}
                  className="absolute top-1/2 -translate-y-1/2 h-3 w-1.5 rounded-r-sm bg-black/20 cursor-ew-resize opacity-0 group-hover/row:opacity-100 transition-opacity"
                  style={{ left: barLeft + barW - 6 }}
                />
              </>
            )}

            {/* Tooltip */}
            {hovered && !isDragging && (
              <BarTooltip task={task} member={member} x={barLeft} barW={barW} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ── Department section header ─────────────────────────────────────────────────
function DeptHeader({
  dept, taskCount, doneCount, compact, expanded, onToggle, dateToX, trackWidth,
}: {
  dept: string;
  taskCount: number;
  doneCount: number;
  compact: boolean;
  expanded: boolean;
  onToggle: () => void;
  dateToX: (d: Date) => number;
  trackWidth: number;
}) {
  const pct = taskCount > 0 ? Math.round((doneCount / taskCount) * 100) : 0;
  const dotClass = (DEPARTMENT_DOT as any)[dept] || "bg-sky-400";
  const textClass = Object.entries(DEPARTMENT_COLORS).find(([k]) => k === dept)?.[1]?.split(" ")[0] || "text-sky-400";

  return (
    <div className="flex items-stretch border-b border-border/25 bg-card/30">
      <div
        className={cn("shrink-0 flex items-center gap-2 px-2 py-2 sticky left-0 z-10 bg-card/30", compact ? "h-7" : "h-9")}
        style={{ width: LABEL_WIDTH }}
      >
        <button onClick={onToggle} className="p-0.5 text-muted-foreground/40 hover:text-foreground shrink-0">
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
        <span className={cn("h-2 w-2 rounded-full shrink-0", dotClass)} />
        <span className={cn("text-[11px] font-bold uppercase tracking-wide truncate flex-1", textClass)}>
          {dept}
        </span>
        <span className="text-[10px] text-muted-foreground/60 shrink-0 tabular-nums">
          {taskCount} · {pct}%
        </span>
      </div>
      {/* Dept aggregate bar */}
      <div className={cn("flex-1 relative", compact ? "h-7" : "h-9")} style={{ width: trackWidth }}>
        <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-0.5 bg-muted/20" />
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
interface TeamGanttViewProps {
  tasks: PmxExecutionTask[];
  milestones: PmxMilestone[];
  members: PmxWorkspaceMember[];
  teams: PmxTeam[];
  rangeStart: Date;
  rangeEnd: Date;
  compact: boolean;
  onOpenTask: (t: PmxExecutionTask) => void;
  onOpenMilestone: (m: PmxMilestone) => void;
  onReschedule: (task: PmxExecutionTask, mode: DragMode, dayDelta: number) => void;
  filterTeam?: string;
}

export default function TeamGanttView({
  tasks, milestones, members, teams, rangeStart, rangeEnd, compact,
  onOpenTask, onOpenMilestone, onReschedule, filterTeam,
}: TeamGanttViewProps) {
  const { containerRef, pxPerDay, totalDays } = useTimelineScale(rangeStart, rangeEnd);
  const trackWidth = totalDays * pxPerDay;
  const dateToX = (d: Date) => ((d.getTime() - rangeStart.getTime()) / 86_400_000) * pxPerDay;

  // Stable expand/collapse per dept
  const [expandedDepts, setExpandedDepts] = useState<Set<string>>(new Set());
  const toggleDept = (dept: string) =>
    setExpandedDepts((prev) => {
      const next = new Set(prev);
      if (!next.delete(dept)) next.add(dept);
      return next;
    });

  // Build dept groups from actual tasks
  const deptGroups = useMemo(() => {
    const map = new Map<string, PmxExecutionTask[]>();
    for (const t of tasks) {
      const dept = t.department || "Other";
      if (!map.has(dept)) map.set(dept, []);
      map.get(dept)!.push(t);
    }
    // Sort by most tasks first
    return [...map.entries()]
      .map(([dept, dTasks]) => ({ dept, tasks: dTasks.sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || "")) }))
      .sort((a, b) => b.tasks.length - a.tasks.length)
      .filter((g) => !filterTeam || g.dept === filterTeam);
  }, [tasks, filterTeam]);

  // Milestones visible in current range
  const visibleMilestones = useMemo(() =>
    milestones.filter((m) => {
      if (!m.targetDate) return false;
      const x = dateToX(new Date(m.targetDate));
      return x >= 0 && x <= trackWidth;
    }),
    [milestones, dateToX, trackWidth]
  );

  if (deptGroups.length === 0) {
    return (
      <p className="text-[12px] text-muted-foreground py-8 text-center">
        No scheduled work in this view. Add dates to tasks to see them here.
      </p>
    );
  }

  const today = new Date();

  return (
    <div className="overflow-x-auto overflow-y-visible">
      {/* Sticky date header */}
      <div className="flex sticky top-0 z-20 bg-background border-b border-border/30">
        <div className="shrink-0 sticky left-0 z-30 bg-background" style={{ width: LABEL_WIDTH }} />
        <div ref={containerRef} className="relative flex-1 min-w-[500px]">
          <DateAxisHeader rangeStart={rangeStart} rangeEnd={rangeEnd} pxPerDay={pxPerDay} />
        </div>
      </div>

      {/* Body */}
      <div className="relative">
        {/* Today marker — spans the full height of all rows */}
        <div className="absolute inset-y-0 pointer-events-none" style={{ left: LABEL_WIDTH }}>
          <TodayMarker x={dateToX(today)} />
        </div>

        {/* Milestone row — diamonds above all department rows */}
        {visibleMilestones.length > 0 && (
          <div className="flex items-stretch border-b border-border/25">
            <div
              className="shrink-0 flex items-center px-2 py-1.5 sticky left-0 z-10 bg-background"
              style={{ width: LABEL_WIDTH }}
            >
              <span className="text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground/50 pl-6">
                Milestones
              </span>
            </div>
            <div className="relative flex-1 h-8" style={{ width: trackWidth }}>
              {visibleMilestones.map((m) => (
                <MilestoneDiamond
                  key={m._id}
                  milestone={m}
                  x={dateToX(new Date(m.targetDate!))}
                  onClick={() => onOpenMilestone(m)}
                />
              ))}
            </div>
          </div>
        )}

        {/* Department rows */}
        {deptGroups.map(({ dept, tasks: dTasks }) => {
          const expanded = expandedDepts.has(dept);
          const doneCount = dTasks.filter((t) => t.status === "done").length;
          return (
            <div key={dept}>
              <DeptHeader
                dept={dept}
                taskCount={dTasks.length}
                doneCount={doneCount}
                compact={compact}
                expanded={expanded}
                onToggle={() => toggleDept(dept)}
                dateToX={dateToX}
                trackWidth={trackWidth}
              />
              {expanded && dTasks.map((task) => {
                const member = task.assigneeUserId
                  ? members.find((m) => m.userId === task.assigneeUserId) ?? null
                  : null;
                return (
                  <TaskRow
                    key={task._id}
                    task={task}
                    allTasks={tasks}
                    member={member}
                    dateToX={dateToX}
                    pxPerDay={pxPerDay}
                    trackWidth={trackWidth}
                    compact={compact}
                    onOpenTask={onOpenTask}
                    onReschedule={onReschedule}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
