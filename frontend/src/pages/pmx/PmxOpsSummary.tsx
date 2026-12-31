import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import { canManageWorkspace } from "@/lib/pmxPermissions";
import { computeSprintHealth, isTaskOverdue, DEPARTMENT_COLORS, DEPARTMENT_DOT, HEALTH_STYLES } from "@/lib/pmxExecutionHealth";
import { formatRelativeTime, formatShortDate } from "./sources/utils";
import { ArrowRight, CheckCircle2, Circle, Rocket, Zap, Users, ShieldAlert, CalendarDays, ChevronRight, BarChart2 } from "lucide-react";
import { cn } from "@/lib/utils";
const DUE_SOON_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

/* ─────────────────────────────────────────────────────────────────────────────
   Primitives
───────────────────────────────────────────────────────────────────────────── */

function SectionLabel({
  label,
  icon,
  trailing,
}: {
  label: string;
  icon?: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between mb-3">
      <h2 className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">
        {icon}
        {label}
      </h2>
      {trailing && <div className="text-[11.5px] shrink-0">{trailing}</div>}
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <p className="py-5 text-center text-[12px] text-muted-foreground border border-dashed border-border/30 rounded-lg">
      {label}
    </p>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Mini SVG donut — no external chart library
───────────────────────────────────────────────────────────────────────────── */

function DonutChart({
  segments,
}: {
  segments: { value: number; color: string; label: string }[];
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  if (total === 0) return null;

  const r = 36;
  const cx = 44;
  const cy = 44;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  const paths = segments
    .filter((s) => s.value > 0)
    .map((seg) => {
      const pct = seg.value / total;
      const dash = pct * circumference;
      const gap = circumference - dash;
      const el = (
        <circle
          key={seg.label}
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={seg.color}
          strokeWidth={10}
          strokeDasharray={`${dash} ${gap}`}
          strokeDashoffset={-offset * circumference}
          className="transition-all"
        />
      );
      offset += pct;
      return el;
    });

  return (
    <svg viewBox="0 0 88 88" className="w-[88px] h-[88px] -rotate-90 shrink-0">
      {/* track */}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="currentColor" strokeWidth={10} className="text-border/20" />
      {paths}
    </svg>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Horizontal bar — purely CSS, no chart lib
───────────────────────────────────────────────────────────────────────────── */

function HBar({
  value,
  max,
  className,
}: {
  value: number;
  max: number;
  className?: string;
}) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="h-1.5 flex-1 rounded-full bg-muted/30 overflow-hidden">
      <div
        className={cn("h-full rounded-full transition-all", className || "bg-sky-500")}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   KPI card
───────────────────────────────────────────────────────────────────────────── */

function KpiCard({
  label,
  value,
  tone,
  onClick,
}: {
  label: string;
  value: number | string;
  tone?: "sky" | "emerald" | "amber" | "red";
  onClick?: () => void;
}) {
  const valueClass =
    tone === "sky" ? "text-sky-400" :
    tone === "emerald" ? "text-emerald-400" :
    tone === "amber" ? "text-amber-400" :
    tone === "red" ? "text-red-400" :
    "text-foreground";

  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        "flex flex-col items-start px-4 py-3 rounded-xl border border-border/40 bg-card/30 text-left transition-colors",
        onClick && "hover:border-sky-500/25 hover:bg-card/50 cursor-pointer",
        !onClick && "cursor-default"
      )}
    >
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 mb-1">
        {label}
      </span>
      <span className={cn("text-[22px] font-bold tabular-nums leading-none", valueClass)}>
        {value}
      </span>
    </button>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Attention item
───────────────────────────────────────────────────────────────────────────── */

function AttentionItem({
  type,
  title,
  department,
  dueDate,
  reason,
  onClick,
}: {
  type: "overdue" | "blocked" | "due-soon" | "unassigned";
  title: string;
  department?: string;
  dueDate?: string;
  reason?: string;
  onClick: () => void;
}) {
  const meta = {
    overdue: { label: "OVERDUE", dot: "bg-red-400", text: "text-red-400" },
    blocked: { label: "BLOCKED", dot: "bg-amber-400", text: "text-amber-400" },
    "due-soon": { label: "DUE SOON", dot: "bg-sky-400", text: "text-sky-400" },
    unassigned: { label: "UNASSIGNED", dot: "bg-muted-foreground/50", text: "text-muted-foreground" },
  }[type];

  return (
    <button
      onClick={onClick}
      className="w-full flex items-start gap-3 py-2.5 text-left hover:bg-muted/10 -mx-1 px-1 rounded transition-colors group"
    >
      <span className={cn("h-1.5 w-1.5 rounded-full shrink-0 mt-1.5", meta.dot)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={cn("text-[9.5px] font-bold uppercase tracking-wider shrink-0", meta.text)}>
            {meta.label}
          </span>
          {department && (
            <span className="text-[9.5px] text-muted-foreground/50 uppercase tracking-wider shrink-0">
              {department}
            </span>
          )}
        </div>
        <p className="text-[12.5px] font-medium text-foreground/85 leading-snug truncate mt-0.5">
          {title}
        </p>
        {reason && (
          <p className="text-[11px] text-muted-foreground/60 mt-0.5 truncate">{reason}</p>
        )}
      </div>
      {dueDate && (
        <span className="text-[10px] font-mono text-muted-foreground/50 shrink-0 mt-1">
          {formatShortDate(dueDate)}
        </span>
      )}
      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/30 group-hover:text-muted-foreground/60 shrink-0 mt-1 transition-colors" />
    </button>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Activity item
───────────────────────────────────────────────────────────────────────────── */

const ACTION_VERB: Record<string, string> = {
  task_created: "created",
  task_updated: "updated",
  task_status_changed: "moved",
  task_assigned: "assigned",
  task_moved: "moved",
  task_deleted: "deleted",
  input_created: "connected source",
  understanding_updated: "updated product profile",
  task_bulk_updated: "bulk-updated tasks",
};

function activityVerb(action?: string): string {
  if (!action) return "did something";
  return ACTION_VERB[action] || action.replace(/_/g, " ");
}

function activityDetail(log: any): string {
  if (log.details) {
    // Strip "Modified sprint ticket attributes: " prefix noise
    const d = String(log.details)
      .replace(/^Modified sprint ticket attributes:\s*/i, "")
      .replace(/^Moved ticket:\s*/i, "")
      .replace(/^Changed ticket state:\s*/i, "")
      .replace(/^Assigned\s+/i, "")
      .replace(/["]/g, "")
      .trim();
    return d.length > 60 ? d.slice(0, 60) + "…" : d;
  }
  return "";
}

/* ─────────────────────────────────────────────────────────────────────────────
   Main component
───────────────────────────────────────────────────────────────────────────── */

export default function PmxOpsSummary() {
  const {
    tasks, history, sprints, milestones,
    members, teams, projectId, role,
  } = usePmxStore();
  const navigate = useNavigate();

  const selfId: string | undefined = (window as any).Clerk?.user?.id;
  const isManager = canManageWorkspace(role);

  // Self-filtering: non-manager roles see their own department's work
  // prominently (respecting existing visibility rules — the store already
  // returns only the tasks this user can see).
  const selfMember = members.find((m) => m.userId === selfId);
  const selfDept = (role as string | null);


  /* ── Computed stats ──────────────────────────────────────────────────── */
  const now = Date.now();

  const totalTasks = tasks.length;
  const todoCount = tasks.filter((t) => t.status === "todo").length;
  const inProgressCount = tasks.filter((t) => t.status === "in_progress").length;
  const inReviewCount = tasks.filter((t) => t.status === "review").length;
  const doneCount = tasks.filter((t) => t.status === "done").length;

  const overdueCount = tasks.filter(isTaskOverdue).length;
  const blockedCount = tasks.filter((t) => t.isBlocked).length;
  const dueSoonCount = tasks.filter(
    (t) =>
      t.status !== "done" &&
      t.dueDate &&
      new Date(t.dueDate).getTime() - now <= DUE_SOON_MS &&
      new Date(t.dueDate).getTime() > now
  ).length;

  const completionPct =
    totalTasks > 0 ? Math.round((doneCount / totalTasks) * 100) : 0;

  /* ── Sprint ──────────────────────────────────────────────────────────── */
  const activeSprint = useMemo(
    () => sprints.find((s) => s.status === "active") ?? null,
    [sprints]
  );

  const sprintTasks = useMemo(
    () => (activeSprint ? tasks.filter((t) => t.sprintId === activeSprint._id) : []),
    [activeSprint, tasks]
  );

  const sprintHealth = useMemo(
    () => (sprintTasks.length > 0 ? computeSprintHealth(sprintTasks) : null),
    [sprintTasks]
  );

  const sprintDone = sprintTasks.filter((t) => t.status === "done").length;
  const sprintInProgress = sprintTasks.filter((t) => t.status === "in_progress" || t.status === "review").length;
  const sprintBlocked = sprintTasks.filter((t) => t.isBlocked).length;
  const sprintRemaining = sprintTasks.filter(
    (t) => t.status !== "done"
  ).length;

  const sprintDaysRemaining = useMemo(() => {
    if (!activeSprint?.endDate) return null;
    const days = Math.ceil(
      (new Date(activeSprint.endDate).getTime() - now) / 86_400_000
    );
    return days > 0 ? days : 0;
  }, [activeSprint, now]);

  const sprintPct =
    sprintTasks.length > 0 ? Math.round((sprintDone / sprintTasks.length) * 100) : 0;

  /* ── Work by department ──────────────────────────────────────────────── */
  const deptStats = useMemo(() => {
    const map = new Map<
      string,
      { active: number; done: number; blocked: number }
    >();
    for (const t of tasks) {
      if (!t.department) continue;
      const cur = map.get(t.department) || { active: 0, done: 0, blocked: 0 };
      if (t.status === "done") cur.done++;
      else cur.active++;
      if (t.isBlocked) cur.blocked++;
      map.set(t.department, cur);
    }
    return [...map.entries()]
      .map(([dept, s]) => ({ dept, ...s, total: s.active + s.done }))
      .filter((d) => d.total > 0)
      .sort((a, b) => b.total - a.total);
  }, [tasks]);

  const maxDeptTotal = deptStats.reduce((m, d) => Math.max(m, d.total), 1);

  /* ── Team capacity ───────────────────────────────────────────────────── */
  const teamCapacity = useMemo(() => {
    if (!teams.length) return [];
    return teams
      .map((team) => {
        const teamTasks = tasks.filter(
          (t) => t.teamId === team._id || t.department === team.name
        );
        const open = teamTasks.filter((t) => t.status !== "done").length;
        const done = teamTasks.filter((t) => t.status === "done").length;
        const blocked = teamTasks.filter((t) => t.isBlocked).length;
        const total = teamTasks.length;
        const memberCount = team.memberUserIds.length + team.leadUserIds.length;
        // Capacity = open tasks per member, normalized to 0-100
        // Only show if the team has at least 1 task
        if (total === 0) return null;
        const loadPct =
          memberCount > 0
            ? Math.min(100, Math.round((open / (memberCount * 3)) * 100))
            : null;
        return { team, open, done, blocked, total, memberCount, loadPct };
      })
      .filter(Boolean) as {
        team: (typeof teams)[0];
        open: number;
        done: number;
        blocked: number;
        total: number;
        memberCount: number;
        loadPct: number | null;
      }[];
  }, [teams, tasks]);

  /* ── Needs attention ─────────────────────────────────────────────────── */
  const attentionItems = useMemo(() => {
    const items: {
      id: string;
      type: "overdue" | "blocked" | "due-soon" | "unassigned";
      title: string;
      department?: string;
      dueDate?: string;
      reason?: string;
    }[] = [];

    // Overdue
    tasks
      .filter(isTaskOverdue)
      .slice(0, 4)
      .forEach((t) =>
        items.push({
          id: t._id,
          type: "overdue",
          title: t.title,
          department: t.department,
          dueDate: t.dueDate,
          reason: `Due ${formatShortDate(t.dueDate)}`,
        })
      );

    // Explicitly blocked (flag set by user)
    tasks
      .filter((t) => t.isBlocked && t.status !== "done")
      .filter((t) => !isTaskOverdue(t)) // avoid duplicating overdue+blocked
      .slice(0, 3)
      .forEach((t) =>
        items.push({
          id: t._id,
          type: "blocked",
          title: t.title,
          department: t.department,
          reason: t.blockedReason || "Marked as blocked",
        })
      );

    // Due soon (not overdue)
    tasks
      .filter(
        (t) =>
          t.status !== "done" &&
          t.dueDate &&
          new Date(t.dueDate).getTime() - now <= DUE_SOON_MS &&
          new Date(t.dueDate).getTime() > now
      )
      .slice(0, 3)
      .forEach((t) =>
        items.push({
          id: t._id,
          type: "due-soon",
          title: t.title,
          department: t.department,
          dueDate: t.dueDate,
        })
      );

    // High-priority unassigned
    if (isManager) {
      tasks
        .filter(
          (t) =>
            !t.assigneeUserId &&
            t.status !== "done" &&
            (t.priority === "high" || t.priority === "highest")
        )
        .slice(0, 3)
        .forEach((t) =>
          items.push({
            id: t._id,
            type: "unassigned",
            title: t.title,
            department: t.department,
            reason: `${t.priority} priority · unassigned`,
          })
        );
    }

    return items.slice(0, 8);
  }, [tasks, isManager, now]);

  /* ── Upcoming deadlines / milestones ─────────────────────────────────── */
  const upcomingTasks = useMemo(
    () =>
      [...tasks]
        .filter((t) => t.status !== "done" && t.dueDate && new Date(t.dueDate).getTime() >= now)
        .sort((a, b) => new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime())
        .slice(0, 6),
    [tasks, now]
  );

  const upcomingMilestones = useMemo(
    () =>
      [...milestones]
        .filter((m) => !m.targetDate || new Date(m.targetDate).getTime() >= now)
        .sort((a, b) => a.order - b.order)
        .slice(0, 4),
    [milestones, now]
  );

  /* ── Recent activity ─────────────────────────────────────────────────── */
  const recentActivity = useMemo(
    () =>
      [...history]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 8),
    [history]
  );

  /* ── Donut segments ──────────────────────────────────────────────────── */
  const donutSegments = [
    { label: "To do", value: todoCount, color: "#64748b" },
    { label: "In progress", value: inProgressCount, color: "#38bdf8" },
    { label: "In review", value: inReviewCount, color: "#a78bfa" },
    { label: "Done", value: doneCount, color: "#34d399" },
    { label: "Blocked", value: blockedCount, color: "#fb923c" },
  ].filter((s) => s.value > 0);

  /* ── Health tone for sprint ──────────────────────────────────────────── */
  const healthTone =
    !sprintHealth ? undefined :
    sprintHealth.status === "Healthy" ? "emerald" :
    sprintHealth.status === "At Risk" ? "amber" : "red";

  /* ─────────────────────────────────────────────────────────────────────
     RENDER
  ───────────────────────────────────────────────────────────────────── */
  return (
    <div className="w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-5 pb-16 space-y-6">

      {/* ── 1. EXECUTION HEALTH KPIs ─────────────────────────────────── */}
      <section>
        <SectionLabel
          label="Execution health"
          icon={<Zap className="h-3 w-3" />}
          trailing={
            <button
              onClick={() => navigate("/pmx/ops/board")}
              className="flex items-center gap-1 text-sky-400 hover:text-sky-300 transition-colors text-[11.5px] font-medium"
            >
              Open board <ArrowRight className="h-3 w-3" />
            </button>
          }
        />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <KpiCard
            label="In progress"
            value={inProgressCount}
            tone="sky"
            onClick={() => navigate("/pmx/ops/board")}
          />
          <KpiCard
            label="In review"
            value={inReviewCount}
            onClick={() => navigate("/pmx/ops/board")}
          />
          <KpiCard
            label="Completed"
            value={doneCount}
            tone="emerald"
            onClick={() => navigate("/pmx/ops/board")}
          />
          <KpiCard
            label="Overdue"
            value={overdueCount}
            tone={overdueCount > 0 ? "red" : undefined}
            onClick={overdueCount > 0 ? () => navigate("/pmx/ops/board") : undefined}
          />
          {sprintHealth && (
            <KpiCard
              label="Sprint health"
              value={`${sprintHealth.score}%`}
              tone={healthTone}
              onClick={() => navigate("/pmx/ops/sprints")}
            />
          )}
          {!sprintHealth && (
            <KpiCard
              label="Total tasks"
              value={totalTasks}
              onClick={() => navigate("/pmx/ops/board")}
            />
          )}
        </div>
      </section>

      {/* ── 2. WORK BY STATUS + WORK BY TEAM ─────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Left: Status breakdown */}
        <section className="rounded-xl border border-border/40 bg-card/20 p-4">
          <SectionLabel
            label="Work by status"
            icon={<BarChart2 className="h-3 w-3" />}
            trailing={
              <button
                onClick={() => navigate("/pmx/ops/board")}
                className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-0.5"
              >
                <span className="text-[11px]">Board</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          {totalTasks === 0 ? (
            <EmptyState label="No tasks yet." />
          ) : (
            <div className="flex items-center gap-5">
              <div className="relative shrink-0">
                <DonutChart segments={donutSegments} />
                {/* Centre label */}
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[18px] font-bold text-foreground leading-none">{completionPct}%</span>
                  <span className="text-[9px] text-muted-foreground uppercase tracking-wide">done</span>
                </div>
              </div>
              <div className="flex-1 space-y-2 min-w-0">
                {[
                  { label: "To do", value: todoCount, color: "bg-slate-500" },
                  { label: "In progress", value: inProgressCount, color: "bg-sky-400" },
                  { label: "In review", value: inReviewCount, color: "bg-violet-400" },
                  { label: "Done", value: doneCount, color: "bg-emerald-400" },
                  ...(blockedCount > 0 ? [{ label: "Blocked", value: blockedCount, color: "bg-orange-400" }] : []),
                ].map((row) => (
                  <button
                    key={row.label}
                    onClick={() => navigate("/pmx/ops/board")}
                    className="flex items-center gap-2.5 w-full group"
                  >
                    <span className={cn("h-2 w-2 rounded-full shrink-0", row.color)} />
                    <span className="text-[12px] text-muted-foreground group-hover:text-foreground transition-colors w-20 text-left truncate">
                      {row.label}
                    </span>
                    <HBar
                      value={row.value}
                      max={totalTasks}
                      className={row.color}
                    />
                    <span className="text-[11.5px] text-foreground tabular-nums w-6 text-right shrink-0">
                      {row.value}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right: Department breakdown */}
        <section className="rounded-xl border border-border/40 bg-card/20 p-4">
          <SectionLabel
            label="Work by team"
            icon={<Users className="h-3 w-3" />}
            trailing={
              <button
                onClick={() => navigate("/pmx/ops/team")}
                className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-0.5"
              >
                <span className="text-[11px]">Team</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          {deptStats.length === 0 ? (
            <EmptyState label="No team data yet." />
          ) : (
            <div className="space-y-2">
              {deptStats.slice(0, 8).map((d) => {
                const colorClass =
                  (DEPARTMENT_DOT as any)[d.dept] || "bg-sky-400";
                const textClass = Object.entries(DEPARTMENT_COLORS).find(
                  ([k]) => k === d.dept
                )?.[1]?.split(" ")[0] || "text-sky-400";
                return (
                  <button
                    key={d.dept}
                    onClick={() => navigate("/pmx/ops/board")}
                    className="flex items-center gap-2.5 w-full group"
                  >
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full shrink-0",
                        colorClass
                      )}
                    />
                    <span className="text-[11.5px] text-muted-foreground group-hover:text-foreground transition-colors w-28 text-left truncate shrink-0">
                      {d.dept}
                    </span>
                    <HBar
                      value={d.active}
                      max={maxDeptTotal}
                      className={colorClass}
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] text-foreground tabular-nums w-4 text-right">
                        {d.active}
                      </span>
                      {d.blocked > 0 && (
                        <span className="text-[9px] text-amber-400 font-bold">
                          {d.blocked}B
                        </span>
                      )}
                      {d.done > 0 && (
                        <span className="text-[9px] text-emerald-400/70 tabular-nums">
                          +{d.done}✓
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ── 3. SPRINT HEALTH ─────────────────────────────────────────── */}
      {activeSprint && sprintTasks.length > 0 && (
        <section className="rounded-xl border border-border/40 bg-card/20 p-4">
          <SectionLabel
            label="Sprint health"
            icon={<Rocket className="h-3 w-3" />}
            trailing={
              <button
                onClick={() => navigate("/pmx/ops/sprints")}
                className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-0.5"
              >
                <span className="text-[11px]">Sprints</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          <div className="flex flex-col sm:flex-row sm:items-start gap-5">
            {/* Left: name + progress bar */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-3 mb-1">
                <p className="text-[14px] font-semibold text-foreground truncate">
                  {activeSprint.name}
                </p>
                {sprintHealth && (
                  <span
                    className={cn(
                      "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border shrink-0",
                      sprintHealth.status === "Healthy"
                        ? "text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
                        : sprintHealth.status === "At Risk"
                        ? "text-amber-400 border-amber-500/30 bg-amber-500/10"
                        : "text-red-400 border-red-500/30 bg-red-500/10"
                    )}
                  >
                    {sprintHealth.status}
                  </span>
                )}
              </div>
              {/* Dates */}
              <p className="text-[11px] text-muted-foreground/60 mb-3">
                {activeSprint.startDate && activeSprint.endDate
                  ? `${formatShortDate(activeSprint.startDate)} → ${formatShortDate(activeSprint.endDate)}`
                  : activeSprint.goal || ""}
                {sprintDaysRemaining !== null && (
                  <span className="ml-2 text-sky-400">
                    {sprintDaysRemaining}d remaining
                  </span>
                )}
              </p>
              {/* Progress bar */}
              <div className="flex items-center gap-2.5 mb-3">
                <div className="h-2 flex-1 rounded-full bg-muted/30 overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      sprintHealth
                        ? HEALTH_STYLES[sprintHealth.status].bar
                        : "bg-sky-500"
                    )}
                    style={{ width: `${sprintPct}%` }}
                  />
                </div>
                <span className="text-[11.5px] text-muted-foreground tabular-nums shrink-0">
                  {sprintPct}%
                </span>
              </div>
            </div>

            {/* Right: task counts */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:w-auto">
              {[
                { label: "Completed", value: sprintDone, tone: "emerald" },
                { label: "In progress", value: sprintInProgress, tone: "sky" },
                { label: "Remaining", value: sprintRemaining, tone: undefined },
                { label: "Blocked", value: sprintBlocked, tone: sprintBlocked > 0 ? "amber" : undefined },
              ].map((s) => (
                <div
                  key={s.label}
                  className="rounded-lg border border-border/30 bg-card/30 px-3 py-2 text-center"
                >
                  <p
                    className={cn(
                      "text-[18px] font-bold tabular-nums",
                      s.tone === "emerald"
                        ? "text-emerald-400"
                        : s.tone === "sky"
                        ? "text-sky-400"
                        : s.tone === "amber"
                        ? "text-amber-400"
                        : "text-foreground"
                    )}
                  >
                    {s.value}
                  </p>
                  <p className="text-[10px] text-muted-foreground/60 mt-0.5">
                    {s.label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── 5+7. NEEDS ATTENTION + UPCOMING ──────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Needs attention */}
        <section className="rounded-xl border border-border/40 bg-card/20 p-4">
          <SectionLabel
            label="Needs attention"
            icon={<ShieldAlert className="h-3 w-3" />}
            trailing={
              attentionItems.length > 0 ? (
                <button
                  onClick={() => navigate("/pmx/ops/board")}
                  className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-0.5"
                >
                  <span className="text-[11px]">View all</span>
                  <ChevronRight className="h-3 w-3" />
                </button>
              ) : undefined
            }
          />
          {attentionItems.length === 0 ? (
            <div className="flex flex-col items-center py-5 text-center gap-1.5">
              <CheckCircle2 className="h-6 w-6 text-emerald-400/60" />
              <p className="text-[12px] text-muted-foreground">
                Nothing needs immediate attention.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/20">
              {attentionItems.map((item) => (
                <AttentionItem
                  key={item.id}
                  type={item.type}
                  title={item.title}
                  department={item.department}
                  dueDate={item.dueDate}
                  reason={item.reason}
                  onClick={() => navigate("/pmx/ops/board")}
                />
              ))}
            </div>
          )}
        </section>

        {/* Upcoming */}
        <section className="rounded-xl border border-border/40 bg-card/20 p-4">
          <SectionLabel
            label="Upcoming"
            icon={<CalendarDays className="h-3 w-3" />}
            trailing={
              <button
                onClick={() => navigate("/pmx/ops/calendar")}
                className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-0.5"
              >
                <span className="text-[11px]">Calendar</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          {upcomingTasks.length === 0 && upcomingMilestones.length === 0 ? (
            <EmptyState label="Nothing upcoming with a due date." />
          ) : (
            <div className="divide-y divide-border/20">
              {/* Milestones first */}
              {upcomingMilestones.map((m) => {
                const daysTo = m.targetDate
                  ? Math.ceil(
                      (new Date(m.targetDate).getTime() - now) / 86_400_000
                    )
                  : null;
                return (
                  <button
                    key={m._id}
                    onClick={() => navigate("/pmx/ops/timeline")}
                    className="w-full flex items-center gap-2.5 py-2.5 text-left group hover:bg-muted/10 -mx-1 px-1 rounded transition-colors"
                  >
                    <Rocket className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                    <span className="flex-1 text-[12.5px] font-medium text-foreground/85 truncate">
                      {m.name}
                    </span>
                    {daysTo !== null && (
                      <span
                        className={cn(
                          "text-[10px] font-mono shrink-0",
                          daysTo <= 3 ? "text-amber-400" : "text-muted-foreground/50"
                        )}
                      >
                        {daysTo === 0 ? "today" : `in ${daysTo}d`}
                      </span>
                    )}
                  </button>
                );
              })}
              {/* Task deadlines */}
              {upcomingTasks.map((t) => {
                const daysTo = t.dueDate
                  ? Math.ceil(
                      (new Date(t.dueDate).getTime() - now) / 86_400_000
                    )
                  : null;
                return (
                  <button
                    key={t._id}
                    onClick={() => navigate("/pmx/ops/board")}
                    className="w-full flex items-center gap-2.5 py-2.5 text-left group hover:bg-muted/10 -mx-1 px-1 rounded transition-colors"
                  >
                    <Circle className="h-3.5 w-3.5 text-muted-foreground/30 shrink-0" />
                    <span className="flex-1 text-[12.5px] text-foreground/80 truncate">
                      {t.title}
                    </span>
                    <span className="text-[10px] text-muted-foreground/50 shrink-0 uppercase tracking-wide">
                      {t.department}
                    </span>
                    {daysTo !== null && (
                      <span
                        className={cn(
                          "text-[10px] font-mono shrink-0 w-10 text-right",
                          daysTo === 0
                            ? "text-amber-400"
                            : daysTo <= 2
                            ? "text-amber-400/70"
                            : "text-muted-foreground/50"
                        )}
                      >
                        {daysTo === 0 ? "today" : `${daysTo}d`}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ── 6+8. TEAM ACTIVITY + TEAM CAPACITY ───────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Team activity */}
        <section className="rounded-xl border border-border/40 bg-card/20 p-4">
          <SectionLabel
            label="Team activity"
            icon={<Zap className="h-3 w-3" />}
          />
          {recentActivity.length === 0 ? (
            <EmptyState label="No recent activity." />
          ) : (
            <div className="space-y-0 divide-y divide-border/15">
              {recentActivity.map((log) => {
                const detail = activityDetail(log);
                return (
                  <div
                    key={log._id}
                    className="w-full flex items-start gap-2.5 py-2.5 text-left -mx-1 px-1 rounded transition-colors"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-400/60 shrink-0 mt-1.5" />
                    <div className="flex-1 min-w-0">
                      <p className="text-[12px] text-foreground/80 leading-snug truncate">
                        <span className="font-medium">
                          {activityVerb(log.action)}
                        </span>
                        {detail && (
                          <span className="text-muted-foreground/70">
                            {" "}· {detail}
                          </span>
                        )}
                      </p>
                    </div>
                    <span className="text-[10.5px] text-muted-foreground/40 font-mono shrink-0 mt-0.5">
                      {formatRelativeTime(log.createdAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Team capacity */}
        <section className="rounded-xl border border-border/40 bg-card/20 p-4">
          <SectionLabel
            label="Team capacity"
            icon={<Users className="h-3 w-3" />}
            trailing={
              <button
                onClick={() => navigate("/pmx/ops/team")}
                className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-0.5"
              >
                <span className="text-[11px]">Team</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          {teamCapacity.length === 0 ? (
            // Fall back to department-level capacity when no teams are set up
            deptStats.length === 0 ? (
              <EmptyState label="No team data available." />
            ) : (
              <div className="space-y-2">
                {deptStats.slice(0, 6).map((d) => {
                  const dotClass =
                    (DEPARTMENT_DOT as any)[d.dept] || "bg-sky-400";
                  const load =
                    d.total > 0
                      ? Math.min(
                          100,
                          Math.round((d.active / d.total) * 100)
                        )
                      : 0;
                  const loadColor =
                    load >= 90
                      ? "bg-red-400"
                      : load >= 70
                      ? "bg-amber-400"
                      : dotClass;
                  return (
                    <button
                      key={d.dept}
                      onClick={() => navigate("/pmx/ops/team")}
                      className="flex items-center gap-2.5 w-full group"
                    >
                      <span
                        className={cn(
                          "h-2 w-2 rounded-full shrink-0",
                          dotClass
                        )}
                      />
                      <span className="text-[11.5px] text-muted-foreground group-hover:text-foreground transition-colors w-28 text-left truncate shrink-0">
                        {d.dept}
                      </span>
                      <HBar
                        value={d.active}
                        max={Math.max(1, deptStats[0].active)}
                        className={loadColor}
                      />
                      <span className="text-[11px] text-muted-foreground tabular-nums shrink-0 w-8 text-right">
                        {load}%
                      </span>
                    </button>
                  );
                })}
                <p className="text-[10px] text-muted-foreground/40 pt-1">
                  Load = open tasks / total tasks per department
                </p>
              </div>
            )
          ) : (
            <div className="space-y-2.5">
              {teamCapacity.map(({ team, open, done, blocked, total, memberCount, loadPct }) => {
                const load = loadPct ?? 0;
                const loadColor =
                  load >= 90
                    ? "bg-red-400"
                    : load >= 70
                    ? "bg-amber-400"
                    : "bg-sky-500";
                return (
                  <button
                    key={team._id}
                    onClick={() => navigate("/pmx/ops/team")}
                    className="w-full group"
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[12px] font-medium text-foreground/80 group-hover:text-foreground transition-colors flex-1 text-left truncate">
                        {team.name}
                      </span>
                      <span className="text-[10px] text-muted-foreground/50">
                        {memberCount}
                        {memberCount === 1 ? " member" : " members"} ·{" "}
                        {open} open
                      </span>
                      {blocked > 0 && (
                        <span className="text-[9.5px] text-amber-400 font-bold">
                          {blocked}B
                        </span>
                      )}
                    </div>
                    {loadPct !== null && (
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 rounded-full bg-muted/30 overflow-hidden">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              loadColor
                            )}
                            style={{ width: `${Math.min(100, load)}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-muted-foreground/50 tabular-nums w-8 text-right shrink-0">
                          {load}%
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
              <p className="text-[10px] text-muted-foreground/40 pt-0.5">
                Load estimated from open tasks per member
              </p>
            </div>
          )}
        </section>
      </div>

    </div>
  );
}
