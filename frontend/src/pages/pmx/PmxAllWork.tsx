import { useEffect, useMemo, useState } from "react";
import { usePmxStore } from "@/lib/pmxStore";
import { Globe2, Loader2, Download } from "lucide-react";

interface AllWorkTask {
  _id: string;
  title: string;
  status: string;
  priority: string;
  teamName: string;
  assigneeUserId?: string;
  dueDate?: string;
  storyPoints?: number;
  customFields?: Record<string, any>;
  key?: string;
}

// Owner/Admin only — the one genuinely workspace-wide operational view
// (§36). Backed by GET /all-work, gated server-side the same way.
export default function PmxAllWork() {
  const { fetchAllWork, members, fetchMembers, customFields, fetchCustomFields } = usePmxStore();
  const [tasks, setTasks] = useState<AllWorkTask[] | null>(null);
  const [teamFilter, setTeamFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [assigneeFilter, setAssigneeFilter] = useState<string>("all");

  useEffect(() => {
    fetchAllWork().then(setTasks);
    fetchCustomFields();
    // Assignee names come from the member list; load it if nothing has yet.
    if (members.length === 0) void fetchMembers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const teamNames = useMemo(() => [...new Set((tasks || []).map((t) => t.teamName))].sort(), [tasks]);

  const filtered = useMemo(() => {
    return (tasks || []).filter((t) =>
      (teamFilter === "all" || t.teamName === teamFilter) &&
      (statusFilter === "all" || t.status === statusFilter) &&
      (assigneeFilter === "all" || t.assigneeUserId === assigneeFilter)
    );
  }, [tasks, teamFilter, statusFilter, assigneeFilter]);

  const memberName = (userId?: string) => members.find((m) => m.userId === userId)?.name;

  const handleExportCsv = () => {
    if (!tasks || tasks.length === 0) return;
    const baseHeaders = ["ID", "Title", "Status", "Priority", "Team", "Assignee", "Due Date", "Story Points"];
    const cfHeaders = (customFields || []).map((cf) => cf.name);
    const headers = [...baseHeaders, ...cfHeaders];

    const rows = filtered.map((t) => {
      const baseRow = [
        t.key || t._id,
        `"${(t.title || "").replace(/"/g, '""')}"`,
        t.status,
        t.priority,
        t.teamName,
        `"${memberName(t.assigneeUserId) || "Unassigned"}"`,
        t.dueDate ? t.dueDate.slice(0, 10) : "",
        t.storyPoints != null ? String(t.storyPoints) : "",
      ];
      const cfRow = (customFields || []).map((cf) => {
        const val = t.customFields?.[cf._id] ?? t.customFields?.[cf.name];
        if (val === undefined || val === null) return "";
        return `"${String(Array.isArray(val) ? val.join(";") : val).replace(/"/g, '""')}"`;
      });
      return [...baseRow, ...cfRow].join(",");
    });

    const csvContent = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `starox_tasks_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (tasks === null) {
    return <div className="py-10 flex justify-center"><Loader2 className="h-4 w-4 text-muted-foreground animate-spin" /></div>;
  }

  return (
    <div className="w-full max-w-[1300px] mx-auto px-6 py-6">
      <div className="flex items-center justify-between gap-4 mb-1">
        <div className="flex items-center gap-2">
          <Globe2 className="h-4 w-4 text-sky-400" />
          <h2 className="text-base font-bold text-foreground">All Work</h2>
        </div>
        <button
          onClick={handleExportCsv}
          className="h-8 px-2.5 rounded-lg border border-border/50 bg-card hover:bg-muted/40 text-xs font-medium text-foreground flex items-center gap-1.5 transition-colors"
        >
          <Download className="h-3.5 w-3.5 text-sky-400" />
          <span>Export CSV</span>
        </button>
      </div>
      <p className="text-xs text-muted-foreground mb-4">Every task across every team, unfiltered by team membership.</p>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <FilterSelect label="Team" value={teamFilter} onChange={setTeamFilter} options={["all", ...teamNames]} />
        <FilterSelect label="Status" value={statusFilter} onChange={setStatusFilter} options={["all", "todo", "in_progress", "review", "done"]} />
        <FilterSelect
          label="Assignee"
          value={assigneeFilter}
          onChange={setAssigneeFilter}
          options={["all", ...members.map((m) => m.userId)]}
          renderOption={(v) => (v === "all" ? "All" : memberName(v) || v)}
        />
      </div>

      <div className="rounded-xl border border-border/40 divide-y divide-border/25">
        {filtered.length === 0 ? (
          <p className="text-[12.5px] text-muted-foreground text-center py-8">No tasks match these filters.</p>
        ) : (
          filtered.map((t) => (
            <div key={t._id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 md:flex-nowrap">
              <span className="text-[10px] uppercase font-mono text-muted-foreground/60 shrink-0 truncate md:w-24">{t.teamName}</span>
              <span className="text-[13px] text-foreground/90 order-first w-full min-w-0 truncate md:order-none md:w-auto md:flex-1">{t.title}</span>
              <span className="text-[10.5px] text-muted-foreground shrink-0 md:w-20">{t.status.replace("_", " ")}</span>
              <span className="text-[10.5px] text-muted-foreground shrink-0 md:w-16">{t.priority}</span>
              <span className="text-[10.5px] text-muted-foreground/70 max-w-[8rem] shrink-0 truncate md:w-24">{memberName(t.assigneeUserId) || "Unassigned"}</span>
              <span className="text-[10.5px] text-muted-foreground/60 ml-auto shrink-0 text-right md:ml-0 md:w-20">
                {t.dueDate ? new Date(t.dueDate).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function FilterSelect({
  label, value, onChange, options, renderOption,
}: {
  label: string; value: string; onChange: (v: string) => void; options: string[]; renderOption?: (v: string) => string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="h-8 bg-background border border-border rounded-lg px-2 text-[11.5px] text-foreground focus:outline-none focus:border-ring"
    >
      {options.map((o) => (
        <option key={o} value={o}>{o === "all" ? `${label}: All` : renderOption ? renderOption(o) : o}</option>
      ))}
    </select>
  );
}
