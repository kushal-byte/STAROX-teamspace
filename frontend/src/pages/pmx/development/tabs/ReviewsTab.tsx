import { useEffect, useState } from "react";
import { GitPullRequest } from "lucide-react";
import { getPmxHeaders } from "@/lib/pmxStore";
import { fetchPullRequests } from "../api";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

interface ReviewsTabProps {
  projectId: string;
  repo: string;
  onOpenPr: (pr: { number: number; repo: string }) => void;
}

// §16 — "My reviews" / "Team reviews", computed client-side from already-
// fetched open-PR data (requested_reviewers) — no new backend route needed.
export default function ReviewsTab({ projectId, repo, onOpenPr }: ReviewsTabProps) {
  const [login, setLogin] = useState<string | null | undefined>(undefined);
  const [prs, setPrs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getPmxHeaders().then((headers) =>
      fetch(`${API_URL}/pmx/github/status`, { headers }).then((r) => r.json()).then((json) => setLogin(json.connected ? json.login : null))
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPullRequests(projectId, { repo, state: "open", perPage: 50 }).then((json) => {
      if (cancelled) return;
      if (json.success) setPrs(json.data.items);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [projectId, repo]);

  if (loading || login === undefined) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading reviews…</p>;

  const myReviews = login ? prs.filter((p) => p.requested_reviewers?.some((r: any) => r.login === login)) : [];
  const teamReviews = prs.filter((p) => (p.requested_reviewers?.length || 0) > 0);

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-1.5">
          My reviews {login ? `· ${myReviews.length}` : ""}
        </p>
        {!login ? (
          <p className="text-[12px] text-muted-foreground py-2">Connect GitHub to see reviews requested of you.</p>
        ) : myReviews.length === 0 ? (
          <p className="text-[12px] text-muted-foreground py-2">Nothing waiting on your review.</p>
        ) : (
          <div className="border-t border-border/30">
            {myReviews.map((p) => (
              <button key={p.number} onClick={() => onOpenPr({ number: p.number, repo: p.repo })} className="w-full flex items-center gap-2.5 py-2 border-b border-border/20 last:border-0 text-left hover:bg-muted/10 -mx-1 px-1 rounded transition-colors">
                <GitPullRequest className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                <span className="text-[12px] text-foreground/85 truncate flex-1 min-w-0">#{p.number} {p.title}</span>
                <span className="text-[10.5px] text-amber-400 shrink-0">Waiting for you</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div>
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-1.5">Team reviews · {teamReviews.length} awaiting review</p>
        {teamReviews.length === 0 ? (
          <p className="text-[12px] text-muted-foreground py-2">No pull requests currently awaiting review.</p>
        ) : (
          <div className="border-t border-border/30">
            {teamReviews.map((p) => (
              <button key={p.number} onClick={() => onOpenPr({ number: p.number, repo: p.repo })} className="w-full flex items-center gap-2.5 py-2 border-b border-border/20 last:border-0 text-left hover:bg-muted/10 -mx-1 px-1 rounded transition-colors">
                <GitPullRequest className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
                <span className="text-[12px] text-foreground/85 truncate flex-1 min-w-0">#{p.number} {p.title}</span>
                <span className="text-[10.5px] text-muted-foreground/70 shrink-0">
                  {p.requested_reviewers.map((r: any) => r.login).join(", ")}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
