interface HealthBarsProps {
  health: { delivery: number | null; quality: number | null; releaseReadiness: number | null };
}

function Bar({ label, value }: { label: string; value: number | null }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
        <span className="text-[11px] font-mono text-muted-foreground/70 tabular-nums">{value === null ? "—" : `${value}`}</span>
      </div>
      {value === null ? (
        <div className="h-1.5 rounded-full border border-dashed border-border/40" title="Not enough data" />
      ) : (
        <div className="h-1.5 rounded-full bg-muted/30 overflow-hidden">
          <div
            className={`h-full rounded-full ${value >= 70 ? "bg-emerald-500" : value >= 40 ? "bg-amber-500" : "bg-red-500"}`}
            style={{ width: `${value}%` }}
          />
        </div>
      )}
    </div>
  );
}

export default function HealthBars({ health }: HealthBarsProps) {
  return (
    <div className="rounded-lg border border-border/40 bg-card/10 px-4 py-3.5 space-y-3">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">Engineering health</p>
      <Bar label="Delivery" value={health.delivery} />
      <Bar label="Quality" value={health.quality} />
      <Bar label="Release readiness" value={health.releaseReadiness} />
    </div>
  );
}
