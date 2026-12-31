import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Filter, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PmxSprint, PmxWorkspaceMember } from "@/lib/pmxStore";
import { ISSUE_TYPE_META, PRIORITY_META, PRIORITY_ORDER, STATUS_META } from "./utils";

export interface FilterState {
  status: string[];
  priority: string[];
  assignee: string[]; // userIds, "unassigned" sentinel allowed
  reporter: string[];
  sprint: string[]; // sprintIds, "backlog" sentinel allowed
  issueType: string[];
  labels: string[];
  epic: string[]; // parent task ids
  dueBefore: string | null;
}

export const EMPTY_FILTERS: FilterState = {
  status: [],
  priority: [],
  assignee: [],
  reporter: [],
  sprint: [],
  issueType: [],
  labels: [],
  epic: [],
  dueBefore: null,
};

export function filterCount(f: FilterState): number {
  return (
    f.status.length +
    f.priority.length +
    f.assignee.length +
    f.reporter.length +
    f.sprint.length +
    f.issueType.length +
    f.labels.length +
    f.epic.length +
    (f.dueBefore ? 1 : 0)
  );
}

interface FilterPopoverProps {
  filters: FilterState;
  onChange: (next: FilterState) => void;
  members: PmxWorkspaceMember[];
  sprints: PmxSprint[];
  epics: Array<{ _id: string; title: string; key?: string }>;
  allLabels: string[];
}

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export default function FilterPopover({ filters, onChange, members, sprints, epics, allLabels }: FilterPopoverProps) {
  const count = filterCount(filters);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className={cn(
            "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11.5px] font-medium transition-colors",
            count > 0 ? "border-sky-500/40 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:text-foreground hover:border-border"
          )}
        >
          <Filter className="h-3.5 w-3.5" /> Filter {count > 0 && `(${count})`}
          <ChevronDown className="h-3 w-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-4 p-4">
        <FilterGroup label="Status">
          {Object.keys(STATUS_META).map((s) => (
            <FilterCheckbox key={s} label={STATUS_META[s].label} checked={filters.status.includes(s)} onToggle={() => onChange({ ...filters, status: toggle(filters.status, s) })} />
          ))}
        </FilterGroup>

        <FilterGroup label="Priority">
          {PRIORITY_ORDER.map((p) => (
            <FilterCheckbox key={p} label={PRIORITY_META[p].label} checked={filters.priority.includes(p)} onToggle={() => onChange({ ...filters, priority: toggle(filters.priority, p) })} />
          ))}
        </FilterGroup>

        <FilterGroup label="Issue type">
          {Object.keys(ISSUE_TYPE_META).map((t) => (
            <FilterCheckbox key={t} label={ISSUE_TYPE_META[t].label} checked={filters.issueType.includes(t)} onToggle={() => onChange({ ...filters, issueType: toggle(filters.issueType, t) })} />
          ))}
        </FilterGroup>

        <FilterGroup label="Assignee">
          <FilterCheckbox label="Unassigned" checked={filters.assignee.includes("unassigned")} onToggle={() => onChange({ ...filters, assignee: toggle(filters.assignee, "unassigned") })} />
          {members.map((m) => (
            <FilterCheckbox key={m.userId} label={m.name} checked={filters.assignee.includes(m.userId)} onToggle={() => onChange({ ...filters, assignee: toggle(filters.assignee, m.userId) })} />
          ))}
        </FilterGroup>

        <FilterGroup label="Reporter">
          {members.map((m) => (
            <FilterCheckbox key={m.userId} label={m.name} checked={filters.reporter.includes(m.userId)} onToggle={() => onChange({ ...filters, reporter: toggle(filters.reporter, m.userId) })} />
          ))}
        </FilterGroup>

        <FilterGroup label="Sprint">
          <FilterCheckbox label="Backlog" checked={filters.sprint.includes("backlog")} onToggle={() => onChange({ ...filters, sprint: toggle(filters.sprint, "backlog") })} />
          {sprints.map((s) => (
            <FilterCheckbox key={s._id} label={s.name} checked={filters.sprint.includes(s._id)} onToggle={() => onChange({ ...filters, sprint: toggle(filters.sprint, s._id) })} />
          ))}
        </FilterGroup>

        {epics.length > 0 && (
          <FilterGroup label="Epic">
            {epics.map((e) => (
              <FilterCheckbox key={e._id} label={e.title} checked={filters.epic.includes(e._id)} onToggle={() => onChange({ ...filters, epic: toggle(filters.epic, e._id) })} />
            ))}
          </FilterGroup>
        )}

        {allLabels.length > 0 && (
          <FilterGroup label="Labels">
            {allLabels.map((l) => (
              <FilterCheckbox key={l} label={l} checked={filters.labels.includes(l)} onToggle={() => onChange({ ...filters, labels: toggle(filters.labels, l) })} />
            ))}
          </FilterGroup>
        )}

        <FilterGroup label="Due date">
          <input
            type="date"
            value={filters.dueBefore || ""}
            onChange={(e) => onChange({ ...filters, dueBefore: e.target.value || null })}
            className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-[11.5px] text-foreground outline-none"
          />
          <p className="text-[10px] text-muted-foreground/70 mt-1">Due on or before this date</p>
        </FilterGroup>

        {count > 0 && (
          <button onClick={() => onChange(EMPTY_FILTERS)} className="text-[11px] text-sky-400 hover:text-sky-300 transition-colors">
            Clear all
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 mb-1.5">{label}</p>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function FilterCheckbox({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} className="w-full flex items-center gap-2 text-left text-[12px] text-foreground/85 hover:bg-muted/20 rounded px-1.5 py-1 transition-colors">
      <span
        className={cn(
          "h-3.5 w-3.5 rounded-sm border flex items-center justify-center shrink-0",
          checked ? "bg-sky-500 border-sky-500" : "border-border/50"
        )}
      >
        {checked && <span className="h-1.5 w-1.5 rounded-[1px] bg-black" />}
      </span>
      <span className="truncate">{label}</span>
    </button>
  );
}
