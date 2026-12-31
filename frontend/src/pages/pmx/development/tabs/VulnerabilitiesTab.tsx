import { useEffect, useState } from "react";
import { ShieldAlert, ShieldCheck, ExternalLink } from "lucide-react";
import { fetchVulnerabilities } from "../api";
import { VulnerabilitiesReconnectBanner } from "../ConnectRepoPrompt";
import { cn } from "@/lib/utils";

const SEVERITY_STYLE: Record<string, string> = {
  critical: "text-red-400 bg-red-500/10 border-red-500/20",
  high: "text-orange-400 bg-orange-500/10 border-orange-500/20",
  medium: "text-amber-400 bg-amber-500/10 border-amber-500/20",
  low: "text-sky-400 bg-sky-500/10 border-sky-500/20",
};

export default function VulnerabilitiesTab({ projectId, repo }: { projectId: string; repo: string }) {
  const [data, setData] = useState<{ repos: any[]; noRepoConnected: boolean } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    fetchVulnerabilities(projectId, repo).then((json) => {
      if (json.success) setData(json.data);
      setLoading(false);
    });
  };

  useEffect(load, [projectId, repo]);

  if (loading) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading vulnerability data…</p>;
  if (!data || data.noRepoConnected) return <p className="text-[12px] text-muted-foreground py-8 text-center">Connect a repository to scan for vulnerabilities.</p>;

  const needsReconnect = data.repos.some((r) => r.needsReconnect);
  const inaccessible = data.repos.filter((r) => !r.needsReconnect && !r.accessible);
  const allAlerts = data.repos.flatMap((r) => (r.alerts || []).map((a: any) => ({ ...a, repo: r.repo })));

  return (
    <div>
      {needsReconnect && <VulnerabilitiesReconnectBanner onReconnected={load} />}

      {inaccessible.length > 0 && (
        <div className="mb-3 space-y-1.5">
          {inaccessible.map((r) => (
            <p key={r.repo} className="text-[11.5px] text-muted-foreground/70 px-1">
              Vulnerability alerts aren't accessible for <span className="font-mono">{r.repo}</span> — requires admin access on GitHub.
            </p>
          ))}
        </div>
      )}

      {allAlerts.length === 0 ? (
        <div className="py-10 text-center">
          <ShieldCheck className="h-5 w-5 text-emerald-400/70 mx-auto mb-2" />
          <p className="text-[12.5px] text-muted-foreground">No open vulnerabilities.</p>
        </div>
      ) : (
        <div className="border-t border-border/30">
          {allAlerts.map((a: any) => (
            <a
              key={`${a.repo}-${a.number}`}
              href={a.html_url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2.5 py-2.5 border-b border-border/20 last:border-0 hover:bg-muted/10 -mx-1 px-1 rounded transition-colors"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-red-400 shrink-0" />
              <span className={cn("text-[9px] uppercase font-mono px-1.5 py-0.5 rounded border shrink-0", SEVERITY_STYLE[a.security_advisory?.severity] || SEVERITY_STYLE.low)}>
                {a.security_advisory?.severity}
              </span>
              <span className="text-[12px] text-foreground/85 truncate flex-1 min-w-0">
                {a.security_vulnerability?.package?.name} — {a.security_advisory?.summary}
              </span>
              <span className="hidden md:inline text-[10px] font-mono text-muted-foreground/50 shrink-0">{a.repo}</span>
              <ExternalLink className="h-3 w-3 text-muted-foreground/40 shrink-0" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
