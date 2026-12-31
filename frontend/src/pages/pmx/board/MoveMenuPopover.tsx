import { useEffect, useRef, useState } from "react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { PmxBoardColumn } from "@/lib/pmxStore";
import { COLUMN_COLOR_STYLES } from "./utils";

interface MoveMenuPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: PmxBoardColumn[];
  currentColumnId?: string | null;
  onMove: (columnId: string) => void;
  trigger: React.ReactNode;
}

// Shared between BoardCard's hover "Move" action and the "M" keyboard
// shortcut — arrow-key navigable, Enter commits via the same single-task
// move path a drag-drop uses, Escape closes without change.
export default function MoveMenuPopover({ open, onOpenChange, columns, currentColumnId, onMove, trigger }: MoveMenuPopoverProps) {
  const [focusedIndex, setFocusedIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const currentIdx = columns.findIndex((c) => c._id === currentColumnId);
    setFocusedIndex(currentIdx >= 0 ? currentIdx : 0);
  }, [open, columns, currentColumnId]);

  useEffect(() => {
    if (open) itemRefs.current[focusedIndex]?.focus();
  }, [open, focusedIndex]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusedIndex((i) => Math.min(columns.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      onMove(columns[focusedIndex]._id);
      onOpenChange(false);
    } else if (e.key === "Escape") {
      onOpenChange(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      {/* React events bubble through the portal to the card; keep menu clicks from opening the card. */}
      <PopoverContent align="start" className="w-44 p-1" onKeyDown={onKeyDown} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        {columns.map((c, i) => {
          const style = COLUMN_COLOR_STYLES[c.color] || COLUMN_COLOR_STYLES.neutral;
          const isCurrent = c._id === currentColumnId;
          return (
            <button
              key={c._id}
              ref={(el) => (itemRefs.current[i] = el)}
              onClick={() => {
                onMove(c._id);
                onOpenChange(false);
              }}
              className={cn(
                "w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[12px] text-left transition-colors outline-none",
                i === focusedIndex ? "bg-muted/40" : "hover:bg-muted/20",
                isCurrent && "text-muted-foreground"
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
              <span className="flex-1 truncate">{c.name}</span>
              {isCurrent && <span className="text-[10px] text-muted-foreground">✓</span>}
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
