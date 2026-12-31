import { useState, useEffect } from "react";
import { LayoutTemplate, Trash2 } from "lucide-react";
import { usePmxStore, type PmxExecutionTask } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";

interface TaskTemplateModalProps {
  task: PmxExecutionTask;
  isOpen: boolean;
  onClose: () => void;
  onApply: (patch: Record<string, any>) => Promise<void>;
}

const PRESET_TASK_TEMPLATES = [
  {
    id: "preset-bug",
    name: "Bug Report",
    description: "Standard defect template with repro steps and environment checklist",
    payload: {
      type: "bug",
      priority: "high",
      description: "### Steps to Reproduce\n1. Go to...\n2. Click on...\n3. Observe error\n\n### Expected Behavior\n\n### Actual Behavior\n",
      checklists: [
        {
          id: "cl-bug",
          name: "Defect Verification",
          items: [
            { id: "i1", text: "Reproduce in staging", done: false },
            { id: "i2", text: "Root cause analysis", done: false },
            { id: "i3", text: "Write regression test", done: false },
            { id: "i4", text: "Verify fix in production", done: false },
          ],
        },
      ],
    },
  },
  {
    id: "preset-story",
    name: "User Story",
    description: "Agile story format with acceptance criteria checklist",
    payload: {
      type: "story",
      priority: "medium",
      description: "As a **[user persona]**,\nI want **[action/capability]**,\nSo that **[expected benefit/value]**.\n",
      checklists: [
        {
          id: "cl-story",
          name: "Acceptance Criteria",
          items: [
            { id: "i1", text: "Given ... When ... Then ...", done: false },
            { id: "i2", text: "UI matches mobile & desktop design spec", done: false },
            { id: "i3", text: "Edge cases & error states handled", done: false },
          ],
        },
      ],
    },
  },
  {
    id: "preset-release",
    name: "Release Readiness",
    description: "Launch plan with pre-flight checklist and rollback protocol",
    payload: {
      type: "task",
      priority: "highest",
      description: "### Release Scope\n- Changes included in this release...\n\n### Rollback Plan\n- Steps to rollback if critical errors detected...",
      checklists: [
        {
          id: "cl-release",
          name: "Launch Checklist",
          items: [
            { id: "i1", text: "Automated end-to-end tests passing", done: false },
            { id: "i2", text: "Database migrations applied", done: false },
            { id: "i3", text: "Feature flags configured", done: false },
            { id: "i4", text: "Documentation & release notes updated", done: false },
            { id: "i5", text: "Post-deploy smoke test verified", done: false },
          ],
        },
      ],
    },
  },
];

export default function TaskTemplateModal({ task, isOpen, onClose, onApply }: TaskTemplateModalProps) {
  const { templates, fetchTemplates, createTemplate, deleteTemplate } = usePmxStore();
  const { toast } = useToast();
  const [tab, setTab] = useState<"apply" | "save">("apply");
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplateDesc, setNewTemplateDesc] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      fetchTemplates();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const taskTemplates = templates.filter((t) => t.kind === "task");

  const handleApply = async (payload: any) => {
    try {
      setLoading(true);
      await onApply(payload);
      toast({ title: "Template applied to task." });
      onClose();
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to apply template", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAsTemplate = async () => {
    if (!newTemplateName.trim()) return;
    try {
      setLoading(true);
      await createTemplate({
        name: newTemplateName.trim(),
        description: newTemplateDesc.trim(),
        kind: "task",
        payload: {
          type: task.type,
          priority: task.priority,
          description: task.description,
          checklists: task.checklists || [],
        },
      });
      toast({ title: "Task template saved!" });
      setNewTemplateName("");
      setNewTemplateDesc("");
      setTab("apply");
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to save template", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteTemplate(id);
      toast({ title: "Template deleted." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to delete", description: err.message });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-card border border-border rounded-xl p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-border/20 pb-3">
          <div className="flex items-center gap-2">
            <LayoutTemplate className="h-5 w-5 text-sky-400" />
            <h3 className="text-[14px] font-semibold text-foreground">Task Templates</h3>
          </div>
          <div className="flex items-center gap-1 bg-muted/30 p-0.5 rounded-lg border border-border/30">
            <button
              onClick={() => setTab("apply")}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                tab === "apply" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Apply Template
            </button>
            <button
              onClick={() => setTab("save")}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                tab === "save" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Save Current
            </button>
          </div>
        </div>

        {tab === "apply" ? (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
            <p className="text-[11px] text-muted-foreground">
              Select a template to populate this task with preset descriptions, checklists, and fields.
            </p>

            <div className="space-y-2">
              <p className="text-[10.5px] uppercase font-semibold text-muted-foreground/80 tracking-wider">
                Preset Templates
              </p>
              {PRESET_TASK_TEMPLATES.map((tmpl) => (
                <div
                  key={tmpl.id}
                  className="p-3 rounded-lg border border-border/30 bg-muted/10 hover:bg-muted/20 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-semibold text-foreground">{tmpl.name}</p>
                    <p className="text-[11px] text-muted-foreground">{tmpl.description}</p>
                  </div>
                  <button
                    onClick={() => handleApply(tmpl.payload)}
                    disabled={loading}
                    className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-black text-[11px] font-semibold shrink-0 transition-colors"
                  >
                    Apply
                  </button>
                </div>
              ))}
            </div>

            {taskTemplates.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-border/20">
                <p className="text-[10.5px] uppercase font-semibold text-muted-foreground/80 tracking-wider">
                  Custom Templates
                </p>
                {taskTemplates.map((tmpl) => (
                  <div
                    key={tmpl._id}
                    className="p-3 rounded-lg border border-border/30 bg-muted/10 hover:bg-muted/20 transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-foreground">{tmpl.name}</p>
                      <p className="text-[11px] text-muted-foreground">{tmpl.description || "Custom task template"}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => handleApply(tmpl.payload)}
                        disabled={loading}
                        className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-black text-[11px] font-semibold transition-colors"
                      >
                        Apply
                      </button>
                      <button
                        onClick={() => handleDelete(tmpl._id)}
                        className="p-1 text-muted-foreground/40 hover:text-red-400 rounded transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[11.5px] text-muted-foreground">
              Save the current task's type, priority, description, and checklists as a reusable template.
            </p>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground block mb-1">Template Name</label>
              <input
                type="text"
                placeholder="e.g. Critical Incident Review"
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 text-[12px] text-foreground outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground block mb-1">Description (optional)</label>
              <input
                type="text"
                placeholder="Brief summary of when to use this template"
                value={newTemplateDesc}
                onChange={(e) => setNewTemplateDesc(e.target.value)}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 text-[12px] text-foreground outline-none focus:border-sky-500"
              />
            </div>
            <div className="p-3 rounded-lg bg-muted/20 border border-border/30 text-[11.5px] space-y-1 text-muted-foreground">
              <p className="font-semibold text-foreground">Will preserve:</p>
              <p>• Type: <span className="text-sky-400 font-mono">{task.type}</span></p>
              <p>• Priority: <span className="text-sky-400 font-mono">{task.priority}</span></p>
              <p>• Checklists: <span className="text-sky-400 font-mono">{task.checklists?.length || 0} checklists</span></p>
            </div>
            <button
              onClick={handleSaveAsTemplate}
              disabled={loading || !newTemplateName.trim()}
              className="w-full py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-black text-[12px] font-semibold disabled:opacity-50 transition-colors"
            >
              {loading ? "Saving..." : "Save Template"}
            </button>
          </div>
        )}

        <div className="flex items-center justify-end pt-2 border-t border-border/20">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-border/50 text-[12px] text-muted-foreground hover:text-foreground"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
