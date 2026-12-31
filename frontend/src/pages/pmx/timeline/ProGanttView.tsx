/**
 * ProGanttView — the primary Timeline view.
 *
 * Two-pane layout:
 *   LEFT  (400px, sticky)  — work hierarchy: Sprints → Epics → Tasks → Milestones
 *   RIGHT (scrolls H+V)    — date grid with bars, today line, milestone diamonds
 *
 * Scale targets (per spec):
 *   Row height : 52px
 *   Bar height : 28px
 *   Label col  : 400px
 *   Month hdr  : 48px
 *   Date hdr   : 40px
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type {
  PmxExecutionTask, PmxMilestone, PmxWorkspaceMember, PmxSprint,
} from "@/lib/pmxStore";
import { addDays, startOfDay, useTimelineScale } from "./useTimelineScale";
import { taskRange, formatShort, isOverdue } from "./timelineUtils";
import { useDragReschedule, type DragMode } from "./useDragReschedule";
import {
  ChevronDown, ChevronRight, CheckCircle2, Circle,
  ShieldAlert, AlertTriangle, Plus,
} from "lucide-react";

/* ── Constants ──────────────────────────────────────────────────────────── */
const LABEL_W = 400;    // px — left work column
const ROW_H   = 52;     // px — each task row
const BAR_H   = 28;     // px — bar inside row
const GRP_H   = 40;     // px — group header row (sprint, section)
const MONTH_H = 48;     // px — top month header
const DATE_H  = 40;     // px — date subheader

/* ── Types ──────────────────────────────────────────────────────────────── */
export type TimeScale = "week" | "month" | "quarter";

interface ProGanttViewProps {
  tasks: PmxExecutionTask[];
  milestones: PmxMilestone[];
  sprints: PmxSprint[];
  members: PmxWorkspaceMember[];
  rangeStart: Date;
  rangeEnd: Date;
  scale: TimeScale;
  onOpenTask: (t: PmxExecutionTask) => void;
  onOpenMilestone: (m: PmxMilestone) => void;
  onReschedule: (task: PmxExecutionTask, mode: DragMode, dayDelta: number) => void;
  onAddTask?: () => void;
}

/* ── Bar color by status ────────────────────────────────────────────────── */
function barBg(t: PmxExecutionTask): string {
  if (t.isBlocked) return "bg-red-500/80 border border-red-400/50";
  if (isOverdue(t)) return "bg-orange-500/75 border border-orange-400/40";
  if (t.status === "done") return "bg-emerald-500/60 border border-emerald-400/30";
  if (t.status === "review") return "bg-violet-500/70 border border-violet-400/40";
  if (t.status === "in_progress") return "bg-sky-500/80 border border-sky-400/50";
  return "bg-slate-500/50 border border-slate-400/20";
}

function barProgress(t: PmxExecutionTask): number {
  if (t.status === "done") return 100;
  if (t.status === "review") return 75;
  if (t.status === "in_progress") return 40;
  return 0;
}

/* ── Tooltip ──────────────────────────────────────────────────────────────── */
function BarTooltip({
  task, member, left, barW,
}: {
  task: PmxExecutionTask;
  member: PmxWorkspaceMember | null;
  left: number;
  barW: number;
}) {
  const statusLabel: Record<string, string> = {
    todo: "To do", in_progress: "In progress", review: "In review", done: "Done",
  };
  const prio: Record<string, string> = {
    highest: "Highest", high: "High", medium: "Medium", low: "Low", lowest: "Lowest",
  };
  // Clamp tooltip so it never overflows the right edge
  const tooltipLeft = Math.max(0, left + barW / 2 - 116);

  return (
    <div
      className="absolute z-[60] bottom-[calc(100%+6px)] bg-card border border-border/60 rounded-xl shadow-2xl p-3.5 w-[232px] text-left pointer-events-none"
      style={{ left: tooltipLeft }}
    >
      <p className="text-[13px] font-semibold text-foreground leading-snug line-clamp-2 mb-2.5">{task.title}</p>
      <div className="space-y-1.5">
        {task.department && (
          <Row label="Team" value={task.department} />
        )}
        {member && <Row label="Owner" value={member.name} />}
        <Row
          label="Status"
          value={statusLabel[task.status] ?? task.status}
          valueClass={
            task.status === "done" ? "text-emerald-400" :
            task.isBlocked ? "text-red-400" :
            task.status === "in_progress" ? "text-sky-400" : ""
          }
        />
        <Row label="Priority" value={prio[task.priority] ?? task.priority} />
        {task.startDate && <Row label="Start" value={formatShort(task.startDate)} />}
        {task.dueDate && (
          <Row
            label="Due"
            value={formatShort(task.dueDate)}
            valueClass={isOverdue(task) ? "text-orange-400" : ""}
          />
        )}
        <div className="mt-1.5">
          <div className="flex items-center justify-between text-[10.5px] mb-1">
            <span className="text-muted-foreground">Progress</span>
            <span className="text-foreground font-medium">{barProgress(task)}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted/30 overflow-hidden">
            <div className="h-full rounded-full bg-sky-400" style={{ width: `${barProgress(task)}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, valueClass = "" }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 text-[11.5px]">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className={cn("text-foreground font-medium truncate text-right", valueClass)}>{value}</span>
    </div>
  );
}

/* ── Date axis helpers ─────────────────────────────────────────────────── */
interface DateCol {
  label: string;
  subLabel?: string;
  startDay: number;   // day offset from rangeStart
  spanDays: number;
  isToday?: boolean;
  isWeekend?: boolean;
}

function buildMonthColumns(rangeStart: Date, rangeEnd: Date): DateCol[] {
  const cols: DateCol[] = [];
  let cur = startOfDay(rangeStart);
  while (cur < rangeEnd) {
    const y = cur.getFullYear();
    const m = cur.getMonth();
    // end of month
    const endOfMonth = new Date(y, m + 1, 1);
    const end = endOfMonth < rangeEnd ? endOfMonth : rangeEnd;
    const spanDays = Math.round((end.getTime() - cur.getTime()) / 86_400_000);
    cols.push({
      label: cur.toLocaleString("en-US", { month: "long" }),
      subLabel: String(y),
      startDay: Math.round((cur.getTime() - rangeStart.getTime()) / 86_400_000),
      spanDays,
    });
    cur = endOfMonth;
  }
  return cols;
}

// Vertical day-grid lines for month view — one per 7 days
function buildDayGridLines(rangeStart: Date, totalDays: number, pxPerDay: number): { x: number; isWeekend: boolean }[] {
  const lines: { x: number; isWeekend: boolean }[] = [];
  for (let d = 0; d < totalDays; d++) {
    const date = addDays(rangeStart, d);
    const dow = date.getDay();
    if (dow === 0 || dow === 1 || dow === 6) {
      lines.push({ x: d * pxPerDay, isWeekend: dow === 0 || dow === 6 });
    }
  }
  return lines;
}

// Week sub-labels inside month header
function buildWeekLabels(rangeStart: Date, totalDays: number, pxPerDay: number): { x: number; label: string }[] {
  const labels: { x: number; label: string }[] = [];
  let lastX = -999;
  for (let d = 0; d < totalDays; d += 7) {
    const date = addDays(rangeStart, d);
    const x = d * pxPerDay;
    if (x - lastX >= 40) {
      labels.push({ x, label: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) });
      lastX = x;
    }
  }
  return labels;
}

/* ── Single task bar ───────────────────────────────────────────────────── */
function TaskBar({
  task, member, dateToX, pxPerDay, trackWidth,
  onOpenTask, onReschedule,
}: {
  task: PmxExecutionTask;
  member: PmxWorkspaceMember | null;
  dateToX: (d: Date) => number;
  pxPerDay: number;
  trackWidth: number;
  onOpenTask: (t: PmxExecutionTask) => void;
  onReschedule: (t: PmxExecutionTask, mode: DragMode, delta: number) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const range = taskRange(task);

  const handleCommit = (_id: string, mode: DragMode, delta: number) => onReschedule(task, mode, delta);
  const { dragState, startDrag } = useDragReschedule(pxPerDay, handleCommit);

  if (!range) return null;

  const left = dateToX(range.start);
  const right = dateToX(range.end);
  const barW = Math.max(10, right - left);
  const isDragging = dragState?.id === task._id;
  const dx = isDragging ? dragState!.dayDelta * pxPerDay : 0;
  const pct = barProgress(task);
  // Title fits if bar is wider than ~80px
  const showLabel = barW > 80;

  return (
    <div
      className="absolute inset-y-0 flex items-center"
      style={{ left: 0, width: trackWidth }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Ghost while dragging */}
      {isDragging && (
        <div
          className="absolute h-[28px] rounded-md border border-dashed border-sky-400/30 pointer-events-none"
          style={{ left, width: barW }}
        />
      )}

      {/* Main bar */}
      <div
        onClick={() => onOpenTask(task)}
        onPointerDown={startDrag(task._id, "move")}
        className={cn(
          "absolute rounded-md cursor-grab active:cursor-grabbing overflow-hidden select-none group/bar",
          "flex items-center",
          barBg(task),
          isDragging && "opacity-60"
        )}
        style={{
          left: left + dx,
          width: barW,
          height: BAR_H,
          top: `calc(50% - ${BAR_H / 2}px)`,
        }}
        title={`${task.title}${task.dueDate ? ` · due ${formatShort(task.dueDate)}` : ""}`}
      >
        {/* Progress fill */}
        {pct > 0 && (
          <div
            className="absolute left-0 top-0 bottom-0 bg-white/10 pointer-events-none"
            style={{ width: `${pct}%` }}
          />
        )}

        {/* Resize start */}
        <div
          onPointerDown={startDrag(task._id, "resize-start")}
          className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize opacity-0 group-hover/bar:opacity-100 bg-black/15 rounded-l-md"
        />

        {/* Title inside bar */}
        {showLabel && (
          <span className="relative z-10 px-2.5 text-[11.5px] font-medium text-white/90 truncate pointer-events-none">
            {task.title}
          </span>
        )}

        {/* Resize end */}
        <div
          onPointerDown={startDrag(task._id, "resize-end")}
          className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize opacity-0 group-hover/bar:opacity-100 bg-black/15 rounded-r-md ml-auto"
        />
      </div>

      {/* Tooltip */}
      {hovered && !isDragging && range && (
        <BarTooltip task={task} member={member} left={left + dx} barW={barW} />
      )}
    </div>
  );
}

/* ── Milestone diamond ─────────────────────────────────────────────────── */
function MilestoneDiamond({
  milestone, x, onClick,
}: {
  milestone: PmxMilestone;
  x: number;
  onClick: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const past = milestone.targetDate && new Date(milestone.targetDate) < new Date();

  return (
    <div
      className="absolute top-1/2 -translate-y-1/2"
      style={{ left: x - 10 }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        onClick={onClick}
        className={cn(
          "h-5 w-5 rotate-45 border-2 transition-all hover:scale-125",
          past ? "bg-red-500/80 border-red-400" : "bg-sky-500/80 border-sky-300"
        )}
      />
      {hovered && (
        <div className="absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 z-50 whitespace-nowrap bg-card border border-border/60 rounded-lg shadow-xl px-3 py-2 text-left pointer-events-none">
          <p className="text-[12px] font-semibold text-foreground">◆ {milestone.name}</p>
          {milestone.targetDate && (
            <p className="text-[11px] text-muted-foreground mt-0.5">{formatShort(milestone.targetDate)}</p>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Dependency connector lines ─────────────────────────────────────────── */
// Simple right-angle SVG connector between two bar positions.
function DependencyLines({
  tasks, dateToX, totalRows, rowMap,
}: {
  tasks: PmxExecutionTask[];
  dateToX: (d: Date) => number;
  totalRows: number;
  rowMap: Map<string, number>; // taskId → row index
}) {
  const lines: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  for (const task of tasks) {
    if (!task.dependencyTaskIds?.length) continue;
    const toRow = rowMap.get(task._id);
    if (toRow === undefined) continue;
    const toRange = taskRange(task);
    if (!toRange) continue;
    const toX = dateToX(toRange.start);
    const toY = toRow * ROW_H + ROW_H / 2;

    for (const depId of task.dependencyTaskIds) {
      const fromRow = rowMap.get(depId);
      const depTask = tasks.find((t) => t._id === depId);
      if (fromRow === undefined || !depTask) continue;
      const fromRange = taskRange(depTask);
      if (!fromRange) continue;
      const fromX = dateToX(fromRange.end);
      const fromY = fromRow * ROW_H + ROW_H / 2;
      lines.push({ x1: fromX, y1: fromY, x2: toX, y2: toY });
    }
  }

  if (lines.length === 0) return null;

  const svgH = totalRows * ROW_H;
  return (
    <svg
      className="absolute inset-0 pointer-events-none z-[5]"
      style={{ width: "100%", height: svgH }}
      overflow="visible"
    >
      {lines.map((l, i) => {
        const midX = (l.x1 + l.x2) / 2;
        return (
          <path
            key={i}
            d={`M ${l.x1} ${l.y1} C ${midX} ${l.y1}, ${midX} ${l.y2}, ${l.x2} ${l.y2}`}
            fill="none"
            stroke="rgba(148,163,184,0.25)"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
        );
      })}
    </svg>
  );
}

/* ── Main component ─────────────────────────────────────────────────────── */
export default function ProGanttView({
  tasks, milestones, sprints, members,
  rangeStart, rangeEnd, scale,
  onOpenTask, onOpenMilestone, onReschedule, onAddTask,
}: ProGanttViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { containerRef, pxPerDay, totalDays } = useTimelineScale(rangeStart, rangeEnd);
  const trackWidth = Math.max(800, totalDays * pxPerDay);

  const dateToX = (d: Date) =>
    ((d.getTime() - rangeStart.getTime()) / 86_400_000) * pxPerDay;

  const todayX = dateToX(new Date());

  // ── Scroll today into view on mount
  useEffect(() => {
    if (!scrollRef.current || todayX <= 0) return;
    // Put today ~1/3 from left
    scrollRef.current.scrollLeft = Math.max(0, todayX - scrollRef.current.clientWidth * 0.33);
  }, [todayX]);

  // ── Build hierarchical work rows ───────────────────────────────────────
  type WorkRow =
    | { kind: "section"; label: string; id: string }
    | { kind: "sprint"; sprint: PmxSprint; id: string }
    | { kind: "task"; task: PmxExecutionTask; indent: number; id: string }
    | { kind: "milestone"; milestone: PmxMilestone; id: string }
    | { kind: "add"; label: string; id: string };

  const rows = useMemo<WorkRow[]>(() => {
    const result: WorkRow[] = [];

    // ── Sprints section
    const activeSprints = sprints.filter((s) => s.status !== "completed");
    if (activeSprints.length > 0) {
      result.push({ kind: "section", label: "SPRINTS", id: "sec-sprints" });
      for (const sp of activeSprints) {
        result.push({ kind: "sprint", sprint: sp, id: sp._id });
        // tasks in this sprint
        const spTasks = tasks.filter(
          (t) => t.sprintId === sp._id && t.status !== "done"
        );
        for (const t of spTasks.slice(0, 20)) {
          result.push({ kind: "task", task: t, indent: 1, id: t._id });
        }
      }
    }

    // ── Milestones / epics section
    if (milestones.length > 0) {
      result.push({ kind: "section", label: "MILESTONES", id: "sec-milestones" });
      for (const m of milestones) {
        result.push({ kind: "milestone", milestone: m, id: m._id });
        const mTasks = tasks.filter(
          (t) => t.milestoneId === m._id ||
            (!t.milestoneId && t.milestone === (m.legacyName || m.name))
        );
        for (const t of mTasks.slice(0, 20)) {
          result.push({ kind: "task", task: t, indent: 1, id: t._id });
        }
      }
    }

    // ── Ungrouped tasks (no sprint, no milestone)
    const groupedIds = new Set(
      tasks
        .filter((t) => t.sprintId || t.milestoneId || t.milestone)
        .map((t) => t._id)
    );
    const ungrouped = tasks.filter(
      (t) => !groupedIds.has(t._id) && t.status !== "done"
    );
    if (ungrouped.length > 0) {
      result.push({ kind: "section", label: "TASKS", id: "sec-tasks" });
      for (const t of ungrouped.slice(0, 40)) {
        result.push({ kind: "task", task: t, indent: 0, id: t._id });
      }
    }

    result.push({ kind: "add", label: "+ Add item", id: "add-item" });
    return result;
  }, [tasks, milestones, sprints]);

  // Row index map for dependency lines
  const rowMap = useMemo(() => {
    const m = new Map<string, number>();
    let i = 0;
    for (const r of rows) {
      if (r.kind === "task") m.set(r.task._id, i);
      i++;
    }
    return m;
  }, [rows]);

  // ── Collapse / expand sections
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggleSection = (id: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  // ── Date grid columns (month view default)
  const monthCols = useMemo(
    () => buildMonthColumns(rangeStart, rangeEnd),
    [rangeStart, rangeEnd]
  );
  const dayLines = useMemo(
    () => buildDayGridLines(rangeStart, totalDays, pxPerDay),
    [rangeStart, totalDays, pxPerDay]
  );
  const weekLabels = useMemo(
    () => buildWeekLabels(rangeStart, totalDays, pxPerDay),
    [rangeStart, totalDays, pxPerDay]
  );

  // ── Filter out collapsed children
  const visibleRows = useMemo(() => {
    let skip: string | null = null;
    return rows.filter((r) => {
      if (r.kind === "section") {
        skip = collapsed.has(r.id) ? r.id : null;
        return true;
      }
      if (skip !== null) return false;
      return true;
    });
  }, [rows, collapsed]);

  const scheduledTasks = useMemo(
    () =>
      visibleRows
        .filter((r): r is Extract<WorkRow, { kind: "task" }> => r.kind === "task")
        .map((r) => r.task),
    [visibleRows]
  );

  const totalBodyH =
    visibleRows.reduce((h, r) => {
      if (r.kind === "section") return h + GRP_H;
      if (r.kind === "milestone") return h + GRP_H;
      return h + ROW_H;
    }, 0) + 8; // small bottom padding

  return (
    <div className="flex h-full overflow-hidden border border-border/40 rounded-lg bg-background">

      {/* ── LEFT LABEL COLUMN ─────────────────────────────────────────── */}
      <div
        className="shrink-0 flex flex-col border-r border-border/40 bg-background z-20"
        style={{ width: LABEL_W }}
      >
        {/* Header placeholder — lines up with date header */}
        <div
          className="shrink-0 border-b border-border/30 bg-card/20 flex items-end px-4 pb-1.5"
          style={{ height: MONTH_H + DATE_H }}
        >
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground/70">
            Work
          </span>
        </div>

        {/* Work rows — scrolls vertically in sync with the right pane */}
        <div className="flex-1 overflow-y-auto scrollbar-none" id="gantt-left-scroll">
          {visibleRows.map((row) => {
            if (row.kind === "section") {
              const isCollapsed = collapsed.has(row.id);
              return (
                <div
                  key={row.id}
                  style={{ height: GRP_H }}
                  className="flex items-center gap-1.5 px-3 border-b border-border/20 bg-card/30 sticky-ish"
                >
                  <button
                    onClick={() => toggleSection(row.id)}
                    className="p-0.5 text-muted-foreground/40 hover:text-foreground shrink-0"
                  >
                    {isCollapsed
                      ? <ChevronRight className="h-3.5 w-3.5" />
                      : <ChevronDown className="h-3.5 w-3.5" />
                    }
                  </button>
                  <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted-foreground/60">
                    {row.label}
                  </span>
                </div>
              );
            }

            if (row.kind === "sprint") {
              const sp = row.sprint;
              return (
                <div
                  key={row.id}
                  style={{ height: ROW_H }}
                  className="flex items-center gap-2 px-4 border-b border-border/15 bg-sky-500/[0.02] hover:bg-muted/[0.08] transition-colors"
                >
                  <div className="h-3.5 w-3.5 rounded-sm border border-sky-500/40 bg-sky-500/10 shrink-0 flex items-center justify-center">
                    <span className="text-[7px] font-bold text-sky-400">S</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold text-foreground/90 truncate">{sp.name}</p>
                    {sp.goal && (
                      <p className="text-[10.5px] text-muted-foreground/60 truncate">{sp.goal}</p>
                    )}
                  </div>
                  <span className={cn(
                    "shrink-0 text-[9.5px] font-semibold uppercase px-1.5 py-0.5 rounded border",
                    sp.status === "active"
                      ? "text-sky-400 border-sky-500/30 bg-sky-500/10"
                      : "text-muted-foreground/50 border-border/30"
                  )}>
                    {sp.status}
                  </span>
                </div>
              );
            }

            if (row.kind === "milestone") {
              const m = row.milestone;
              return (
                <div
                  key={row.id}
                  style={{ height: GRP_H }}
                  className="flex items-center gap-2 px-4 border-b border-border/20 bg-card/20 cursor-pointer hover:bg-muted/10 transition-colors"
                  onClick={() => onOpenMilestone(m)}
                >
                  <span className="h-3 w-3 rotate-45 border border-sky-400/60 bg-sky-500/20 shrink-0" />
                  <span className="text-[12px] font-semibold text-foreground/85 truncate">{m.name}</span>
                  {m.targetDate && (
                    <span className="ml-auto text-[10.5px] text-muted-foreground/50 font-mono shrink-0">
                      {formatShort(m.targetDate)}
                    </span>
                  )}
                </div>
              );
            }

            if (row.kind === "task") {
              const t = row.task;
              const overdue = isOverdue(t);
              return (
                <div
                  key={row.id}
                  style={{ height: ROW_H }}
                  className="flex items-center border-b border-border/10 hover:bg-muted/[0.07] transition-colors"
                >
                  <div
                    className="flex items-center gap-2 min-w-0 flex-1 pr-3 h-full"
                    style={{ paddingLeft: 16 + row.indent * 24 }}
                  >
                    {t.status === "done" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    ) : t.isBlocked ? (
                      <ShieldAlert className="h-3.5 w-3.5 text-red-400 shrink-0" />
                    ) : overdue ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-orange-400 shrink-0" />
                    ) : (
                      <Circle className="h-3.5 w-3.5 text-muted-foreground/30 shrink-0" />
                    )}
                    <button
                      onClick={() => onOpenTask(t)}
                      className="min-w-0 text-left flex-1"
                    >
                      <p className="text-[12.5px] text-foreground/85 truncate leading-snug">{t.title}</p>
                      <p className="text-[10.5px] text-muted-foreground/50 truncate">
                        {t.department && <span>{t.department}</span>}
                        {t.dueDate && (
                          <span className={overdue ? "text-orange-400" : ""}>
                            {t.department ? " · " : ""}
                            {formatShort(t.dueDate)}
                          </span>
                        )}
                        {!t.dueDate && !t.startDate && (
                          <span className="text-muted-foreground/30"> No dates</span>
                        )}
                      </p>
                    </button>
                  </div>
                </div>
              );
            }

            if (row.kind === "add") {
              return (
                <div
                  key={row.id}
                  style={{ height: ROW_H }}
                  className="flex items-center px-4 border-b border-border/10"
                >
                  <button
                    onClick={onAddTask}
                    className="flex items-center gap-1.5 text-[12px] text-muted-foreground/50 hover:text-sky-400 transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add item
                  </button>
                </div>
              );
            }

            return null;
          })}
        </div>
      </div>

      {/* ── RIGHT GRID ──────────────────────────────────────────────────── */}
      <div className="flex-1 min-w-0 overflow-hidden flex flex-col">
        {/* Sticky date header */}
        <div
          className="shrink-0 border-b border-border/30 bg-card/20 overflow-hidden"
          style={{ height: MONTH_H + DATE_H }}
        >
          <div ref={containerRef} className="relative overflow-hidden" style={{ height: MONTH_H + DATE_H }}>
            {/* This div is sized to the track width so ResizeObserver gives us real px */}
            <div style={{ width: trackWidth, minWidth: 800, height: MONTH_H + DATE_H }}>
              {/* Month labels */}
              <div className="relative" style={{ height: MONTH_H }}>
                {monthCols.map((col, i) => (
                  <div
                    key={i}
                    className="absolute top-0 bottom-0 flex items-center overflow-hidden px-4 border-r border-border/20"
                    style={{ left: col.startDay * pxPerDay, width: col.spanDays * pxPerDay }}
                  >
                    {/* A month with only a few days showing has no room for its name. */}
                    {col.spanDays * pxPerDay >= 110 && (
                      <>
                        <span className="text-[14px] font-semibold text-foreground/80 truncate">
                          {col.label}
                        </span>
                        <span className="ml-2 text-[11px] text-muted-foreground/50">{col.subLabel}</span>
                      </>
                    )}
                  </div>
                ))}
              </div>
              {/* Week date labels */}
              <div className="relative border-t border-border/20" style={{ height: DATE_H }}>
                {/* Today pill sits in the date row (it is a date), on an opaque
                    background, so it never collides with the month name. */}
                {todayX >= 0 && todayX <= trackWidth && (
                  <div
                    className="absolute top-1/2 -translate-y-1/2 z-10 pointer-events-none"
                    style={{ left: Math.max(0, todayX - 20) }}
                  >
                    <span className="text-[9.5px] font-bold uppercase tracking-wider text-sky-300 bg-background border border-sky-500/40 px-1.5 py-0.5 rounded shadow-sm">
                      Today
                    </span>
                  </div>
                )}
                {weekLabels.map((l, i) => (
                  <span
                    key={i}
                    className="absolute top-1/2 -translate-y-1/2 text-[10.5px] text-muted-foreground/60 whitespace-nowrap"
                    style={{ left: l.x + 4 }}
                  >
                    {l.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable grid body */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-auto scrollbar-thin scrollbar-thumb-border/40 scrollbar-track-transparent"
          onScroll={(e) => {
            // Sync left panel vertical scroll
            const left = document.getElementById("gantt-left-scroll");
            if (left) left.scrollTop = (e.target as HTMLDivElement).scrollTop;
          }}
        >
          <div
            className="relative"
            style={{ width: Math.max(800, trackWidth), minHeight: totalBodyH }}
          >
            {/* Weekend / day grid lines */}
            {dayLines.map((l, i) => (
              <div
                key={i}
                className={cn(
                  "absolute top-0 bottom-0 pointer-events-none",
                  l.isWeekend ? "bg-muted/[0.04] w-[1px]" : "border-l border-border/[0.07]"
                )}
                style={{ left: l.x }}
              />
            ))}

            {/* Today vertical line */}
            {todayX >= 0 && (
              <div
                className="absolute top-0 bottom-0 z-20 pointer-events-none"
                style={{ left: todayX }}
              >
                <div className="w-px h-full bg-sky-400/50" />
              </div>
            )}

            {/* Dependency lines */}
            <DependencyLines
              tasks={scheduledTasks}
              dateToX={dateToX}
              totalRows={visibleRows.length}
              rowMap={rowMap}
            />

            {/* Row tracks */}
            {(() => {
              let yOffset = 0;
              return visibleRows.map((row) => {
                const h = row.kind === "section" || row.kind === "milestone" ? GRP_H : ROW_H;
                const y = yOffset;
                yOffset += h;

                if (row.kind === "section") {
                  return (
                    <div
                      key={row.id}
                      className="absolute w-full border-b border-border/20 bg-card/30"
                      style={{ top: y, height: h }}
                    />
                  );
                }

                if (row.kind === "sprint") {
                  const sp = row.sprint;
                  const start = sp.startDate ? new Date(sp.startDate) : null;
                  const end = sp.endDate ? new Date(sp.endDate) : null;
                  const barLeft = start ? dateToX(start) : null;
                  const barRight = end ? dateToX(end) : null;
                  const bw = barLeft !== null && barRight !== null ? Math.max(10, barRight - barLeft) : null;
                  return (
                    <div
                      key={row.id}
                      className="absolute w-full border-b border-border/10 bg-sky-500/[0.015]"
                      style={{ top: y, height: ROW_H }}
                    >
                      {barLeft !== null && bw !== null && (
                        <div
                          className="absolute rounded-md bg-sky-500/30 border border-sky-400/30 flex items-center px-2.5"
                          style={{
                            left: barLeft,
                            width: bw,
                            height: BAR_H,
                            top: (ROW_H - BAR_H) / 2,
                          }}
                        >
                          <span className="text-[11px] font-medium text-sky-300/90 truncate">{sp.name}</span>
                        </div>
                      )}
                    </div>
                  );
                }

                if (row.kind === "milestone") {
                  const m = row.milestone;
                  const mx = m.targetDate ? dateToX(new Date(m.targetDate)) : null;
                  return (
                    <div
                      key={row.id}
                      className="absolute w-full border-b border-border/20"
                      style={{ top: y, height: GRP_H }}
                    >
                      {mx !== null && (
                        <MilestoneDiamond
                          milestone={m}
                          x={mx}
                          onClick={() => onOpenMilestone(m)}
                        />
                      )}
                    </div>
                  );
                }

                if (row.kind === "task") {
                  const t = row.task;
                  const member = t.assigneeUserId
                    ? members.find((m) => m.userId === t.assigneeUserId) ?? null
                    : null;
                  return (
                    <div
                      key={row.id}
                      className="absolute w-full border-b border-border/[0.08]"
                      style={{ top: y, height: ROW_H }}
                    >
                      <TaskBar
                        task={t}
                        member={member}
                        dateToX={dateToX}
                        pxPerDay={pxPerDay}
                        trackWidth={trackWidth}
                        onOpenTask={onOpenTask}
                        onReschedule={onReschedule}
                      />
                    </div>
                  );
                }

                if (row.kind === "add") {
                  return (
                    <div
                      key={row.id}
                      className="absolute w-full"
                      style={{ top: y, height: ROW_H }}
                    />
                  );
                }

                return null;
              });
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}
