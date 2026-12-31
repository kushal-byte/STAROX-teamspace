import { useState } from "react";
import { usePmxStore, type PmxCustomFieldType } from "@/lib/pmxStore";
import { X, Plus, Trash2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface CustomFieldsManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const FIELD_TYPES: Array<{ value: PmxCustomFieldType; label: string }> = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "single_select", label: "Dropdown (Single Select)" },
  { value: "multi_select", label: "Multi-Select" },
  { value: "user", label: "User" },
  { value: "url", label: "URL Link" },
  { value: "checkbox", label: "Checkbox" },
];

const ISSUE_TYPES = ["epic", "story", "task", "bug", "subtask"];

export default function CustomFieldsManagerModal({ isOpen, onClose }: CustomFieldsManagerModalProps) {
  const { customFields, createCustomField, deleteCustomField, updateCustomField } = usePmxStore();
  const [name, setName] = useState("");
  const [type, setType] = useState<PmxCustomFieldType>("text");
  const [optionsStr, setOptionsStr] = useState("");
  const [selectedIssueTypes, setSelectedIssueTypes] = useState<string[]>([]);
  const [showOnCard, setShowOnCard] = useState(false);
  const [description, setDescription] = useState("");
  const [required, setRequired] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setSubmitting(true);
    const options = (type === "single_select" || type === "multi_select")
      ? optionsStr.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;

    const res = await createCustomField({
      name: name.trim(),
      type,
      options,
      issueTypes: selectedIssueTypes.length > 0 ? selectedIssueTypes : undefined,
      showOnCard,
      description: description.trim() || undefined,
      required,
    });

    setSubmitting(false);
    if (res) {
      setName("");
      setOptionsStr("");
      setDescription("");
      setSelectedIssueTypes([]);
      setShowOnCard(false);
      setRequired(false);
    }
  };

  const toggleIssueType = (it: string) => {
    setSelectedIssueTypes((prev) =>
      prev.includes(it) ? prev.filter((x) => x !== it) : [...prev, it]
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-2xl bg-card border border-border rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border/50 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-foreground">Custom Fields Configuration</h2>
            <p className="text-xs text-muted-foreground">Manage workspace fields for tasks and issues</p>
          </div>
          <button onClick={onClose} className="p-1 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Create new field form */}
          <form onSubmit={handleCreate} className="p-4 rounded-lg bg-background border border-border/60 space-y-3.5">
            <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">Add New Custom Field</h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">Field Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Sprint Goal, Customer Impact, Severity"
                  className="w-full h-8 bg-card border border-border/60 focus:border-sky-500/50 rounded-lg px-2.5 text-xs text-foreground outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">Field Type *</label>
                <Select value={type} onValueChange={(v) => setType(v as PmxCustomFieldType)}>
                  <SelectTrigger className="h-8 text-xs bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FIELD_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value} className="text-xs">
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {(type === "single_select" || type === "multi_select") && (
              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Options (comma-separated) *
                </label>
                <input
                  type="text"
                  value={optionsStr}
                  onChange={(e) => setOptionsStr(e.target.value)}
                  placeholder="e.g. High, Medium, Low or Tier 1, Tier 2"
                  className="w-full h-8 bg-card border border-border/60 focus:border-sky-500/50 rounded-lg px-2.5 text-xs text-foreground outline-none"
                />
              </div>
            )}

            <div>
              <label className="text-[11px] font-medium text-muted-foreground block mb-1.5">
                Applicable Issue Types (Leave empty for all issue types)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ISSUE_TYPES.map((it) => {
                  const active = selectedIssueTypes.includes(it);
                  return (
                    <button
                      key={it}
                      type="button"
                      onClick={() => toggleIssueType(it)}
                      className={`text-xs px-2.5 py-1 rounded-md capitalize transition-colors ${
                        active
                          ? "bg-sky-500/20 text-sky-400 border border-sky-500/40"
                          : "bg-card border border-border/60 text-muted-foreground hover:bg-muted/40"
                      }`}
                    >
                      {it}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-6 pt-1">
              <label className="flex items-center gap-2 cursor-pointer text-xs text-foreground/85">
                <input
                  type="checkbox"
                  checked={showOnCard}
                  onChange={(e) => setShowOnCard(e.target.checked)}
                  className="rounded border-border text-sky-500 focus:ring-sky-500/20"
                />
                Show badge on board card
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-xs text-foreground/85">
                <input
                  type="checkbox"
                  checked={required}
                  onChange={(e) => setRequired(e.target.checked)}
                  className="rounded border-border text-sky-500 focus:ring-sky-500/20"
                />
                Required field
              </label>
            </div>

            <button
              type="submit"
              disabled={submitting || !name.trim()}
              className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-black font-semibold text-xs transition-colors disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" /> {submitting ? "Adding..." : "Add Field"}
            </button>
          </form>

          {/* Existing custom fields list */}
          <div>
            <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider mb-2.5">
              Active Workspace Fields ({customFields.length})
            </h3>
            {customFields.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">No custom fields created yet.</p>
            ) : (
              <div className="divide-y divide-border/40 rounded-lg border border-border/60 bg-background overflow-hidden">
                {customFields.map((field) => (
                  <div key={field._id} className="flex items-center justify-between p-3 hover:bg-card/30 transition-colors">
                    <div className="min-w-0 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">{field.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted/40 text-muted-foreground font-mono">
                          {field.type}
                        </span>
                        {field.showOnCard && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/20">
                            On Card
                          </span>
                        )}
                        {field.required && (
                          <span className="text-[10px] text-red-400 font-medium">Required</span>
                        )}
                      </div>
                      {field.options && field.options.length > 0 && (
                        <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                          Options: {field.options.join(", ")}
                        </p>
                      )}
                      <p className="text-[10.5px] text-muted-foreground/70 mt-0.5">
                        Scope: {field.issueTypes && field.issueTypes.length > 0 ? field.issueTypes.join(", ") : "All issue types"}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => updateCustomField(field._id, { showOnCard: !field.showOnCard })}
                        className={`text-[11px] px-2 py-1 rounded border transition-colors ${
                          field.showOnCard
                            ? "border-sky-500/40 text-sky-400 bg-sky-500/10"
                            : "border-border/60 text-muted-foreground hover:bg-muted/40"
                        }`}
                        title="Toggle visibility on board cards"
                      >
                        {field.showOnCard ? "On Card" : "Hide from Card"}
                      </button>

                      <button
                        onClick={() => deleteCustomField(field._id)}
                        className="p-1.5 rounded text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors"
                        title="Delete field"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-border/50 px-5 py-3 bg-card/40 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-muted text-foreground text-xs font-medium hover:bg-muted/80 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
