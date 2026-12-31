import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Rocket, CheckCircle2, ArrowRight, ExternalLink } from "lucide-react";
import { fetchReleasesSummary } from "../api";
import { cn } from "@/lib/utils";

export default function ReleasesTab({ projectId, repo }: { projectId: string; repo: string }) {
  const navigate = useNavigate();
  const [data, setData] = useState<{ milestones: any[]; githubReleases: any[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchReleasesSummary(projectId, repo).then((json) => {
      if (!cancelled && json.success) setData(json.data);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, repo]);

  if (!data) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading releases…</p>;

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/70">Milestones</p>
          <button onClick={() => navigate("/pmx/ops/releases")} className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-0.5 transition-colors">
            View all releases <ArrowRight className="h-3 w-3" />
          </button>
        </div>
        {data.milestones.length === 0 ? (
          <p className="text-[12px] text-muted-foreground/60 py-2">No milestones yet.</p>
        ) : (
          <div className="space-y-2">
            {data.milestones.map((m) => (
              <div
                key={m.name}
                onClick={() => navigate(m.link)}
                className="rounded-lg border border-border/40 bg-card/10 hover:border-sky-500/25 transition-colors px-3.5 py-2.5 cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {m.status === "Complete" ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" /> : <Rocket className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />}
                  <span className="text-[12.5px] font-medium text-foreground truncate">{m.name}</span>
                </div>
                <span
                  className={cn(
                    "text-[10px] font-mono px-2 py-0.5 rounded border shrink-0",
                    m.status === "Complete" && "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
                    m.status === "In progress" && "text-sky-400 bg-sky-500/10 border-sky-500/20",
                    m.status === "Not started" && "text-muted-foreground bg-muted/20 border-border/30"
                  )}
                >
                  {m.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-2">GitHub releases</p>
        {data.githubReleases.length === 0 ? (
          <p className="text-[12px] text-muted-foreground/60 py-2">No GitHub releases published yet.</p>
        ) : (
          <div className="border-t border-border/30">
            {data.githubReleases.map((r) => (
              <a key={r.id} href={r.html_url} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 py-2 border-b border-border/20 last:border-0 hover:bg-muted/10 -mx-1 px-1 rounded transition-colors">
                <span className="text-[12px] font-medium text-foreground/85 truncate flex-1 min-w-0">{r.name || r.tag_name}</span>
                <span className="text-[10px] font-mono text-muted-foreground/50 shrink-0">{r.repo}</span>
                <span className="text-[10.5px] text-muted-foreground/70 shrink-0">{r.published_at ? new Date(r.published_at).toLocaleDateString() : "draft"}</span>
                <ExternalLink className="h-3 w-3 text-muted-foreground/40 shrink-0" />
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
