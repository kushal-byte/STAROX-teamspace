import { useEffect, useState } from "react";
import { Github, ExternalLink } from "lucide-react";
import { fetchRepositories } from "../api";
import { usePmxStore } from "@/lib/pmxStore";

function timeAgo(iso: string | null): string {
  if (!iso) return "never synced";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export default function RepositoriesTab({ projectId }: { projectId: string }) {
  const { inputs } = usePmxStore();
  const [data, setData] = useState<any[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchRepositories(projectId).then((json) => {
      if (!cancelled && json.success) setData(json.data);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  if (!data) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading repositories…</p>;

  return (
    <div className="border-t border-border/30">
      {data.map((r) => {
        const source = inputs.find((i: any) => i._id === r.inputId);
        return (
          <div key={r.inputId} className="flex items-center gap-2.5 py-2.5 border-b border-border/20 last:border-0">
            <Github className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="text-[12.5px] font-medium text-foreground/90 truncate flex-1 min-w-0">{r.name}</span>
            {r.openPrCount !== null && (
              <span className="text-[10.5px] text-muted-foreground/70 shrink-0">{r.openPrCount} open PR{r.openPrCount === 1 ? "" : "s"}</span>
            )}
            <span className="text-[10.5px] text-muted-foreground/50 shrink-0">{timeAgo(r.lastSyncedAt)}</span>
            {source?.url && (
              <a href={source.url} target="_blank" rel="noreferrer" className="shrink-0 text-muted-foreground/40 hover:text-foreground transition-colors">
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        );
      })}
    </div>
  );
}
