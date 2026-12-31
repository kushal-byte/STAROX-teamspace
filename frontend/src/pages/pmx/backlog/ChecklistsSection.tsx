import { useState } from "react";
import { Plus, Trash2, CheckSquare, Calendar, User } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PmxChecklist, PmxChecklistItem, PmxExecutionTask, PmxWorkspaceMember } from "@/lib/pmxStore";

interface ChecklistsSectionProps {
  task: PmxExecutionTask;
  members: PmxWorkspaceMember[];
  onUpdateChecklists: (checklists: PmxChecklist[]) => Promise<void>;
}

export default function ChecklistsSection({ task, members, onUpdateChecklists }: ChecklistsSectionProps) {
  const checklists = task.checklists || [];
  const [newChecklistName, setNewChecklistName] = useState("");
  const [addingChecklist, setAddingChecklist] = useState(false);
  const [activeNewItemChecklistId, setActiveNewItemChecklistId] = useState<string | null>(null);
  const [newItemText, setNewItemText] = useState("");
  const [newItemAssignee, setNewItemAssignee] = useState<string>("");
  const [newItemDueDate, setNewItemDueDate] = useState<string>("");

  const handleAddChecklist = async () => {
    const trimmed = newChecklistName.trim();
    if (!trimmed) return;
    const newCl: PmxChecklist = {
      id: "cl-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: trimmed,
      items: [],
    };
    await onUpdateChecklists([...checklists, newCl]);
    setNewChecklistName("");
    setAddingChecklist(false);
  };

  const handleDeleteChecklist = async (id: string) => {
    await onUpdateChecklists(checklists.filter((c) => c.id !== id));
  };

  const handleAddItem = async (checklistId: string) => {
    const trimmed = newItemText.trim();
    if (!trimmed) return;
    const newItem: PmxChecklistItem = {
      id: "item-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      text: trimmed,
      done: false,
      assigneeUserId: newItemAssignee || undefined,
      dueDate: newItemDueDate || undefined,
    };
    const updated = checklists.map((c) => {
      if (c.id === checklistId) {
        return { ...c, items: [...(c.items || []), newItem] };
      }
      return c;
    });
    await onUpdateChecklists(updated);
    setNewItemText("");
    setNewItemAssignee("");
    setNewItemDueDate("");
    setActiveNewItemChecklistId(null);
  };

  const handleToggleItem = async (checklistId: string, itemId: string, done: boolean) => {
    const updated = checklists.map((c) => {
      if (c.id === checklistId) {
        return {
          ...c,
          items: (c.items || []).map((i) => (i.id === itemId ? { ...i, done } : i)),
        };
      }
      return c;
    });
    await onUpdateChecklists(updated);
  };

  const handleDeleteItem = async (checklistId: string, itemId: string) => {
    const updated = checklists.map((c) => {
      if (c.id === checklistId) {
        return {
          ...c,
          items: (c.items || []).filter((i) => i.id !== itemId),
        };
      }
      return c;
    });
    await onUpdateChecklists(updated);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1.5">
          <CheckSquare className="h-3.5 w-3.5" /> Checklists
        </p>
        {!addingChecklist && (
          <button
            onClick={() => setAddingChecklist(true)}
            className="text-[11px] text-sky-400 hover:text-sky-300 font-medium inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="h-3 w-3" /> Add checklist
          </button>
        )}
      </div>

      {addingChecklist && (
        <div className="p-2.5 rounded-lg border border-sky-500/30 bg-muted/20 space-y-2">
          <input
            autoFocus
            type="text"
            placeholder="Checklist name (e.g. QA Verification, Acceptance criteria)..."
            value={newChecklistName}
            onChange={(e) => setNewChecklistName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleAddChecklist();
              if (e.key === "Escape") setAddingChecklist(false);
            }}
            className="w-full bg-background border border-border/50 rounded px-2.5 py-1 text-[12px] text-foreground outline-none focus:border-sky-500/50"
          />
          <div className="flex items-center gap-2">
            <button
              onClick={handleAddChecklist}
              className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-black text-[11px] font-semibold transition-colors"
            >
              Create
            </button>
            <button
              onClick={() => {
                setAddingChecklist(false);
                setNewChecklistName("");
              }}
              className="px-2.5 py-1 rounded border border-border/40 text-muted-foreground text-[11px] hover:text-foreground"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {checklists.map((cl) => {
        const total = cl.items?.length || 0;
        const done = (cl.items || []).filter((i) => i.done).length;
        const percent = total > 0 ? Math.round((done / total) * 100) : 0;

        return (
          <div key={cl.id} className="rounded-lg border border-border/40 bg-card/40 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <CheckSquare className="h-4 w-4 text-sky-400 shrink-0" />
                <span className="text-[12.5px] font-semibold text-foreground truncate">{cl.name}</span>
                <span className="text-[10px] font-mono text-muted-foreground shrink-0 tabular-nums">
                  {done}/{total} ({percent}%)
                </span>
              </div>
              <button
                onClick={() => handleDeleteChecklist(cl.id)}
                className="text-muted-foreground/40 hover:text-red-400 p-1 rounded transition-colors"
                title="Delete checklist"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>

            {/* Progress bar */}
            <div className="h-1.5 w-full bg-muted/40 rounded-full overflow-hidden">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-300",
                  percent === 100 ? "bg-emerald-500" : "bg-sky-500"
                )}
                style={{ width: `${percent}%` }}
              />
            </div>

            {/* Checklist items */}
            <div className="space-y-1.5 pt-1">
              {(cl.items || []).map((item) => {
                const assignee = item.assigneeUserId
                  ? members.find((m) => m.userId === item.assigneeUserId)
                  : null;

                return (
                  <div
                    key={item.id}
                    className="group flex items-start gap-2 py-1 px-1.5 rounded hover:bg-muted/30 transition-colors text-[12px]"
                  >
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={(e) => handleToggleItem(cl.id, item.id, e.target.checked)}
                      className="mt-0.5 rounded border-border accent-sky-500 cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <p
                        className={cn(
                          "leading-snug break-words transition-colors",
                          item.done ? "line-through text-muted-foreground" : "text-foreground"
                        )}
                      >
                        {item.text}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 text-[10px] text-muted-foreground/70">
                        {assignee && (
                          <span className="inline-flex items-center gap-1">
                            <User className="h-2.5 w-2.5 text-sky-400" />
                            {assignee.name}
                          </span>
                        )}
                        {item.dueDate && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-2.5 w-2.5" />
                            {item.dueDate.slice(0, 10)}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeleteItem(cl.id, item.id)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-muted-foreground/40 hover:text-red-400 rounded transition-opacity"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Add item */}
            {activeNewItemChecklistId === cl.id ? (
              <div className="pt-2 border-t border-border/20 space-y-2">
                <input
                  autoFocus
                  type="text"
                  placeholder="Item text..."
                  value={newItemText}
                  onChange={(e) => setNewItemText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleAddItem(cl.id);
                    if (e.key === "Escape") setActiveNewItemChecklistId(null);
                  }}
                  className="w-full bg-background border border-border/50 rounded px-2 py-1 text-[11.5px] text-foreground outline-none focus:border-sky-500/50"
                />
                <div className="flex items-center gap-2 flex-wrap text-[11px]">
                  <select
                    value={newItemAssignee}
                    onChange={(e) => setNewItemAssignee(e.target.value)}
                    className="bg-background border border-border/40 rounded px-1.5 py-0.5 text-[11px] text-foreground outline-none"
                  >
                    <option value="">Assignee (none)</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={newItemDueDate}
                    onChange={(e) => setNewItemDueDate(e.target.value)}
                    className="bg-background border border-border/40 rounded px-1.5 py-0.5 text-[11px] text-foreground outline-none"
                  />
                  <div className="ml-auto flex items-center gap-1.5">
                    <button
                      onClick={() => handleAddItem(cl.id)}
                      className="px-2 py-0.5 rounded bg-sky-500 hover:bg-sky-400 text-black text-[10.5px] font-semibold"
                    >
                      Add
                    </button>
                    <button
                      onClick={() => setActiveNewItemChecklistId(null)}
                      className="px-2 py-0.5 rounded border border-border/40 text-muted-foreground text-[10.5px]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                onClick={() => {
                  setActiveNewItemChecklistId(cl.id);
                  setNewItemText("");
                  setNewItemAssignee("");
                  setNewItemDueDate("");
                }}
                className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1 pt-1 transition-colors"
              >
                <Plus className="h-3 w-3" /> Add item
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
