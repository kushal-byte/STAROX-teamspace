import { useCallback, useRef, useState } from "react";

export type DragMode = "move" | "resize-start" | "resize-end";

interface DragState {
  id: string;
  mode: DragMode;
  dayDelta: number;
}

// Plain pointer-event math for horizontal drag-to-reschedule/resize — not
// dnd-kit, which is built for fixed-list reordering (still used, unchanged,
// for milestones' vertical reorder elsewhere), not continuous-position
// dragging along a date axis. onPointerDown captures the start x + item id;
// onPointerMove (attached to window for the drag's duration) computes a
// day-delta from pixel movement; onPointerUp commits it via onCommit (which
// is expected to fire the real PUT and push an Undo entry) if it's nonzero.
export function useDragReschedule(pxPerDay: number, onCommit: (id: string, mode: DragMode, dayDelta: number) => void) {
  const [dragState, setDragState] = useState<DragState | null>(null);
  const startXRef = useRef(0);

  const startDrag = useCallback(
    (id: string, mode: DragMode) => (e: React.PointerEvent) => {
      e.stopPropagation();
      if (pxPerDay <= 0) return;
      startXRef.current = e.clientX;
      setDragState({ id, mode, dayDelta: 0 });

      const onMove = (moveEvent: PointerEvent) => {
        const dayDelta = Math.round((moveEvent.clientX - startXRef.current) / pxPerDay);
        setDragState((prev) => (prev ? { ...prev, dayDelta } : prev));
      };
      const onUp = (upEvent: PointerEvent) => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        const dayDelta = Math.round((upEvent.clientX - startXRef.current) / pxPerDay);
        setDragState(null);
        if (dayDelta !== 0) onCommit(id, mode, dayDelta);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [pxPerDay, onCommit]
  );

  return { dragState, startDrag };
}
