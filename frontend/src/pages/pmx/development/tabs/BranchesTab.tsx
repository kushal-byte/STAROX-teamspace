import { useEffect, useState } from "react";
import { GitBranch, ExternalLink, Lock } from "lucide-react";
import { fetchBranches } from "../api";

interface BranchesTabProps {
  projectId: string;
  repo: string;
  onOpenPr: (pr: { number: number; repo: string }) => void;
}

export default function BranchesTab({ projectId, repo, onOpenPr }: BranchesTabProps) {
  const [data, setData] = useState<any[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchBranches(projectId, repo).then((json) => {
      if (cancelled) return;
      if (json.success) setData(json.data);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [projectId, repo]);

  if (loading && !data) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading branches…</p>;
  if (!data || data.length === 0) return <p className="text-[12px] text-muted-foreground py-8 text-center">No branches found.</p>;

  return (
    <div className="border-t border-border/30">
      {data.map((b) => (
        <div key={`${b.repo}/${b.name}`} className="flex items-center gap-2.5 py-2 border-b border-border/20 last:border-0">
          <GitBranch className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
          <span className="text-[12px] font-mono text-foreground/85 truncate flex-1 min-w-0">{b.name}</span>
          {b.protected && <Lock className="h-3 w-3 text-muted-foreground/40 shrink-0" aria-label="Protected branch" />}
          {b.linkedTask && (
            <span className="hidden sm:inline text-[10.5px] font-mono px-1.5 py-0.5 rounded border border-sky-500/25 text-sky-400 bg-sky-500/10 shrink-0">
              {b.linkedTask.key || b.linkedTask.title}
            </span>
          )}
          {b.openPr ? (
            <button
              onClick={() => onOpenPr({ number: b.openPr.number, repo: b.repo })}
              className="flex items-center gap-1 text-[10.5px] text-emerald-400 hover:text-emerald-300 transition-colors shrink-0"
            >
              PR #{b.openPr.number} <ExternalLink className="h-3 w-3" />
            </button>
          ) : (
            <span className="text-[10.5px] text-muted-foreground/50 shrink-0">no open PR</span>
          )}
          <span className="hidden md:inline text-[10px] font-mono text-muted-foreground/50 shrink-0 w-32 truncate">{b.repo}</span>
        </div>
      ))}
    </div>
  );
}
