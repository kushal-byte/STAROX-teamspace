import { useEffect, useRef, useState } from "react";

// Date-axis math shared by the Timeline and Gantt views — pxPerDay is
// derived from the actual rendered container width (via ResizeObserver, not
// window resize, so it stays correct regardless of sidebar/drawer state)
// and the currently-visible date range.
export function useTimelineScale(rangeStart: Date, rangeEnd: Date) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(w);
    });
    ro.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);

  const totalDays = Math.max(1, (rangeEnd.getTime() - rangeStart.getTime()) / 86_400_000);
  const pxPerDay = width > 0 ? width / totalDays : 0;

  const dateToX = (d: Date) => ((d.getTime() - rangeStart.getTime()) / 86_400_000) * pxPerDay;
  const xToDayDelta = (px: number) => (pxPerDay > 0 ? Math.round(px / pxPerDay) : 0);

  return { containerRef, width, pxPerDay, totalDays, dateToX, xToDayDelta };
}

export function addDays(d: Date, days: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

export function startOfDay(d: Date): Date {
  const next = new Date(d);
  next.setHours(0, 0, 0, 0);
  return next;
}
