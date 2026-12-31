import { ArrowUp, ArrowDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface Metric {
  value: number | null;
  changePct: number | null;
  available: boolean;
  label: string;
}

interface PulseRowProps {
  metrics: {
    commits: Metric;
    pullRequests: Metric;
    cycleTimeHours: Metric;
    deployments: Metric;
    openBugs: { value: number; breakdown: string; available: true };
    releaseStatus: { label: string; sublabel: string; available: boolean };
  };
}

function Tile({ label, value, changePct, available, suffix }: { label: string; value: number | string | null; changePct?: number | null; available: boolean; suffix?: string }) {
  return (
    <div className="rounded-lg border border-border/40 bg-card/10 px-3.5 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">{label}</p>
      {available ? (
        <div className="flex items-baseline gap-1.5 mt-1">
          <span className="text-lg font-bold text-foreground tabular-nums">{value}{suffix}</span>
          {changePct !== null && changePct !== undefined && (
            <span className={cn("flex items-center gap-0.5 text-[10.5px] font-medium tabular-nums", changePct >= 0 ? "text-emerald-400" : "text-red-400")}>
              {changePct >= 0 ? <ArrowUp className="h-2.5 w-2.5" /> : <ArrowDown className="h-2.5 w-2.5" />}
              {Math.abs(changePct)}%
            </span>
          )}
        </div>
      ) : (
        <p className="text-[12px] text-muted-foreground/50 mt-1.5">Not enough data</p>
      )}
    </div>
  );
}

export default function PulseRow({ metrics }: PulseRowProps) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
      <Tile label="Commits" value={metrics.commits.value} changePct={metrics.commits.changePct} available={metrics.commits.available} />
      <Tile label="Pull requests" value={metrics.pullRequests.value} changePct={metrics.pullRequests.changePct} available={metrics.pullRequests.available} />
      <Tile label="Cycle time" value={metrics.cycleTimeHours.value} available={metrics.cycleTimeHours.available} suffix="h" />
      <Tile label="Deployments" value={metrics.deployments.value} changePct={metrics.deployments.changePct} available={metrics.deployments.available} />
      <div className="rounded-lg border border-border/40 bg-card/10 px-3.5 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">Open bugs</p>
        <div className="mt-1" title={metrics.openBugs.breakdown}>
          <span className="text-lg font-bold text-foreground tabular-nums">{metrics.openBugs.value}</span>
        </div>
      </div>
      <div className="rounded-lg border border-border/40 bg-card/10 px-3.5 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">Release status</p>
        {metrics.releaseStatus.available ? (
          <>
            <p className="text-[13px] font-semibold text-foreground mt-1 truncate">{metrics.releaseStatus.label}</p>
            <p className="text-[10.5px] text-muted-foreground/70">{metrics.releaseStatus.sublabel}</p>
          </>
        ) : (
          <p className="text-[12px] text-muted-foreground/50 mt-1.5">{metrics.releaseStatus.label}</p>
        )}
      </div>
    </div>
  );
}
