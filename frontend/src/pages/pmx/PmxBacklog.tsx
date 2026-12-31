import { useRef, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { usePmxStore } from "@/lib/pmxStore";
import type { PmxExecutionTask, PmxSprint, PmxCreateTaskPayload } from "@/lib/pmxStore";
import { useAuthStore } from "@/lib/authStore";
import { useToast } from "@/components/ui/use-toast";
import { ListChecks, GripVertical } from "lucide-react";
import BacklogToolbar from "./backlog/BacklogToolbar";
import { EMPTY_FILTERS, type FilterState } from "./backlog/FilterPopover";
import SprintSection from "./backlog/SprintSection";
import BacklogSection, { BACKLOG_DROPPABLE_ID } from "./backlog/BacklogSection";
import IssueDetailDrawer from "./backlog/IssueDetailDrawer";
import CreateIssueModal from "./backlog/CreateIssueModal";
import CreateSprintModal from "./backlog/CreateSprintModal";
import { getIssueIcon } from "@/lib/pmxTaskDisplay";
import { midpointRank } from "./backlog/utils";

import { confirmDialog } from "@/lib/dialogs";
function matchesSearch(task: PmxExecutionTask, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return (
    task.key?.toLowerCase().includes(needle) ||
    task.title.toLowerCase().includes(needle) ||
    task.description?.toLowerCase().includes(needle) ||
    task.assignee?.toLowerCase().includes(needle) ||
    task.labels?.some((l) => l.toLowerCase().includes(needle)) ||
    false
  );
}

function matchesFilters(task: PmxExecutionTask, f: FilterState): boolean {
  if (f.status.length && !f.status.includes(task.status)) return false;
  if (f.priority.length && !f.priority.includes(task.priority)) return false;
  if (f.issueType.length && !f.issueType.includes(task.issueType)) return false;
  if (f.assignee.length) {
    const key = task.assigneeUserId || "unassigned";
    if (!f.assignee.includes(key)) return false;
  }
  if (f.reporter.length && !(task.reporterUserId && f.reporter.includes(task.reporterUserId))) return false;
  if (f.sprint.length) {
    const key = task.sprintId || "backlog";
    if (!f.sprint.includes(key)) return false;
  }
  if (f.epic.length && !(task.parentId && f.epic.includes(task.parentId))) return false;
  if (f.labels.length && !f.labels.some((l) => task.labels?.includes(l))) return false;
  if (f.dueBefore) {
    if (!task.dueDate) return false;
    if (new Date(task.dueDate).getTime() > new Date(f.dueBefore).getTime()) return false;
  }
  return true;
}

export default function PmxBacklog() {
  const { tasks, sprints, members, loading, projectId, fetchTasks, fetchSprints, fetchMembers, createTask, createTaskOptimistic, updateTask, deleteTask, addComment, deleteComment, createSprint, updateSprint, startSprint, completeSprint, deleteSprint, runOpsSearch } =
    usePmxStore();
  const { user } = useAuthStore();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [createIssueOpen, setCreateIssueOpen] = useState(false);
  const [createIssueSprintId, setCreateIssueSprintId] = useState<string | null>(null);
  const [sprintModal, setSprintModal] = useState<{ open: boolean; editing: PmxSprint | null }>({ open: false, editing: null });
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [resolvedFromUrl, setResolvedFromUrl] = useState(false);

  useEffect(() => {
    fetchTasks();
    fetchSprints();
    fetchMembers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const selectedKey = searchParams.get("issue");
  const selectedTask = selectedKey ? tasks.find((t) => t.key === selectedKey) : null;

  // Clear a stale/unresolvable ?issue= param once tasks have loaded. The
  // loading flag starts false, so wait until a fetch has actually run;
  // otherwise a shared link (?issue=NEWD-7) was dropped before tasks arrived.
  const tasksFetched = useRef(false);
  useEffect(() => { if (loading.tasks) tasksFetched.current = true; }, [loading.tasks]);
  useEffect(() => {
    if (resolvedFromUrl || loading.tasks || !selectedKey) return;
    if (!tasksFetched.current && !tasks.some((t) => t.key === selectedKey)) return;
    if (!tasks.find((t) => t.key === selectedKey)) {
      const next = new URLSearchParams(searchParams);
      next.delete("issue");
      setSearchParams(next, { replace: true });
    }
    setResolvedFromUrl(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading.tasks, tasks, selectedKey]);

  const openIssue = (task: PmxExecutionTask) => {
    const next = new URLSearchParams(searchParams);
    next.set("issue", task.key || task._id);
    setSearchParams(next);
  };
  const closeDrawer = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("issue");
    setSearchParams(next);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing =
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA" ||
        (document.activeElement as HTMLElement)?.isContentEditable;
      if (typing) return;
      if (e.key === "c" && !selectedTask) {
        e.preventDefault();
        setCreateIssueOpen(true);
      }
      if (e.key === "/") {
        e.preventDefault();
        document.getElementById("backlog-search-input")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedTask]);

  const [queryResults, setQueryResults] = useState<PmxExecutionTask[] | null>(null);
  // Field-operator syntax ("status = done", "priority in (high)") or ORDER BY —
  // a bare word like "in" inside plain text must not switch to JQL.
  const isJql = /\b\w+\s*(!=|>=|<=|=|>|<|~|\s(not\s+)?in\s*\()|\border\s+by\b/i.test(search);

  useEffect(() => {
    if (!isJql) {
      setQueryResults(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const res = await runOpsSearch(search);
      if (!cancelled) setQueryResults(res);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, isJql, runOpsSearch]);

  // A JQL query is matched server-side; only plain text goes through matchesSearch.
  const filteredTasks = useMemo(
    () =>
      isJql && queryResults
        ? queryResults.filter((t) => matchesFilters(t, filters))
        : tasks.filter((t) => matchesSearch(t, search) && matchesFilters(t, filters)),
    [isJql, queryResults, tasks, search, filters]
  );

  const activeSprints = useMemo(() => [...sprints].filter((s) => s.status !== "completed").sort((a, b) => (a.status === "active" ? -1 : 1) - (b.status === "active" ? -1 : 1) || a.order - b.order), [sprints]);

  const backlogTasks = useMemo(
    () => filteredTasks.filter((t) => !t.sprintId || !activeSprints.some((s) => s._id === t.sprintId)),
    [filteredTasks, activeSprints]
  );

  const epics = useMemo(() => tasks.filter((t) => t.issueType === "epic").map((t) => ({ _id: t._id, title: t.title, key: t.key })), [tasks]);
  const allLabels = useMemo(() => Array.from(new Set(tasks.flatMap((t) => t.labels || []))).sort(), [tasks]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } })
  );

  const containerIdFor = (taskId: string): string => {
    const t = tasks.find((x) => x._id === taskId);
    if (!t) return BACKLOG_DROPPABLE_ID;
    if (t.sprintId && activeSprints.some((s) => s._id === t.sprintId)) return `sprint:${t.sprintId}`;
    return BACKLOG_DROPPABLE_ID;
  };

  const tasksInContainer = (containerId: string): PmxExecutionTask[] => {
    const list = containerId === BACKLOG_DROPPABLE_ID ? backlogTasks : filteredTasks.filter((t) => t.sprintId === containerId.replace("sprint:", ""));
    return [...list].filter((t) => !t.parentId).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  };

  const handleDragStart = (e: DragStartEvent) => setActiveDragId(String(e.active.id));

  const handleDragEnd = async (e: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = e;
    if (!over) return;

    const overId = String(over.id);
    const isContainer = overId === BACKLOG_DROPPABLE_ID || overId.startsWith("sprint:");
    const targetContainerId = isContainer ? overId : containerIdFor(overId);
    const targetSprintId = targetContainerId === BACKLOG_DROPPABLE_ID ? null : targetContainerId.replace("sprint:", "");

    const siblings = tasksInContainer(targetContainerId).filter((t) => t._id !== active.id);
    let insertIndex = siblings.length;
    if (!isContainer) {
      const idx = siblings.findIndex((t) => t._id === overId);
      if (idx !== -1) insertIndex = idx;
    }

    const before = insertIndex > 0 ? siblings[insertIndex - 1].rank : null;
    const after = insertIndex < siblings.length ? siblings[insertIndex].rank : null;
    const newRank = midpointRank(before, after);

    const draggedTask = tasks.find((t) => t._id === active.id);
    if (!draggedTask) return;
    if (draggedTask.sprintId === targetSprintId && draggedTask.rank === newRank) return;

    await updateTask(String(active.id), { sprintId: targetSprintId, rank: newRank });
  };

  const activeDragTask = activeDragId ? tasks.find((t) => t._id === activeDragId) : null;

  const handleCreateIssue = async (payload: PmxCreateTaskPayload): Promise<boolean> => {
    const created = await createTask(payload);
    return !!created;
  };

  const handleInlineCreate = async (title: string, sprintId: string | null) => {
    // §1 — quick-create only collects a title; the description is never
    // sent as an empty string (Mongoose's `required: true` on a String path
    // treats "" as unset, so that used to fail PmxExecutionTask validation
    // — see the schema's own pre("validate") fallback for the same guard
    // on every other creation path). Mirroring the title here keeps the
    // created issue's description meaningful, not just "not empty".
    // §8 — optimistic: the issue lands in the list before the server
    // responds, and is rolled back automatically if the request fails.
    await createTaskOptimistic({ title, description: title, issueType: "task", priority: "medium", sprintId: sprintId || undefined });
  };

  const handleCreateSubtask = async (parentId: string, title: string) => {
    const parent = tasks.find((t) => t._id === parentId);
    await createTaskOptimistic({
      title,
      description: title,
      issueType: "subtask",
      priority: "medium",
      parentId,
      sprintId: parent?.sprintId || undefined,
    });
  };

  const handleDeleteIssue = async (task: PmxExecutionTask) => {
    if (!await confirmDialog(`Delete "${task.title}"?`)) return;
    const ok = await deleteTask(task._id);
    if (ok) {
      toast({ title: "Deleted" });
      if (selectedTask?._id === task._id) closeDrawer();
    }
  };

  const handleUpdateTask = async (id: string, patch: Record<string, any>) => {
    await updateTask(id, patch);
  };

  const noWorkAtAll = !loading.tasks && tasks.length === 0;

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="shrink-0 px-5 sm:px-8 pt-6 pb-3">
        <div className="flex items-center gap-2">
          <div className="h-6 w-6 rounded-md bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
            <ListChecks className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Plan</h1>
        </div>
        <p className="text-xs text-muted-foreground mt-1.5 mb-4">Everything to do. Drag work into a sprint when you want to commit to it.</p>

        {!noWorkAtAll && (
          <BacklogToolbar
            search={search}
            onSearchChange={setSearch}
            filters={filters}
            onFiltersChange={setFilters}
            members={members}
            sprints={sprints}
            epics={epics}
            allLabels={allLabels}
            myUserId={user?.uid}
            onCreateIssue={() => {
              setCreateIssueSprintId(null);
              setCreateIssueOpen(true);
            }}
            onCreateSprint={() => setSprintModal({ open: true, editing: null })}
          />
        )}
      </div>

      <div className="flex-1 overflow-y-auto min-h-0 px-5 sm:px-8 pb-10">
        {noWorkAtAll ? (
          <div className="py-16 text-center border border-dashed border-border/40 rounded-lg">
            <p className="text-[13px] font-medium text-foreground">Nothing here yet.</p>
            <p className="text-[12px] text-muted-foreground mt-1">Add your first task to start planning.</p>
            <button
              onClick={() => setCreateIssueOpen(true)}
              className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-semibold text-black transition-colors"
            >
              + Add task
            </button>
          </div>
        ) : (
          <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
            <div className="rounded-lg border border-border/30 overflow-hidden">
              {activeSprints.length === 0 ? (
                <div className="px-3 py-4 text-center border-b border-border/30">
                  <p className="text-[12px] text-muted-foreground">No active sprint.</p>
                  <button onClick={() => setSprintModal({ open: true, editing: null })} className="text-[11.5px] text-sky-400 hover:text-sky-300 transition-colors mt-1">
                    Create sprint
                  </button>
                </div>
              ) : (
                activeSprints.map((sprint) => (
                  <SprintSection
                    key={sprint._id}
                    sprint={sprint}
                    tasks={filteredTasks.filter((t) => t.sprintId === sprint._id)}
                    members={members}
                    onOpenIssue={openIssue}
                    onDeleteIssue={handleDeleteIssue}
                    onUpdateStatus={(id, status) => handleUpdateTask(id, { status })}
                    onCreateIssue={(title) => handleInlineCreate(title, sprint._id)}
                    onStart={async () => {
                      const res = await startSprint(sprint._id);
                      if (res?.warning) toast({ title: "Sprint started", description: res.warning });
                    }}
                    onComplete={async () => {
                      const incomplete = filteredTasks.filter((t) => t.sprintId === sprint._id && t.status !== "done");
                      const moveTo = incomplete.length > 0 ? (await confirmDialog({
                        title: `${incomplete.length} unfinished issue${incomplete.length === 1 ? "" : "s"} — move to the Backlog?`,
                        description: "Otherwise they stay assigned to this completed sprint.",
                        confirmLabel: "Move to Backlog",
                        cancelLabel: "Leave them",
                      }) ? "backlog" : undefined) : undefined;
                      await completeSprint(sprint._id, moveTo);
                    }}
                    onEdit={() => setSprintModal({ open: true, editing: sprint })}
                    onDelete={async () => {
                      if (!await confirmDialog(`Delete "${sprint.name}"? Its issues move back to the Backlog.`)) return;
                      await deleteSprint(sprint._id);
                    }}
                  />
                ))
              )}

              <BacklogSection
                tasks={backlogTasks}
                members={members}
                onOpenIssue={openIssue}
                onDeleteIssue={handleDeleteIssue}
                onUpdateStatus={(id, status) => handleUpdateTask(id, { status })}
                onCreateIssue={(title) => handleInlineCreate(title, null)}
                filtering={filteredTasks.length !== tasks.length}
              />
            </div>
          </DndContext>
        )}
      </div>

      <DragOverlay>
        {activeDragTask && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-sky-500/40 bg-card shadow-2xl">
            <GripVertical className="h-3.5 w-3.5 text-muted-foreground/40" />
            {getIssueIcon(activeDragTask)}
            <span className="text-[11px] font-mono text-muted-foreground">{activeDragTask.key}</span>
            <span className="text-[12.5px] text-foreground truncate max-w-[240px]">{activeDragTask.title}</span>
          </div>
        )}
      </DragOverlay>

      <IssueDetailDrawer
        task={selectedTask || null}
        allTasks={tasks}
        members={members}
        sprints={sprints}
        onClose={closeDrawer}
        onUpdate={handleUpdateTask}
        onDelete={handleDeleteIssue}
        onAddComment={(taskId, content) => addComment(taskId, content).then(() => undefined)}
        onDeleteComment={(taskId, commentId) => deleteComment(taskId, commentId).then(() => undefined)}
        onCreateSubtask={handleCreateSubtask}
        onOpenIssue={openIssue}
      />

      <CreateIssueModal
        open={createIssueOpen}
        onClose={() => setCreateIssueOpen(false)}
        members={members}
        sprints={sprints}
        defaultSprintId={createIssueSprintId}
        onCreate={handleCreateIssue}
      />

      <CreateSprintModal
        open={sprintModal.open}
        editingSprint={sprintModal.editing}
        onClose={() => setSprintModal({ open: false, editing: null })}
        onSave={async (payload) => {
          if (sprintModal.editing) {
            const res = await updateSprint(sprintModal.editing._id, payload);
            return !!res;
          }
          const res = await createSprint(payload);
          return !!res;
        }}
      />
    </div>
  );
}
