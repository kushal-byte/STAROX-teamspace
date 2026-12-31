import { useEffect, useState } from "react";
import { Rocket } from "lucide-react";
import { fetchDeployments } from "../api";

export default function DeploymentsTab({ projectId, repo }: { projectId: string; repo: string }) {
  const [data, setData] = useState<{ items: any[]; total: number } | null>(null);
  const [everHadDeployments, setEverHadDeployments] = useState(true);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchDeployments(projectId, { repo }).then((json) => {
      if (cancelled) return;
      if (json.success) {
        setData(json.data);
        setEverHadDeployments(json.everHadDeployments);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, repo]);

  if (loading) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading deployments…</p>;

  if (!data || data.items.length === 0) {
    return (
      <div className="py-10 text-center">
        <Rocket className="h-5 w-5 text-muted-foreground/40 mx-auto mb-2" />
        <p className="text-[12.5px] text-muted-foreground">
          {everHadDeployments ? "No deployments in this range." : "This repository doesn't use GitHub Deployments — deployments made via Vercel, Netlify, or other CI won't appear here."}
        </p>
      </div>
    );
  }

  return (
    <div className="border-t border-border/30">
      {data.items.map((d) => (
        <div key={d.id} className="flex items-center gap-2.5 py-2 border-b border-border/20 last:border-0">
          <Rocket className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          <span className="text-[12px] font-medium text-foreground/85 shrink-0">{d.environment}</span>
          <span className="text-[10.5px] font-mono text-muted-foreground/60 truncate flex-1 min-w-0">{d.ref}</span>
          <span className="hidden md:inline text-[10px] font-mono text-muted-foreground/50 shrink-0 w-32 truncate">{d.repo}</span>
          <span className="text-[10.5px] text-muted-foreground/70 shrink-0">{new Date(d.created_at).toLocaleDateString()}</span>
        </div>
      ))}
    </div>
  );
}
