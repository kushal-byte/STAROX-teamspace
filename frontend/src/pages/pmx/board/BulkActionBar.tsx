import { X } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PmxBoardColumn, PmxWorkspaceMember } from "@/lib/pmxStore";

interface BulkActionBarProps {
  count: number;
  columns: PmxBoardColumn[];
  members: PmxWorkspaceMember[];
  onMoveTo: (columnId: string) => void;
  onAssign: (userId: string) => void;
  onPriority: (priority: string) => void;
  onClear: () => void;
}

export default function BulkActionBar({ count, columns, members, onMoveTo, onAssign, onPriority, onClear }: BulkActionBarProps) {
  if (count === 0) return null;

  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-xl border border-border/50 bg-card shadow-xl px-3 py-2">
      <span className="text-[11.5px] font-medium text-foreground px-1">{count} selected</span>

      <Select onValueChange={onMoveTo}>
        <SelectTrigger className="h-8 w-32 text-[11.5px]">
          <SelectValue placeholder="Move to..." />
        </SelectTrigger>
        <SelectContent>
          {columns.map((c) => (
            <SelectItem key={c._id} value={c._id} className="text-xs">
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select onValueChange={onAssign}>
        <SelectTrigger className="h-8 w-28 text-[11.5px]">
          <SelectValue placeholder="Assign" />
        </SelectTrigger>
        <SelectContent>
          {members.map((m) => (
            <SelectItem key={m.userId} value={m.userId} className="text-xs">
              {m.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select onValueChange={onPriority}>
        <SelectTrigger className="h-8 w-24 text-[11.5px]">
          <SelectValue placeholder="Priority" />
        </SelectTrigger>
        <SelectContent>
          {["highest", "high", "medium", "low", "lowest"].map((p) => (
            <SelectItem key={p} value={p} className="text-xs capitalize">
              {p}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <button onClick={onClear} className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
