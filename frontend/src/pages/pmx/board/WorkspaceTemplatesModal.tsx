import { useState, useEffect } from "react";
import { Trash2, Kanban } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";

interface WorkspaceTemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const BUILTIN_WORKSPACE_TEMPLATES = [
  {
    id: "scrum",
    name: "Scrum Methodology",
    badge: "Agile",
    description: "Sprints, backlog planning, story point estimation, and continuous delivery.",
    columns: ["Backlog", "Sprint Backlog", "In Progress", "Code Review", "Done"],
    sampleCount: 5,
  },
  {
    id: "kanban",
    name: "Classic Kanban",
    badge: "Flow",
    description: "Continuous flow with explicit WIP limits, backlog queue, and completion column.",
    columns: ["To Do", "In Progress", "In Review", "Testing", "Done"],
    sampleCount: 4,
  },
  {
    id: "bug-tracking",
    name: "Bug & Defect Tracking",
    badge: "Quality",
    description: "Structured triage, root cause diagnosis, fix implementation, and QA verification.",
    columns: ["Triage", "Investigating", "Fixing", "QA Verify", "Closed"],
    sampleCount: 4,
  },
  {
    id: "launch-plan",
    name: "Product Launch Plan",
    badge: "Operations",
    description: "Cross-functional roadmap tracking pre-launch milestones, infra, and go-live.",
    columns: ["Pre-Launch Prep", "Infrastructure", "Marketing & Docs", "Deploy Day", "Post-Launch"],
    sampleCount: 5,
  },
];

export default function WorkspaceTemplatesModal({ isOpen, onClose }: WorkspaceTemplatesModalProps) {
  const { templates, fetchTemplates, createTemplate, deleteTemplate, applyWorkspaceTemplate, boardColumns, tasks } = usePmxStore();
  const { toast } = useToast();
  const [tab, setTab] = useState<"presets" | "save">("presets");
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplateDesc, setNewTemplateDesc] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      fetchTemplates();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const workspaceTemplates = templates.filter((t) => t.kind === "workspace");

  const handleApply = async (templateId: string) => {
    try {
      setLoading(true);
      await applyWorkspaceTemplate(templateId);
      toast({ title: "Workspace template applied successfully!" });
      onClose();
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to apply template", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveBoardAsTemplate = async () => {
    if (!newTemplateName.trim()) return;
    try {
      setLoading(true);
      await createTemplate({
        name: newTemplateName.trim(),
        description: newTemplateDesc.trim(),
        kind: "workspace",
        payload: {
          columns: boardColumns.map((c) => ({
            name: c.name,
            category: c.category,
            color: c.color,
            wipLimit: c.wipLimit,
          })),
          sampleTasks: tasks.slice(0, 8).map((t) => ({
            title: t.title,
            description: t.description,
            type: t.type,
            priority: t.priority,
            storyPoints: t.storyPoints,
            labels: t.labels,
          })),
        },
      });
      toast({ title: "Workspace template saved!" });
      setNewTemplateName("");
      setNewTemplateDesc("");
      setTab("presets");
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to save template", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCustom = async (id: string) => {
    try {
      await deleteTemplate(id);
      toast({ title: "Template deleted." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to delete", description: err.message });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-xl bg-card border border-border rounded-xl p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-border/20 pb-3">
          <div className="flex items-center gap-2">
            <Kanban className="h-5 w-5 text-sky-400" />
            <div>
              <h3 className="text-[14px] font-semibold text-foreground">Workspace Templates</h3>
              <p className="text-[11px] text-muted-foreground">Columns, workflows, and sample execution items</p>
            </div>
          </div>
          <div className="flex items-center gap-1 bg-muted/30 p-0.5 rounded-lg border border-border/30">
            <button
              onClick={() => setTab("presets")}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                tab === "presets" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Templates
            </button>
            <button
              onClick={() => setTab("save")}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                tab === "save" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Save Current Board
            </button>
          </div>
        </div>

        {tab === "presets" ? (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {BUILTIN_WORKSPACE_TEMPLATES.map((tmpl) => (
                <div
                  key={tmpl.id}
                  className="rounded-lg border border-border/40 bg-card/60 p-3.5 flex flex-col justify-between gap-3 hover:border-sky-500/40 transition-colors"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold text-foreground">{tmpl.name}</span>
                      <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/20 font-medium">
                        {tmpl.badge}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-muted-foreground leading-relaxed">{tmpl.description}</p>
                    <div className="flex items-center gap-1 flex-wrap pt-1">
                      {tmpl.columns.map((c) => (
                        <span key={c} className="text-[9px] px-1.5 py-0.5 rounded bg-muted/40 text-muted-foreground border border-border/30">
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={() => handleApply(tmpl.id)}
                    disabled={loading}
                    className="w-full py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-black text-[11.5px] font-semibold transition-colors disabled:opacity-50"
                  >
                    Apply Template
                  </button>
                </div>
              ))}
            </div>

            {workspaceTemplates.length > 0 && (
              <div className="space-y-2 pt-3 border-t border-border/20">
                <p className="text-[10.5px] uppercase font-semibold text-muted-foreground tracking-wider">
                  Custom Saved Templates
                </p>
                <div className="space-y-2">
                  {workspaceTemplates.map((tmpl) => (
                    <div
                      key={tmpl._id}
                      className="p-3 rounded-lg border border-border/30 bg-muted/10 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-[12.5px] font-semibold text-foreground">{tmpl.name}</p>
                        <p className="text-[11px] text-muted-foreground">{tmpl.description || "Custom workspace configuration"}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handleApply(tmpl._id)}
                          disabled={loading}
                          className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-black text-[11px] font-semibold transition-colors"
                        >
                          Apply
                        </button>
                        <button
                          onClick={() => handleDeleteCustom(tmpl._id)}
                          className="p-1 text-muted-foreground/40 hover:text-red-400 rounded transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[12px] text-muted-foreground">
              Save your current columns ({boardColumns.length} columns) and sample tasks as a workspace template.
            </p>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground block mb-1">Template Name</label>
              <input
                type="text"
                placeholder="e.g. Growth sprint setup"
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 text-[12px] text-foreground outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground block mb-1">Description</label>
              <input
                type="text"
                placeholder="Brief summary of when to use this template"
                value={newTemplateDesc}
                onChange={(e) => setNewTemplateDesc(e.target.value)}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 text-[12px] text-foreground outline-none focus:border-sky-500"
              />
            </div>
            <button
              onClick={handleSaveBoardAsTemplate}
              disabled={loading || !newTemplateName.trim()}
              className="w-full py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-black text-[12px] font-semibold disabled:opacity-50 transition-colors"
            >
              {loading ? "Saving..." : "Save Workspace Template"}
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
