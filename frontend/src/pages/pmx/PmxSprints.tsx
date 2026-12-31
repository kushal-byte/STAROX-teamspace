import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import { DEPARTMENT_COLORS } from "@/lib/pmxExecutionHealth";
import { Repeat, ArrowRight, CheckCircle2, Circle } from "lucide-react";

// NOTE: intentionally shows only the 4 legacy status colors, not any custom
// Ops/Board workflow columns — see board/BoardShell.tsx's column model.
const STATUS_DOT: Record<string, string> = {
  todo: "bg-zinc-500",
  in_progress: "bg-blue-400",
  review: "bg-purple-400",
  done: "bg-emerald-400",
};

export default function PmxSprints() {
  const { tasks, sprints, fetchSprints, loading, projectId } = usePmxStore();
  const navigate = useNavigate();

  useEffect(() => {
    fetchSprints();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const { grouped, unscheduled } = useMemo(() => {
    const active = [...sprints].filter((s) => s.status !== "completed").sort((a, b) => (a.status === "active" ? -1 : 1) - (b.status === "active" ? -1 : 1) || a.order - b.order);
    const grouped = active.map((sprint) => ({ sprint, sprintTasks: tasks.filter((t) => t.sprintId === sprint._id) }));
    const unscheduled = tasks.filter((t) => !t.sprintId || !active.some((s) => s._id === t.sprintId));
    return { grouped, unscheduled };
  }, [tasks, sprints]);

  const openInBacklog = (key?: string) => navigate(key ? `/pmx/ops/backlog?issue=${key}` : "/pmx/ops/backlog");

  if (!loading.tasks && tasks.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center px-6">
        <div className="p-3 rounded-2xl bg-primary/10 border border-primary/20">
          <Repeat className="h-6 w-6 text-primary" />
        </div>
        <h2 className="text-sm font-bold text-foreground">No sprints yet</h2>
        <p className="text-xs text-muted-foreground max-w-sm leading-relaxed">
          A sprint is a short stretch of work with an end date. Create one in Plan.
        </p>
        <button
          onClick={() => openInBacklog()}
          className="mt-1 flex items-center gap-1.5 rounded-lg bg-primary hover:bg-primary/90 px-4 py-2 text-xs font-medium text-primary-foreground transition-all"
        >
          Open Plan <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-full bg-background">
      <div className="w-full max-w-[1160px] mx-auto px-5 sm:px-8 pt-8 pb-16">
        <div className="flex items-center gap-2">
          <div className="h-6 w-6 rounded-md bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
            <Repeat className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Sprints</h1>
        </div>
        <p className="text-xs text-muted-foreground mt-1.5 max-w-xl">
          How each sprint is going. To change one, open{" "}
          <button onClick={() => openInBacklog()} className="text-sky-400 hover:text-sky-300 transition-colors">
            Plan
          </button>
          .
        </p>

        {grouped.length === 0 ? (
          <div className="py-10 text-center border-y border-border/40 mt-8">
            <p className="text-[13px] text-muted-foreground">No sprints yet.</p>
            <button onClick={() => openInBacklog()} className="text-[12px] font-medium text-sky-400 hover:text-sky-300 transition-colors mt-1.5 inline-flex items-center gap-0.5">
              Create one in Plan <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="mt-8 space-y-7">
            {grouped.map(({ sprint, sprintTasks }) => {
              const done = sprintTasks.filter((t) => t.status === "done").length;
              const pct = sprintTasks.length > 0 ? Math.round((done / sprintTasks.length) * 100) : 0;
              return (
                <section key={sprint._id}>
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <h2 className="text-sm font-semibold text-foreground">{sprint.name}</h2>
                    {sprint.status === "active" && (
                      <span className="text-[9px] uppercase font-mono text-sky-400 bg-sky-500/10 border border-sky-500/20 px-1.5 py-0.5 rounded">
                        Active
                      </span>
                    )}
                  </div>
                  {sprint.goal && <p className="text-[11.5px] text-muted-foreground/80 mb-2">{sprint.goal}</p>}
                  <div className="flex items-center gap-2 mb-3">
                    <div className="h-1 flex-1 max-w-[200px] rounded-full bg-muted/40 overflow-hidden">
                      <div className="h-full rounded-full bg-sky-500" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-[10.5px] text-muted-foreground tabular-nums">
                      {done}/{sprintTasks.length} done
                    </span>
                  </div>
                  {sprintTasks.length === 0 ? (
                    <p className="text-[11.5px] text-muted-foreground/70 py-2">No tasks in this sprint yet.</p>
                  ) : (
                    <div className="border-t border-border/30">
                      {sprintTasks.map((t) => (
                        <div
                          key={t._id}
                          className="flex items-center gap-2.5 py-2 border-b border-border/20 last:border-0 cursor-pointer hover:bg-muted/10 -mx-1 px-1 rounded transition-colors"
                          onClick={() => openInBacklog(t.key)}
                        >
                          {t.status === "done" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          ) : (
                            <span className={`h-2 w-2 rounded-full shrink-0 ${STATUS_DOT[t.status] || "bg-zinc-500"}`} />
                          )}
                          <span className="text-[12.5px] text-foreground/85 truncate flex-1 min-w-0">{t.title}</span>
                          <span
                            className={`text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${DEPARTMENT_COLORS[t.department as keyof typeof DEPARTMENT_COLORS] || "text-muted-foreground bg-muted/20 border-border/30"}`}
                          >
                            {t.department}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}

            {unscheduled.length > 0 && (
              <section>
                <h2 className="text-sm font-semibold text-muted-foreground mb-2">Unscheduled</h2>
                <div className="border-t border-border/30">
                  {unscheduled.map((t) => (
                    <div
                      key={t._id}
                      className="flex items-center gap-2.5 py-2 border-b border-border/20 last:border-0 cursor-pointer hover:bg-muted/10 -mx-1 px-1 rounded transition-colors"
                      onClick={() => openInBacklog(t.key)}
                    >
                      {t.status === "done" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Circle className="h-3.5 w-3.5 text-muted-foreground/40 shrink-0" />
                      )}
                      <span className="text-[12.5px] text-foreground/85 truncate flex-1 min-w-0">{t.title}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
