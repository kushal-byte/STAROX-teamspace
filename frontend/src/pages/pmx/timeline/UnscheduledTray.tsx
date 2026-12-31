import { useState } from "react";
import { ChevronUp, ChevronDown, Circle, CalendarPlus, GripVertical } from "lucide-react";
import type { PmxExecutionTask } from "@/lib/pmxStore";
import { useTimelineDragCtx } from "./TimelineDragContext";

interface UnscheduledTrayProps {
  tasks: PmxExecutionTask[];
  onOpenTask: (t: PmxExecutionTask) => void;
  onQuickSchedule: (t: PmxExecutionTask) => void;
}

// A slim bottom bar rather than a full section — expanding reveals items
// that can be DRAGGED (via the shared drag context's startTrayDrag) directly
// onto a date + milestone row in the grid above, in addition to the
// click-to-schedule-today fallback for keyboard/non-drag use.
export default function UnscheduledTray({ tasks, onOpenTask, onQuickSchedule }: UnscheduledTrayProps) {
  const [open, setOpen] = useState(false);
  const { startTrayDrag } = useTimelineDragCtx();

  if (tasks.length === 0) return null;

  return (
    <div className="rounded-lg border border-border/40 bg-card/10">
      <button onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between px-3.5 py-2">
        <span className="text-[11px] font-medium text-muted-foreground">Unscheduled · {tasks.length}</span>
        {open ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />}
      </button>
      {open && (
        <div className="border-t border-border/30 px-2 pb-2 pt-1 space-y-0.5">
          {tasks.map((t) => (
            <div key={t._id} className="flex items-center gap-2 hover:bg-muted/10 px-1 py-1 rounded transition-colors group">
              <span onPointerDown={startTrayDrag(t._id)} className="p-0.5 text-muted-foreground/30 hover:text-muted-foreground/70 cursor-grab active:cursor-grabbing shrink-0">
                <GripVertical className="h-3 w-3" />
              </span>
              <Circle className="h-3 w-3 text-muted-foreground/40 shrink-0" />
              <button onClick={() => onOpenTask(t)} className="text-[12px] text-foreground/85 truncate flex-1 min-w-0 text-left">
                {t.title}
              </button>
              <button
                onClick={() => onQuickSchedule(t)}
                title="Schedule for today"
                className="opacity-0 group-hover:opacity-100 touch-reveal p-1 rounded text-muted-foreground/60 hover:text-sky-400 transition-all shrink-0"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
