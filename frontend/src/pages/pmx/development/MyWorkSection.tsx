import { useEffect, useState } from "react";
import { GitPullRequest } from "lucide-react";
import { getPmxHeaders } from "@/lib/pmxStore";
import { fetchPullRequests } from "./api";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

// §34's "the one-screen test" — what am I working on, right now, from real
// GitHub data (my own open PRs). Renders nothing if GitHub isn't connected
// or nothing is open — never a placeholder card.
export default function MyWorkSection({ projectId, repo, onOpenPr }: { projectId: string; repo: string; onOpenPr: (pr: { number: number; repo: string }) => void }) {
  const [login, setLogin] = useState<string | null | undefined>(undefined);
  const [myPrs, setMyPrs] = useState<any[]>([]);

  useEffect(() => {
    getPmxHeaders().then((headers) =>
      fetch(`${API_URL}/pmx/github/status`, { headers }).then((r) => r.json()).then((json) => setLogin(json.connected ? json.login : null))
    );
  }, []);

  useEffect(() => {
    if (!login) return;
    fetchPullRequests(projectId, { repo, state: "open", perPage: 50 }).then((json) => {
      if (json.success) setMyPrs(json.data.items.filter((p: any) => p.user?.login === login));
    });
  }, [projectId, repo, login]);

  if (!login || myPrs.length === 0) return null;

  return (
    <div className="rounded-lg border border-border/40 bg-card/10 px-4 py-3.5">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-2">My work · {myPrs.length} open PR{myPrs.length === 1 ? "" : "s"}</p>
      <div className="space-y-1">
        {myPrs.map((p) => (
          <button key={p.number} onClick={() => onOpenPr({ number: p.number, repo: p.repo })} className="w-full flex items-center gap-2.5 text-left rounded-md px-1 py-1 hover:bg-muted/15 transition-colors">
            <GitPullRequest className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span className="text-[12.5px] text-foreground/90 truncate flex-1 min-w-0">#{p.number} {p.title}</span>
            <span className="text-[10.5px] text-muted-foreground/60 shrink-0">{p.draft ? "Draft" : "In review"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
