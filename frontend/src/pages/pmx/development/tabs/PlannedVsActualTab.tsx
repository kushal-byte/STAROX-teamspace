import { useEffect, useState } from "react";
import { ArrowRight, GitPullRequest } from "lucide-react";
import { fetchPlannedVsActual } from "../api";

interface PlannedVsActualTabProps {
  projectId: string;
  onOpenPr: (pr: { number: number; repo: string }) => void;
}

// §12 — literally "what was planned" (the task) next to "what happened"
// (its linked PR/commit data). No inference beyond that join.
export default function PlannedVsActualTab({ projectId, onOpenPr }: PlannedVsActualTabProps) {
  const [data, setData] = useState<any[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPlannedVsActual(projectId).then((json) => {
      if (cancelled) return;
      if (json.success) setData(json.data);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [projectId]);

  if (loading && !data) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading…</p>;
  if (!data || data.length === 0) {
    return <p className="text-[12px] text-muted-foreground py-8 text-center">No tasks are linked to product decisions or development work yet.</p>;
  }

  return (
    <div className="space-y-3">
      {data.map((row) => (
        <div key={row.task._id} className="rounded-lg border border-border/40 px-3.5 py-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 mb-1">Planned</p>
              <p className="text-[12.5px] font-medium text-foreground/90">{row.task.key ? `${row.task.key} — ` : ""}{row.task.title}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 mb-1">Actual</p>
              {row.linkedPrs.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">No linked pull requests yet.</p>
              ) : (
                <div className="space-y-1">
                  {row.linkedPrs.map((p: any) => (
                    <button key={p.url} onClick={() => onOpenPr({ number: p.number, repo: p.repo })} className="flex items-center gap-1.5 text-[12px] text-foreground/85 hover:text-sky-400 transition-colors">
                      <GitPullRequest className="h-3 w-3 shrink-0" /> #{p.number} {p.title} {p.merged && <span className="text-[10px] text-purple-400">merged</span>}
                    </button>
                  ))}
                </div>
              )}
              {row.commitCount > 0 && <p className="text-[10.5px] text-muted-foreground/70 mt-1">{row.commitCount} linked commit{row.commitCount === 1 ? "" : "s"}</p>}
            </div>
          </div>
          <div className="mt-2 pt-2 border-t border-border/30 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ArrowRight className="h-3 w-3" />
            {row.task.status === "done" && row.linkedPrs.every((p: any) => p.merged) ? "Implementation complete" : row.linkedPrs.length > 0 ? "Implementation in progress" : "Not yet implemented"}
          </div>
        </div>
      ))}
    </div>
  );
}
