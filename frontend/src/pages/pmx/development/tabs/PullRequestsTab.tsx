import { useEffect, useState } from "react";
import { GitPullRequest, GitMerge, GitPullRequestClosed, ExternalLink, ChevronLeft, ChevronRight } from "lucide-react";
import { fetchPullRequests } from "../api";

interface PullRequestsTabProps {
  projectId: string;
  repo: string;
  contributor: string;
  onOpenPr: (pr: any) => void;
}

function timeAgo(iso: string): string {
  const days = Math.round((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return "today";
  if (days === 1) return "1d ago";
  return `${days}d ago`;
}

function StateIcon({ pr }: { pr: any }) {
  if (pr.merged_at) return <GitMerge className="h-3.5 w-3.5 text-purple-400 shrink-0" />;
  if (pr.state === "closed") return <GitPullRequestClosed className="h-3.5 w-3.5 text-red-400 shrink-0" />;
  return <GitPullRequest className="h-3.5 w-3.5 text-emerald-400 shrink-0" />;
}

export default function PullRequestsTab({ projectId, repo, contributor, onOpenPr }: PullRequestsTabProps) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: any[]; total: number; perPage: number } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => setPage(1), [repo, contributor]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPullRequests(projectId, { repo, contributor: contributor === "all" ? undefined : contributor, page, perPage: 20 }).then((json) => {
      if (cancelled) return;
      if (json.success) setData(json.data);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, repo, contributor, page]);

  if (loading && !data) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading pull requests…</p>;
  if (!data || data.items.length === 0) return <p className="text-[12px] text-muted-foreground py-8 text-center">No pull requests found.</p>;

  const totalPages = Math.max(1, Math.ceil(data.total / data.perPage));

  return (
    <div>
      <div className="border-t border-border/30">
        {data.items.map((pr) => (
          <div
            key={`${pr.repo}-${pr.number}`}
            onClick={() => onOpenPr(pr)}
            className="flex items-center gap-2.5 py-2.5 border-b border-border/20 last:border-0 hover:bg-muted/10 -mx-1 px-1 rounded cursor-pointer transition-colors"
          >
            <StateIcon pr={pr} />
            <span className="text-[10.5px] font-mono text-muted-foreground/70 shrink-0 w-10">#{pr.number}</span>
            <span className="text-[12.5px] text-foreground/90 truncate flex-1 min-w-0">{pr.title}</span>
            {pr.starKeys?.length > 0 && (
              <span className="hidden sm:flex items-center gap-1 shrink-0">
                {pr.starKeys.slice(0, 2).map((k: string) => (
                  <span key={k} className="text-[9px] font-mono px-1.5 py-0.5 rounded border border-sky-500/25 text-sky-400 bg-sky-500/10">{k}</span>
                ))}
              </span>
            )}
            <span className="hidden md:inline text-[10px] font-mono text-muted-foreground/50 shrink-0 w-32 truncate">{pr.repo}</span>
            <span className="hidden sm:inline text-[10.5px] text-muted-foreground/70 shrink-0 w-14 text-right">{timeAgo(pr.updated_at)}</span>
            <a href={pr.html_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="shrink-0 text-muted-foreground/40 hover:text-foreground transition-colors">
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        ))}
      </div>
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-3">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="p-1 rounded-md text-muted-foreground disabled:opacity-30 hover:text-foreground transition-colors">
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="text-[11px] text-muted-foreground">{page} / {totalPages}</span>
          <button disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="p-1 rounded-md text-muted-foreground disabled:opacity-30 hover:text-foreground transition-colors">
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
