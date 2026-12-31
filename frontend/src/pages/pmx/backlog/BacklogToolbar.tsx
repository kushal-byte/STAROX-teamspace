import { useState } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PmxSprint, PmxWorkspaceMember } from "@/lib/pmxStore";
import FilterPopover, { EMPTY_FILTERS, type FilterState } from "./FilterPopover";
import { ISSUE_TYPE_META, PRIORITY_META, STATUS_META } from "./utils";
import OpsSearchBar from "../search/OpsSearchBar";

interface BacklogToolbarProps {
  search: string;
  onSearchChange: (v: string) => void;
  filters: FilterState;
  onFiltersChange: (f: FilterState) => void;
  members: PmxWorkspaceMember[];
  sprints: PmxSprint[];
  epics: Array<{ _id: string; title: string; key?: string }>;
  allLabels: string[];
  myUserId?: string;
  onCreateIssue: () => void;
  onCreateSprint: () => void;
}

function chipLabel(dimension: keyof FilterState, value: string, ctx: BacklogToolbarProps): string {
  switch (dimension) {
    case "status":
      return STATUS_META[value]?.label || value;
    case "priority":
      return PRIORITY_META[value]?.label || value;
    case "issueType":
      return ISSUE_TYPE_META[value]?.label || value;
    case "assignee":
    case "reporter":
      return value === "unassigned" ? "Unassigned" : ctx.members.find((m) => m.userId === value)?.name || value;
    case "sprint":
      return value === "backlog" ? "Backlog" : ctx.sprints.find((s) => s._id === value)?.name || value;
    case "epic":
      return ctx.epics.find((e) => e._id === value)?.title || value;
    default:
      return value;
  }
}

const DIMENSION_LABEL: Record<string, string> = {
  status: "Status",
  priority: "Priority",
  assignee: "Assignee",
  reporter: "Reporter",
  sprint: "Sprint",
  issueType: "Type",
  labels: "Label",
  epic: "Epic",
};

export default function BacklogToolbar(props: BacklogToolbarProps) {
  const { search, onSearchChange, filters, onFiltersChange, myUserId, onCreateIssue, onCreateSprint } = props;

  const [advanced, setAdvanced] = useState(false);

  const chips: Array<{ dimension: keyof FilterState; value: string }> = [];
  (["status", "priority", "assignee", "reporter", "sprint", "issueType", "labels", "epic"] as const).forEach((dim) => {
    (filters[dim] as string[]).forEach((value) => chips.push({ dimension: dim, value }));
  });

  const removeChip = (dimension: keyof FilterState, value: string) => {
    onFiltersChange({ ...filters, [dimension]: (filters[dimension] as string[]).filter((v) => v !== value) });
  };

  const isMyIssues = myUserId ? filters.assignee.length === 1 && filters.assignee[0] === myUserId : false;
  const isUnassigned = filters.assignee.length === 1 && filters.assignee[0] === "unassigned";

  const dueThisWeek = () => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  };
  const isDueThisWeek = filters.dueBefore === dueThisWeek();

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px]">
          <OpsSearchBar
            value={search}
            onChange={onSearchChange}
            placeholder="Search tasks"
            advanced={advanced}
          />
        </div>

        <FilterPopover
          filters={filters}
          onChange={onFiltersChange}
          members={props.members}
          sprints={props.sprints}
          epics={props.epics}
          allLabels={props.allLabels}
        />

        <button
          disabled={!myUserId}
          onClick={() => onFiltersChange(isMyIssues ? { ...filters, assignee: [] } : { ...filters, assignee: [myUserId!] })}
          className={cn(
            "px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors",
            isMyIssues ? "border-sky-500/40 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:text-foreground hover:border-border"
          )}
        >
          Mine
        </button>
        <button
          onClick={() => onFiltersChange(isUnassigned ? { ...filters, assignee: [] } : { ...filters, assignee: ["unassigned"] })}
          className={cn(
            "px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors",
            isUnassigned ? "border-sky-500/40 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:text-foreground hover:border-border"
          )}
        >
          Unassigned
        </button>
        <button
          onClick={() => onFiltersChange(isDueThisWeek ? { ...filters, dueBefore: null } : { ...filters, dueBefore: dueThisWeek() })}
          className={cn(
            "px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors",
            isDueThisWeek ? "border-sky-500/40 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:text-foreground hover:border-border"
          )}
        >
          Due this week
        </button>

        <button
          onClick={() => setAdvanced((v) => !v)}
          aria-expanded={advanced}
          title="Query builder, saved filters and search syntax"
          className={cn("px-2 py-1.5 text-[11.5px] transition-colors", advanced ? "text-sky-500" : "text-muted-foreground hover:text-foreground")}
        >
          {advanced ? "Simple search" : "Advanced"}
        </button>

        <div className="flex-1" />

        <button
          onClick={onCreateSprint}
          className="px-2.5 py-1.5 rounded-lg border border-border/40 hover:bg-muted/30 text-[11.5px] font-medium text-muted-foreground hover:text-foreground transition-colors shrink-0"
        >
          New sprint
        </button>
        <button
          onClick={onCreateIssue}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-[11.5px] font-semibold text-black transition-colors shrink-0"
        >
          <Plus className="h-3.5 w-3.5" /> Add task
        </button>
      </div>

      {chips.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {chips.map(({ dimension, value }) => (
            <span
              key={`${dimension}-${value}`}
              className="flex items-center gap-1 pl-2 pr-1 py-1 rounded-md border border-sky-500/30 bg-sky-500/[0.06] text-[10.5px] text-sky-300"
            >
              {DIMENSION_LABEL[dimension]}: {chipLabel(dimension, value, props)}
              <button onClick={() => removeChip(dimension, value)} className="hover:text-white transition-colors">
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
          <button onClick={() => onFiltersChange(EMPTY_FILTERS)} className="text-[10.5px] text-muted-foreground hover:text-foreground transition-colors">
            Clear all
          </button>
        </div>
      )}
    </div>
  );
}
