import { useState, useEffect } from "react";
import {
  LayoutDashboard,
  Plus,
  Trash2,
  Check,
  ChevronDown,
  Globe,
  Lock,
  BarChart2,
  ListFilter,
  PieChart,
  Table as TableIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore, type PmxDashboardWidget, type PmxExecutionTask } from "@/lib/pmxStore";
import { getIssueIcon, getPriorityStyle } from "@/lib/pmxTaskDisplay";
import { ReportEmbed } from "./PmxReports";

export default function PmxDashboards() {
  const [activeDashboardId, setActiveDashboardId] = useState<string | null>(null);
  const [newDashboardOpen, setNewDashboardOpen] = useState(false);
  const [newWidgetOpen, setNewWidgetOpen] = useState(false);
  const [dashboardName, setDashboardName] = useState("");
  const [isShared, setIsShared] = useState(true);

  // Widget creation form state
  const [widgetTitle, setWidgetTitle] = useState("");
  const [widgetType, setWidgetType] = useState<"report" | "filter_list" | "field_counts" | "two_dim_table">("field_counts");
  const [widgetConfig, setWidgetConfig] = useState<Record<string, any>>({ groupByField: "status" });

  const {
    dashboards,
    fetchDashboards,
    createDashboard,
    updateDashboard,
    deleteDashboard,
    tasks,
    fetchTasks,
    members,
    fetchMembers,
    savedFilters,
    fetchSavedFilters,
  } = usePmxStore();

  useEffect(() => {
    fetchDashboards();
    fetchTasks();
    fetchMembers();
    fetchSavedFilters();
  }, [fetchDashboards, fetchTasks, fetchMembers, fetchSavedFilters]);

  useEffect(() => {
    if (dashboards.length > 0 && !activeDashboardId) {
      setActiveDashboardId(dashboards[0]._id);
    }
  }, [dashboards, activeDashboardId]);

  const currentDashboard = dashboards.find((d) => d._id === activeDashboardId) || dashboards[0];

  const handleCreateDashboard = async () => {
    if (!dashboardName.trim()) return;
    const created = await createDashboard({
      name: dashboardName.trim(),
      isShared,
      widgets: [
        {
          id: "w1",
          title: "Tasks by Status",
          type: "field_counts",
          config: { groupByField: "status" },
        },
        {
          id: "w2",
          title: "Tasks by Priority",
          type: "field_counts",
          config: { groupByField: "priority" },
        },
      ],
    });
    if (created) {
      setActiveDashboardId(created._id);
    }
    setDashboardName("");
    setNewDashboardOpen(false);
  };

  const handleAddWidget = async () => {
    if (!currentDashboard || !widgetTitle.trim()) return;
    const newWidget: PmxDashboardWidget = {
      id: "w_" + Date.now(),
      title: widgetTitle.trim(),
      type: widgetType,
      config: widgetConfig,
    };
    const updatedWidgets = [...(currentDashboard.widgets || []), newWidget];
    await updateDashboard(currentDashboard._id, { widgets: updatedWidgets });
    setWidgetTitle("");
    setNewWidgetOpen(false);
  };

  const handleDeleteWidget = async (widgetId: string) => {
    if (!currentDashboard) return;
    const updatedWidgets = (currentDashboard.widgets || []).filter((w) => w.id !== widgetId);
    await updateDashboard(currentDashboard._id, { widgets: updatedWidgets });
  };

  return (
    <div className="h-full flex flex-col overflow-hidden bg-background">
      {/* Top Header */}
      <div className="shrink-0 px-6 pt-6 pb-4 border-b border-border/40">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-6 w-6 rounded-md bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
              <LayoutDashboard className="h-3.5 w-3.5 text-sky-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-foreground">
                  {currentDashboard?.name || "Dashboard"}
                </h1>
                {currentDashboard?.isShared ? (
                  <span className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-400 font-medium">
                    <Globe className="h-2.5 w-2.5" /> Shared
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-muted/40 text-muted-foreground font-medium">
                    <Lock className="h-2.5 w-2.5" /> Private
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Pick the numbers you want to see.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Dashboard Selector */}
            <div className="relative group/dash">
              <button className="h-8 px-3 rounded-lg border border-border/50 bg-card hover:bg-muted/40 text-xs font-semibold text-foreground flex items-center gap-2">
                <span>Switch Dashboard</span>
                <ChevronDown className="h-3 w-3 text-muted-foreground" />
              </button>
              <div className="hidden group-hover/dash:block absolute right-0 top-full mt-1 w-52 rounded-xl border border-border/70 bg-card p-1.5 shadow-2xl z-50">
                <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Workspace Dashboards
                </div>
                {dashboards.map((d) => (
                  <button
                    key={d._id}
                    onClick={() => setActiveDashboardId(d._id)}
                    className={cn(
                      "w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors text-left",
                      activeDashboardId === d._id ? "bg-sky-500/10 text-sky-400 font-medium" : "text-foreground hover:bg-muted/40"
                    )}
                  >
                    <span className="truncate">{d.name}</span>
                    {activeDashboardId === d._id && <Check className="h-3.5 w-3.5 text-sky-400 shrink-0" />}
                  </button>
                ))}
                <div className="mt-1 pt-1 border-t border-border/30">
                  <button
                    onClick={() => setNewDashboardOpen(true)}
                    className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-sky-400 hover:bg-sky-500/10 font-medium"
                  >
                    <Plus className="h-3.5 w-3.5" /> Create Dashboard
                  </button>
                </div>
              </div>
            </div>

            <button
              onClick={() => setNewWidgetOpen(true)}
              className="h-8 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-black font-semibold text-xs flex items-center gap-1.5 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Widget</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Widgets Grid */}
      <div className="flex-1 overflow-y-auto p-6">
        {!currentDashboard || !currentDashboard.widgets || currentDashboard.widgets.length === 0 ? (
          <div className="p-12 text-center border border-dashed border-border/40 rounded-xl">
            <LayoutDashboard className="h-8 w-8 text-muted-foreground/40 mx-auto mb-2" />
            <p className="text-sm font-medium text-foreground">No widgets on this dashboard yet.</p>
            <p className="text-xs text-muted-foreground mt-1 mb-4">
              Add reports, filter result lists, field counts, or 2D tables.
            </p>
            <button
              onClick={() => setNewWidgetOpen(true)}
              className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-semibold text-black transition-colors"
            >
              + Add First Widget
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {currentDashboard.widgets.map((widget) => (
              <DashboardWidgetCard
                key={widget.id}
                widget={widget}
                tasks={tasks}
                members={members}
                onDelete={() => handleDeleteWidget(widget.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Create Dashboard Modal */}
      {newDashboardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-xl border border-border/70 bg-card p-4 shadow-2xl">
            <h3 className="text-[13px] font-semibold text-foreground mb-1">Create Dashboard</h3>
            <p className="text-[11px] text-muted-foreground mb-3">Create a new dashboard workspace view.</p>

            <div className="space-y-3 mb-4">
              <div>
                <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Name</label>
                <input
                  type="text"
                  placeholder="e.g. Leadership Summary, Bug Tracker"
                  value={dashboardName}
                  onChange={(e) => setDashboardName(e.target.value)}
                  className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2.5 text-xs text-foreground outline-none focus:border-sky-500/50"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isShared}
                  onChange={(e) => setIsShared(e.target.checked)}
                  className="accent-sky-500"
                />
                <span className="text-xs text-foreground/80">Share with everyone in workspace</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setNewDashboardOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-border/50 text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateDashboard}
                disabled={!dashboardName.trim()}
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-black font-semibold text-xs"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Widget Modal */}
      {newWidgetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-xl border border-border/70 bg-card p-4 shadow-2xl">
            <h3 className="text-[13px] font-semibold text-foreground mb-1">Add Dashboard Widget</h3>
            <p className="text-[11px] text-muted-foreground mb-4">Choose a widget kind and configuration.</p>

            <div className="space-y-3 mb-5">
              <div>
                <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Widget Title</label>
                <input
                  type="text"
                  placeholder="e.g. Open Bugs by Priority"
                  value={widgetTitle}
                  onChange={(e) => setWidgetTitle(e.target.value)}
                  className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2.5 text-xs text-foreground outline-none focus:border-sky-500/50"
                />
              </div>

              <div>
                <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Widget Type</label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <WidgetTypeChoice
                    selected={widgetType === "field_counts"}
                    onClick={() => {
                      setWidgetType("field_counts");
                      setWidgetConfig({ groupByField: "status" });
                    }}
                    icon={<PieChart className="h-4 w-4" />}
                    title="Field Counts"
                    desc="Counts breakdown by field"
                  />
                  <WidgetTypeChoice
                    selected={widgetType === "two_dim_table"}
                    onClick={() => {
                      setWidgetType("two_dim_table");
                      setWidgetConfig({ rowField: "priority", colField: "status" });
                    }}
                    icon={<TableIcon className="h-4 w-4" />}
                    title="2D Matrix Table"
                    desc="Cross-tabulate two fields"
                  />
                  <WidgetTypeChoice
                    selected={widgetType === "filter_list"}
                    onClick={() => {
                      setWidgetType("filter_list");
                      setWidgetConfig({ limit: 5 });
                    }}
                    icon={<ListFilter className="h-4 w-4" />}
                    title="Filter Issue List"
                    desc="List matching query"
                  />
                  <WidgetTypeChoice
                    selected={widgetType === "report"}
                    onClick={() => {
                      setWidgetType("report");
                      setWidgetConfig({ reportKind: "velocity" });
                    }}
                    icon={<BarChart2 className="h-4 w-4" />}
                    title="Agile Report"
                    desc="Embedded report chart"
                  />
                </div>
              </div>

              {/* Dynamic configs */}
              {widgetType === "field_counts" && (
                <div>
                  <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Group By Field</label>
                  <select
                    value={widgetConfig.groupByField || "status"}
                    onChange={(e) => setWidgetConfig({ ...widgetConfig, groupByField: e.target.value })}
                    className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2.5 text-xs text-foreground outline-none"
                  >
                    <option value="status">Status</option>
                    <option value="priority">Priority</option>
                    <option value="issueType">Issue Type</option>
                    <option value="assignee">Assignee</option>
                  </select>
                </div>
              )}

              {widgetType === "two_dim_table" && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Row Field</label>
                    <select
                      value={widgetConfig.rowField || "priority"}
                      onChange={(e) => setWidgetConfig({ ...widgetConfig, rowField: e.target.value })}
                      className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2 text-xs text-foreground outline-none"
                    >
                      <option value="priority">Priority</option>
                      <option value="issueType">Issue Type</option>
                      <option value="assignee">Assignee</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Column Field</label>
                    <select
                      value={widgetConfig.colField || "status"}
                      onChange={(e) => setWidgetConfig({ ...widgetConfig, colField: e.target.value })}
                      className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2 text-xs text-foreground outline-none"
                    >
                      <option value="status">Status</option>
                      <option value="priority">Priority</option>
                    </select>
                  </div>
                </div>
              )}

              {widgetType === "report" && (
                <div>
                  <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Report Kind</label>
                  <select
                    value={widgetConfig.reportKind || "velocity"}
                    onChange={(e) => setWidgetConfig({ ...widgetConfig, reportKind: e.target.value })}
                    className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2.5 text-xs text-foreground outline-none"
                  >
                    <option value="velocity">Velocity (Committed vs Done)</option>
                    <option value="burndown">Sprint Burndown</option>
                    <option value="burnup">Burnup</option>
                    <option value="cycle-lead-time">Cycle & Lead Time</option>
                    <option value="cfd">Cumulative Flow</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setNewWidgetOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-border/50 text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                onClick={handleAddWidget}
                disabled={!widgetTitle.trim()}
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-black font-semibold text-xs"
              >
                Add Widget
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function WidgetTypeChoice({
  selected,
  onClick,
  icon,
  title,
  desc,
}: {
  selected: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "p-2.5 rounded-lg border text-left transition-all",
        selected
          ? "border-sky-500/50 bg-sky-500/10 text-foreground"
          : "border-border/40 bg-muted/20 text-muted-foreground hover:bg-muted/40 hover:text-foreground"
      )}
    >
      <div className="flex items-center gap-1.5 text-sky-400 mb-0.5">{icon}</div>
      <p className="text-[11px] font-semibold">{title}</p>
      <p className="text-[9.5px] text-muted-foreground line-clamp-1">{desc}</p>
    </button>
  );
}

function DashboardWidgetCard({
  widget,
  tasks,
  members,
  onDelete,
}: {
  widget: PmxDashboardWidget;
  tasks: PmxExecutionTask[];
  members: any[];
  onDelete: () => void;
}) {
  return (
    <div className="p-4 rounded-xl border border-border/40 bg-card flex flex-col min-h-[220px] min-w-0">
      <div className="flex items-center justify-between pb-2 mb-3 border-b border-border/30">
        <h3 className="text-xs font-semibold text-foreground">{widget.title}</h3>
        <button
          onClick={onDelete}
          className="p-1 text-muted-foreground/40 hover:text-red-400 transition-colors"
          title="Remove widget"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>

      <div className="flex-1 flex flex-col justify-center min-w-0">
        {widget.type === "field_counts" && <FieldCountsWidget widget={widget} tasks={tasks} members={members} />}
        {widget.type === "two_dim_table" && (
          <TwoDimensionalTableWidget widget={widget} tasks={tasks} members={members} />
        )}
        {widget.type === "filter_list" && <FilterListWidget widget={widget} tasks={tasks} members={members} />}
        {widget.type === "report" && <ReportPreviewWidget widget={widget} />}
      </div>
    </div>
  );
}

// "assignee" is a display field — tasks store assigneeUserId.
function widgetFieldValue(task: PmxExecutionTask, field: string, members: any[], empty: string): string {
  if (field === "assignee") {
    if (!task.assigneeUserId) return empty;
    return members.find((m) => m.userId === task.assigneeUserId)?.name || "Former member";
  }
  return String((task as any)[field] || empty);
}

function FieldCountsWidget({ widget, tasks, members }: { widget: PmxDashboardWidget; tasks: PmxExecutionTask[]; members: any[] }) {
  const field = widget.config?.groupByField || "status";
  const counts: Record<string, number> = {};

  tasks.forEach((t) => {
    const val = widgetFieldValue(t, field, members, "Unassigned");
    counts[val] = (counts[val] || 0) + 1;
  });

  const total = tasks.length || 1;

  // Natural order for ordered fields (Highest → Lowest, To do → Done);
  // anything else by count, largest first.
  const ORDER: Record<string, string[]> = {
    priority: ["highest", "critical", "high", "medium", "low", "lowest"],
    status: ["todo", "in_progress", "review", "done"],
  };
  const order = ORDER[field];
  const rows = Object.entries(counts).sort(([a, ca], [b, cb]) => {
    if (order) {
      const ia = order.indexOf(a.toLowerCase());
      const ib = order.indexOf(b.toLowerCase());
      if (ia !== ib) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    }
    return cb - ca;
  });
  const label = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

  return (
    <div className="space-y-2">
      {rows.map(([key, count]) => {
        const pct = Math.round((count / total) * 100);
        return (
          <div key={key} className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-foreground">{label(key)}</span>
              <span className="font-mono text-muted-foreground">
                {count} ({pct}%)
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-muted/40 overflow-hidden">
              <div style={{ width: `${pct}%` }} className="h-full rounded-full bg-sky-500" />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TwoDimensionalTableWidget({
  widget,
  tasks,
  members,
}: {
  widget: PmxDashboardWidget;
  tasks: PmxExecutionTask[];
  members: any[];
}) {
  const rowField = widget.config?.rowField || "priority";
  const colField = widget.config?.colField || "status";

  const rowOf = (t: PmxExecutionTask) => widgetFieldValue(t, rowField, members, "None");
  const colOf = (t: PmxExecutionTask) => widgetFieldValue(t, colField, members, "None");
  const rows = Array.from(new Set(tasks.map(rowOf)));
  const cols = Array.from(new Set(tasks.map(colOf)));

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[11px] text-left">
        <thead>
          <tr className="border-b border-border/40 text-muted-foreground font-semibold">
            <th className="py-1.5 px-2 capitalize">{rowField}</th>
            {cols.map((c) => (
              <th key={c} className="py-1.5 px-2 capitalize font-mono text-center">
                {c.replace("_", " ")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r} className="border-b border-border/20 last:border-0 hover:bg-muted/10">
              <td className="py-1.5 px-2 font-medium text-foreground capitalize">{r}</td>
              {cols.map((c) => {
                const count = tasks.filter((t) => rowOf(t) === r && colOf(t) === c).length;
                return (
                  <td key={c} className="py-1.5 px-2 text-center font-mono text-foreground/80">
                    {count > 0 ? (
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-400 font-semibold">{count}</span>
                    ) : (
                      <span className="text-muted-foreground/30">0</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FilterListWidget({
  widget,
  tasks,
  members,
}: {
  widget: PmxDashboardWidget;
  tasks: PmxExecutionTask[];
  members: any[];
}) {
  const limit = widget.config?.limit || 5;
  const list = tasks.slice(0, limit);

  return (
    <div className="space-y-1.5">
      {list.map((task) => (
        <div
          key={task._id}
          className="flex items-center justify-between gap-2 p-1.5 rounded-lg border border-border/30 bg-muted/10 hover:bg-muted/30 transition-colors"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {getIssueIcon(task)}
            <span className="text-[10px] font-mono text-muted-foreground/80">{task.key}</span>
            <span className="text-xs font-medium text-foreground truncate">{task.title}</span>
          </div>
          <span className={cn("text-[9px] uppercase font-bold px-1.5 py-0.5 rounded-full border shrink-0", getPriorityStyle(task.priority))}>
            {task.priority}
          </span>
        </div>
      ))}
    </div>
  );
}

function ReportPreviewWidget({ widget }: { widget: PmxDashboardWidget }) {
  // min-w-0 lets the report's wide charts scroll inside the widget instead of stretching it.
  return (
    <div className="min-w-0">
      <ReportEmbed kind={widget.config?.reportKind || "velocity"} />
    </div>
  );
}
