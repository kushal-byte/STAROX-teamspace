import { addDays, startOfDay } from "./useTimelineScale";

interface DateAxisHeaderProps {
  rangeStart: Date;
  rangeEnd: Date;
  pxPerDay: number;
}

// Date guides along the top — one label roughly every ~2-3 days depending
// on how zoomed the current range is, so labels never overlap.
export default function DateAxisHeader({ rangeStart, rangeEnd, pxPerDay }: DateAxisHeaderProps) {
  const totalDays = Math.max(1, Math.round((rangeEnd.getTime() - rangeStart.getTime()) / 86_400_000));
  const minLabelPx = 56;
  const step = pxPerDay > 0 ? Math.max(1, Math.ceil(minLabelPx / pxPerDay)) : 7;

  const labels: { x: number; text: string; isToday: boolean }[] = [];
  const today = startOfDay(new Date()).getTime();
  for (let d = 0; d <= totalDays; d += step) {
    const date = addDays(rangeStart, d);
    labels.push({ x: d * pxPerDay, text: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }), isToday: startOfDay(date).getTime() === today });
  }

  return (
    <div className="relative h-6 border-b border-border/30" style={{ width: totalDays * pxPerDay }}>
      {labels.map((l, i) => (
        <span
          key={i}
          className={`absolute top-0 text-[10px] whitespace-nowrap ${l.isToday ? "text-sky-400 font-semibold" : "text-muted-foreground/60"}`}
          style={{ left: l.x }}
        >
          {l.text}
        </span>
      ))}
    </div>
  );
}
