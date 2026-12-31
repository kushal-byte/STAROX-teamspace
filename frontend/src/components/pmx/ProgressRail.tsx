// The goal, level, last-week and badge pieces on Ops Today.
import { Check, Flame, Trophy } from "lucide-react";
import type { OpsBadge } from "@/lib/opsProgress";
import { cn } from "@/lib/utils";

const heading = "text-[14px] font-semibold text-foreground";

export function DailyGoal({ done, goal, streak, title }: { done: number; goal: number; streak: number; title: string }) {
  return (
    <section aria-label="Today's goal">
      <h2 className={heading}>{done < goal ? title : "Daily goal reached"}</h2>
      <div className="mt-3 flex items-center gap-2.5">
        {Array.from({ length: goal }, (_, i) => (
          <span
            key={i}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-full border-2 transition-colors duration-300",
              i < done ? "border-emerald-600 bg-emerald-600 text-white" : "border-dashed border-muted-foreground/40 text-transparent"
            )}
          >
            <Check className="h-5 w-5" strokeWidth={3} />
          </span>
        ))}
        {done > goal && <span className="text-[13px] font-medium text-emerald-700 dark:text-emerald-400">+{done - goal}</span>}
        <span className="ml-auto flex items-center gap-1.5 text-[13px] font-medium text-foreground" title="Working days in a row with something finished. Weekends off don't break it.">
          <Flame className={cn("h-5 w-5", streak > 0 ? "text-orange-500" : "text-muted-foreground/50")} />
          {streak > 0 ? `${streak}-day streak` : "No streak yet"}
        </span>
      </div>
    </section>
  );
}

export function LevelBar({ progress, note }: { progress: { level: number; levelStart: number; nextLevelAt: number; points: number }; note: string }) {
  const { level, levelStart, nextLevelAt, points } = progress;
  const pct = Math.round(((points - levelStart) / (nextLevelAt - levelStart)) * 100);
  return (
    <section aria-label="Level">
      <div className="flex items-baseline justify-between text-[13px]">
        <h2 className={heading}>Level {level}</h2>
        <span className="tabular-nums text-muted-foreground">{nextLevelAt - points} points to level {level + 1}</span>
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Progress to the next level" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">{note}</p>
    </section>
  );
}

export function LastWeek({ week, noun, empty }: { week: Array<{ day: string; count: number }>; noun: string; empty: string }) {
  const most = Math.max(1, ...week.map((d) => d.count));
  return (
    <section aria-label="Last 7 days">
      <h2 className={heading}>Your last 7 days</h2>
      {week.every((d) => d.count === 0) ? <p className="mt-1 text-[13px] text-muted-foreground">{empty}</p> : (
        <div className="mt-3 flex items-end gap-2">
          {week.map((d) => (
            <div key={d.day} className="flex flex-1 flex-col items-center gap-1" title={`${d.count} ${noun}`}>
              <div className="flex h-14 w-full items-end">
                <div className={cn("w-full rounded-t", d.count ? "bg-primary/70" : "bg-muted")} style={{ height: d.count ? `${Math.max(14, (d.count / most) * 100)}%` : 3 }} />
              </div>
              <span className="text-[11px] text-muted-foreground" aria-hidden>{new Date(`${d.day}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "narrow", timeZone: "UTC" })}</span>
              <span className="sr-only">{d.count} {noun} on {d.day}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function Badges({ badges }: { badges: OpsBadge[] }) {
  return (
    <section aria-label="Badges">
      <h2 className={heading}>Badges</h2>
      <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2.5">
        {badges.map((b) => (
          <li key={b.id} className="flex items-start gap-2" title={b.hint}>
            <Trophy className={cn("mt-0.5 h-4 w-4 shrink-0", b.earned ? "text-amber-500" : "text-muted-foreground/40")} />
            <span className="text-[12.5px] leading-tight">
              <span className={b.earned ? "font-medium text-foreground" : "text-muted-foreground"}>{b.name}</span>
              <span className="block text-[11.5px] text-muted-foreground">{b.earned ? "Earned" : `${b.have} of ${b.need}`}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
