import { useState, useEffect } from "react";
import { usePmxStore, type PmxCustomField, type PmxExecutionTask } from "@/lib/pmxStore";
import { canManageWorkspace } from "@/lib/pmxPermissions";
import { Settings2, Plus, Link2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import CustomFieldsManagerModal from "./CustomFieldsManagerModal";

interface CustomFieldsSectionProps {
  task: PmxExecutionTask;
  onUpdate: (id: string, patch: Record<string, any>) => Promise<void>;
}

export default function CustomFieldsSection({ task, onUpdate }: CustomFieldsSectionProps) {
  const { customFields, fetchCustomFields, role, members } = usePmxStore();
  const [managerOpen, setManagerOpen] = useState(false);

  useEffect(() => {
    fetchCustomFields();
  }, [fetchCustomFields]);

  // Filter fields applicable to this task's issueType (or all issue types)
  const applicableFields = customFields.filter(
    (f) => !f.issueTypes || f.issueTypes.length === 0 || f.issueTypes.includes(task.issueType)
  );

  const handleFieldChange = async (field: PmxCustomField, value: any) => {
    const current = task.customFields || {};
    const updated = {
      ...current,
      [field.name]: value,
      [field._id]: value,
    };
    await onUpdate(task._id, { customFields: updated });
  };

  const isAdmin = canManageWorkspace(role);

  return (
    <div className="pt-2 border-t border-border/20">
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
          Custom Fields {applicableFields.length > 0 && `(${applicableFields.length})`}
        </p>
        {isAdmin && (
          <button
            onClick={() => setManagerOpen(true)}
            className="flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300 transition-colors"
          >
            <Settings2 className="h-3 w-3" />
            <span>Configure</span>
          </button>
        )}
      </div>

      {applicableFields.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border/40 p-3 text-center">
          <p className="text-[11.5px] text-muted-foreground">No custom fields configured for this issue type.</p>
          {isAdmin && (
            <button
              onClick={() => setManagerOpen(true)}
              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-sky-400 hover:text-sky-300"
            >
              <Plus className="h-3 w-3" /> Add Custom Field
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {applicableFields.map((field) => {
            const val = task.customFields?.[field.name] ?? task.customFields?.[field._id];

            return (
              <div key={field._id} className="space-y-1">
                <label className="text-[10px] text-muted-foreground/80 font-medium truncate block" title={field.description || field.name}>
                  {field.name}
                  {field.required && <span className="text-red-400 ml-0.5">*</span>}
                </label>

                {field.type === "text" && (
                  <input
                    type="text"
                    value={val || ""}
                    onChange={(e) => handleFieldChange(field, e.target.value)}
                    placeholder="Empty"
                    className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-[12px] text-foreground outline-none"
                  />
                )}

                {field.type === "number" && (
                  <input
                    type="number"
                    value={val ?? ""}
                    onChange={(e) => handleFieldChange(field, e.target.value ? Number(e.target.value) : null)}
                    placeholder="0"
                    className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-[12px] text-foreground outline-none"
                  />
                )}

                {field.type === "date" && (
                  <input
                    type="date"
                    value={val ? String(val).slice(0, 10) : ""}
                    onChange={(e) => handleFieldChange(field, e.target.value || null)}
                    className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2 text-[12px] text-foreground outline-none"
                  />
                )}

                {field.type === "checkbox" && (
                  <label className="flex items-center gap-2 h-8 px-2 rounded-lg border border-border/50 bg-background cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(val)}
                      onChange={(e) => handleFieldChange(field, e.target.checked)}
                      className="rounded border-border text-sky-500 focus:ring-sky-500/20"
                    />
                    <span className="text-[12px] text-foreground/80">{val ? "Checked" : "Unchecked"}</span>
                  </label>
                )}

                {field.type === "single_select" && (
                  <Select
                    value={val || "none"}
                    onValueChange={(v) => handleFieldChange(field, v === "none" ? null : v)}
                  >
                    <SelectTrigger className="h-8 text-[12px]">
                      <SelectValue placeholder="Select an option" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" className="text-xs">
                        None
                      </SelectItem>
                      {(field.options || []).map((opt) => (
                        <SelectItem key={opt} value={opt} className="text-xs">
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {field.type === "multi_select" && (
                  <div className="flex flex-wrap gap-1 p-1 bg-background border border-border/50 rounded-lg min-h-[32px]">
                    {(field.options || []).map((opt) => {
                      const selected = Array.isArray(val) && val.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            const curList = Array.isArray(val) ? [...val] : [];
                            const nextList = selected ? curList.filter((x) => x !== opt) : [...curList, opt];
                            handleFieldChange(field, nextList);
                          }}
                          className={`text-[10px] px-2 py-0.5 rounded transition-colors ${
                            selected
                              ? "bg-sky-500/20 text-sky-400 border border-sky-500/30"
                              : "bg-muted/30 text-muted-foreground hover:bg-muted/50"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                )}

                {field.type === "user" && (
                  <Select
                    value={val || "none"}
                    onValueChange={(v) => handleFieldChange(field, v === "none" ? null : v)}
                  >
                    <SelectTrigger className="h-8 text-[12px]">
                      <SelectValue placeholder="Select user" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" className="text-xs">
                        Unassigned
                      </SelectItem>
                      {members.map((m) => (
                        <SelectItem key={m.userId} value={m.userId} className="text-xs">
                          {m.name || m.email}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {field.type === "url" && (
                  <div className="relative">
                    <input
                      type="url"
                      value={val || ""}
                      onChange={(e) => handleFieldChange(field, e.target.value)}
                      placeholder="https://..."
                      className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg pl-7 pr-2.5 text-[12px] text-foreground outline-none"
                    />
                    <Link2 className="h-3.5 w-3.5 text-muted-foreground absolute left-2 top-2.5 pointer-events-none" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {managerOpen && (
        <CustomFieldsManagerModal isOpen={managerOpen} onClose={() => setManagerOpen(false)} />
      )}
    </div>
  );
}
