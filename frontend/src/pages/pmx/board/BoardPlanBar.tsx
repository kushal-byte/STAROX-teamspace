import { useState } from "react";
import { ClipboardList } from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { getPmxHeaders } from "@/lib/pmxStore";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

interface TeamProgress { teamName: string; total: number; done: number; percent: number }

// §3 — the execution plan is secondary information: a "Plan" button that
// opens a popover, not a permanent block on the board. Fetched lazily on
// first open (never on board mount) — no data means the button still
// renders (so it stays discoverable), the popover just says so.
// Real per-team completion (GET /product-progress?board=true — the
// PM-tier route). Never fabricates a percentage.
export function BoardPlanBar({ projectId }: { projectId: string }) {
  const [teams, setTeams] = useState<TeamProgress[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetched, setFetched] = useState(false);

  const load = async () => {
    if (fetched) return;
    setFetched(true);
    setLoading(true);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/product-progress?board=true`, { headers });
      const json = await res.json();
      if (json.success) setTeams(json.data.teams || []);
    } catch {
      /* PM-tier only route — a 403 just means this stays empty */
    } finally {
      setLoading(false);
    }
  };

  return (
    <Popover onOpenChange={(open) => { if (open) load(); }}>
      <PopoverTrigger asChild>
        <button className="h-7 px-2.5 rounded-lg border border-border/40 text-[11px] text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors flex items-center gap-1.5">
          <ClipboardList className="h-3 w-3" /> Plan
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 mb-2">Execution plan</p>
        {loading ? (
          <p className="text-[11.5px] text-muted-foreground py-2">Loading...</p>
        ) : !teams || teams.length === 0 ? (
          <p className="text-[11.5px] text-muted-foreground py-2">No plan data yet.</p>
        ) : (
          <div className="space-y-2">
            {teams.map((t) => (
              <div key={t.teamName} className="flex items-center gap-2 min-w-0">
                <span className="text-[11px] text-foreground/85 truncate shrink-0 w-24">{t.teamName}</span>
                <div className="h-1.5 flex-1 rounded-full bg-muted/40 overflow-hidden">
                  <div className="h-full rounded-full bg-sky-500" style={{ width: `${t.percent}%` }} />
                </div>
                <span className="text-[10px] text-muted-foreground tabular-nums shrink-0 w-16 text-right">
                  {t.total === 0 ? "Not started" : `${t.done}/${t.total} · ${t.percent}%`}
                </span>
              </div>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
