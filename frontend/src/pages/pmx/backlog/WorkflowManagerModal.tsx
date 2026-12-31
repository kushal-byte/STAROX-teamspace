import { useState, useEffect } from "react";
import { usePmxStore, type PmxWorkflowTransition } from "@/lib/pmxStore";
import { X, Plus, Trash2, ArrowRight, ShieldCheck } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface WorkflowManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const COLOR_OPTIONS = [
  { value: "slate", label: "Slate", class: "bg-slate-500" },
  { value: "blue", label: "Blue", class: "bg-sky-500" },
  { value: "purple", label: "Purple", class: "bg-purple-500" },
  { value: "emerald", label: "Emerald", class: "bg-emerald-500" },
  { value: "amber", label: "Amber", class: "bg-amber-500" },
  { value: "rose", label: "Rose", class: "bg-rose-500" },
];

const ISSUE_TYPES = [
  { value: "all", label: "All Issue Types (Default)" },
  { value: "story", label: "User Stories" },
  { value: "task", label: "Tasks" },
  { value: "bug", label: "Bugs" },
  { value: "epic", label: "Epics" },
];

export default function WorkflowManagerModal({ isOpen, onClose }: WorkflowManagerModalProps) {
  const {
    customStatuses,
    fetchCustomStatuses,
    createCustomStatus,
    updateCustomStatus,
    deleteCustomStatus,
    workflows,
    fetchWorkflows,
    saveWorkflow,
  } = usePmxStore();

  const [activeTab, setActiveTab] = useState<"statuses" | "workflows">("statuses");
  const [selectedIssueType, setSelectedIssueType] = useState("all");

  // Status form
  const [newStatusName, setNewStatusName] = useState("");
  const [newStatusCategory, setNewStatusCategory] = useState<"todo" | "in_progress" | "done">("in_progress");
  const [newStatusColor, setNewStatusColor] = useState("blue");

  // Transitions for the active workflow
  const [transitions, setTransitions] = useState<PmxWorkflowTransition[]>([]);

  useEffect(() => {
    fetchCustomStatuses();
    fetchWorkflows();
  }, [fetchCustomStatuses, fetchWorkflows]);

  useEffect(() => {
    const wf = workflows.find((w) => w.issueType === selectedIssueType);
    if (wf) {
      setTransitions(wf.transitions || []);
    } else {
      // Default: allow all transitions
      setTransitions([]);
    }
  }, [selectedIssueType, workflows]);

  if (!isOpen) return null;

  const handleAddStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStatusName.trim()) return;

    await createCustomStatus({
      name: newStatusName.trim(),
      category: newStatusCategory,
      color: newStatusColor,
      order: customStatuses.length,
    });

    setNewStatusName("");
  };

  const handleAddTransition = () => {
    if (customStatuses.length < 2) return;
    const newTr: PmxWorkflowTransition = {
      id: Math.random().toString(36).slice(2, 9),
      fromStatusId: customStatuses[0]._id,
      toStatusId: customStatuses[1]._id,
      name: `${customStatuses[0].name} to ${customStatuses[1].name}`,
      requiredFields: [],
    };
    setTransitions((prev) => [...prev, newTr]);
  };

  const handleRemoveTransition = (idx: number) => {
    setTransitions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateTransition = (idx: number, patch: Partial<PmxWorkflowTransition>) => {
    setTransitions((prev) =>
      prev.map((t, i) => (i === idx ? { ...t, ...patch } : t))
    );
  };

  const handleSaveWorkflowConfig = async () => {
    await saveWorkflow(selectedIssueType, transitions);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-2xl bg-card border border-border rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border/50 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-foreground">Custom statuses & workflows</h2>
            <p className="text-xs text-muted-foreground">Configure workspace statuses, categories, and transition rules</p>
          </div>
          <button onClick={onClose} className="p-1 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab switch */}
        <div className="flex border-b border-border/50 px-5 bg-card/40">
          <button
            onClick={() => setActiveTab("statuses")}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === "statuses"
                ? "border-sky-400 text-sky-400"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Workspace Statuses ({customStatuses.length})
          </button>
          <button
            onClick={() => setActiveTab("workflows")}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === "workflows"
                ? "border-sky-400 text-sky-400"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Workflow Transitions & Gates
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {activeTab === "statuses" ? (
            <div className="space-y-5">
              {/* Add status form */}
              <form onSubmit={handleAddStatus} className="p-4 rounded-lg bg-background border border-border/60 space-y-3">
                <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">Add Workspace Status</h3>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] font-medium text-muted-foreground block mb-1">Status Name *</label>
                    <input
                      type="text"
                      required
                      value={newStatusName}
                      onChange={(e) => setNewStatusName(e.target.value)}
                      placeholder="e.g. In QA, Ready to Deploy"
                      className="w-full h-8 bg-card border border-border/60 focus:border-sky-500/50 rounded-lg px-2.5 text-xs text-foreground outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-medium text-muted-foreground block mb-1">Category Invariant *</label>
                    <Select
                      value={newStatusCategory}
                      onValueChange={(v) => setNewStatusCategory(v as "todo" | "in_progress" | "done")}
                    >
                      <SelectTrigger className="h-8 text-xs bg-card">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todo" className="text-xs">To Do</SelectItem>
                        <SelectItem value="in_progress" className="text-xs">In Progress</SelectItem>
                        <SelectItem value="done" className="text-xs">Done</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[11px] font-medium text-muted-foreground block mb-1">Color Palette</label>
                    <Select value={newStatusColor} onValueChange={setNewStatusColor}>
                      <SelectTrigger className="h-8 text-xs bg-card">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {COLOR_OPTIONS.map((c) => (
                          <SelectItem key={c.value} value={c.value} className="text-xs">
                            <span className="flex items-center gap-1.5">
                              <span className={`h-2.5 w-2.5 rounded-full ${c.class}`} />
                              {c.label}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!newStatusName.trim()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-black font-semibold text-xs transition-colors disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Status
                </button>
              </form>

              {/* Status List */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground uppercase tracking-wider">Current Statuses</p>
                <div className="divide-y divide-border/40 rounded-lg border border-border/60 bg-background overflow-hidden">
                  {customStatuses.map((st) => (
                    <div key={st._id} className="flex items-center justify-between p-3 hover:bg-card/30 transition-colors">
                      <div className="flex items-center gap-3">
                        <span className={`h-3 w-3 rounded-full bg-${st.color}-500/80 border border-${st.color}-400`} />
                        <div>
                          <p className="text-xs font-semibold text-foreground">{st.name}</p>
                          <p className="text-[10.5px] text-muted-foreground capitalize">Category: {st.category.replace("_", " ")}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {st.isDefault && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted/40 text-muted-foreground">Default</span>
                        )}
                        {!st.isDefault && customStatuses.length > 1 && (
                          <button
                            onClick={() => deleteCustomStatus(st._id)}
                            className="p-1.5 text-muted-foreground hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
                            title="Delete status"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="w-64">
                  <label className="text-[11px] font-medium text-muted-foreground block mb-1">Issue Type</label>
                  <Select value={selectedIssueType} onValueChange={setSelectedIssueType}>
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ISSUE_TYPES.map((it) => (
                        <SelectItem key={it.value} value={it.value} className="text-xs">
                          {it.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <button
                  onClick={handleAddTransition}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-sky-500/40 text-sky-400 hover:bg-sky-500/10 text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Allowed Transition
                </button>
              </div>

              {transitions.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border/50 p-6 text-center">
                  <ShieldCheck className="h-8 w-8 text-muted-foreground/40 mx-auto mb-2" />
                  <p className="text-xs text-foreground font-medium">Open Workflow (Unrestricted)</p>
                  <p className="text-[11.5px] text-muted-foreground mt-0.5">
                    Tasks of this type can transition freely between any status stages.
                  </p>
                  <button
                    onClick={handleAddTransition}
                    className="mt-3 text-xs text-sky-400 hover:underline inline-flex items-center gap-1"
                  >
                    Restrict with specific allowed transitions
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {transitions.map((tr, idx) => (
                    <div
                      key={tr.id || idx}
                      className="p-3 rounded-lg border border-border/60 bg-background flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <Select
                          value={tr.fromStatusId}
                          onValueChange={(v) => handleUpdateTransition(idx, { fromStatusId: v })}
                        >
                          <SelectTrigger className="h-8 text-xs bg-card flex-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="*" className="text-xs">Any Status (*)</SelectItem>
                            {customStatuses.map((s) => (
                              <SelectItem key={s._id} value={s._id} className="text-xs">{s.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />

                        <Select
                          value={tr.toStatusId}
                          onValueChange={(v) => handleUpdateTransition(idx, { toStatusId: v })}
                        >
                          <SelectTrigger className="h-8 text-xs bg-card flex-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {customStatuses.map((s) => (
                              <SelectItem key={s._id} value={s._id} className="text-xs">{s.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <label className="flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={tr.requiredFields?.includes("resolution") || false}
                            onChange={(e) => {
                              const cur = tr.requiredFields || [];
                              const next = e.target.checked
                                ? [...cur, "resolution"]
                                : cur.filter((f) => f !== "resolution");
                              handleUpdateTransition(idx, { requiredFields: next });
                            }}
                            className="rounded border-border text-sky-500 focus:ring-sky-500/20"
                          />
                          Require Resolution
                        </label>

                        <button
                          onClick={() => handleRemoveTransition(idx)}
                          className="p-1 text-muted-foreground hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}

                  <button
                    onClick={handleSaveWorkflowConfig}
                    className="mt-3 px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-black font-semibold text-xs"
                  >
                    Save Workflow Configuration
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-border/50 px-5 py-3 bg-card/40 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-muted text-foreground text-xs font-medium hover:bg-muted/80 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
