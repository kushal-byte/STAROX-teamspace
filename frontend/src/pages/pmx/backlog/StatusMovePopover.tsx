import { useEffect, useRef, useState } from "react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { STATUS_META } from "./utils";

const STATUS_ORDER = ["todo", "in_progress", "review", "done"];

interface StatusMovePopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentStatus: string;
  onMove: (status: string) => void;
  trigger: React.ReactNode;
  /** Sprints the issue can move to (plus Backlog); omitted = status only. */
  sprints?: Array<{ _id: string; name: string; status: string }>;
  currentSprintId?: string | null;
  onMoveSprint?: (sprintId: string | null) => void;
}

// Non-drag alternative to reordering an issue by dragging its row into a
// different section — same Popover + arrow-key-nav pattern as the
// Execution Board's MoveMenuPopover, but scoped to Backlog's 4 legacy
// status values (STATUS_META) rather than a project's custom board
// columns, since Backlog intentionally doesn't fetch that column data.
export default function StatusMovePopover({ open, onOpenChange, currentStatus, onMove, trigger, sprints, currentSprintId, onMoveSprint }: StatusMovePopoverProps) {
  const [focusedIndex, setFocusedIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const currentIdx = STATUS_ORDER.indexOf(currentStatus);
    setFocusedIndex(currentIdx >= 0 ? currentIdx : 0);
  }, [open, currentStatus]);

  useEffect(() => {
    if (open) itemRefs.current[focusedIndex]?.focus();
  }, [open, focusedIndex]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusedIndex((i) => Math.min(STATUS_ORDER.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      onMove(STATUS_ORDER[focusedIndex]);
      onOpenChange(false);
    } else if (e.key === "Escape") {
      onOpenChange(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" className="w-52 p-1" onKeyDown={onKeyDown} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <p className="px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">Status</p>
        {STATUS_ORDER.map((status, i) => {
          const meta = STATUS_META[status];
          const isCurrent = status === currentStatus;
          return (
            <button
              key={status}
              ref={(el) => (itemRefs.current[i] = el)}
              onClick={() => {
                onMove(status);
                onOpenChange(false);
              }}
              className={cn(
                "w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[12px] text-left transition-colors outline-none",
                i === focusedIndex ? "bg-muted/40" : "hover:bg-muted/20",
                isCurrent && "text-muted-foreground"
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
              <span className="flex-1 truncate">{meta.label}</span>
              {isCurrent && <span className="text-[10px] text-muted-foreground">✓</span>}
            </button>
          );
        })}
        {sprints && onMoveSprint && (
          <>
            <div className="my-1 border-t border-border/50" />
            <p className="px-2.5 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">Move to sprint</p>
            {[{ _id: "", name: "Backlog", status: "" }, ...sprints.filter((s) => s.status !== "completed")].map((s) => {
              const isCurrent = (currentSprintId || "") === s._id;
              return (
                <button
                  key={s._id || "backlog"}
                  onClick={() => { if (!isCurrent) onMoveSprint(s._id || null); onOpenChange(false); }}
                  className={cn("w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[12px] text-left hover:bg-muted/20", isCurrent && "text-muted-foreground")}
                >
                  <span className="flex-1 truncate">{s.name}</span>
                  {s.status === "active" && <span className="text-[9.5px] text-emerald-400">active</span>}
                  {isCurrent && <span className="text-[10px] text-muted-foreground">✓</span>}
                </button>
              );
            })}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
