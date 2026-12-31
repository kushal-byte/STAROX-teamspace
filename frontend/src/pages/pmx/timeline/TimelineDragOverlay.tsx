import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { useTimelineDragCtx } from "./TimelineDragContext";
import { addDays } from "./useTimelineScale";
import { formatShort } from "./timelineUtils";

// Portaled to document.body, position:fixed — escapes both the date-track's
// horizontal scroll clip and the page's vertical scroll clip, and consumes
// pointerX/pointerY directly (already viewport-relative), so no scroll-math
// is needed here at all.
export default function TimelineDragOverlay({ rangeStart, pxPerDay }: { rangeStart: Date; pxPerDay: number }) {
  const { dragState } = useTimelineDragCtx();
  if (!dragState) return null;

  const label =
    dragState.mode === "schedule-new"
      ? dragState.snappedX !== null && pxPerDay > 0
        ? formatShort(addDays(rangeStart, Math.round(dragState.snappedX / pxPerDay)))
        : ""
      : dragState.originRange
      ? `${formatShort(dragState.mode === "resize-end" ? dragState.originRange.start : addDays(dragState.originRange.start, dragState.dayDelta))} → ${formatShort(
          dragState.mode === "resize-start" ? dragState.originRange.end : addDays(dragState.originRange.end, dragState.dayDelta)
        )}`
      : "";

  const barColor = dragState.currentMilestoneId && dragState.currentMilestoneId !== dragState.originMilestoneId ? "bg-sky-400" : "bg-sky-500/70";

  return createPortal(
    <>
      {dragState.trackRect && dragState.snappedX !== null && (
        <div
          className="fixed w-px bg-sky-400/50 pointer-events-none z-[60]"
          style={{ left: dragState.trackRect.left + dragState.snappedX, top: dragState.trackRect.top, height: dragState.trackRect.height }}
        />
      )}

      <div
        className="fixed pointer-events-none z-[60] rounded-md bg-popover border border-border/60 px-2 py-1 text-[10px] font-medium text-foreground shadow-sm whitespace-nowrap"
        style={{ left: dragState.pointerX + 12, top: dragState.pointerY - 28 }}
      >
        {label}
      </div>

      {(dragState.mode === "move" || dragState.mode === "schedule-new") && (
        <div
          className={cn("fixed rounded-full h-2.5 pointer-events-none z-[60]", barColor)}
          style={{ left: dragState.pointerX - dragState.grabDx, top: dragState.pointerY - dragState.grabDy, width: dragState.previewWidthPx }}
        />
      )}
    </>,
    document.body
  );
}
