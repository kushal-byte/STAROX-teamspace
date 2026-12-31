import { useMemo, useState } from "react";
import { ExternalCalendarPanel, useExternalCalendar, daysTouched, timeLabel, type ExternalEvent } from "@/pages/pmx/calendar/ExternalCalendars";
import {
  DndContext, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { usePmxStore, PMX_DEPARTMENTS, type PmxExecutionTask, type PmxDepartment, type PmxWorkspaceMember } from "@/lib/pmxStore";
import {
  CalendarDays, ChevronLeft, ChevronRight, CheckCircle2, Circle, GripVertical, ChevronDown, Plus, X, AlertCircle, Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { DEPARTMENT_COLORS, DEPARTMENT_DOT } from "@/lib/pmxExecutionHealth";
import Avatar from "@/components/pmx/Avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import IssueDetailDrawer from "./backlog/IssueDetailDrawer";

import { confirmDialog } from "@/lib/dialogs";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** Task titles shown inside a month cell before "+N more". */
const MAX_CHIPS_PER_CELL = 3;
const UPCOMING_DAYS = 7;

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function daysUntil(dueDateIso: string): number {
  const due = new Date(dueDateIso);
  const dueMidnight = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((dueMidnight.getTime() - todayMidnight.getTime()) / 86_400_000);
}

const isOverdue = (t: PmxExecutionTask) => t.status !== "done" && !!t.dueDate && daysUntil(t.dueDate) < 0;

// Never colour-only: every urgency state carries real text too.
function urgencyOf(task: PmxExecutionTask): { label: string; dot: string; text: string } | null {
  if (task.status === "done" || !task.dueDate) return null;
  const days = daysUntil(task.dueDate);
  if (days < 0) return { label: days === -1 ? "1 day overdue" : `${-days} days overdue`, dot: "bg-red-400", text: "text-red-400" };
  if (days === 0) return { label: "Due today", dot: "bg-amber-400", text: "text-amber-400" };
  if (days === 1) return { label: "Due tomorrow", dot: "bg-amber-400/70", text: "text-amber-400/90" };
  return null;
}

/** Overdue first, then open work, then done; by priority within each. */
const PRIORITY_RANK: Record<string, number> = { highest: 0, high: 1, medium: 2, low: 3, lowest: 4 };
function sortForDay(a: PmxExecutionTask, b: PmxExecutionTask): number {
  const group = (t: PmxExecutionTask) => (t.status === "done" ? 2 : isOverdue(t) ? 0 : 1);
  return group(a) - group(b) || (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2);
}

// Drag ids are prefixed by where the drag started: the same task can be on
// screen twice (grid chip + side-panel row), and dnd-kit needs unique ids.
const dragId = (where: "cell" | "row", taskId: string) => `${where}:${taskId}`;
const taskIdFromDrag = (id: string) => id.slice(id.indexOf(":") + 1);

type CalendarFilter = "all" | "mine" | "sprint";

export default function PmxCalendar() {
  const { tasks, sprints, members, role, updateTask, deleteTask, addComment, deleteComment, createTaskOptimistic } = usePmxStore();
  const selfId = (window as any).Clerk?.user?.id;
  const [viewMonth, setViewMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [filter, setFilter] = useState<CalendarFilter>("all");
  const [deptFilter, setDeptFilter] = useState<Set<PmxDepartment>>(new Set());
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [adding, setAdding] = useState(false);

  const activeSprint = useMemo(() => sprints.find((s) => s.status === "active"), [sprints]);
  const canEdit = role !== "viewer";

  // `tasks` is already server-scoped to what this user may see (GET /tasks
  // filters by team membership below PM-tier) — nothing extra to enforce.
  const scopeFilteredTasks = useMemo(() => {
    if (filter === "mine") return tasks.filter((t) => t.assigneeUserId === selfId);
    if (filter === "sprint") return activeSprint ? tasks.filter((t) => t.sprintId === activeSprint._id) : [];
    return tasks;
  }, [tasks, filter, selfId, activeSprint]);

  const filteredTasks = useMemo(() => {
    if (deptFilter.size === 0) return scopeFilteredTasks;
    return scopeFilteredTasks.filter((t) => deptFilter.has(t.department));
  }, [scopeFilteredTasks, deptFilter]);

  const tasksByDay = useMemo(() => {
    const map = new Map<string, PmxExecutionTask[]>();
    for (const t of filteredTasks) {
      if (!t.dueDate) continue;
      const d = new Date(t.dueDate);
      if (isNaN(d.getTime())) continue;
      const key = dayKey(d);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    }
    for (const list of map.values()) list.sort(sortForDay);
    return map;
  }, [filteredTasks]);

  const cells = useMemo(() => {
    const startOffset = viewMonth.getDay();
    const gridStart = new Date(viewMonth);
    gridStart.setDate(gridStart.getDate() - startOffset);
    // Only as many weeks as the month needs (5 or 6), so short months don't
    // end in an empty row.
    const daysInMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate();
    const weeks = Math.ceil((startOffset + daysInMonth) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => {
      const d = new Date(gridStart);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [viewMonth]);

  const cellByKey = useMemo(() => new Map(cells.map((d) => [dayKey(d), d])), [cells]);

  // Personal calendars (Google / Outlook): my events, and teammates' busy
  // blocks if they share them, for the days on screen.
  const projectIdForCal = usePmxStore((s) => s.projectId);
  const rangeFrom = cells[0];
  const rangeTo = useMemo(() => { const d = new Date(cells[cells.length - 1]); d.setDate(d.getDate() + 1); return d; }, [cells]);
  const ext = useExternalCalendar(projectIdForCal, rangeFrom, rangeTo);
  type ExtItem = { kind: "event"; event: ExternalEvent } | { kind: "busy"; userId: string; start: string; allDay: boolean };
  const externalByDay = useMemo(() => {
    const map = new Map<string, ExtItem[]>();
    const push = (key: string, item: ExtItem) => { const list = map.get(key) || []; list.push(item); map.set(key, list); };
    for (const e of ext.events) for (const d of daysTouched(e.start, e.end, e.allDay)) push(dayKey(d), { kind: "event", event: e });
    for (const b of ext.busy) for (const d of daysTouched(b.start, b.end, b.allDay)) push(dayKey(d), { kind: "busy", userId: b.userId, start: b.start, allDay: b.allDay });
    for (const list of map.values()) list.sort((a, b) => (a.kind === "event" ? a.event.start : a.start).localeCompare(b.kind === "event" ? b.event.start : b.start));
    return map;
  }, [ext.events, ext.busy]);
  const memberName = (userId: string) => members.find((m) => m.userId === userId)?.name || "Teammate";
  const sharingNames = (ext.connections?.sharingUserIds || []).filter((id) => id !== selfId).map(memberName);

  // Month summary for the header.
  const monthStats = useMemo(() => {
    let due = 0, done = 0, overdue = 0;
    for (const t of filteredTasks) {
      if (!t.dueDate) continue;
      const d = new Date(t.dueDate);
      if (d.getMonth() !== viewMonth.getMonth() || d.getFullYear() !== viewMonth.getFullYear()) continue;
      due += 1;
      if (t.status === "done") done += 1;
      else if (isOverdue(t)) overdue += 1;
    }
    return { due, done, overdue };
  }, [filteredTasks, viewMonth]);

  // Side panel default (no day picked): what's overdue and what's coming up.
  const agenda = useMemo(() => {
    const overdue = filteredTasks.filter(isOverdue).sort(sortForDay);
    const upcoming: Array<{ date: Date; tasks: PmxExecutionTask[] }> = [];
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    for (let i = 0; i < UPCOMING_DAYS; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const list = (tasksByDay.get(dayKey(d)) || []).filter((t) => t.status !== "done");
      if (list.length) upcoming.push({ date: d, tasks: list });
    }
    return { overdue, upcoming };
  }, [filteredTasks, tasksByDay]);

  const toggleDept = (dep: PmxDepartment) => {
    setDeptFilter((prev) => {
      const next = new Set(prev);
      if (!next.delete(dep)) next.add(dep);
      return next;
    });
  };

  // Drag any task (grid chip or panel row) onto another day to reschedule.
  // Persisted through updateTask, which reconciles from the real response.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } })
  );

  const handleDragEnd = async (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over) return;
    const targetDate = cellByKey.get(String(over.id));
    if (!targetDate) return;
    const task = tasks.find((t) => t._id === taskIdFromDrag(String(active.id)));
    if (!task || !task.dueDate) return;
    if (isSameDay(new Date(task.dueDate), targetDate)) return;
    // Keep the time of day the task already had; only the date moves.
    const due = new Date(task.dueDate);
    const next = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), due.getHours(), due.getMinutes());
    setSavingId(task._id);
    await updateTask(task._id, { dueDate: next.toISOString() });
    setSavingId(null);
  };

  const addTaskOnDay = async () => {
    const title = newTitle.trim();
    if (!title || !selectedDay) return;
    setAdding(true);
    const due = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), selectedDay.getDate(), 12, 0);
    await createTaskOptimistic({ title, description: title, priority: "medium", dueDate: due.toISOString() });
    setNewTitle("");
    setAdding(false);
  };

  const goToday = () => {
    const d = new Date();
    setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setSelectedDay(d);
  };

  const selectedTasks = selectedDay ? tasksByDay.get(dayKey(selectedDay)) || [] : [];
  const today = new Date();
  const openTask = openTaskId ? tasks.find((t) => t._id === openTaskId) || null : null;
  const memberOf = (t: PmxExecutionTask) => members.find((m) => m.userId === t.assigneeUserId) || null;
  const deptLabel = deptFilter.size === 0 ? "All teams" : deptFilter.size === 1 ? [...deptFilter][0] : `${deptFilter.size} teams`;

  return (
    <div className="flex flex-col min-h-full bg-background">
      <div className="w-full max-w-[1400px] mx-auto px-5 sm:px-8 pt-7 pb-16">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
                <CalendarDays className="h-4 w-4 text-sky-400" />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {viewMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
              </h1>
            </div>
            <div className="mt-2 flex items-center gap-2 flex-wrap text-xs">
              <span className="text-muted-foreground"><span className="font-semibold text-foreground tabular-nums">{monthStats.due}</span> due this month</span>
              <span className="text-muted-foreground/40">·</span>
              <span className="text-muted-foreground"><span className="font-semibold text-emerald-400 tabular-nums">{monthStats.done}</span> done</span>
              {monthStats.overdue > 0 && (
                <>
                  <span className="text-muted-foreground/40">·</span>
                  <span className="flex items-center gap-1 text-red-400">
                    <AlertCircle className="h-3.5 w-3.5" />
                    <span className="font-semibold tabular-nums">{monthStats.overdue}</span> overdue
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={goToday}
              className="h-9 px-3.5 rounded-lg border border-border/60 text-sm font-medium text-foreground hover:bg-muted/40 transition-colors"
            >
              Today
            </button>
            <button
              onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
              aria-label="Previous month"
              className="h-9 w-9 flex items-center justify-center rounded-lg border border-border/60 hover:bg-muted/40 text-muted-foreground hover:text-foreground transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
              aria-label="Next month"
              className="h-9 w-9 flex items-center justify-center rounded-lg border border-border/60 hover:bg-muted/40 text-muted-foreground hover:text-foreground transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Toolbar: scope + team filter */}
        <div className="mt-5 flex items-center gap-2 flex-wrap">
          <div className="flex rounded-lg border border-border/60 p-0.5" role="group" aria-label="Whose work">
            {([
              { key: "all", label: "My team" },
              { key: "mine", label: "My work" },
              ...(activeSprint ? [{ key: "sprint", label: activeSprint.name } as const] : []),
            ] as { key: CalendarFilter; label: string }[]).map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "px-3 py-1.5 rounded-md text-[13px] font-medium transition-colors",
                  filter === f.key ? "bg-muted text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          <Popover>
            <PopoverTrigger asChild>
              <button className={cn(
                "flex items-center gap-2 h-9 px-3 rounded-lg border text-[13px] font-medium transition-colors",
                deptFilter.size ? "border-sky-500/40 bg-sky-500/10 text-sky-400" : "border-border/60 text-muted-foreground hover:text-foreground"
              )}>
                <Users className="h-3.5 w-3.5" />
                {deptLabel}
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-60 p-1.5">
              <div className="max-h-80 overflow-y-auto">
                {PMX_DEPARTMENTS.map((dep) => {
                  const active = deptFilter.has(dep);
                  return (
                    <button
                      key={dep}
                      onClick={() => toggleDept(dep)}
                      className="w-full flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted/50 transition-colors"
                    >
                      <span className={cn(
                        "h-4 w-4 rounded border flex items-center justify-center shrink-0",
                        active ? "bg-sky-500 border-sky-500" : "border-border"
                      )}>
                        {active && <CheckCircle2 className="h-3 w-3 text-white" />}
                      </span>
                      <span className={cn("h-2 w-2 rounded-full shrink-0", DEPARTMENT_DOT[dep])} />
                      <span className="text-foreground">{dep}</span>
                    </button>
                  );
                })}
              </div>
              {deptFilter.size > 0 && (
                <button onClick={() => setDeptFilter(new Set())} className="mt-1 w-full rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted/50 hover:text-foreground text-left">
                  Show all teams
                </button>
              )}
            </PopoverContent>
          </Popover>
        </div>

        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
          <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
            {/* Month grid (sm and up) */}
            <div className="hidden sm:block rounded-xl border border-border/60 overflow-hidden bg-card/20">
              <div className="grid grid-cols-7 border-b border-border/60">
                {WEEKDAYS.map((w, i) => (
                  <div key={w} className={cn(
                    "py-2.5 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground",
                    (i === 0 || i === 6) && "bg-muted/10"
                  )}>
                    {w}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {cells.map((d, i) => (
                  <DayCell
                    key={dayKey(d)}
                    date={d}
                    column={i % 7}
                    lastRow={i >= cells.length - 7}
                    inMonth={d.getMonth() === viewMonth.getMonth()}
                    isToday={isSameDay(d, today)}
                    isSelected={!!selectedDay && isSameDay(d, selectedDay)}
                    dayTasks={tasksByDay.get(dayKey(d)) || []}
                    external={externalByDay.get(dayKey(d)) || []}
                    memberName={memberName}
                    canDrag={canEdit}
                    savingId={savingId}
                    onSelect={() => setSelectedDay(selectedDay && isSameDay(d, selectedDay) ? null : d)}
                    onOpenTask={setOpenTaskId}
                  />
                ))}
              </div>
            </div>

            {/* Mobile: agenda of days that have work */}
            <div className="sm:hidden space-y-2">
              {cells
                .filter((d) => d.getMonth() === viewMonth.getMonth() && (tasksByDay.get(dayKey(d))?.length || 0) > 0)
                .map((d) => (
                  <div key={dayKey(d)} className="rounded-xl border border-border/50 bg-card/30 p-3">
                    <p className={cn("text-sm font-semibold", isSameDay(d, today) ? "text-sky-400" : "text-foreground")}>
                      {d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}
                    </p>
                    <div className="mt-2 space-y-1">
                      {(tasksByDay.get(dayKey(d)) || []).map((t) => (
                        <button key={t._id} onClick={() => setOpenTaskId(t._id)} className="w-full flex items-center gap-2 text-left text-sm">
                          <span className={cn("h-2 w-2 rounded-full shrink-0", DEPARTMENT_DOT[t.department])} />
                          <span className={cn("truncate", t.status === "done" ? "text-muted-foreground line-through" : isOverdue(t) ? "text-red-400" : "text-foreground")}>{t.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              {cells.filter((d) => d.getMonth() === viewMonth.getMonth() && (tasksByDay.get(dayKey(d))?.length || 0) > 0).length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-8">Nothing due this month.</p>
              )}
            </div>

            {/* Side panel: the picked day, or overdue + coming up */}
            <div className="space-y-3 self-start xl:sticky xl:top-4">
            <ExternalCalendarPanel
              connections={ext.connections}
              errors={ext.errors}
              loading={ext.loading}
              onRefresh={ext.refresh}
              onShareChange={ext.setShareBusy}
              sharingNames={sharingNames}
            />
            <aside className="rounded-xl border border-border/60 bg-card/30 p-4">
              {selectedDay && (externalByDay.get(dayKey(selectedDay)) || []).length > 0 && (
                <div className="mb-3 space-y-1 border-b border-border/50 pb-3">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">Calendar</p>
                  {(externalByDay.get(dayKey(selectedDay)) || []).map((it, i) => it.kind === "event" ? (
                    <a key={`e-${it.event.id}-${i}`} href={it.event.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-muted/40">
                      <span className="w-14 shrink-0 tabular-nums text-muted-foreground">{timeLabel(it.event.start, it.event.allDay)}</span>
                      <span className="truncate text-indigo-300">{it.event.title}</span>
                    </a>
                  ) : (
                    <div key={`b-${it.userId}-${i}`} className="flex items-center gap-2 px-1.5 py-1 text-xs">
                      <span className="w-14 shrink-0 tabular-nums text-muted-foreground">{timeLabel(it.start, it.allDay)}</span>
                      <span className="truncate text-muted-foreground">{memberName(it.userId)} · busy</span>
                    </div>
                  ))}
                </div>
              )}
              {selectedDay ? (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-semibold text-foreground">
                        {selectedDay.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {selectedTasks.length === 0 ? "Nothing due" : `${selectedTasks.length} task${selectedTasks.length === 1 ? "" : "s"} due`}
                        {canEdit && selectedTasks.length > 0 && " · drag one onto another day to move it"}
                      </p>
                    </div>
                    <button onClick={() => setSelectedDay(null)} aria-label="Close day" className="p-1 rounded-md text-muted-foreground hover:bg-muted/50 hover:text-foreground">
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {canEdit && (
                    <form
                      onSubmit={(e) => { e.preventDefault(); addTaskOnDay(); }}
                      className="mt-3 flex items-center gap-2 rounded-lg border border-border/60 bg-background/40 px-2.5 focus-within:border-sky-500/50"
                    >
                      <Plus className="h-4 w-4 text-muted-foreground shrink-0" />
                      <input
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        placeholder="Add a task due this day"
                        disabled={adding}
                        className="flex-1 bg-transparent py-2 text-sm text-foreground placeholder:text-muted-foreground/60 outline-none"
                      />
                    </form>
                  )}

                  <div className="mt-3 divide-y divide-border/30">
                    {selectedTasks.map((t) => (
                      <TaskRow key={t._id} task={t} assignee={memberOf(t)} canDrag={canEdit} saving={savingId === t._id} onOpen={() => setOpenTaskId(t._id)} />
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <p className="text-base font-semibold text-foreground">Coming up</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Overdue and the next {UPCOMING_DAYS} days · pick a day to see it</p>

                  {agenda.overdue.length > 0 && (
                    <div className="mt-4">
                      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-red-400">
                        <AlertCircle className="h-3.5 w-3.5" /> Overdue · {agenda.overdue.length}
                      </p>
                      <div className="mt-1 divide-y divide-border/30">
                        {agenda.overdue.slice(0, 6).map((t) => (
                          <TaskRow key={t._id} task={t} assignee={memberOf(t)} canDrag={canEdit} saving={savingId === t._id} onOpen={() => setOpenTaskId(t._id)} />
                        ))}
                      </div>
                    </div>
                  )}

                  {agenda.upcoming.map(({ date, tasks: list }) => (
                    <div key={dayKey(date)} className="mt-4">
                      <button
                        onClick={() => { setViewMonth(new Date(date.getFullYear(), date.getMonth(), 1)); setSelectedDay(date); }}
                        className="text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                      >
                        {isSameDay(date, today) ? "Today" : daysUntil(date.toISOString()) === 1 ? "Tomorrow" : date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })}
                        <span className="ml-1.5 font-normal normal-case tracking-normal">· {list.length}</span>
                      </button>
                      <div className="mt-1 divide-y divide-border/30">
                        {list.map((t) => (
                          <TaskRow key={t._id} task={t} assignee={memberOf(t)} canDrag={canEdit} saving={savingId === t._id} onOpen={() => setOpenTaskId(t._id)} />
                        ))}
                      </div>
                    </div>
                  ))}

                  {agenda.overdue.length === 0 && agenda.upcoming.length === 0 && (
                    <div className="mt-6 flex flex-col items-center text-center py-6">
                      <CheckCircle2 className="h-7 w-7 text-emerald-400/70" />
                      <p className="mt-2 text-sm font-medium text-foreground">Nothing due this week</p>
                      <p className="text-xs text-muted-foreground mt-0.5">Pick a day on the calendar to plan work for it.</p>
                    </div>
                  )}
                </>
              )}
            </aside>
            </div>
          </div>
        </DndContext>
      </div>

      <IssueDetailDrawer
        task={openTask}
        allTasks={tasks}
        members={members}
        sprints={sprints}
        onClose={() => setOpenTaskId(null)}
        onUpdate={async (id, patch) => {
          await updateTask(id, patch);
        }}
        onDelete={async (t) => {
          if (!await confirmDialog(`Delete "${t.title}"?`)) return;
          await deleteTask(t._id);
          setOpenTaskId(null);
        }}
        onAddComment={(taskId, content) => addComment(taskId, content).then(() => undefined)}
        onDeleteComment={(taskId, commentId) => deleteComment(taskId, commentId).then(() => undefined)}
        onCreateSubtask={async (parentId, title) => {
          await createTaskOptimistic({ title, description: title, issueType: "subtask", priority: "medium", parentId });
        }}
        onOpenIssue={(t) => setOpenTaskId(t._id)}
      />
    </div>
  );
}

// One month cell: the day's actual task titles (overdue first), each a
// draggable chip that opens the task; "+N more" opens the day in the side
// panel. The cell itself is the drop target for rescheduling.
function DayCell({
  date, column, lastRow, inMonth, isToday, isSelected, dayTasks, external = [], memberName, canDrag, savingId, onSelect, onOpenTask,
}: {
  external?: Array<{ kind: "event"; event: ExternalEvent } | { kind: "busy"; userId: string; start: string; allDay: boolean }>;
  memberName?: (userId: string) => string;
  date: Date;
  column: number;
  lastRow: boolean;
  inMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  dayTasks: PmxExecutionTask[];
  canDrag: boolean;
  savingId: string | null;
  onSelect: () => void;
  onOpenTask: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dayKey(date) });
  const shown = dayTasks.slice(0, MAX_CHIPS_PER_CELL);
  const hidden = dayTasks.length - shown.length;
  const weekend = column === 0 || column === 6;

  return (
    <div
      ref={setNodeRef}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(); } }}
      role="button"
      tabIndex={0}
      aria-label={`${date.toDateString()}, ${dayTasks.length} task${dayTasks.length === 1 ? "" : "s"} due`}
      className={cn(
        "relative min-h-[124px] p-2 flex flex-col gap-1 cursor-pointer transition-colors outline-none",
        column < 6 && "border-r border-border/40",
        !lastRow && "border-b border-border/40",
        weekend && "bg-muted/[0.06]",
        "hover:bg-muted/20 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500/60",
        isToday && "bg-sky-500/[0.06]",
        isSelected && "bg-sky-500/10 ring-2 ring-inset ring-sky-500/50",
        isOver && "bg-sky-500/15 ring-2 ring-inset ring-sky-400"
      )}
    >
      <div className="flex items-center justify-between">
        <span className={cn(
          "h-7 min-w-7 px-1.5 inline-flex items-center justify-center rounded-full text-sm tabular-nums",
          isToday ? "bg-sky-500 text-white font-bold" : inMonth ? "text-foreground font-medium" : "text-muted-foreground/40"
        )}>
          {date.getDate() === 1 && !isToday ? date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : date.getDate()}
        </span>
        {dayTasks.length > MAX_CHIPS_PER_CELL && (
          <span className="text-[11px] text-muted-foreground tabular-nums">{dayTasks.length}</span>
        )}
      </div>
      <div className={cn("flex flex-col gap-1", !inMonth && "opacity-50")}>
        {shown.map((t) => (
          <TaskChip key={t._id} task={t} canDrag={canDrag} saving={savingId === t._id} onOpen={() => onOpenTask(t._id)} />
        ))}
        {external.slice(0, 2).map((it, i) => it.kind === "event" ? (
          <span key={`e${i}`} title={`${timeLabel(it.event.start, it.event.allDay)} · ${it.event.title}`} className="truncate rounded border-l-2 border-indigo-400 bg-indigo-500/10 px-1.5 py-0.5 text-[11px] text-indigo-200">
            {!it.event.allDay && <span className="mr-1 tabular-nums text-indigo-300/70">{timeLabel(it.event.start, false)}</span>}{it.event.title}
          </span>
        ) : (
          <span key={`b${i}`} className="truncate rounded border border-dashed border-border/70 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            {memberName ? memberName(it.userId) : "Teammate"} busy
          </span>
        ))}
        {external.length > 2 && <span className="px-1.5 text-[10.5px] text-indigo-300/80">+{external.length - 2} on calendar</span>}
        {hidden > 0 && (
          <button
            onClick={(e) => { e.stopPropagation(); onSelect(); }}
            className="self-start px-1.5 text-xs font-medium text-sky-400 hover:text-sky-300 hover:underline"
          >
            +{hidden} more
          </button>
        )}
      </div>
    </div>
  );
}

function TaskChip({ task, canDrag, saving, onOpen }: { task: PmxExecutionTask; canDrag: boolean; saving: boolean; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: dragId("cell", task._id), disabled: !canDrag });
  const done = task.status === "done";
  const overdue = isOverdue(task);
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 30 } : undefined;
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
      title={`${task.title} · ${task.department}${overdue ? " · overdue" : done ? " · done" : ""}`}
      className={cn(
        "group flex items-center gap-1.5 rounded-md border pl-0 pr-1.5 py-1 text-xs leading-tight cursor-pointer overflow-hidden",
        "bg-card/80 border-border/50 hover:border-border hover:bg-card",
        overdue && "border-red-500/40 bg-red-500/[0.07]",
        isDragging && "shadow-xl ring-1 ring-sky-400 cursor-grabbing",
        saving && "opacity-60"
      )}
    >
      <span className={cn("self-stretch w-[3px] rounded-r shrink-0", DEPARTMENT_DOT[task.department])} aria-hidden />
      {done ? (
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
      ) : overdue ? (
        <AlertCircle className="h-3.5 w-3.5 text-red-400 shrink-0" />
      ) : null}
      <span className={cn(
        "truncate font-medium",
        done ? "text-muted-foreground line-through" : overdue ? "text-red-300" : "text-foreground"
      )}>
        {task.title}
      </span>
    </div>
  );
}

// One row in the side panel — draggable onto a day, opens the task drawer.
// PointerSensor's 4px activation distance lets click and drag coexist.
function TaskRow({
  task, assignee, canDrag, saving, onOpen,
}: {
  task: PmxExecutionTask;
  assignee: PmxWorkspaceMember | null;
  canDrag: boolean;
  saving: boolean;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: dragId("row", task._id), disabled: !canDrag });
  const urgency = urgencyOf(task);
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 30 } : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={onOpen}
      className={cn(
        "flex items-center gap-2.5 py-2.5 cursor-pointer hover:bg-muted/20 -mx-2 px-2 rounded-md transition-colors",
        isDragging && "opacity-60 shadow-lg bg-card",
        saving && "opacity-60"
      )}
    >
      {canDrag && (
        <span {...attributes} {...listeners} onClick={(e) => e.stopPropagation()} className="-ml-1 text-muted-foreground/40 hover:text-muted-foreground cursor-grab active:cursor-grabbing shrink-0" aria-label="Drag to another day">
          <GripVertical className="h-4 w-4" />
        </span>
      )}
      {task.status === "done" ? (
        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
      ) : (
        <Circle className="h-4 w-4 text-muted-foreground/50 shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <span className={cn("text-sm truncate block", task.status === "done" ? "text-muted-foreground line-through" : "text-foreground")}>{task.title}</span>
        <span className="flex items-center gap-2 mt-0.5">
          <span className={cn("flex items-center gap-1 text-[11px] font-medium", DEPARTMENT_COLORS[task.department].split(" ")[0])}>
            <span className={cn("h-1.5 w-1.5 rounded-full", DEPARTMENT_DOT[task.department])} />
            {task.department}
          </span>
          {urgency && (
            <span className={cn("flex items-center gap-1 text-[11px] font-medium", urgency.text)}>
              <span className={cn("h-1.5 w-1.5 rounded-full", urgency.dot)} />
              {urgency.label}
            </span>
          )}
        </span>
      </div>
      {saving && <span className="text-[11px] text-muted-foreground shrink-0">Saving…</span>}
      <Avatar member={assignee} size="sm" />
    </div>
  );
}
