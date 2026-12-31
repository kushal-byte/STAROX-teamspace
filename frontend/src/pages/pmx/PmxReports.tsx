import { useState, useEffect, useRef } from "react";
import { TrendingDown, BarChart3, TrendingUp, Layers, Clock, Timer, RefreshCw, Calendar } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore } from "@/lib/pmxStore";

type ReportKind = "burndown" | "velocity" | "burnup" | "cfd" | "cycle-lead-time" | "time-tracking";

// The server's report kind ids (backend reports/:kind) where they differ from the tab ids.
const SERVER_REPORT_KIND: Partial<Record<ReportKind, string>> = { "cycle-lead-time": "cycle_time" };

// The server returns parallel per-day arrays (backend services/opsReports.ts);
// the views below render one object per day. These adapt one to the other.
function normalizeReport(kind: ReportKind, raw: any): any {
  if (!raw) return null;
  switch (kind) {
    case "burndown": {
      const dates: string[] = raw.dates || [];
      const remaining: number[] = raw.remainingPoints || [];
      const added: number[] = raw.scopeAddedPoints || [];
      const lastRemaining = remaining.length ? remaining[remaining.length - 1] : raw.currentScope ?? 0;
      return {
        sprint: raw.sprint,
        initialScopePoints: raw.initialScope ?? 0,
        currentScopePoints: raw.currentScope ?? 0,
        scopeAddedPoints: added.length ? added[added.length - 1] : 0,
        remainingPoints: lastRemaining,
        completedPoints: Math.max(0, (raw.currentScope ?? 0) - lastRemaining),
        days: dates.map((date, i) => ({
          date,
          idealRemaining: raw.idealPoints?.[i] ?? 0,
          actualRemaining: remaining[i] ?? 0,
          isFuture: i >= remaining.length,
          // Server values are cumulative; the marker shows what was added that day.
          scopeAdded: i < added.length ? added[i] - (i > 0 ? added[i - 1] : 0) : 0,
        })),
      };
    }
    case "velocity":
      return {
        averageVelocity: raw.averageVelocity ?? 0,
        sprints: (raw.sprints || []).map((sp: any) => ({ ...sp, committed: sp.committedPoints ?? 0, completed: sp.completedPoints ?? 0 })),
      };
    case "burnup": {
      const dates: string[] = raw.dates || [];
      const scope: number[] = raw.totalScopePoints || [];
      const done: number[] = raw.completedPoints || [];
      return {
        totalScopePoints: scope.length ? scope[scope.length - 1] : 0,
        completedPoints: done.length ? done[done.length - 1] : 0,
        days: dates.map((date, i) => ({ date, totalScope: scope[i] ?? 0, completed: done[i] ?? 0 })),
      };
    }
    case "cfd": {
      const series = raw.series || {};
      return {
        days: (raw.dates || []).map((date: string, i: number) => ({
          date,
          todo: series.todo?.[i] ?? 0,
          // Review counts as active work; the view has no separate review band.
          in_progress: (series.inProgress?.[i] ?? 0) + (series.review?.[i] ?? 0),
          done: series.done?.[i] ?? 0,
        })),
      };
    }
    case "cycle-lead-time": {
      const byType: Record<string, any> = {};
      for (const [type, st] of Object.entries<any>(raw.byIssueType || {})) {
        byType[type] = {
          count: st.leadTime?.count ?? 0,
          avgLead: st.leadTime?.avg ?? 0,
          p85Lead: st.leadTime?.p85 ?? 0,
          avgCycle: st.cycleTime?.avg ?? 0,
          p85Cycle: st.cycleTime?.p85 ?? 0,
        };
      }
      return {
        avgLeadTimeDays: raw.overall?.leadTime?.avg ?? 0,
        p85LeadTimeDays: raw.overall?.leadTime?.p85 ?? 0,
        avgCycleTimeDays: raw.overall?.cycleTime?.avg ?? 0,
        p85CycleTimeDays: raw.overall?.cycleTime?.p85 ?? 0,
        byType,
      };
    }
    default:
      return raw;
  }
}

export default function PmxReports() {
  const [activeReport, setActiveReport] = useState<ReportKind>("burndown");
  const [selectedSprintId, setSelectedSprintId] = useState<string>("");
  const [reportData, setReportData] = useState<any>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  const { sprints, fetchSprints, fetchReport, fetchTimeReports, members } = usePmxStore();
  const requestSeq = useRef(0);

  useEffect(() => {
    fetchSprints();
  }, [fetchSprints]);

  useEffect(() => {
    if (sprints.length > 0 && !selectedSprintId) {
      const active = sprints.find((s) => s.status === "active") || sprints[0];
      setSelectedSprintId(active._id);
    }
  }, [sprints, selectedSprintId]);

  const loadCurrentReport = async () => {
    // A slower response for a tab the user already left must not land in the new view.
    const seq = ++requestSeq.current;
    const kind = activeReport;
    setReportData(null);
    setLoadingReport(true);
    try {
      let data: any;
      if (kind === "time-tracking") {
        data = await fetchTimeReports();
      } else {
        const params: Record<string, any> = {};
        if (kind === "burndown" && selectedSprintId) {
          params.sprintId = selectedSprintId;
        }
        data = normalizeReport(kind, await fetchReport(SERVER_REPORT_KIND[kind] ?? kind, params));
      }
      if (seq === requestSeq.current) setReportData(data);
    } catch (err) {
      console.error("Failed to load report", err);
    } finally {
      if (seq === requestSeq.current) setLoadingReport(false);
    }
  };

  useEffect(() => {
    loadCurrentReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeReport, selectedSprintId]);

  return (
    <div className="h-full flex flex-col overflow-hidden bg-background">
      {/* Header */}
      <div className="shrink-0 px-6 pt-6 pb-4 border-b border-border/40">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="h-6 w-6 rounded-md bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
                <BarChart3 className="h-3.5 w-3.5 text-sky-400" />
              </div>
              <h1 className="text-xl font-bold tracking-tight text-foreground">Reports</h1>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              How fast work gets done, and whether the sprint is on track.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {activeReport === "burndown" && (
              <div className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                <select
                  value={selectedSprintId}
                  onChange={(e) => setSelectedSprintId(e.target.value)}
                  className="h-8 bg-card border border-border/50 rounded-lg px-2.5 text-xs text-foreground outline-none focus:border-sky-500/40"
                >
                  {sprints.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name} ({s.status})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              onClick={loadCurrentReport}
              disabled={loadingReport}
              className="h-8 px-2.5 flex items-center gap-1.5 rounded-lg border border-border/50 bg-card hover:bg-muted/40 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loadingReport && "animate-spin text-sky-400")} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        {/* Tab switcher */}
        <div className="flex items-center gap-1 mt-4 overflow-x-auto scrollbar-none">
          <ReportTab
            active={activeReport === "burndown"}
            onClick={() => setActiveReport("burndown")}
            icon={<TrendingDown className="h-3.5 w-3.5" />}
            label="Burndown"
          />
          <ReportTab
            active={activeReport === "velocity"}
            onClick={() => setActiveReport("velocity")}
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            label="Velocity"
          />
          <ReportTab
            active={activeReport === "burnup"}
            onClick={() => setActiveReport("burnup")}
            icon={<TrendingUp className="h-3.5 w-3.5" />}
            label="Burnup"
          />
          <ReportTab
            active={activeReport === "cfd"}
            onClick={() => setActiveReport("cfd")}
            icon={<Layers className="h-3.5 w-3.5" />}
            label="Cumulative Flow"
          />
          <ReportTab
            active={activeReport === "cycle-lead-time"}
            onClick={() => setActiveReport("cycle-lead-time")}
            icon={<Timer className="h-3.5 w-3.5" />}
            label="Cycle & Lead Time"
          />
          <ReportTab
            active={activeReport === "time-tracking"}
            onClick={() => setActiveReport("time-tracking")}
            icon={<Clock className="h-3.5 w-3.5" />}
            label="Time Tracking"
          />
        </div>
      </div>

      {/* Main Chart/Report Container */}
      <div className="flex-1 overflow-y-auto p-6">
        {loadingReport && !reportData ? (
          <div className="h-64 flex items-center justify-center">
            <RefreshCw className="h-6 w-6 animate-spin text-sky-400" />
          </div>
        ) : (
          <>
            {activeReport === "burndown" && <BurndownView data={reportData} />}
            {activeReport === "velocity" && <VelocityView data={reportData} />}
            {activeReport === "burnup" && <BurnupView data={reportData} />}
            {activeReport === "cfd" && <CFDView data={reportData} />}
            {activeReport === "cycle-lead-time" && <CycleLeadTimeView data={reportData} />}
            {activeReport === "time-tracking" && <TimeTrackingReportView data={reportData} members={members} />}
          </>
        )}
      </div>
    </div>
  );
}

// One report rendered inline (dashboard widgets). Burndown follows the active sprint.
export function ReportEmbed({ kind }: { kind: string }) {
  const { sprints, fetchSprints, fetchReport, fetchTimeReports, members } = usePmxStore();
  const reportKind = kind as ReportKind;
  const sprintId = (sprints.find((s) => s.status === "active") || sprints[0])?._id;
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (reportKind === "burndown") fetchSprints();
  }, [reportKind, fetchSprints]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const load =
      reportKind === "time-tracking"
        ? fetchTimeReports()
        : fetchReport(SERVER_REPORT_KIND[reportKind] ?? reportKind, reportKind === "burndown" && sprintId ? { sprintId } : {}).then(
            (raw: any) => normalizeReport(reportKind, raw)
          );
    load
      .then((d: any) => { if (!cancelled) setData(d); })
      .catch((err: unknown) => console.error("Failed to load report", err))
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [reportKind, sprintId, fetchReport, fetchTimeReports]);

  if (loading && !data) {
    return (
      <div className="h-40 flex items-center justify-center">
        <RefreshCw className="h-5 w-5 animate-spin text-sky-400" />
      </div>
    );
  }
  switch (reportKind) {
    case "burndown": return <BurndownView data={data} />;
    case "burnup": return <BurnupView data={data} />;
    case "cfd": return <CFDView data={data} />;
    case "cycle-lead-time": return <CycleLeadTimeView data={data} />;
    case "time-tracking": return <TimeTrackingReportView data={data} members={members} />;
    default: return <VelocityView data={data} />;
  }
}

function ReportTab({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all shrink-0 border",
        active
          ? "bg-sky-500/10 border-sky-500/40 text-sky-400"
          : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/30"
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. BURNDOWN VIEW
// ─────────────────────────────────────────────────────────────────────────────
function BurndownView({ data }: { data: any }) {
  if (!data || !data.days || data.days.length === 0) {
    return (
      <div className="p-8 text-center border border-dashed border-border/40 rounded-xl">
        <p className="text-sm font-medium text-foreground">No burndown data for this sprint yet.</p>
        <p className="text-xs text-muted-foreground mt-1">
          Start a sprint and log task progress to see the burndown curve.
        </p>
      </div>
    );
  }

  const { sprint, days, initialScopePoints, currentScopePoints, scopeAddedPoints, completedPoints, remainingPoints } =
    data;

  const maxPoints = Math.max(
    initialScopePoints || 10,
    currentScopePoints || 10,
    ...days.map((d: any) => Math.max(d.idealRemaining, d.actualRemaining))
  );

  const width = 800;
  const height = 320;
  const padLeft = 50;
  const padRight = 30;
  const padTop = 30;
  const padBottom = 40;

  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const getX = (idx: number) => padLeft + (idx / Math.max(1, days.length - 1)) * chartW;
  const getY = (val: number) => padTop + chartH - (Math.max(0, val) / (maxPoints || 1)) * chartH;

  const idealPath = days
    .map((d: any, idx: number) => `${idx === 0 ? "M" : "L"} ${getX(idx)} ${getY(d.idealRemaining)}`)
    .join(" ");

  const actualDays = days.filter((d: any) => !d.isFuture);
  const actualPath = actualDays
    .map((d: any, idx: number) => `${idx === 0 ? "M" : "L"} ${getX(idx)} ${getY(d.actualRemaining)}`)
    .join(" ");

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Initial Scope</p>
          <p className="text-xl font-bold text-foreground mt-0.5">{initialScopePoints} pts</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Scope Added</p>
          <p className="text-xl font-bold text-amber-400 mt-0.5">+{scopeAddedPoints} pts</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Completed</p>
          <p className="text-xl font-bold text-emerald-400 mt-0.5">{completedPoints} pts</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Remaining</p>
          <p className="text-xl font-bold text-sky-400 mt-0.5">{remainingPoints} pts</p>
        </div>
      </div>

      {/* SVG Chart */}
      <div className="p-5 rounded-xl border border-border/40 bg-card">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-4">
          <h3 className="text-sm font-semibold text-foreground">{sprint?.name || "Sprint"} Burndown</h3>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-muted-foreground/50 border-t border-dashed border-muted-foreground" />
              <span className="text-muted-foreground">Ideal Guideline</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-1 bg-sky-400 rounded-full" />
              <span className="text-foreground font-medium">Actual Remaining</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              <span className="text-muted-foreground">Scope Added</span>
            </div>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto min-w-[600px] select-none">
            {/* Grid Lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => {
              const y = padTop + chartH * (1 - pct);
              const val = Math.round(maxPoints * pct);
              return (
                <g key={i}>
                  <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="currentColor" strokeOpacity={0.08} />
                  <text x={padLeft - 8} y={y + 3} textAnchor="end" className="text-[9px] fill-muted-foreground/60 font-mono">
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Ideal Guideline */}
            <path d={idealPath} fill="none" stroke="currentColor" strokeOpacity={0.4} strokeDasharray="4 4" strokeWidth={1.5} />

            {/* Actual Remaining Line */}
            {actualPath && (
              <path d={actualPath} fill="none" stroke="#38bdf8" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
            )}

            {/* Points & Scope changes */}
            {days.map((d: any, idx: number) => {
              const x = getX(idx);
              const isToday = !d.isFuture && idx === actualDays.length - 1;
              return (
                <g key={idx}>
                  {/* Date label */}
                  <text x={x} y={height - 12} textAnchor="middle" className="text-[9px] fill-muted-foreground/70 font-mono">
                    {d.date.slice(5)}
                  </text>

                  {/* Scope added marker */}
                  {d.scopeAdded > 0 && (
                    <circle cx={x} cy={padTop + 10} r={4} fill="#fbbf24" stroke="#000" strokeWidth={1}>
                      <title>{`+${d.scopeAdded} pts added`}</title>
                    </circle>
                  )}

                  {/* Actual point marker */}
                  {!d.isFuture && (
                    <circle
                      cx={x}
                      cy={getY(d.actualRemaining)}
                      r={isToday ? 4 : 2.5}
                      fill={isToday ? "#38bdf8" : "#0284c7"}
                      stroke="#0f172a"
                      strokeWidth={1.5}
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. VELOCITY VIEW
// ─────────────────────────────────────────────────────────────────────────────
function VelocityView({ data }: { data: any }) {
  if (!data || !data.sprints || data.sprints.length === 0) {
    return (
      <div className="p-8 text-center border border-dashed border-border/40 rounded-xl">
        <p className="text-sm font-medium text-foreground">No historical sprint velocity yet.</p>
        <p className="text-xs text-muted-foreground mt-1">
          Complete sprints to track your team's velocity and commitment accuracy.
        </p>
      </div>
    );
  }

  const { sprints, averageVelocity } = data;
  const maxPoints = Math.max(10, ...sprints.map((s: any) => Math.max(s.committed, s.completed)));

  const width = 800;
  const height = 300;
  const padLeft = 45;
  const padRight = 30;
  const padTop = 30;
  const padBottom = 40;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const barGroupWidth = chartW / sprints.length;
  const barWidth = Math.min(24, (barGroupWidth - 16) / 2);

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Average Velocity</p>
          <p className="text-xl font-bold text-sky-400 mt-0.5">{averageVelocity} pts / sprint</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Sprints Measured</p>
          <p className="text-xl font-bold text-foreground mt-0.5">{sprints.length}</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Latest Velocity</p>
          <p className="text-xl font-bold text-emerald-400 mt-0.5">
            {sprints[sprints.length - 1]?.completed || 0} pts
          </p>
        </div>
      </div>

      <div className="p-5 rounded-xl border border-border/40 bg-card">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-foreground">Committed vs Completed Points (Last 7 Sprints)</h3>
          <div className="flex items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-muted/60" />
              <span className="text-muted-foreground">Committed</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-sky-500" />
              <span className="text-foreground font-medium">Completed</span>
            </div>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto min-w-[600px] select-none">
            {/* Grid */}
            {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => {
              const y = padTop + chartH * (1 - pct);
              const val = Math.round(maxPoints * pct);
              return (
                <g key={i}>
                  <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="currentColor" strokeOpacity={0.08} />
                  <text x={padLeft - 8} y={y + 3} textAnchor="end" className="text-[9px] fill-muted-foreground/60 font-mono">
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Sprints Bars */}
            {sprints.map((s: any, idx: number) => {
              const groupX = padLeft + idx * barGroupWidth;
              const midX = groupX + barGroupWidth / 2;

              const committedH = (s.committed / maxPoints) * chartH;
              const completedH = (s.completed / maxPoints) * chartH;

              const committedY = padTop + chartH - committedH;
              const completedY = padTop + chartH - completedH;

              return (
                <g key={idx}>
                  {/* Committed Bar */}
                  <rect
                    x={midX - barWidth - 2}
                    y={committedY}
                    width={barWidth}
                    height={committedH}
                    rx={2}
                    fill="currentColor"
                    fillOpacity={0.25}
                  />

                  {/* Completed Bar */}
                  <rect
                    x={midX + 2}
                    y={completedY}
                    width={barWidth}
                    height={completedH}
                    rx={2}
                    fill="#38bdf8"
                  />

                  {/* Sprint Name Label */}
                  <text
                    x={midX}
                    y={height - 12}
                    textAnchor="middle"
                    className="text-[9.5px] fill-muted-foreground/80 font-medium"
                  >
                    {s.name}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. BURNUP VIEW
// ─────────────────────────────────────────────────────────────────────────────
function BurnupView({ data }: { data: any }) {
  if (!data || !data.days || data.days.length === 0) {
    return (
      <div className="p-8 text-center border border-dashed border-border/40 rounded-xl">
        <p className="text-sm font-medium text-foreground">No burnup data available.</p>
        <p className="text-xs text-muted-foreground mt-1">
          Burnup measures total scope vs completed tasks over time.
        </p>
      </div>
    );
  }

  const { days, totalScopePoints, completedPoints } = data;
  const maxPoints = Math.max(10, totalScopePoints || 10, ...days.map((d: any) => d.totalScope));

  const width = 800;
  const height = 300;
  const padLeft = 45;
  const padRight = 30;
  const padTop = 30;
  const padBottom = 40;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const getX = (idx: number) => padLeft + (idx / Math.max(1, days.length - 1)) * chartW;
  const getY = (val: number) => padTop + chartH - (Math.max(0, val) / (maxPoints || 1)) * chartH;

  const scopePath = days
    .map((d: any, idx: number) => `${idx === 0 ? "M" : "L"} ${getX(idx)} ${getY(d.totalScope)}`)
    .join(" ");

  const completedPath = days
    .map((d: any, idx: number) => `${idx === 0 ? "M" : "L"} ${getX(idx)} ${getY(d.completed)}`)
    .join(" ");

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="grid grid-cols-2 gap-3">
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Total Scope</p>
          <p className="text-xl font-bold text-foreground mt-0.5">{totalScopePoints} pts</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Completed</p>
          <p className="text-xl font-bold text-emerald-400 mt-0.5">{completedPoints} pts</p>
        </div>
      </div>

      <div className="p-5 rounded-xl border border-border/40 bg-card">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-foreground">Burnup Chart</h3>
          <div className="flex items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-1 bg-muted-foreground rounded-full" />
              <span className="text-muted-foreground">Total Scope</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-1 bg-emerald-400 rounded-full" />
              <span className="text-foreground font-medium">Completed</span>
            </div>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto min-w-[600px] select-none">
            {/* Grid */}
            {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => {
              const y = padTop + chartH * (1 - pct);
              const val = Math.round(maxPoints * pct);
              return (
                <g key={i}>
                  <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="currentColor" strokeOpacity={0.08} />
                  <text x={padLeft - 8} y={y + 3} textAnchor="end" className="text-[9px] fill-muted-foreground/60 font-mono">
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Scope Line */}
            <path d={scopePath} fill="none" stroke="currentColor" strokeOpacity={0.3} strokeWidth={2} />

            {/* Completed Line */}
            <path d={completedPath} fill="none" stroke="#34d399" strokeWidth={2.5} />

            {days.map((d: any, idx: number) => (
              <text key={idx} x={getX(idx)} y={height - 12} textAnchor="middle" className="text-[9px] fill-muted-foreground/70 font-mono">
                {d.date.slice(5)}
              </text>
            ))}
          </svg>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. CUMULATIVE FLOW (CFD) VIEW
// ─────────────────────────────────────────────────────────────────────────────
function CFDView({ data }: { data: any }) {
  if (!data || !data.days || data.days.length === 0) {
    return (
      <div className="p-8 text-center border border-dashed border-border/40 rounded-xl">
        <p className="text-sm font-medium text-foreground">No cumulative flow data available.</p>
      </div>
    );
  }

  const { days } = data;
  const maxTotal = Math.max(10, ...days.map((d: any) => (d.todo || 0) + (d.in_progress || 0) + (d.done || 0)));

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="p-5 rounded-xl border border-border/40 bg-card">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-foreground">Cumulative Flow Diagram (Tasks by Status Over Time)</h3>
          <div className="flex items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-slate-500" />
              <span className="text-muted-foreground">To Do</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-400" />
              <span className="text-muted-foreground">In Progress</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              <span className="text-muted-foreground">Done</span>
            </div>
          </div>
        </div>

        {/* Stacked Bar Distribution per day */}
        <div className="space-y-3 pt-2">
          {days.map((d: any, idx: number) => {
            const total = (d.todo || 0) + (d.in_progress || 0) + (d.done || 0);
            const todoPct = total ? ((d.todo || 0) / total) * 100 : 0;
            const inProgPct = total ? ((d.in_progress || 0) / total) * 100 : 0;
            const donePct = total ? ((d.done || 0) / total) * 100 : 0;

            return (
              <div key={idx} className="flex items-center gap-3 text-xs">
                <span className="w-20 font-mono text-muted-foreground text-[10px] shrink-0">{d.date}</span>
                <div className="flex-1 h-5 rounded-md bg-muted/20 overflow-hidden flex">
                  {todoPct > 0 && (
                    <div style={{ width: `${todoPct}%` }} className="bg-slate-600/60 h-full flex items-center justify-center text-[9px] text-white/80" title={`To Do: ${d.todo}`}>
                      {d.todo > 0 ? d.todo : ""}
                    </div>
                  )}
                  {inProgPct > 0 && (
                    <div style={{ width: `${inProgPct}%` }} className="bg-sky-500/80 h-full flex items-center justify-center text-[9px] text-black font-semibold" title={`In Progress: ${d.in_progress}`}>
                      {d.in_progress > 0 ? d.in_progress : ""}
                    </div>
                  )}
                  {donePct > 0 && (
                    <div style={{ width: `${donePct}%` }} className="bg-emerald-500/80 h-full flex items-center justify-center text-[9px] text-black font-semibold" title={`Done: ${d.done}`}>
                      {d.done > 0 ? d.done : ""}
                    </div>
                  )}
                </div>
                <span className="w-10 text-right text-[11px] text-muted-foreground font-mono shrink-0">{total}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. CYCLE & LEAD TIME VIEW
// ─────────────────────────────────────────────────────────────────────────────
function CycleLeadTimeView({ data }: { data: any }) {
  if (!data) return null;

  const { avgLeadTimeDays, avgCycleTimeDays, p85LeadTimeDays, p85CycleTimeDays, byType } = data;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Avg Lead Time</p>
          <p className="text-xl font-bold text-foreground mt-0.5">{avgLeadTimeDays}d</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">Created to Done</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">85th Percentile Lead</p>
          <p className="text-xl font-bold text-sky-400 mt-0.5">{p85LeadTimeDays}d</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">85% ship within this</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Avg Cycle Time</p>
          <p className="text-xl font-bold text-foreground mt-0.5">{avgCycleTimeDays}d</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">In Progress to Done</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">85th Percentile Cycle</p>
          <p className="text-xl font-bold text-emerald-400 mt-0.5">{p85CycleTimeDays}d</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">Active execution duration</p>
        </div>
      </div>

      {/* Breakdown per issue type */}
      <div className="p-5 rounded-xl border border-border/40 bg-card">
        <h3 className="text-sm font-semibold text-foreground mb-3">Cycle & Lead Times by Issue Type</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-border/40 text-muted-foreground font-semibold">
                <th className="py-2 px-3">Issue Type</th>
                <th className="py-2 px-3">Resolved Count</th>
                <th className="py-2 px-3">Avg Lead (d)</th>
                <th className="py-2 px-3">85th % Lead (d)</th>
                <th className="py-2 px-3">Avg Cycle (d)</th>
                <th className="py-2 px-3">85th % Cycle (d)</th>
              </tr>
            </thead>
            <tbody>
              {byType &&
                Object.entries(byType).map(([type, stats]: [string, any]) => (
                  <tr key={type} className="border-b border-border/20 last:border-0 hover:bg-muted/10">
                    <td className="py-2 px-3 capitalize font-medium text-foreground">{type}</td>
                    <td className="py-2 px-3 text-muted-foreground font-mono">{stats.count}</td>
                    <td className="py-2 px-3 text-foreground font-mono">{stats.avgLead}d</td>
                    <td className="py-2 px-3 text-sky-400 font-mono font-medium">{stats.p85Lead}d</td>
                    <td className="py-2 px-3 text-foreground font-mono">{stats.avgCycle}d</td>
                    <td className="py-2 px-3 text-emerald-400 font-mono font-medium">{stats.p85Cycle}d</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. TIME TRACKING REPORT VIEW (R2.7)
// ─────────────────────────────────────────────────────────────────────────────
function TimeTrackingReportView({ data, members }: { data: any; members: any[] }) {
  if (!data) return null;

  const { totalLoggedMin, totalOriginalEstimateMin, totalRemainingMin, byUser, worklogs } = data;

  const toHours = (min?: number) => (min ? (Math.round((min / 60) * 10) / 10).toFixed(1) : "0.0");

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Total Logged Time</p>
          <p className="text-xl font-bold text-sky-400 mt-0.5">{toHours(totalLoggedMin)} hrs</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Original Estimate</p>
          <p className="text-xl font-bold text-foreground mt-0.5">{toHours(totalOriginalEstimateMin)} hrs</p>
        </div>
        <div className="p-3.5 rounded-xl border border-border/40 bg-card">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Remaining Estimate</p>
          <p className="text-xl font-bold text-amber-400 mt-0.5">{toHours(totalRemainingMin)} hrs</p>
        </div>
      </div>

      {/* By User Summary */}
      <div className="p-5 rounded-xl border border-border/40 bg-card">
        <h3 className="text-sm font-semibold text-foreground mb-3">Time Logged by Team Member</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-border/40 text-muted-foreground font-semibold">
                <th className="py-2 px-3">Member</th>
                <th className="py-2 px-3">Hours Logged</th>
                <th className="py-2 px-3">Worklog Entries</th>
              </tr>
            </thead>
            <tbody>
              {byUser &&
                Object.entries(byUser).map(([userId, stats]: [string, any]) => {
                  const m = members.find((mem) => mem.userId === userId);
                  return (
                    <tr key={userId} className="border-b border-border/20 last:border-0 hover:bg-muted/10">
                      <td className="py-2 px-3 font-medium text-foreground">{m?.name || userId}</td>
                      <td className="py-2 px-3 text-sky-400 font-mono font-medium">{toHours(stats.timeSpentMin)} hrs</td>
                      <td className="py-2 px-3 text-muted-foreground font-mono">{stats.entriesCount}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
