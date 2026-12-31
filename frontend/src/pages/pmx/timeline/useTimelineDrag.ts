import { useCallback, useRef, useState } from "react";

export type TimelineDragMode = "move" | "resize-start" | "resize-end" | "schedule-new";

export interface TimelineDragState {
  taskId: string;
  mode: TimelineDragMode;
  originMilestoneId: string | null; // null only for "schedule-new" (tray origin)
  originRange: { start: Date; end: Date } | null; // pre-drag bar range, for the ghost — null for schedule-new
  pointerX: number;
  pointerY: number;
  grabDx: number; // pointer offset from the bar's top-left at drag-start — for positioning the cursor-following clone
  grabDy: number;
  previewWidthPx: number; // bar width at drag-start, for the live cursor-following clone
  dayDelta: number; // relative shift from the drag's start point — drives move/resize date math
  trackRect: { left: number; top: number; height: number } | null;
  currentMilestoneId: string | null; // row under the pointer right now — drives the drop-target tint
  snappedX: number | null; // absolute track-relative px, snapped to day boundary — drives the guide line
}

export interface TimelineDropResult {
  taskId: string;
  mode: TimelineDragMode;
  dayDelta: number;
  targetMilestoneId: string | null;
  dropDayIndex: number | null; // absolute day offset from rangeStart — only set for schedule-new
}

const THRESHOLD_PX = 4;

// Unified drag engine for Timeline's real interactions: horizontal
// reschedule, both-edge resize, vertical cross-milestone move, and
// scheduling a fresh (unscheduled) item onto the grid — all as ONE plain
// pointer-event system (not dnd-kit, which stays in use only for the
// separate, unrelated vertical milestone-reorder list). Instantiated once
// at the PmxTimeline.tsx level and shared via TimelineDragContext so a drag
// starting in the unscheduled tray (a different subtree) can still commit
// against the grid.
export function useTimelineDrag(params: { pxPerDay: number; trackRef: React.RefObject<HTMLElement>; onCommit: (result: TimelineDropResult) => void }) {
  const { pxPerDay, trackRef, onCommit } = params;
  const [dragState, setDragState] = useState<TimelineDragState | null>(null);
  const rowsRef = useRef<Map<string, HTMLElement>>(new Map());
  const rafRef = useRef<number | null>(null);
  const pendingEventRef = useRef<PointerEvent | null>(null);

  const registerRow = useCallback((milestoneId: string, el: HTMLElement | null) => {
    if (el) rowsRef.current.set(milestoneId, el);
    else rowsRef.current.delete(milestoneId);
  }, []);

  // dayDelta: RELATIVE shift from the drag's own start point (grab offset
  // cancels out of a delta, so no need to adjust for it here) — drives
  // move/resize date math exactly like the simpler single-axis hook this
  // replaces. absoluteDayIndex: the day under the raw cursor position,
  // independent of where the drag started — the only thing a fresh
  // (schedule-new) drop can use, since there's no "before" position.
  const measure = useCallback(
    (clientX: number, clientY: number, startX: number) => {
      const trackEl = trackRef.current;
      const trackRect = trackEl ? trackEl.getBoundingClientRect() : null;
      const dayDelta = pxPerDay > 0 ? Math.round((clientX - startX) / pxPerDay) : 0;
      let absoluteDayIndex: number | null = null;
      if (trackRect && pxPerDay > 0) absoluteDayIndex = Math.floor((clientX - trackRect.left) / pxPerDay);

      let currentMilestoneId: string | null = null;
      for (const [id, el] of rowsRef.current) {
        const r = el.getBoundingClientRect();
        if (clientY >= r.top && clientY <= r.bottom) {
          currentMilestoneId = id;
          break;
        }
      }
      return {
        trackRect: trackRect ? { left: trackRect.left, top: trackRect.top, height: trackRect.height } : null,
        dayDelta,
        absoluteDayIndex,
        snappedX: absoluteDayIndex !== null ? absoluteDayIndex * pxPerDay : null,
        currentMilestoneId,
      };
    },
    [pxPerDay, trackRef]
  );

  const beginDrag = useCallback(
    (opts: { taskId: string; mode: TimelineDragMode; originMilestoneId: string | null; originRange: { start: Date; end: Date } | null; barWidthPx: number }) =>
      (e: React.PointerEvent) => {
        e.stopPropagation();
        const startX = e.clientX;
        const startY = e.clientY;
        const grabRect = e.currentTarget.getBoundingClientRect();
        const grabDx = e.clientX - grabRect.left;
        const grabDy = e.clientY - grabRect.top;
        let started = false;

        const onMove = (moveEvent: PointerEvent) => {
          pendingEventRef.current = moveEvent;
          if (rafRef.current !== null) return;
          rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            const ev = pendingEventRef.current;
            if (!ev) return;
            if (!started) {
              const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
              if (dist < THRESHOLD_PX) return;
              started = true;
            }
            const m = measure(ev.clientX, ev.clientY, startX);
            setDragState({
              taskId: opts.taskId,
              mode: opts.mode,
              originMilestoneId: opts.originMilestoneId,
              originRange: opts.originRange,
              pointerX: ev.clientX,
              pointerY: ev.clientY,
              grabDx,
              grabDy,
              previewWidthPx: opts.barWidthPx,
              dayDelta: m.dayDelta,
              trackRect: m.trackRect,
              currentMilestoneId: m.currentMilestoneId,
              snappedX: m.snappedX,
            });
          });
        };

        const onUp = (upEvent: PointerEvent) => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
          if (!started) {
            setDragState(null);
            return;
          }
          const m = measure(upEvent.clientX, upEvent.clientY, startX);
          setDragState(null);

          const changed = m.dayDelta !== 0 || m.currentMilestoneId !== opts.originMilestoneId || opts.mode === "schedule-new";
          if (!changed) return;

          onCommit({
            taskId: opts.taskId,
            mode: opts.mode,
            dayDelta: m.dayDelta,
            targetMilestoneId: m.currentMilestoneId,
            dropDayIndex: opts.mode === "schedule-new" ? m.absoluteDayIndex : null,
          });
        };

        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      },
    [measure, onCommit]
  );

  const startBarDrag = useCallback(
    (taskId: string, mode: TimelineDragMode, originMilestoneId: string, originRange: { start: Date; end: Date }, barWidthPx: number) =>
      beginDrag({ taskId, mode, originMilestoneId, originRange, barWidthPx }),
    [beginDrag]
  );

  const startTrayDrag = useCallback((taskId: string) => beginDrag({ taskId, mode: "schedule-new", originMilestoneId: null, originRange: null, barWidthPx: 90 }), [beginDrag]);

  return { dragState, registerRow, startBarDrag, startTrayDrag };
}
