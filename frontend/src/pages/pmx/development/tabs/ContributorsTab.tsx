import { useEffect, useState } from "react";
import { User } from "lucide-react";
import { fetchContributors } from "../api";

interface ContributorsTabProps {
  projectId: string;
  repo: string;
}

// Neutral labels only — activity/contribution/open-work counts, never a
// ranking or "best developer" score (§7).
export default function ContributorsTab({ projectId, repo }: ContributorsTabProps) {
  const [data, setData] = useState<any[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchContributors(projectId, repo).then((json) => {
      if (cancelled) return;
      if (json.success) setData(json.data);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [projectId, repo]);

  if (loading && !data) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading contributors…</p>;
  if (!data || data.length === 0) return <p className="text-[12px] text-muted-foreground py-8 text-center">No contributor activity found.</p>;

  return (
    <div className="border-t border-border/30">
      {data.map((c) => (
        <div key={c.login} className="flex items-center gap-2.5 py-2.5 border-b border-border/20 last:border-0">
          {c.avatarUrl ? (
            <img src={c.avatarUrl} alt="" className="h-6 w-6 rounded-full shrink-0 object-cover" />
          ) : (
            <div className="h-6 w-6 rounded-full bg-muted flex items-center justify-center shrink-0"><User className="h-3 w-3 text-muted-foreground" /></div>
          )}
          <span className="text-[12.5px] text-foreground/90 truncate flex-1 min-w-0">{c.login}</span>
          <span className="text-[10.5px] text-muted-foreground w-24 shrink-0">{c.commitCount} commit{c.commitCount === 1 ? "" : "s"}</span>
          <span className="text-[10.5px] text-muted-foreground w-16 shrink-0">{c.prCount} PR{c.prCount === 1 ? "" : "s"}</span>
          {c.openWorkCount > 0 && (
            <span className="text-[10.5px] text-sky-400 w-24 shrink-0">{c.openWorkCount} open work</span>
          )}
        </div>
      ))}
    </div>
  );
}
