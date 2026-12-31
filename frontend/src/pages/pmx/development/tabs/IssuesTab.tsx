import { useMemo, useState } from "react";
import { usePmxStore } from "@/lib/pmxStore";
import type { PmxExecutionTask } from "@/lib/pmxStore";
import IssueRow, { ChildIssueRow } from "../../backlog/IssueRow";
import IssueDetailDrawer from "../../backlog/IssueDetailDrawer";
import { groupIssuesForDisplay } from "../../backlog/utils";

import { confirmDialog } from "@/lib/dialogs";
const ENGINEERING_TYPES = new Set(["frontend", "backend", "infra", "testing", "deployment"]);

// Thin wrapper over the real Backlog data/components — Development must not
// fork or duplicate the Backlog issue list, only present an
// engineering-scoped slice of the same real tasks.
export default function IssuesTab() {
  const { tasks, sprints, members, updateTask, deleteTask, addComment, deleteComment, createTask } = usePmxStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const engineeringTasks = useMemo(() => tasks.filter((t) => ENGINEERING_TYPES.has(t.type)), [tasks]);
  const grouped = useMemo(() => groupIssuesForDisplay(engineeringTasks), [engineeringTasks]);
  const selectedTask = openId ? tasks.find((t) => t._id === openId) || null : null;

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  if (engineeringTasks.length === 0) {
    return <p className="text-[12px] text-muted-foreground py-8 text-center">No engineering issues yet.</p>;
  }

  return (
    <div>
      <div className="border-t border-border/30">
        {grouped.map(({ task, children }) => (
          <div key={task._id}>
            <IssueRow
              task={task}
              members={members}
              childCount={children.length}
              expanded={expanded.has(task._id)}
              onToggleExpand={() => toggleExpand(task._id)}
              onOpen={(t) => setOpenId(t._id)}
              onUpdateStatus={(id, status) => updateTask(id, { status })}
              onDelete={async (t) => {
                if (await confirmDialog(`Delete "${t.title}"?`)) deleteTask(t._id);
              }}
            />
            {expanded.has(task._id) && children.map((c) => <ChildIssueRow key={c._id} task={c} onOpen={(t) => setOpenId(t._id)} />)}
          </div>
        ))}
      </div>

      <IssueDetailDrawer
        task={selectedTask}
        allTasks={tasks}
        members={members}
        sprints={sprints}
        onClose={() => setOpenId(null)}
        onUpdate={async (id, patch) => {
          await updateTask(id, patch);
        }}
        onDelete={async (t) => {
          if (await confirmDialog(`Delete "${t.title}"?`)) {
            deleteTask(t._id);
            setOpenId(null);
          }
        }}
        onAddComment={(taskId, content) => addComment(taskId, content).then(() => undefined)}
        onDeleteComment={(taskId, commentId) => deleteComment(taskId, commentId).then(() => undefined)}
        onCreateSubtask={async (parentId, title) => {
          const parent = tasks.find((t: PmxExecutionTask) => t._id === parentId);
          await createTask({ title, description: title, issueType: "subtask", priority: "medium", parentId, sprintId: parent?.sprintId || undefined });
        }}
        onOpenIssue={(t) => setOpenId(t._id)}
      />
    </div>
  );
}
