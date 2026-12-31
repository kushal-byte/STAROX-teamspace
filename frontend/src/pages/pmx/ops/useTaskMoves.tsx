import { useCallback } from "react";
import { usePmxStore } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useOpsProgress } from "@/lib/opsProgress";

/** Start and finish tasks from anywhere in Ops, with Undo and fresh points. */
export function useTaskMoves() {
  const { toast } = useToast();
  const updateTask = usePmxStore((s) => s.updateTask);
  const refresh = useOpsProgress((s) => s.refresh);

  const finish = useCallback(async (id: string): Promise<boolean> => {
    const { tasks, projectId } = usePmxStore.getState();
    const before = tasks.find((t) => t._id === id);
    if (!before) return false;
    const pointsBefore = useOpsProgress.getState().data?.points;
    // updateTask explains a refusal (permissions, workflow rules) itself.
    if (!(await updateTask(id, { status: "done" }))) return false;
    const after = await refresh(projectId);
    const earned = after && pointsBefore !== undefined ? after.points - pointsBefore : 0;
    const goalHit = after && earned > 0 && after.doneToday === after.dailyGoal;
    toast({
      title: goalHit ? "Daily goal reached" : earned > 0 ? `Done. +${earned} points` : "Done",
      description: before.title,
      action: (
        <ToastAction
          altText="Undo"
          onClick={() => void updateTask(id, { status: before.status }).then(() => refresh(projectId))}
        >
          Undo
        </ToastAction>
      ),
    });
    return true;
  }, [refresh, toast, updateTask]);

  const start = useCallback(async (id: string) => !!(await updateTask(id, { status: "in_progress" })), [updateTask]);

  return { finish, start };
}
