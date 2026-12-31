import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Search, MoreHorizontal, FileDown, CheckSquare, SlidersHorizontal } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import type { PmxWorkspaceMember } from "@/lib/pmxStore";
import type { GroupBy } from "./utils";

interface BoardToolbarProps {
  search: string;
  onSearchChange: (v: string) => void;
  members: PmxWorkspaceMember[];
  assigneeFilter: string;
  onAssigneeFilter: (v: string) => void;
  priorityFilter: string;
  onPriorityFilter: (v: string) => void;
  groupBy: GroupBy;
  onGroupBy: (g: GroupBy) => void;
  selectMode: boolean;
  onToggleSelectMode: () => void;
  onExportPdf: () => void;
  viewTabs: ReactNode;
  planTrigger?: ReactNode;
  capacityTrigger?: ReactNode;
}

const GROUP_OPTIONS: { id: GroupBy; label: string }[] = [
  { id: "none", label: "Status (default)" },
  { id: "assignee", label: "Assignee" },
  { id: "epic", label: "Epic" },
  { id: "priority", label: "Priority" },
  { id: "team", label: "Team" },
  { id: "label", label: "Label" },
  { id: "department", label: "Department" },
  { id: "source", label: "Source" },
  { id: "milestone", label: "Milestone" },
];

// §5 — ONE compact toolbar: search + view tabs on the left, filters/plan/
// capacity/group/more on the right. Nothing here fires a network request
// on its own — it only reshapes/filters data the board already loaded.
export default function BoardToolbar({
  search,
  onSearchChange,
  members,
  assigneeFilter,
  onAssigneeFilter,
  priorityFilter,
  onPriorityFilter,
  groupBy,
  onGroupBy,
  selectMode,
  onToggleSelectMode,
  onExportPdf,
  viewTabs,
  planTrigger,
  capacityTrigger,
}: BoardToolbarProps) {
  const inUse = Number(assigneeFilter !== "all") + Number(priorityFilter !== "all") + Number(groupBy !== "none");
  // Opens by itself when a filter is on, so nothing is ever hidden by a
  // filter that can't be seen.
  const [open, setOpen] = useState(inUse > 0);
  return (
    <div className="flex items-center justify-between gap-2 flex-wrap">
      <div className="flex items-center gap-2 flex-wrap min-w-0">
        <div className="relative w-48 shrink-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground/50" />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search tasks..."
            className="w-full pl-7 pr-2 h-7 rounded-lg border border-border/40 bg-background text-[11.5px] text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-sky-500/40 transition-colors"
          />
        </div>
        {viewTabs}
      </div>

      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={cn("flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] transition-colors", inUse ? "border-sky-500/40 text-foreground" : "border-border/40 text-muted-foreground hover:text-foreground")}
        >
          <SlidersHorizontal className="h-3 w-3" /> Filters{inUse > 0 && ` (${inUse})`}
        </button>
        {open && (<>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="h-7 px-2.5 rounded-lg border border-border/40 text-[11px] text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors">
              Assignee{assigneeFilter !== "all" && " •"}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-40">
            <DropdownMenuItem onClick={() => onAssigneeFilter("all")}>All</DropdownMenuItem>
            {members.map((m) => (
              <DropdownMenuItem key={m.userId} onClick={() => onAssigneeFilter(m.userId)}>
                {m.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="h-7 px-2.5 rounded-lg border border-border/40 text-[11px] text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors">
              Priority{priorityFilter !== "all" && " •"}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-32">
            <DropdownMenuItem onClick={() => onPriorityFilter("all")}>All</DropdownMenuItem>
            {["highest", "high", "medium", "low", "lowest"].map((p) => (
              <DropdownMenuItem key={p} onClick={() => onPriorityFilter(p)} className="capitalize">
                {p}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {planTrigger}
        {capacityTrigger}

        <Select value={groupBy} onValueChange={(v) => onGroupBy(v as GroupBy)}>
          <SelectTrigger className="h-7 w-32 text-[11px]">
            <SelectValue placeholder="Group by" />
          </SelectTrigger>
          <SelectContent>
            {GROUP_OPTIONS.map((g) => (
              <SelectItem key={g.id} value={g.id} className="text-xs">
                Group by: {g.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        </>)}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="h-7 w-7 flex items-center justify-center rounded-lg border border-border/40 text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors">
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={onToggleSelectMode}>
              <CheckSquare className="h-3.5 w-3.5 mr-2" /> {selectMode ? "Exit select mode" : "Select multiple"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onExportPdf}>
              <FileDown className="h-3.5 w-3.5 mr-2" /> Export PDF
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
