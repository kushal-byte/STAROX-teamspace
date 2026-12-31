import { useEffect, useState } from "react";
import { FileCode2, ChevronDown, ChevronRight } from "lucide-react";
import { fetchFileChanges } from "../api";

interface FilesTabProps {
  projectId: string;
  repo: string;
}

function timeAgo(iso: string): string {
  const days = Math.round((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return "today";
  if (days === 1) return "1d ago";
  return `${days}d ago`;
}

// The File Change Explorer (§6) — built from already-synced/cached PR file
// lists (bounded to the 10 most recently updated PRs per repo), never a
// full repository history crawl.
export default function FilesTab({ projectId, repo }: FilesTabProps) {
  const [data, setData] = useState<any[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchFileChanges(projectId, repo).then((json) => {
      if (cancelled) return;
      if (json.success) setData(json.data);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [projectId, repo]);

  if (loading && !data) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading recent file changes…</p>;
  if (!data || data.length === 0) return <p className="text-[12px] text-muted-foreground py-8 text-center">No recent file changes found.</p>;

  return (
    <div className="border-t border-border/30">
      {data.map((f) => {
        const isOpen = expanded === f.path;
        return (
          <div key={f.path} className="border-b border-border/20 last:border-0">
            <button onClick={() => setExpanded(isOpen ? null : f.path)} className="w-full flex items-center gap-2.5 py-2 text-left">
              {isOpen ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />}
              <FileCode2 className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
              <span className="text-[12px] font-mono text-foreground/85 truncate flex-1 min-w-0">{f.path}</span>
              {f.linkedTask && (
                <span className="hidden sm:inline text-[10.5px] font-mono px-1.5 py-0.5 rounded border border-sky-500/25 text-sky-400 bg-sky-500/10 shrink-0">
                  {f.linkedTask.key || f.linkedTask.title}
                </span>
              )}
              <span className="text-[10.5px] text-muted-foreground/70 shrink-0">{f.changes} changes</span>
            </button>
            {isOpen && (
              <div className="pl-9 pb-2.5 space-y-1">
                <p className="text-[11px] text-muted-foreground">
                  Changed by <span className="text-foreground/80">{f.contributors.join(", ") || "unknown"}</span>
                </p>
                <p className="text-[11px] text-muted-foreground">Last change: {timeAgo(f.lastChange)}</p>
                <p className="text-[11px] text-muted-foreground">Related PRs: <span className="text-foreground/80">{f.prs.join(", ")}</span></p>
                {f.linkedTask && <p className="text-[11px] text-muted-foreground">Related work: <span className="text-foreground/80">{f.linkedTask.key || f.linkedTask.title}</span></p>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
