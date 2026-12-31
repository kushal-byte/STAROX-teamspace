import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import type { PmxExecutionTask, PmxMilestone } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight, Plus, Milestone, MoreHorizontal } from "lucide-react";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

import ProGanttView, { type TimeScale } from "./timeline/ProGanttView";
import TeamGanttView from "./timeline/TeamGanttView";
import TimelineCanvas from "./timeline/TimelineCanvas";
import GanttView from "./timeline/GanttView";
import ListView from "./timeline/ListView";
import TimelineDetailDrawer, { type DrawerTarget } from "./timeline/TimelineDetailDrawer";
import UnscheduledTray from "./timeline/UnscheduledTray";
import MilestoneEditDialog from "./timeline/MilestoneEditDialog";
import TimelineDragOverlay from "./timeline/TimelineDragOverlay";
import AddItemComposer from "./timeline/AddItemComposer";
import { TimelineDragContext } from "./timeline/TimelineDragContext";
import { useTimelineDrag, type TimelineDropResult } from "./timeline/useTimelineDrag";
import { useTimelineScale, addDays } from "./timeline/useTimelineScale";
import {
  rangeForControl, isUnscheduled, matchesQuickFilter,
  type TimeControl, type QuickFilter,
} from "./timeline/timelineUtils";
import type { DragMode } from "./timeline/useDragReschedule";
import { useAuthStore } from "@/lib/authStore";

import { confirmDialog } from "@/lib/dialogs";
/* ── Storage keys ─────────────────────────────────────────────────────── */
const VIEW_KEY     = "pmx_timeline_view_v3";
const COLLAPSE_KEY = "pmx_timeline_expanded_";

/* ── View modes ──────────────────────────────────────────────────────── */
export type TimelineViewMode = "pro" | "team" | "timeline" | "gantt" | "list";

const VIEW_LABELS: Record<TimelineViewMode, string> = {
  pro:      "Gantt",
  team:     "By Team",
  timeline: "Milestones",
  gantt:    "Flat Gantt",
  list:     "List",
};



export default function PmxTimeline() {
  const {
    projectId,
    tasks, milestones, members, sprints, teams, loading,
    fetchMilestones, fetchMembers, fetchSprints, fetchTeams,
    createMilestone, updateMilestone, deleteMilestone, reorderMilestones,
    updateTask, updateTaskOptimistic, createTask,
  } = usePmxStore();
  const { user } = useAuthStore();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    fetchMilestones();
    fetchMembers();
    fetchSprints();
    fetchTeams();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  /* ── View ──────────────────────────────────────────────────────────── */
  const viewParam = searchParams.get("view") as TimelineViewMode | null;
  const [view, setView] = useState<TimelineViewMode>(() => {
    if (viewParam) return viewParam;
    const saved = localStorage.getItem(VIEW_KEY) as TimelineViewMode | null;
    if (saved) return saved;
    return typeof window !== "undefined" && window.innerWidth < 768 ? "list" : "pro";
  });
  useEffect(() => {
    if (viewParam && viewParam !== view) setView(viewParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewParam]);
  const changeView = (v: TimelineViewMode) => {
    setView(v);
    localStorage.setItem(VIEW_KEY, v);
    const next = new URLSearchParams(searchParams);
    next.set("view", v);
    setSearchParams(next, { replace: true });
  };

  /* ── Time scale ────────────────────────────────────────────────────── */
  type Scale = TimeControl | "quarter";
  const [scale, setScale] = useState<Scale>("month");
  const [anchor, setAnchor] = useState(new Date());

  const range = useMemo(() => {
    if (scale === "quarter") {
      const start = new Date(anchor);
      start.setHours(0, 0, 0, 0);
      return { start, end: addDays(start, 91) };
    }
    return rangeForControl(scale as TimeControl, anchor);
  }, [scale, anchor]);

  const windowDays = Math.round((range.end.getTime() - range.start.getTime()) / 86_400_000);
  const handleScale = (s: Scale) => { setScale(s); setAnchor(new Date()); };
  const stepBack    = () => setAnchor((a) => addDays(a, -windowDays));
  const stepForward = () => setAnchor((a) => addDays(a, windowDays));

  const anchorLabel = range.start.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  /* ── Shared scale (for non-ProGantt views) ─────────────────────────── */
  const { containerRef, pxPerDay, totalDays } = useTimelineScale(range.start, range.end);
  const trackWidth = totalDays * pxPerDay;
  const dateToX = (d: Date) =>
    ((d.getTime() - range.start.getTime()) / 86_400_000) * pxPerDay;

  /* ── Filters ────────────────────────────────────────────────────────── */
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const filteredTasks = useMemo(
    () => tasks.filter((t) => matchesQuickFilter(t, quickFilter, user?.uid)),
    [tasks, quickFilter, user?.uid]
  );
  const blockedCount = tasks.filter((t) => t.isBlocked).length;

  /* ── Expand/collapse (milestone timeline) ──────────────────────────── */
  const collapseKey = `${COLLAPSE_KEY}${projectId}`;
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const initExpand = useRef(false);
  useEffect(() => {
    if (initExpand.current || loading.tasks || milestones.length === 0) return;
    initExpand.current = true;
    try {
      const saved = localStorage.getItem(collapseKey);
      if (saved) { setExpandedIds(new Set(JSON.parse(saved))); return; }
    } catch { /* ok */ }
    const defaults = milestones
      .filter((m) => tasks.some((t) =>
        (t.milestoneId === m._id || (!t.milestoneId && t.milestone === (m.legacyName || m.name)))
        && (t.status === "in_progress" || t.status === "review")
      ))
      .map((m) => m._id);
    setExpandedIds(new Set(defaults));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading.tasks, milestones]);

  const toggleExpand = (id: string) =>
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      try { localStorage.setItem(collapseKey, JSON.stringify([...next])); } catch { /* ok */ }
      return next;
    });

  /* ── Drawer ─────────────────────────────────────────────────────────── */
  const [drawerTarget, setDrawerTarget] = useState<DrawerTarget>(null);
  const deepLinkId = searchParams.get("milestone") || searchParams.get("release");
  const resolvedDeepLink = useRef(false);
  useEffect(() => {
    if (resolvedDeepLink.current || loading.tasks || !deepLinkId) return;
    if (milestones.some((m) => m._id === deepLinkId)) setDrawerTarget({ type: "milestone", id: deepLinkId });
    resolvedDeepLink.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading.tasks, milestones]);

  const openMilestone = (m: PmxMilestone) => setDrawerTarget({ type: "milestone", id: m._id });
  const openTask      = (t: PmxExecutionTask) => setDrawerTarget({ type: "task", id: t._id });
  const closeDrawer   = () => setDrawerTarget(null);

  /* ── Undo ───────────────────────────────────────────────────────────── */
  const pushUndo = (label: string, revert: () => void) =>
    toast({ title: "Schedule updated", description: label, action: <ToastAction altText="Undo" onClick={revert}>Undo</ToastAction> });

  /* ── Drag commit ────────────────────────────────────────────────────── */
  const handleDragCommit = async (result: TimelineDropResult) => {
    const task = tasks.find((t) => t._id === result.taskId);
    if (!task) return;
    if (result.mode === "schedule-new" && result.dropDayIndex === null) return;
    const patch: Record<string, any> = {};
    if (result.mode === "move") {
      if (task.startDate) patch.startDate = addDays(new Date(task.startDate), result.dayDelta).toISOString().slice(0, 10);
      if (task.dueDate)   patch.dueDate   = addDays(new Date(task.dueDate),   result.dayDelta).toISOString().slice(0, 10);
    } else if (result.mode === "resize-end") {
      const base = task.dueDate ? new Date(task.dueDate) : addDays(new Date(task.startDate!), 1);
      patch.dueDate = addDays(base, result.dayDelta).toISOString().slice(0, 10);
    } else if (result.mode === "resize-start") {
      const base = task.startDate ? new Date(task.startDate) : addDays(new Date(task.dueDate!), -1);
      patch.startDate = addDays(base, result.dayDelta).toISOString().slice(0, 10);
    } else if (result.mode === "schedule-new" && result.dropDayIndex !== null) {
      patch.dueDate = addDays(range.start, result.dropDayIndex).toISOString().slice(0, 10);
    }
    const movedMilestone =
      result.targetMilestoneId && result.targetMilestoneId !== (task.milestoneId ?? null)
        ? milestones.find((m) => m._id === result.targetMilestoneId)
        : null;
    if (movedMilestone) patch.milestoneId = result.targetMilestoneId;
    const prev = { startDate: task.startDate ?? null, dueDate: task.dueDate ?? null, milestoneId: task.milestoneId ?? null };
    const { ok } = await updateTaskOptimistic(task._id, patch);
    if (!ok) {
      toast({ variant: "destructive", title: "Couldn't update schedule.", action: <ToastAction altText="Retry" onClick={() => updateTaskOptimistic(task._id, patch)}>Retry</ToastAction> });
      return;
    }
    pushUndo(
      movedMilestone ? `Moved to ${movedMilestone.name}` : result.mode === "schedule-new" ? `Scheduled "${task.title}"` : `Rescheduled "${task.title}"`,
      () => updateTaskOptimistic(task._id, prev)
    );
  };

  const drag = useTimelineDrag({ pxPerDay, trackRef: containerRef, onCommit: handleDragCommit });

  const handleGanttReschedule = async (task: PmxExecutionTask, mode: DragMode, dayDelta: number) => {
    const prev = { startDate: task.startDate ?? null, dueDate: task.dueDate ?? null };
    const patch: Record<string, any> = {};
    if (mode === "move") {
      if (task.startDate) patch.startDate = addDays(new Date(task.startDate), dayDelta).toISOString().slice(0, 10);
      if (task.dueDate)   patch.dueDate   = addDays(new Date(task.dueDate),   dayDelta).toISOString().slice(0, 10);
    } else if (mode === "resize-end") {
      const base = task.dueDate ? new Date(task.dueDate) : addDays(new Date(task.startDate!), 1);
      patch.dueDate = addDays(base, dayDelta).toISOString().slice(0, 10);
    } else {
      const base = task.startDate ? new Date(task.startDate) : addDays(new Date(task.dueDate!), -1);
      patch.startDate = addDays(base, dayDelta).toISOString().slice(0, 10);
    }
    await updateTask(task._id, patch);
    pushUndo(`Rescheduled "${task.title}"`, () => updateTask(task._id, prev));
  };

  const handleReorderMilestones = async (order: Array<{ id: string; order: number }>) => {
    const prev = milestones.map((m) => ({ id: m._id, order: m.order }));
    await reorderMilestones(order);
    pushUndo("Reordered milestones", () => reorderMilestones(prev));
  };

  const handleQuickSchedule = async (task: PmxExecutionTask) => {
    const today = new Date().toISOString().slice(0, 10);
    await updateTask(task._id, { dueDate: today });
    pushUndo(`Scheduled "${task.title}"`, () => updateTask(task._id, { dueDate: null }));
  };
  const handleRenameTask    = async (id: string, title: string) => updateTaskOptimistic(id, { title });
  const handleEditTaskDate  = async (id: string, field: "startDate" | "dueDate", value: string) => updateTaskOptimistic(id, { [field]: value });

  /* ── Dialogs ─────────────────────────────────────────────────────────── */
  const [milestoneDialog, setMilestoneDialog] = useState<{ open: boolean; editing: PmxMilestone | null }>({ open: false, editing: null });
  const [addItemOpen, setAddItemOpen] = useState(false);

  const unscheduled = useMemo(() => tasks.filter(isUnscheduled), [tasks]);

  /* ── No-data gate ───────────────────────────────────────────────────── */
  const nothingToShow = !loading.tasks && milestones.length === 0 && tasks.length === 0;

  /* ── Scale → TimeScale (for ProGanttView) ──────────────────────────── */
  const proScale: TimeScale = scale === "quarter" ? "quarter" : scale === "week" ? "week" : "month";

  return (
    <TimelineDragContext.Provider value={drag}>
      <div className="h-full flex flex-col overflow-hidden">

        {/* ── MINIMAL HEADER ──────────────────────────────────────────── */}
        <div className="shrink-0 border-b border-border/40 bg-background px-4 sm:px-6 py-2.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">

            {/* Left: title */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-6 w-6 rounded-md bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
                <Milestone className="h-3.5 w-3.5 text-sky-400" />
              </div>
              <span className="text-[14px] font-bold text-foreground">Timeline</span>
            </div>

            {/* Center: scale tabs + date nav — wraps on phones, where the
                three groups together are wider than the screen. */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Today */}
              <button
                onClick={() => { setScale("month"); setAnchor(new Date()); }}
                className="h-7 px-2.5 rounded-md border border-border/40 text-[11px] text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors"
              >
                Today
              </button>

              {/* Scale selector */}
              <div className="flex items-center gap-0.5 rounded-lg border border-border/40 bg-card/20 p-0.5">
                {(["week", "month", "quarter"] as Scale[]).map((s) => (
                  <button
                    key={s}
                    onClick={() => handleScale(s)}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[11px] font-medium capitalize transition-colors",
                      scale === s ? "bg-sky-500/15 text-sky-400" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {s === "quarter" ? "Quarters" : s === "month" ? "Months" : "Weeks"}
                  </button>
                ))}
              </div>

              {/* Date nav */}
              <div className="flex items-center gap-0.5">
                <button onClick={stepBack} className="p-1 rounded text-muted-foreground hover:text-foreground transition-colors">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-[11.5px] font-medium text-foreground/80 w-28 sm:w-32 text-center tabular-nums">
                  {anchorLabel}
                </span>
                <button onClick={stepForward} className="p-1 rounded text-muted-foreground hover:text-foreground transition-colors">
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Right: quick filters + actions */}
            <div className="flex items-center gap-1.5">
              {/* Quick filter pills */}
              {[
                { id: "all" as QuickFilter, label: "All" },
                { id: "my_work" as QuickFilter, label: "My work" },
                { id: "blocked" as QuickFilter, label: "Blocked" },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setQuickFilter(f.id)}
                  className={cn(
                    "h-7 px-2.5 rounded-md text-[11px] border transition-colors",
                    quickFilter === f.id
                      ? "border-sky-500/40 bg-sky-500/10 text-sky-400"
                      : "border-border/30 text-muted-foreground hover:text-foreground"
                  )}
                >
                  {f.label}
                </button>
              ))}

              {/* Add item */}
              <AddItemComposer
                open={addItemOpen}
                onOpenChange={setAddItemOpen}
                onCreate={async ({ title, startDate, dueDate }) => {
                  await createTask({ title, description: title, issueType: "task", priority: "medium", startDate, dueDate });
                }}
                trigger={
                  <button className="flex items-center gap-1 h-7 px-2.5 rounded-md bg-sky-500 hover:bg-sky-400 text-[11.5px] font-semibold text-black transition-colors">
                    <Plus className="h-3 w-3" /> Add item
                  </button>
                }
              />

              {/* More menu */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="h-7 w-7 rounded-md border border-border/40 text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors flex items-center justify-center">
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onClick={() => setMilestoneDialog({ open: true, editing: null })}>
                    <Milestone className="h-3.5 w-3.5 mr-2" /> Add milestone
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {(Object.entries(VIEW_LABELS) as [TimelineViewMode, string][]).map(([v, label]) => (
                    <DropdownMenuItem key={v} onClick={() => changeView(v)}>
                      {view === v ? "✓ " : "  "}{label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        {/* ── MAIN CONTENT ────────────────────────────────────────────── */}
        {nothingToShow ? (
          /* Full-page empty state */
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-6">
            <div className="p-3 rounded-2xl bg-muted/30 border border-border/30">
              <Milestone className="h-6 w-6 text-muted-foreground/50" />
            </div>
            <p className="text-[13px] font-semibold text-foreground">No scheduled work yet</p>
            <p className="text-[12px] text-muted-foreground max-w-xs leading-relaxed">
              Add dates to tasks or create milestones to see your execution timeline.
            </p>
            <div className="flex items-center gap-2 mt-1">
              <button
                onClick={() => setMilestoneDialog({ open: true, editing: null })}
                className="px-3 py-1.5 rounded-lg border border-border/50 text-[12px] font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                Add milestone
              </button>
            </div>
          </div>
        ) : (
          /* Timeline body — takes all remaining height */
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden px-4 py-3 gap-3">
            {/* Primary timeline view */}
            <div className="flex-1 min-h-0 overflow-hidden">
              {view === "pro" && (
                <ProGanttView
                  tasks={filteredTasks}
                  milestones={milestones}
                  sprints={sprints}
                  members={members}
                  rangeStart={range.start}
                  rangeEnd={range.end}
                  scale={proScale}
                  onOpenTask={openTask}
                  onOpenMilestone={openMilestone}
                  onReschedule={handleGanttReschedule}
                  onAddTask={() => setAddItemOpen(true)}
                />
              )}
              {view === "team" && (
                <div className="h-full rounded-lg border border-border/40 bg-card/10 overflow-hidden">
                  <TeamGanttView
                    tasks={filteredTasks}
                    milestones={milestones}
                    members={members}
                    teams={teams}
                    rangeStart={range.start}
                    rangeEnd={range.end}
                    compact={false}
                    onOpenTask={openTask}
                    onOpenMilestone={openMilestone}
                    onReschedule={handleGanttReschedule}
                  />
                </div>
              )}
              {view === "timeline" && (
                <div className="h-full rounded-lg border border-border/40 bg-card/10 overflow-hidden">
                  <TimelineCanvas
                    milestones={milestones}
                    tasks={filteredTasks}
                    members={members}
                    rangeStart={range.start}
                    rangeEnd={range.end}
                    containerRef={containerRef}
                    pxPerDay={pxPerDay}
                    trackWidth={trackWidth}
                    dateToX={dateToX}
                    expandedIds={expandedIds}
                    onToggleExpand={toggleExpand}
                    onOpenMilestone={openMilestone}
                    onOpenTask={openTask}
                    onRenameTask={handleRenameTask}
                    onEditTaskDate={handleEditTaskDate}
                    onReorder={handleReorderMilestones}
                    onAddMilestone={() => setMilestoneDialog({ open: true, editing: null })}
                    highlightMilestoneId={deepLinkId}
                  />
                </div>
              )}
              {view === "gantt" && (
                <div className="h-full rounded-lg border border-border/40 bg-card/10 overflow-hidden">
                  <GanttView
                    tasks={filteredTasks}
                    milestones={milestones}
                    members={members}
                    rangeStart={range.start}
                    rangeEnd={range.end}
                    onOpenTask={openTask}
                    onReschedule={handleGanttReschedule}
                  />
                </div>
              )}
              {view === "list" && (
                <div className="h-full overflow-y-auto">
                  <ListView tasks={filteredTasks} members={members} onOpenTask={openTask} />
                </div>
              )}
            </div>

            {/* Unscheduled tray */}
            <UnscheduledTray
              tasks={unscheduled}
              onOpenTask={openTask}
              onQuickSchedule={handleQuickSchedule}
            />
          </div>
        )}

        {/* ── DRAWERS + DIALOGS ────────────────────────────────────────── */}
        <TimelineDetailDrawer
          target={drawerTarget}
          milestones={milestones}
          tasks={tasks}
          members={members}
          sprints={sprints}
          onClose={closeDrawer}
          onUpdateTask={async (id, patch) => { await updateTask(id, patch); }}
          onUpdateMilestone={async (id, patch) => { await updateMilestone(id, patch); }}
          onDeleteMilestone={async (m) => {
            if (!await confirmDialog(`Delete "${m.name}"? Linked work items are unlinked, not deleted.`)) return;
            await deleteMilestone(m._id);
            closeDrawer();
          }}
          onOpenMilestone={openMilestone}
          onOpenTask={openTask}
        />
        <MilestoneEditDialog
          open={milestoneDialog.open}
          editingMilestone={milestoneDialog.editing}
          members={members}
          onClose={() => setMilestoneDialog({ open: false, editing: null })}
          onSave={async (payload) => {
            if (milestoneDialog.editing) return !!(await updateMilestone(milestoneDialog.editing._id, payload));
            return !!(await createMilestone(payload));
          }}
        />
        <TimelineDragOverlay rangeStart={range.start} pxPerDay={pxPerDay} />
      </div>
    </TimelineDragContext.Provider>
  );
}
