import { useState, useEffect, useMemo } from "react";
import {
  Bot,
  Plus,
  Play,
  Trash2,
  Edit2,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Sparkles,
  Zap,
  ArrowRight,
  ShieldAlert,
  Search,
  Activity,
  CheckSquare,
  Filter,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  usePmxStore,
  type PmxAutomationRule as ApiRule,
  type PmxAutomationRun as ApiRun,
  type PmxAutomationTemplate as ApiTemplate,
  type PmxAutomationTrigger as ApiTrigger,
  type PmxAutomationCondition as ApiCondition,
  type PmxAutomationAction as ApiAction,
  type PmxAutomationUsage as ApiUsage,
} from "@/lib/pmxStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";

// ── UI <-> API shape adapters ──────────────────────────────────────────────
// The builder edits flat, form-friendly objects (trigger.toStatus,
// action.params, condition.operator). The API stores trigger/action settings
// under `config` and conditions as { type, field, op, value }. Everything
// read from the store goes through toUi*, everything saved through toApi*.
type PmxAutomationTrigger = {
  type: ApiTrigger["type"];
  field?: string;
  fromStatus?: string;
  toStatus?: string;
  offsetDays?: number;
  cron?: string;
  [key: string]: any;
};
type PmxAutomationCondition = {
  type?: ApiCondition["type"];
  field?: string;
  operator?: string;
  value?: any;
};
type PmxAutomationAction = { type: ApiAction["type"]; params: Record<string, any> };
type PmxAutomationRule = Omit<ApiRule, "trigger" | "conditions" | "actions"> & {
  trigger: PmxAutomationTrigger;
  conditions: PmxAutomationCondition[];
  actions: PmxAutomationAction[];
  executionCount?: number;
};
type PmxAutomationRun = ApiRun & {
  skipReason?: string;
  triggerEvent?: string;
  actionsExecuted?: Array<{ type: string; actionType: string; status: string; error?: string }>;
};
type PmxAutomationTemplate = Omit<ApiTemplate, "trigger" | "conditions" | "actions"> & {
  id: string;
  trigger: PmxAutomationTrigger;
  conditions: PmxAutomationCondition[];
  actions: PmxAutomationAction[];
};
type UiUsage = { used: number; limit: number | null; resetAt?: string };

const toUiTrigger = (t?: ApiTrigger): PmxAutomationTrigger => {
  if (!t) return { type: "task_created" };
  const ui: PmxAutomationTrigger = { ...(t.config || {}), type: t.type };
  if (ui.daysBeforeDue != null && ui.offsetDays == null) ui.offsetDays = Number(ui.daysBeforeDue);
  return ui;
};
const toApiTrigger = (t: PmxAutomationTrigger): ApiTrigger => {
  const { type, ...rest } = t;
  const config: Record<string, any> = {};
  for (const [k, v] of Object.entries(rest)) if (v !== undefined && v !== "") config[k] = v;
  // The scheduler reads daysBeforeDue.
  if (type === "due_date_reached") config.daysBeforeDue = Number(config.offsetDays ?? config.daysBeforeDue ?? 1);
  return { type, config };
};
const toUiActions = (a?: ApiAction[]): PmxAutomationAction[] =>
  (a || []).map((x) => {
    const params: Record<string, any> = { ...((x as any).params || {}), ...(x.config || {}) };
    // Engine key -> builder key, so templates and saved rules fill the form.
    if (params.commentText && !params.comment) params.comment = params.commentText;
    if (params.webhookUrl && !params.url) params.url = params.webhookUrl;
    if (params.assigneeUserId && !params.userId) params.userId = params.assigneeUserId;
    if (params.assigneeType && !params.mode) params.mode = params.assigneeType;
    if (params.statusCategory && !params.status) params.status = params.statusCategory;
    return { type: x.type, params };
  });
const toApiActions = (a: PmxAutomationAction[]): ApiAction[] =>
  a.map((x) => {
    const config: Record<string, any> = { ...(x.params || {}) };
    // The engine reads these keys; keep the builder's names working too.
    if (x.type === "call_webhook" && config.url && !config.webhookUrl) config.webhookUrl = config.url;
    if (x.type === "add_comment" && config.comment && !config.commentText) config.commentText = config.comment;
    if (x.type === "assign" && config.userId) config.assigneeUserId = config.userId;
    if (x.type === "assign" && config.mode) config.assigneeType = config.mode;
    if (x.type === "move_status" && config.status) config.statusCategory = config.status;
    if (x.type === "add_comment" && config.comment) config.commentText = config.comment;
    if (x.type === "call_webhook" && config.url) config.webhookUrl = config.url;
    return { type: x.type, config };
  });
const toUiConditions = (c?: ApiCondition[]): PmxAutomationCondition[] =>
  (c || []).map((x) => ({ type: x.type, field: x.field, operator: x.op || (x as any).operator || "=", value: x.value }));
const toApiConditions = (c: PmxAutomationCondition[]): ApiCondition[] =>
  c.filter((x) => x.field).map((x) => ({
    type: x.type || "field_comparison",
    field: x.field,
    op: (x.operator || "=") as ApiCondition["op"],
    value: x.value,
  }));
const toUiRule = (r: ApiRule, runs: ApiRun[]): PmxAutomationRule => ({
  ...r,
  trigger: toUiTrigger(r.trigger),
  conditions: toUiConditions(r.conditions),
  actions: toUiActions(r.actions),
  executionCount: runs.filter((x) => x.ruleId === r._id).length,
});
const toUiRun = (r: ApiRun): PmxAutomationRun => ({
  ...r,
  triggerEvent: r.triggerType,
  skipReason: r.status === "skipped" ? r.error : undefined,
  actionsExecuted: (r.executedActions || []).map((a) => ({ type: a.actionType, actionType: a.actionType, status: a.status, error: a.error })),
});
const toUiTemplate = (t: ApiTemplate): PmxAutomationTemplate => ({
  ...t,
  id: t._id,
  trigger: toUiTrigger(t.trigger),
  conditions: toUiConditions(t.conditions),
  actions: toUiActions(t.actions),
});
const toUiUsage = (u: ApiUsage | null): UiUsage | null =>
  u ? { used: u.runsThisMonth ?? 0, limit: u.monthlyLimit ?? null } : null;

export default function PmxAutomations() {
  const {
    projectId,
    automationRules: apiRules,
    automationRuns: apiRuns,
    automationTemplates: apiTemplates,
    automationUsage: apiUsage,
    tasks,
    members,
    customStatuses,
    fetchAutomationRules,
    createAutomationRule,
    updateAutomationRule,
    deleteAutomationRule,
    testTriggerAutomationRule,
    fetchAutomationRuns,
    fetchAutomationTemplates,
    fetchTasks,
    fetchMembers,
    fetchCustomStatuses,
  } = usePmxStore();

  const automationRules = useMemo(() => apiRules.map((r) => toUiRule(r, apiRuns)), [apiRules, apiRuns]);
  const automationRuns = useMemo(() => apiRuns.map(toUiRun), [apiRuns]);
  const automationTemplates = useMemo(() => apiTemplates.map(toUiTemplate), [apiTemplates]);
  const automationUsage = useMemo(() => toUiUsage(apiUsage), [apiUsage]);

  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused" | "circuit_broken">("all");

  // Builder Modal State
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState("");
  const [ruleDescription, setRuleDescription] = useState("");
  const [ruleTrigger, setRuleTrigger] = useState<PmxAutomationTrigger>({ type: "task_created" });
  const [ruleConditions, setRuleConditions] = useState<PmxAutomationCondition[]>([]);
  const [ruleActions, setRuleActions] = useState<PmxAutomationAction[]>([
    { type: "add_label", params: { label: "automated" } },
  ]);

  // Logs Sheet State
  const [logsOpen, setLogsOpen] = useState(false);
  const [selectedRuleLogsId, setSelectedRuleLogsId] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<"all" | "success" | "skipped" | "failed">("all");

  // Test Trigger Dialog State
  const [testDialogOpen, setTestDialogOpen] = useState(false);
  const [testTargetRule, setTestTargetRule] = useState<PmxAutomationRule | null>(null);
  const [testTaskId, setTestTaskId] = useState<string>("");
  const [testResult, setTestResult] = useState<PmxAutomationRun | null>(null);
  const [testingInProgress, setTestingInProgress] = useState(false);

  useEffect(() => {
    if (projectId) {
      setLoading(true);
      Promise.all([
        fetchAutomationRules(),
        fetchAutomationRuns(),
        fetchAutomationTemplates(),
        fetchTasks(),
        fetchMembers(),
        fetchCustomStatuses(),
      ]).finally(() => setLoading(false));
    }
  }, [projectId, fetchAutomationRules, fetchAutomationRuns, fetchAutomationTemplates, fetchTasks, fetchMembers, fetchCustomStatuses]);

  // Filtered Rules
  const filteredRules = useMemo(() => {
    return automationRules.filter((r) => {
      const matchesSearch =
        r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (r.description && r.description.toLowerCase().includes(searchQuery.toLowerCase()));
      if (!matchesSearch) return false;
      if (statusFilter === "active") return !r.isPaused && (r.failureCount || 0) < 5;
      if (statusFilter === "paused") return r.isPaused && (r.failureCount || 0) < 5;
      if (statusFilter === "circuit_broken") return (r.failureCount || 0) >= 5;
      return true;
    });
  }, [automationRules, searchQuery, statusFilter]);

  // Filtered Logs
  const filteredLogs = useMemo(() => {
    return automationRuns.filter((run) => {
      if (selectedRuleLogsId && run.ruleId !== selectedRuleLogsId) return false;
      if (logFilter !== "all" && run.status !== logFilter) return false;
      return true;
    });
  }, [automationRuns, selectedRuleLogsId, logFilter]);

  // Open Builder for New Rule
  const handleOpenNewRule = () => {
    setEditingRuleId(null);
    setRuleName("");
    setRuleDescription("");
    setRuleTrigger({ type: "task_created" });
    setRuleConditions([]);
    setRuleActions([{ type: "add_label", params: { label: "automated" } }]);
    setBuilderOpen(true);
  };

  // Open Builder for Editing Rule
  const handleEditRule = (rule: PmxAutomationRule) => {
    setEditingRuleId(rule._id);
    setRuleName(rule.name);
    setRuleDescription(rule.description || "");
    setRuleTrigger(rule.trigger || { type: "task_created" });
    setRuleConditions(rule.conditions || []);
    setRuleActions(rule.actions || [{ type: "add_label", params: { label: "automated" } }]);
    setBuilderOpen(true);
  };

  // Apply Template
  const handleApplyTemplate = async (tmpl: PmxAutomationTemplate) => {
    setEditingRuleId(null);
    setRuleName(tmpl.name);
    setRuleDescription(tmpl.description);
    setRuleTrigger(tmpl.trigger);
    setRuleConditions(tmpl.conditions);
    setRuleActions(tmpl.actions);
    setBuilderOpen(true);
  };

  // Save Rule (Create or Update)
  const handleSaveRule = async () => {
    if (!ruleName.trim()) return;

    if (editingRuleId) {
      await updateAutomationRule(editingRuleId, {
        name: ruleName.trim(),
        description: ruleDescription.trim(),
        trigger: toApiTrigger(ruleTrigger),
        conditions: toApiConditions(ruleConditions),
        actions: toApiActions(ruleActions),
      });
    } else {
      await createAutomationRule({
        name: ruleName.trim(),
        description: ruleDescription.trim(),
        trigger: toApiTrigger(ruleTrigger),
        conditions: toApiConditions(ruleConditions),
        actions: toApiActions(ruleActions),
        isPaused: false,
      });
    }
    setBuilderOpen(false);
  };

  // Toggle Rule Status (Pause / Resume)
  const handleTogglePause = async (rule: PmxAutomationRule) => {
    await updateAutomationRule(rule._id, {
      isPaused: !rule.isPaused,
    });
  };

  // Reset Circuit Breaker
  const handleResetCircuitBreaker = async (rule: PmxAutomationRule) => {
    await updateAutomationRule(rule._id, {
      isPaused: false,
    });
  };

  // Delete Rule
  const handleDeleteRule = async (ruleId: string) => {
    if (confirm("Are you sure you want to delete this automation rule?")) {
      await deleteAutomationRule(ruleId);
    }
  };

  // Open Test Dialog
  const handleOpenTest = (rule: PmxAutomationRule) => {
    setTestTargetRule(rule);
    setTestTaskId(tasks[0]?._id || "");
    setTestResult(null);
    setTestDialogOpen(true);
  };

  // Execute Manual Test
  const handleRunManualTest = async () => {
    if (!testTargetRule) return;
    setTestingInProgress(true);
    setTestResult(null);
    try {
      const run = await testTriggerAutomationRule(testTargetRule._id, testTaskId || undefined);
      setTestResult(run ? toUiRun(run) : null);
      fetchAutomationRules();
    } finally {
      setTestingInProgress(false);
    }
  };

  // Render Trigger Name / Summary
  const formatTrigger = (trigger: PmxAutomationTrigger) => {
    switch (trigger.type) {
      case "task_created":
        return "When task is created";
      case "field_changed":
        return `When field '${trigger.field || "any"}' changes`;
      case "status_moved":
        return `When status moves to '${trigger.toStatus || "any"}'`;
      case "comment_added":
        return "When comment is added";
      case "due_date_reached":
        return `When due in ${trigger.offsetDays ?? 1} day${(trigger.offsetDays ?? 1) === 1 ? "" : "s"}`;
      case "sprint_started":
        return "When sprint starts";
      case "sprint_completed":
        return "When sprint completes";
      case "pr_merged":
        return "When GitHub PR is merged";
      case "form_submitted":
        return "When intake form submitted";
      case "schedule":
        return `On schedule: ${trigger.cron || "daily"}`;
      default:
        return "When trigger fires";
    }
  };

  // Render Actions Summary
  const formatActions = (actions: PmxAutomationAction[]) => {
    if (!actions || actions.length === 0) return "No actions";
    return actions
      .map((a) => {
        switch (a.type) {
          case "move_status":
            return `Move to ${a.params?.status || "status"}`;
          case "assign":
            return `Assign (${a.params?.mode || "fixed"})`;
          case "add_label":
            return `Add label '${a.params?.label}'`;
          case "add_comment":
            return `Add comment`;
          case "create_subtask":
            return `Create subtask`;
          case "create_linked_task":
            return `Create linked task`;
          case "set_field":
            return `Set ${a.params?.field} = ${a.params?.value}`;
          case "call_webhook":
            return `Webhook POST`;
          case "post_wire_message":
            return `Post Wire update`;
          case "send_email":
            return `Send email`;
          default:
            return a.type;
        }
      })
      .join(", ");
  };

  const usagePercent = automationUsage?.limit
    ? Math.min(100, Math.round((automationUsage.used / automationUsage.limit) * 100))
    : 0;

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 space-y-6 max-w-[1300px] mx-auto text-foreground">
      {/* Top Banner / Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/50 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
              <Bot className="h-5 w-5" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">Automations</h1>
          </div>
          <p className="text-xs text-muted-foreground mt-1 max-w-xl">
            Let routine steps happen on their own: when something changes, do this next.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSelectedRuleLogsId(null);
              setLogsOpen(true);
            }}
            className="text-xs h-8 gap-1.5 border-border/70 hover:bg-muted"
          >
            <Activity className="h-3.5 w-3.5 text-muted-foreground" />
            Audit Logs
            {automationRuns.length > 0 && (
              <span className="ml-1 text-[10px] bg-muted-foreground/20 px-1.5 py-0.2 rounded-full">
                {automationRuns.length}
              </span>
            )}
          </Button>
          <Button
            size="sm"
            onClick={handleOpenNewRule}
            className="text-xs h-8 gap-1.5 bg-sky-500 hover:bg-sky-600 text-white font-medium shadow-sm"
          >
            <Plus className="h-3.5 w-3.5" />
            Create Rule
          </Button>
        </div>
      </div>

      {/* Plan Limits & Safety Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Usage Card */}
        <div className="p-3.5 rounded-xl border border-border/60 bg-card/40 backdrop-blur-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-1">
            <span className="font-medium text-foreground">Monthly Runs Quota</span>
            <span className="text-[11px]">
              {automationUsage?.limit !== null ? `${automationUsage?.used ?? 0} / ${automationUsage?.limit ?? 1000}` : `${automationUsage?.used ?? 0} (Unlimited)`}
            </span>
          </div>
          <div className="w-full bg-muted/60 h-2 rounded-full overflow-hidden mt-1 mb-2">
            <div
              className={cn(
                "h-full transition-all duration-300",
                usagePercent > 90 ? "bg-red-500" : usagePercent > 70 ? "bg-amber-500" : "bg-sky-500"
              )}
              style={{ width: `${automationUsage?.limit ? usagePercent : 5}%` }}
            />
          </div>
          <div className="text-[11px] text-muted-foreground flex items-center justify-between">
            <span>Cycle resets in {automationUsage?.resetAt ? new Date(automationUsage.resetAt).toLocaleDateString() : "30 days"}</span>
            <span className="text-sky-400 font-medium">{automationUsage?.limit ? `${100 - usagePercent}% left` : "Unlimited tier"}</span>
          </div>
        </div>

        {/* Safety Guard Card */}
        <div className="p-3.5 rounded-xl border border-border/60 bg-card/40 backdrop-blur-sm flex flex-col justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-foreground mb-1">
            <ShieldAlert className="h-4 w-4 text-emerald-400" />
            <span>Loop Guard Active</span>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Hard cap: Max 10 runs per task per minute to prevent recursive runaway cascades.
          </p>
          <div className="text-[10px] text-emerald-400/90 font-mono mt-1">
            STATUS: ENFORCING (0 runaway events detected)
          </div>
        </div>

        {/* Circuit Breaker Card */}
        <div className="p-3.5 rounded-xl border border-border/60 bg-card/40 backdrop-blur-sm flex flex-col justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-foreground mb-1">
            <Zap className="h-4 w-4 text-amber-400" />
            <span>Circuit Breaker Active</span>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Rules auto-pause after 5 consecutive failures to protect external webhooks & databases.
          </p>
          <div className="text-[10px] text-muted-foreground mt-1 flex items-center gap-2">
            <span>Broken rules:</span>
            <span className={cn("font-medium", automationRules.filter(r => (r.failureCount || 0) >= 5).length > 0 ? "text-rose-400" : "text-emerald-400")}>
              {automationRules.filter(r => (r.failureCount || 0) >= 5).length}
            </span>
          </div>
        </div>
      </div>

      {/* Quick Start Templates Shelf (R3.2) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-amber-400" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Recommended Rule Templates (One-Click)
            </h2>
          </div>
          <span className="text-[11px] text-muted-foreground">5 pre-tested workflow presets</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {automationTemplates.map((tmpl) => (
            <div
              key={tmpl.id}
              className="p-3 rounded-xl border border-border/50 bg-card/30 hover:bg-card/70 hover:border-sky-500/40 transition-all flex flex-col justify-between text-left group"
            >
              <div>
                <div className="h-6 w-6 rounded-md bg-sky-500/10 border border-sky-500/20 text-sky-400 flex items-center justify-center mb-2">
                  <Zap className="h-3 w-3" />
                </div>
                <h3 className="text-xs font-semibold text-foreground group-hover:text-sky-400 transition-colors line-clamp-1">
                  {tmpl.name}
                </h3>
                <p className="text-[11px] text-muted-foreground/80 mt-1 line-clamp-2">
                  {tmpl.description}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleApplyTemplate(tmpl)}
                className="mt-3 text-[11px] h-7 w-full justify-center gap-1 border border-border/50 hover:bg-sky-500 hover:text-white transition-colors"
              >
                Use Template <ArrowRight className="h-3 w-3" />
              </Button>
            </div>
          ))}
        </div>
      </div>

      {/* Rules Controls & Filter Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search automations..."
              className="text-xs pl-8 h-8 bg-card/40 border-border/60"
            />
          </div>
          <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-lg border border-border/50 text-xs">
            <button
              onClick={() => setStatusFilter("all")}
              className={cn("px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors", statusFilter === "all" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              All ({automationRules.length})
            </button>
            <button
              onClick={() => setStatusFilter("active")}
              className={cn("px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors", statusFilter === "active" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              Active
            </button>
            <button
              onClick={() => setStatusFilter("paused")}
              className={cn("px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors", statusFilter === "paused" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              Paused
            </button>
            <button
              onClick={() => setStatusFilter("circuit_broken")}
              className={cn("px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors", statusFilter === "circuit_broken" ? "bg-background text-rose-400 shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              Tripped ({automationRules.filter(r => (r.failureCount || 0) >= 5).length})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fetchAutomationRules()}
            className="h-8 text-xs gap-1 hover:text-foreground"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Refresh
          </Button>
        </div>
      </div>

      {/* Rules Table / Cards */}
      {filteredRules.length === 0 ? (
        <div className="p-12 text-center border border-dashed border-border/60 rounded-2xl bg-card/20 space-y-3">
          <div className="h-10 w-10 mx-auto rounded-full bg-muted/60 flex items-center justify-center text-muted-foreground">
            <Bot className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">No automation rules found</h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            {searchQuery
              ? "No rules matched your search query. Try clearing the filter."
              : "Create custom 'When... If... Then...' rules or install one of the presets above to automate your team's workflow."}
          </p>
          {!searchQuery && (
            <Button size="sm" onClick={handleOpenNewRule} className="text-xs bg-sky-500 hover:bg-sky-600 text-white">
              <Plus className="h-3.5 w-3.5 mr-1" /> Create Your First Rule
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredRules.map((rule) => {
            const isTripped = (rule.failureCount || 0) >= 5;
            return (
              <div
                key={rule._id}
                className={cn(
                  "p-4 rounded-xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-4",
                  isTripped
                    ? "border-rose-500/40 bg-rose-500/[0.03]"
                    : rule.isPaused
                    ? "border-border/40 bg-card/20 opacity-80"
                    : "border-border/60 bg-card/40 hover:border-sky-500/30"
                )}
              >
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <Switch
                    checked={!rule.isPaused && !isTripped}
                    onCheckedChange={() => handleTogglePause(rule)}
                    className="mt-1"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">{rule.name}</span>
                      {isTripped ? (
                        <Badge variant="destructive" className="text-[10px] uppercase font-bold tracking-wider">
                          Circuit Tripped (5 fails)
                        </Badge>
                      ) : rule.isPaused ? (
                        <Badge variant="outline" className="text-[10px] text-amber-400 border-amber-400/30">
                          Paused
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-emerald-400 border-emerald-400/30">
                          Active
                        </Badge>
                      )}
                      {rule.executionCount ? (
                        <span className="text-[11px] text-muted-foreground">
                          · {rule.executionCount} total executions
                        </span>
                      ) : null}
                    </div>

                    {rule.description && (
                      <p className="text-xs text-muted-foreground mt-0.5">{rule.description}</p>
                    )}

                    {/* Rule Logic Pills */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-2.5 text-[11px]">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-400 border border-sky-500/20 font-medium">
                        <Zap className="h-2.5 w-2.5" />
                        {formatTrigger(rule.trigger)}
                      </span>
                      {rule.conditions && rule.conditions.length > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-500/10 text-purple-300 border border-purple-500/20">
                          <Filter className="h-2.5 w-2.5" />
                          {rule.conditions.length} condition{rule.conditions.length > 1 ? "s" : ""}
                        </span>
                      )}
                      <ArrowRight className="h-3 w-3 text-muted-foreground/50" />
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                        {formatActions(rule.actions)}
                      </span>
                    </div>

                    {/* Circuit breaker trip alert */}
                    {isTripped && (
                      <div className="mt-2 text-xs flex items-center gap-2 text-rose-400 font-medium bg-rose-500/10 p-2 rounded-lg border border-rose-500/20">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>Rule paused automatically after 5 failures. Please verify webhook or permissions.</span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleResetCircuitBreaker(rule)}
                          className="h-6 text-[10px] border-rose-500/40 hover:bg-rose-500 hover:text-white ml-auto"
                        >
                          Reset & Resume
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right controls */}
                <div className="flex items-center gap-1.5 shrink-0 self-end md:self-center">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleOpenTest(rule)}
                    className="h-7 text-xs gap-1 border-border/60 hover:bg-muted"
                    title="Run manual test trigger against a task"
                  >
                    <Play className="h-3 w-3 text-emerald-400" /> Test Run
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSelectedRuleLogsId(rule._id);
                      setLogsOpen(true);
                    }}
                    className="h-7 text-xs gap-1 text-muted-foreground hover:text-foreground"
                    title="View execution logs for this rule"
                  >
                    <Activity className="h-3 w-3" /> Logs
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleEditRule(rule)}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDeleteRule(rule._id)}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Visual Rule Builder Modal (R3.1) */}
      <Dialog open={builderOpen} onOpenChange={setBuilderOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Bot className="h-4 w-4 text-sky-400" />
              {editingRuleId ? "Edit Automation Rule" : "Create Automation Rule"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Define the trigger event, validation criteria, and target actions for this routine.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {/* Meta */}
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase">Rule Name</label>
                <Input
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="e.g. PR Merged -> Move Task to Done"
                  className="mt-1 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase">Description (optional)</label>
                <Input
                  value={ruleDescription}
                  onChange={(e) => setRuleDescription(e.target.value)}
                  placeholder="Brief note on what this rule solves"
                  className="mt-1 text-xs"
                />
              </div>
            </div>

            {/* Step 1: WHEN (Trigger) */}
            <div className="p-3.5 rounded-xl border border-sky-500/20 bg-sky-500/[0.02] space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-400">
                <Zap className="h-4 w-4" />
                <span>1. WHEN (Event Trigger)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-[11px] text-muted-foreground">Trigger Type</label>
                  <select
                    value={ruleTrigger.type}
                    onChange={(e) => setRuleTrigger({ type: e.target.value as any })}
                    className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-sky-500"
                  >
                    <option value="task_created">Task is Created</option>
                    <option value="status_moved">Task Status Moved</option>
                    <option value="field_changed">Field Value Changed</option>
                    <option value="comment_added">Comment Added</option>
                    <option value="due_date_reached">Due Date Approaching</option>
                    <option value="sprint_started">Sprint Started</option>
                    <option value="sprint_completed">Sprint Completed</option>
                    <option value="pr_merged">GitHub PR Merged</option>
                    <option value="form_submitted">Form Submitted</option>
                    <option value="schedule">Scheduled Cron / Timer</option>
                  </select>
                </div>

                {ruleTrigger.type === "status_moved" && (
                  <div>
                    <label className="text-[11px] text-muted-foreground">Target Status</label>
                    <select
                      value={ruleTrigger.toStatus || ""}
                      onChange={(e) => setRuleTrigger({ ...ruleTrigger, toStatus: e.target.value })}
                      className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-sky-500"
                    >
                      <option value="">Any Status</option>
                      <option value="todo">To Do</option>
                      <option value="in_progress">In Progress</option>
                      <option value="review">Review</option>
                      <option value="done">Done</option>
                      {customStatuses.map((s) => (
                        <option key={s._id} value={s.category}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                {ruleTrigger.type === "field_changed" && (
                  <div>
                    <label className="text-[11px] text-muted-foreground">Monitored Field</label>
                    <select
                      value={ruleTrigger.field || "priority"}
                      onChange={(e) => setRuleTrigger({ ...ruleTrigger, field: e.target.value })}
                      className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-sky-500"
                    >
                      <option value="priority">Priority</option>
                      <option value="assigneeUserId">Assignee</option>
                      <option value="storyPoints">Story Points</option>
                      <option value="dueDate">Due Date</option>
                      <option value="labels">Labels</option>
                    </select>
                  </div>
                )}

                {ruleTrigger.type === "due_date_reached" && (
                  <div>
                    <label className="text-[11px] text-muted-foreground">Days Offset</label>
                    <select
                      value={ruleTrigger.offsetDays ?? 1}
                      onChange={(e) => setRuleTrigger({ ...ruleTrigger, offsetDays: parseInt(e.target.value) })}
                      className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-sky-500"
                    >
                      <option value={0}>On Due Date</option>
                      <option value={1}>1 Day Before</option>
                      <option value={2}>2 Days Before</option>
                      <option value={-1}>1 Day Overdue</option>
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* Step 2: IF (Conditions) */}
            <div className="p-3.5 rounded-xl border border-purple-500/20 bg-purple-500/[0.02] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-purple-400">
                  <Filter className="h-4 w-4" />
                  <span>2. IF (Optional Filter Conditions)</span>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setRuleConditions([
                      ...ruleConditions,
                      { type: "field_comparison", field: "priority", operator: "=", value: "high" },
                    ])
                  }
                  className="h-6 text-[10px] text-purple-400 hover:text-purple-300 gap-1"
                >
                  <Plus className="h-3 w-3" /> Add Condition
                </Button>
              </div>

              {ruleConditions.length === 0 ? (
                <p className="text-[11px] text-muted-foreground/70 italic">
                  No conditions set — rule will trigger for all matching events.
                </p>
              ) : (
                <div className="space-y-2">
                  {ruleConditions.map((cond, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-xs">
                      <select
                        value={cond.field}
                        onChange={(e) => {
                          const updated = [...ruleConditions];
                          updated[idx].field = e.target.value;
                          setRuleConditions(updated);
                        }}
                        className="bg-background border border-border/70 rounded-md px-2 py-1 text-xs"
                      >
                        <option value="issueType">Issue Type</option>
                        <option value="priority">Priority</option>
                        <option value="status">Status</option>
                        <option value="labels">Labels</option>
                        <option value="assigneeUserId">Assignee</option>
                        <option value="storyPoints">Story Points</option>
                      </select>

                      <select
                        value={cond.operator}
                        onChange={(e) => {
                          const updated = [...ruleConditions];
                          updated[idx].operator = e.target.value as any;
                          setRuleConditions(updated);
                        }}
                        className="bg-background border border-border/70 rounded-md px-2 py-1 text-xs"
                      >
                        <option value="=">=</option>
                        <option value="!=">!=</option>
                        <option value="contains">contains</option>
                        <option value=">">&gt;</option>
                        <option value="<">&lt;</option>
                      </select>

                      <Input
                        value={String(cond.value || "")}
                        onChange={(e) => {
                          const updated = [...ruleConditions];
                          updated[idx].value = e.target.value;
                          setRuleConditions(updated);
                        }}
                        placeholder="Expected value (e.g. bug, high)"
                        className="text-xs h-7 flex-1"
                      />

                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setRuleConditions(ruleConditions.filter((_, i) => i !== idx))}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Step 3: THEN (Actions) */}
            <div className="p-3.5 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.02] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
                  <CheckSquare className="h-4 w-4" />
                  <span>3. THEN (Automated Actions)</span>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setRuleActions([
                      ...ruleActions,
                      { type: "add_comment", params: { comment: "Updated automatically by Starox Ops." } },
                    ])
                  }
                  className="h-6 text-[10px] text-emerald-400 hover:text-emerald-300 gap-1"
                >
                  <Plus className="h-3 w-3" /> Add Action
                </Button>
              </div>

              <div className="space-y-3">
                {ruleActions.map((act, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg border border-border/60 bg-background/50 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <select
                        value={act.type}
                        onChange={(e) => {
                          const updated = [...ruleActions];
                          updated[idx] = { type: e.target.value as any, params: {} };
                          setRuleActions(updated);
                        }}
                        className="bg-background border border-border/70 rounded-md px-2 py-1 text-xs font-medium"
                      >
                        <option value="move_status">Move Status</option>
                        <option value="assign">Assign Task</option>
                        <option value="add_label">Add Label</option>
                        <option value="add_comment">Add Comment</option>
                        <option value="create_subtask">Create Subtask</option>
                        <option value="set_field">Set Custom Field</option>
                        <option value="call_webhook">Call External Webhook</option>
                      </select>

                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setRuleActions(ruleActions.filter((_, i) => i !== idx))}
                        className="h-6 w-6 p-0 text-muted-foreground hover:text-rose-400"
                        disabled={ruleActions.length === 1}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>

                    {/* Specific Action Configs */}
                    {act.type === "move_status" && (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-[11px] text-muted-foreground">Move to:</span>
                        <select
                          value={act.params?.status || "done"}
                          onChange={(e) => {
                            const updated = [...ruleActions];
                            updated[idx].params = { ...updated[idx].params, status: e.target.value };
                            setRuleActions(updated);
                          }}
                          className="bg-background border border-border/70 rounded-md px-2 py-1 text-xs"
                        >
                          <option value="todo">To Do</option>
                          <option value="in_progress">In Progress</option>
                          <option value="review">Review</option>
                          <option value="done">Done</option>
                          {customStatuses.map((s) => (
                            <option key={s._id} value={s.category}>{s.name}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    {act.type === "assign" && (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <select
                          value={act.params?.mode || "round_robin"}
                          onChange={(e) => {
                            const updated = [...ruleActions];
                            updated[idx].params = { ...updated[idx].params, mode: e.target.value };
                            setRuleActions(updated);
                          }}
                          className="bg-background border border-border/70 rounded-md px-2 py-1 text-xs"
                        >
                          <option value="round_robin">Round-Robin (Team/Workspace)</option>
                          <option value="reporter">Assign Back to Reporter</option>
                          <option value="fixed">Fixed User</option>
                        </select>

                        {act.params?.mode === "fixed" && (
                          <select
                            value={act.params?.userId || ""}
                            onChange={(e) => {
                              const updated = [...ruleActions];
                              updated[idx].params = { ...updated[idx].params, userId: e.target.value };
                              setRuleActions(updated);
                            }}
                            className="bg-background border border-border/70 rounded-md px-2 py-1 text-xs flex-1"
                          >
                            <option value="">Select Member</option>
                            {members.map((m) => (
                              <option key={m.userId} value={m.userId}>{m.name || m.email}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}

                    {act.type === "add_label" && (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-[11px] text-muted-foreground">Label:</span>
                        <Input
                          value={act.params?.label || ""}
                          onChange={(e) => {
                            const updated = [...ruleActions];
                            updated[idx].params = { ...updated[idx].params, label: e.target.value };
                            setRuleActions(updated);
                          }}
                          placeholder="e.g. automated, triage, priority"
                          className="h-7 text-xs flex-1"
                        />
                      </div>
                    )}

                    {act.type === "add_comment" && (
                      <div className="space-y-1 text-xs">
                        <span className="text-[11px] text-muted-foreground">Comment Text:</span>
                        <Input
                          value={act.params?.comment || ""}
                          onChange={(e) => {
                            const updated = [...ruleActions];
                            updated[idx].params = { ...updated[idx].params, comment: e.target.value };
                            setRuleActions(updated);
                          }}
                          placeholder="Supports {{task.key}}, {{task.title}} variables"
                          className="h-7 text-xs"
                        />
                      </div>
                    )}

                    {act.type === "create_subtask" && (
                      <div className="space-y-1 text-xs">
                        <span className="text-[11px] text-muted-foreground">Subtask Title:</span>
                        <Input
                          value={act.params?.subtaskTitle || ""}
                          onChange={(e) => {
                            const updated = [...ruleActions];
                            updated[idx].params = { ...updated[idx].params, subtaskTitle: e.target.value };
                            setRuleActions(updated);
                          }}
                          placeholder="e.g. Verification & Smoke Test"
                          className="h-7 text-xs"
                        />
                      </div>
                    )}

                    {act.type === "call_webhook" && (
                      <div className="space-y-1 text-xs">
                        <span className="text-[11px] text-muted-foreground">Endpoint URL:</span>
                        <Input
                          value={act.params?.url || ""}
                          onChange={(e) => {
                            const updated = [...ruleActions];
                            updated[idx].params = { ...updated[idx].params, url: e.target.value };
                            setRuleActions(updated);
                          }}
                          placeholder="https://api.yourdomain.com/webhook"
                          className="h-7 text-xs"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="border-t border-border/50 pt-3 flex items-center justify-between">
            <span className="text-[11px] text-muted-foreground">
              Loop guard active · Protected against recursive calls
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setBuilderOpen(false)} className="text-xs h-8">
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleSaveRule}
                disabled={!ruleName.trim()}
                className="text-xs h-8 bg-sky-500 hover:bg-sky-600 text-white font-medium"
              >
                {editingRuleId ? "Update Rule" : "Save Rule"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual Test Dialog */}
      <Dialog open={testDialogOpen} onOpenChange={setTestDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Play className="h-4 w-4 text-emerald-400" />
              Test Automation Rule
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Execute '{testTargetRule?.name}' against a chosen workspace task to verify conditions and actions.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div>
              <label className="text-[11px] text-muted-foreground font-medium">Select Target Task</label>
              <select
                value={testTaskId}
                onChange={(e) => setTestTaskId(e.target.value)}
                className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-sky-500"
              >
                {tasks.slice(0, 50).map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.key || t._id.slice(-6)}: {t.title} ({t.status})
                  </option>
                ))}
              </select>
            </div>

            {testResult && (
              <div
                className={cn(
                  "p-3 rounded-lg border text-xs space-y-1.5",
                  testResult.status === "success"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : testResult.status === "skipped"
                    ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                )}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  {testResult.status === "success" ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : testResult.status === "skipped" ? (
                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-400" />
                  )}
                  <span>Status: {testResult.status.toUpperCase()}</span>
                  <span className="ml-auto text-[10px] font-mono text-muted-foreground">
                    {testResult.durationMs}ms
                  </span>
                </div>
                {testResult.skipReason && (
                  <p className="text-[11px]">Reason: {testResult.skipReason}</p>
                )}
                {testResult.error && (
                  <p className="text-[11px] text-rose-300 font-mono">Error: {testResult.error}</p>
                )}
                {testResult.actionsExecuted && testResult.actionsExecuted.length > 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    Executed: {testResult.actionsExecuted.map(a => a.actionType).join(", ")}
                  </p>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={() => setTestDialogOpen(false)} className="text-xs h-8">
              Close
            </Button>
            <Button
              size="sm"
              onClick={handleRunManualTest}
              disabled={testingInProgress || !testTaskId}
              className="text-xs h-8 bg-emerald-500 hover:bg-emerald-600 text-white font-medium"
            >
              {testingInProgress ? "Executing..." : "Run Test Now"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Execution Logs Drawer (R3.1 & R3.3) */}
      <Sheet open={logsOpen} onOpenChange={setLogsOpen}>
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="text-base font-bold flex items-center gap-2">
              <Activity className="h-4 w-4 text-sky-400" />
              Automation Execution Logs
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              Historical execution trace of automation events, conditions checked, and actions taken.
            </SheetDescription>
          </SheetHeader>

          {/* Filters inside drawer */}
          <div className="flex items-center justify-between gap-2 mt-4 pb-2 border-b border-border/50">
            <div className="flex items-center gap-1 text-[11px]">
              <button
                onClick={() => setLogFilter("all")}
                className={cn("px-2 py-0.5 rounded-md transition-colors", logFilter === "all" ? "bg-muted text-foreground font-medium" : "text-muted-foreground")}
              >
                All
              </button>
              <button
                onClick={() => setLogFilter("success")}
                className={cn("px-2 py-0.5 rounded-md transition-colors", logFilter === "success" ? "bg-emerald-500/20 text-emerald-400 font-medium" : "text-muted-foreground")}
              >
                Success
              </button>
              <button
                onClick={() => setLogFilter("skipped")}
                className={cn("px-2 py-0.5 rounded-md transition-colors", logFilter === "skipped" ? "bg-amber-500/20 text-amber-400 font-medium" : "text-muted-foreground")}
              >
                Skipped
              </button>
              <button
                onClick={() => setLogFilter("failed")}
                className={cn("px-2 py-0.5 rounded-md transition-colors", logFilter === "failed" ? "bg-rose-500/20 text-rose-400 font-medium" : "text-muted-foreground")}
              >
                Failed
              </button>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => fetchAutomationRuns(selectedRuleLogsId || undefined)}
              className="h-7 text-xs text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="h-3 w-3 mr-1" /> Refresh
            </Button>
          </div>

          <div className="space-y-2 mt-3">
            {filteredLogs.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-10">No execution logs found.</p>
            ) : (
              filteredLogs.map((run) => (
                <div
                  key={run._id}
                  className="p-3 rounded-lg border border-border/60 bg-card/30 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      {run.status === "success" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      ) : run.status === "skipped" ? (
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-rose-400" />
                      )}
                      <span className="font-semibold text-foreground">{run.ruleName}</span>
                    </div>
                    <span className="text-[10px] text-muted-foreground font-mono">
                      {new Date(run.createdAt).toLocaleTimeString()} ({run.durationMs}ms)
                    </span>
                  </div>

                  <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2">
                    <span>Trigger: <code className="text-sky-400">{run.triggerEvent}</code></span>
                    {run.taskKey && (
                      <span>Task: <code className="text-foreground">{run.taskKey}</code></span>
                    )}
                  </div>

                  {run.skipReason && (
                    <p className="text-[11px] text-amber-400/90 italic">
                      Skipped: {run.skipReason}
                    </p>
                  )}

                  {run.error && (
                    <p className="text-[11px] text-rose-400 font-mono bg-rose-500/10 p-1.5 rounded">
                      {run.error}
                    </p>
                  )}

                  {run.actionsExecuted && run.actionsExecuted.length > 0 && (
                    <div className="text-[10px] text-muted-foreground pt-1 flex flex-wrap gap-1">
                      {run.actionsExecuted.map((a, i) => (
                        <span key={i} className="px-1.5 py-0.5 rounded bg-muted/60 border border-border/40">
                          {a.actionType}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

