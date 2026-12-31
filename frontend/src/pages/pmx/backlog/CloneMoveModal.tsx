import { useState } from "react";
import { Copy, ArrowRight } from "lucide-react";
import { usePmxStore, type PmxExecutionTask } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";

interface CloneMoveModalProps {
  task: PmxExecutionTask;
  mode: "clone" | "move";
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function CloneMoveModal({ task, mode, isOpen, onClose, onSuccess }: CloneMoveModalProps) {
  const { cloneTask, moveTaskToProject, projectId } = usePmxStore();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  // Clone options
  const [newTitle, setNewTitle] = useState(task.title + " (Copy)");
  const [includeSubtasks, setIncludeSubtasks] = useState(true);
  const [includeChecklists, setIncludeChecklists] = useState(true);
  const [includeAttachments, setIncludeAttachments] = useState(true);

  // Move options
  const [targetProjectId, setTargetProjectId] = useState("");

  if (!isOpen) return null;

  const handleClone = async () => {
    try {
      setLoading(true);
      // The store toasts both outcomes and returns null on failure.
      const cloned = await cloneTask(task._id, {
        title: newTitle.trim() || task.title,
        includeSubtasks,
        includeChecklists,
        includeAttachments,
      });
      if (!cloned) return;
      onSuccess();
      onClose();
    } catch (err: any) {
      toast({ variant: "destructive", title: "Clone failed", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  const handleMove = async () => {
    if (!targetProjectId.trim()) return;
    try {
      setLoading(true);
      const moved = await moveTaskToProject(task._id, targetProjectId.trim());
      if (!moved) return;
      onSuccess();
      onClose();
    } catch (err: any) {
      toast({ variant: "destructive", title: "Move failed", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-md bg-card border border-border rounded-xl p-5 shadow-xl space-y-4">
        <div className="flex items-center gap-2">
          {mode === "clone" ? (
            <Copy className="h-5 w-5 text-sky-400" />
          ) : (
            <ArrowRight className="h-5 w-5 text-sky-400" />
          )}
          <h3 className="text-[14px] font-semibold text-foreground">
            {mode === "clone" ? "Clone Task" : "Move Task to Another Workspace"}
          </h3>
        </div>

        {mode === "clone" ? (
          <div className="space-y-3">
            <div>
              <label className="text-[11px] font-medium text-muted-foreground block mb-1">New Title</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 text-[12.5px] text-foreground outline-none focus:border-sky-500"
              />
            </div>

            <div className="space-y-2 pt-1 border-t border-border/20 text-[12px]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSubtasks}
                  onChange={(e) => setIncludeSubtasks(e.target.checked)}
                  className="rounded border-border accent-sky-500 cursor-pointer"
                />
                <span className="text-foreground">Include sub-tasks</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeChecklists}
                  onChange={(e) => setIncludeChecklists(e.target.checked)}
                  className="rounded border-border accent-sky-500 cursor-pointer"
                />
                <span className="text-foreground">Include checklists</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAttachments}
                  onChange={(e) => setIncludeAttachments(e.target.checked)}
                  className="rounded border-border accent-sky-500 cursor-pointer"
                />
                <span className="text-foreground">Include attachments</span>
              </label>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[11.5px] text-muted-foreground leading-relaxed">
              Move this task and its subtasks to another workspace or project. Fields will be automatically preserved.
            </p>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground block mb-1">Target Project / Workspace ID</label>
              <input
                type="text"
                placeholder="Enter target project ID..."
                value={targetProjectId}
                onChange={(e) => setTargetProjectId(e.target.value)}
                className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 text-[12.5px] text-foreground outline-none focus:border-sky-500"
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/20">
          <button
            onClick={onClose}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg border border-border/50 text-[12px] text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
          <button
            onClick={mode === "clone" ? handleClone : handleMove}
            disabled={loading || (mode === "move" && !targetProjectId.trim())}
            className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-black text-[12px] font-semibold disabled:opacity-50 transition-colors"
          >
            {loading ? "Processing..." : mode === "clone" ? "Clone Task" : "Move Task"}
          </button>
        </div>
      </div>
    </div>
  );
}
