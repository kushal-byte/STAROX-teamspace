import { useEffect, useState } from "react";
import { GitCommit, ExternalLink, ChevronLeft, ChevronRight } from "lucide-react";
import { fetchCommits } from "../api";

interface CommitsTabProps {
  projectId: string;
  repo: string;
  contributor: string;
}

function timeAgo(iso: string): string {
  const days = Math.round((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return "today";
  if (days === 1) return "1d ago";
  return `${days}d ago`;
}

export default function CommitsTab({ projectId, repo, contributor }: CommitsTabProps) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: any[]; total: number; perPage: number } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => setPage(1), [repo, contributor]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchCommits(projectId, { repo, contributor: contributor === "all" ? undefined : contributor, page, perPage: 25 }).then((json) => {
      if (cancelled) return;
      if (json.success) setData(json.data);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, repo, contributor, page]);

  if (loading && !data) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading commits…</p>;
  if (!data || data.items.length === 0) return <p className="text-[12px] text-muted-foreground py-8 text-center">No commits found.</p>;

  const totalPages = Math.max(1, Math.ceil(data.total / data.perPage));

  return (
    <div>
      <div className="border-t border-border/30">
        {data.items.map((c) => (
          <a
            key={c.sha}
            href={c.html_url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2.5 py-2 border-b border-border/20 last:border-0 hover:bg-muted/10 -mx-1 px-1 rounded transition-colors"
          >
            <GitCommit className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
            <span className="text-[10.5px] font-mono text-muted-foreground/60 shrink-0">{c.sha.slice(0, 7)}</span>
            <span className="text-[12px] text-foreground/85 truncate flex-1 min-w-0">{c.commit?.message?.split("\n")[0]}</span>
            <span className="hidden sm:inline text-[10.5px] text-muted-foreground/70 shrink-0">{c.author?.login || c.commit?.author?.name || "unknown"}</span>
            <span className="hidden md:inline text-[10px] font-mono text-muted-foreground/50 shrink-0 w-32 truncate">{c.repo}</span>
            <span className="hidden sm:inline text-[10.5px] text-muted-foreground/70 shrink-0 w-14 text-right">{timeAgo(c.commit?.author?.date)}</span>
            <ExternalLink className="h-3 w-3 text-muted-foreground/40 shrink-0" />
          </a>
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
