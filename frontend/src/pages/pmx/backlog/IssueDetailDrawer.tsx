import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Trash2,
  Check,
  CheckCircle2,
  Circle,
  ArrowRightLeft,
  Copy,
  ArrowRight,
  LayoutTemplate,
  Sliders,
  GitBranch,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePmxStore, type PmxExecutionTask, type PmxSprint, type PmxWorkspaceMember } from "@/lib/pmxStore";
import { getIssueIcon } from "@/lib/pmxTaskDisplay";
import CommentsPanel from "./CommentsPanel";
import ActivityFeed from "./ActivityFeed";
import InlineCreateRow from "./InlineCreateRow";
import { PRIORITY_META, PRIORITY_ORDER, STATUS_META, formatDateTime } from "./utils";
import { AssigneePicker } from "@/components/pmx/AssigneePicker";
import LinkedContextPanel from "./LinkedContextPanel";
import ChecklistsSection from "./ChecklistsSection";
import AttachmentsSection from "./AttachmentsSection";
import IssueLinksSection from "./IssueLinksSection";
import WatchersSection from "./WatchersSection";
import CloneMoveModal from "./CloneMoveModal";
import TaskTemplateModal from "./TaskTemplateModal";
import CustomFieldsSection from "./CustomFieldsSection";
import CustomFieldsManagerModal from "./CustomFieldsManagerModal";
import TimeTrackingSection from "./TimeTrackingSection";
import WorkflowManagerModal from "./WorkflowManagerModal";
import FixVersionSection from "./FixVersionSection";

interface IssueDetailDrawerProps {
  task: PmxExecutionTask | null;
  allTasks: PmxExecutionTask[];
  members: PmxWorkspaceMember[];
  sprints: PmxSprint[];
  onClose: () => void;
  onUpdate: (id: string, patch: Record<string, any>) => Promise<void>;
  onDelete: (task: PmxExecutionTask) => void;
  onAddComment: (taskId: string, content: string) => Promise<void>;
  onDeleteComment: (taskId: string, commentId: string) => Promise<void>;
  onCreateSubtask: (parentId: string, title: string) => Promise<void>;
  onOpenIssue: (task: PmxExecutionTask) => void;
  /**
   * When false, the status selector is rendered as read-only and the user
   * sees a tooltip explaining why. Defaults to true for backwards compat
   * with any callsite that doesn't pass the prop (e.g. Backlog drawer).
   */
  canMoveStatus?: boolean;
}

export default function IssueDetailDrawer({
  task,
  allTasks,
  members,
  sprints,
  onClose,
  onUpdate,
  onDelete,
  onAddComment,
  onDeleteComment,
  onCreateSubtask,
  onOpenIssue,
  canMoveStatus = true,
}: IssueDetailDrawerProps) {
  const [titleDraft, setTitleDraft] = useState("");
  const [editingTitle, setEditingTitle] = useState(false);
  const [descDraft, setDescDraft] = useState("");
  const [editingDesc, setEditingDesc] = useState(false);
  const [cloneModalOpen, setCloneModalOpen] = useState(false);
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [customFieldsModalOpen, setCustomFieldsModalOpen] = useState(false);
  const [workflowModalOpen, setWorkflowModalOpen] = useState(false);
  // Local pending team selection — updated immediately when the user picks
  // a team so AssigneePicker filters to that team's members right away,
  // without waiting for the server round-trip to update task.teamId.
  const [pendingTeamId, setPendingTeamId] = useState<string | null | undefined>(undefined);
  const { crossTeamDependencies, teams, customStatuses: statuses, customFields, fetchCustomStatuses: fetchStatuses, fetchWorkflows, fetchCustomFields, fetchReleases } = usePmxStore();

  // Tasks created before custom statuses existed carry only `status`; show the
  // matching custom status (by category) rather than a blank select.
  const statusSelectValue = (() => {
    if (!task || statuses.length === 0) return task?.statusId || task?.status;
    if (task.statusId && statuses.some((s) => s._id === task.statusId)) return task.statusId;
    const category = task.status === "review" ? "in_progress" : task.status;
    const inCategory = statuses.filter((s) => s.category === category).sort((a, b) => a.order - b.order);
    return (inCategory.find((s) => s.isDefault) ?? inCategory[0])?._id ?? task.statusId ?? task.status;
  })();

  useEffect(() => {
    fetchStatuses();
    fetchWorkflows();
    fetchCustomFields();
    fetchReleases();
  }, [fetchStatuses, fetchWorkflows, fetchCustomFields, fetchReleases]);

  // Reset pending team whenever the drawer opens a different task
  useEffect(() => {
    setTitleDraft(task?.title || "");
    setDescDraft(task?.description || "");
    setEditingTitle(false);
    setEditingDesc(false);
    setPendingTeamId(undefined);
  }, [task?._id]);

  useEffect(() => {
    if (!task) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !editingTitle && !editingDesc) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [task, editingTitle, editingDesc, onClose]);

  if (!task) return null;

  const subtasks = allTasks.filter((t) => t.parentId === task._id);
  const parent = task.parentId ? allTasks.find((t) => t._id === task.parentId) : null;
  const waitingOn = (task.dependencyTaskIds || [])
    .map((id) => crossTeamDependencies.find((d) => d.taskId === id))
    .find((d) => !!d && d.status !== "done");

  // The team shown to the user — pendingTeamId is set the instant they pick
  // a new team so the assignee list updates immediately without waiting for
  // the server. undefined means "no local override yet, use the saved value".
  const effectiveTeamId = pendingTeamId !== undefined ? (pendingTeamId ?? undefined) : (task.teamId ?? undefined);

  const commitTitle = () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== task.title) onUpdate(task._id, { title: trimmed });
    else setTitleDraft(task.title);
  };

  const commitDesc = () => {
    setEditingDesc(false);
    if (descDraft !== task.description) onUpdate(task._id, { description: descDraft });
  };

  return createPortal(
    <AnimatePresence>
      {task && (
        <div className="fixed inset-0 z-50 flex items-center justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
          />
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 220 }}
            className="w-[460px] max-w-full h-full max-h-screen bg-card border-l border-border flex flex-col relative z-10"
          >
            <div className="shrink-0 flex items-center justify-between border-b border-border/50 px-5 py-3.5">
              <div className="flex items-center gap-2 min-w-0">
                {getIssueIcon(task)}
                <span className="text-[11px] font-mono text-muted-foreground">{task.key}</span>
                {parent && (
                  <button
                    onClick={() => onOpenIssue(parent)}
                    className="text-[11px] text-sky-400 hover:text-sky-300 truncate transition-colors"
                  >
                    in {parent.key}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => setCustomFieldsModalOpen(true)}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-sky-400 hover:bg-muted/40 transition-colors"
                  title="Configure custom fields"
                >
                  <Sliders className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setWorkflowModalOpen(true)}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-sky-400 hover:bg-muted/40 transition-colors"
                  title="Configure workflows & statuses"
                >
                  <GitBranch className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setCloneModalOpen(true)}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-sky-400 hover:bg-muted/40 transition-colors"
                  title="Clone issue"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setMoveModalOpen(true)}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-sky-400 hover:bg-muted/40 transition-colors"
                  title="Move to another workspace"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setTemplateModalOpen(true)}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-sky-400 hover:bg-muted/40 transition-colors"
                  title="Task templates"
                >
                  <LayoutTemplate className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => onDelete(task)}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors"
                  title="Delete task"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <button onClick={onClose} className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin px-5 py-4 space-y-5">
              {editingTitle ? (
                <div className="flex items-center gap-1.5">
                  <input
                    autoFocus
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitTitle();
                      if (e.key === "Escape") {
                        setEditingTitle(false);
                        setTitleDraft(task.title);
                      }
                    }}
                    className="flex-1 text-[15px] font-semibold bg-background border border-sky-500/40 rounded-lg px-2.5 py-1.5 text-foreground outline-none"
                  />
                  <button onClick={commitTitle} className="p-1.5 rounded text-emerald-400 hover:bg-muted/30">
                    <Check className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <h2
                  onClick={() => setEditingTitle(true)}
                  className="text-[15px] font-semibold text-foreground leading-snug cursor-text hover:bg-muted/10 -mx-1 px-1 rounded transition-colors"
                >
                  {task.title}
                </h2>
              )}

              {(waitingOn || task.handoffStatus === "ready_for_next") && (
                <div className={cn(
                  "flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-md w-fit",
                  waitingOn ? "text-amber-400 bg-amber-500/10" : "text-sky-400 bg-sky-500/10"
                )}>
                  <ArrowRightLeft className="h-3 w-3 shrink-0" />
                  <span>{waitingOn ? `Waiting on ${waitingOn.teamName} — "${waitingOn.title}" (${waitingOn.status})` : "Ready to hand off to the next team"}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Field label="Status">
                  {canMoveStatus ? (
                    <Select
                      value={statusSelectValue}
                      onValueChange={(v) => {
                        const matchedCustom = statuses.find((s) => s._id === v || s.name === v);
                        if (matchedCustom) {
                          onUpdate(task._id, {
                            status: matchedCustom.category,
                            statusId: matchedCustom._id,
                            ...(matchedCustom.category === "done" && !task.resolution ? { resolution: "Done" } : {}),
                          });
                        } else {
                          onUpdate(task._id, {
                            status: v,
                            ...(v === "done" && !task.resolution ? { resolution: "Done" } : {}),
                          });
                        }
                      }}
                    >
                      <SelectTrigger className="h-8 text-[12px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {statuses.length > 0 ? (
                          statuses.map((s) => (
                            <SelectItem key={s._id} value={s._id} className="text-xs">
                              <div className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color || "#38bdf8" }} />
                                <span>{s.name}</span>
                                {/* Only show the category when the name doesn't already say it ("QA" → in review). */}
                                {s.name.toLowerCase() !== s.category.replace("_", " ") && (
                                  <span className="text-[10px] text-muted-foreground uppercase">({s.category.replace("_", " ")})</span>
                                )}
                              </div>
                            </SelectItem>
                          ))
                        ) : (
                          Object.keys(STATUS_META).map((s) => (
                            <SelectItem key={s} value={s} className="text-xs">
                              {STATUS_META[s].label}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                  ) : (
                    // Read-only status badge — same visual weight as the
                    // select but not interactive. Title gives a tooltip
                    // without adding visual noise to the card.
                    <div
                      title="Only the assignee or an admin can change this task's status"
                      className="h-8 flex items-center px-2.5 rounded-lg border border-border/50 bg-muted/20 text-[12px] text-muted-foreground cursor-default select-none"
                    >
                      {statuses.find((s) => s._id === task.statusId)?.name ?? STATUS_META[task.status]?.label ?? task.status}
                    </div>
                  )}
                </Field>
                {(task.status === "done" || statuses.find((s) => s._id === task.statusId)?.category === "done") ? (
                  <Field label="Resolution">
                    <Select
                      value={task.resolution || "Done"}
                      onValueChange={(res) => onUpdate(task._id, { resolution: res })}
                    >
                      <SelectTrigger className="h-8 text-[12px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Done" className="text-xs">Done</SelectItem>
                        <SelectItem value="Fixed" className="text-xs">Fixed</SelectItem>
                        <SelectItem value="Won't Fix" className="text-xs">Won't Fix</SelectItem>
                        <SelectItem value="Duplicate" className="text-xs">Duplicate</SelectItem>
                        <SelectItem value="Cannot Reproduce" className="text-xs">Cannot Reproduce</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                ) : (
                  <Field label="Priority">
                    <Select value={task.priority} onValueChange={(v) => onUpdate(task._id, { priority: v })}>
                      <SelectTrigger className="h-8 text-[12px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PRIORITY_ORDER.map((p) => (
                          <SelectItem key={p} value={p} className="text-xs">
                            {PRIORITY_META[p].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
                {(task.status === "done" || statuses.find((s) => s._id === task.statusId)?.category === "done") && (
                  <Field label="Priority">
                    <Select value={task.priority} onValueChange={(v) => onUpdate(task._id, { priority: v })}>
                      <SelectTrigger className="h-8 text-[12px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PRIORITY_ORDER.map((p) => (
                          <SelectItem key={p} value={p} className="text-xs">
                            {PRIORITY_META[p].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
                <Field label="Assignee">
                  <AssigneePicker
                    value={task.assigneeUserId}
                    teamId={effectiveTeamId}
                    department={task.department}
                    onChange={(userId) => onUpdate(task._id, { assigneeUserId: userId ?? null })}
                  />
                </Field>
                <Field label="Sprint">
                  <Select
                    value={task.sprintId || "backlog"}
                    onValueChange={(v) => onUpdate(task._id, { sprintId: v === "backlog" ? null : v })}
                  >
                    <SelectTrigger className="h-8 text-[12px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="backlog" className="text-xs">
                        Backlog
                      </SelectItem>
                      {sprints
                        .filter((s) => s.status !== "completed")
                        .map((s) => (
                          <SelectItem key={s._id} value={s._id} className="text-xs">
                            {s.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Story points">
                  <input
                    type="number"
                    min={0}
                    value={task.storyPoints ?? ""}
                    onChange={(e) => onUpdate(task._id, { storyPoints: e.target.value ? Number(e.target.value) : undefined })}
                    className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-[12px] text-foreground outline-none"
                  />
                </Field>
                <Field label="Due date">
                  <input
                    type="date"
                    value={task.dueDate ? task.dueDate.slice(0, 10) : ""}
                    onChange={(e) => onUpdate(task._id, { dueDate: e.target.value || null })}
                    className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-[12px] text-foreground outline-none"
                  />
                </Field>
                <Field label="Repeat">
                  <Select
                    value={
                      (task.recurrence?.rule as string) === "custom_weekdays"
                        ? "weekdays"
                        : task.recurrence?.rule || "none"
                    }
                    onValueChange={(v) => {
                      onUpdate(task._id, {
                        recurrence: v === "none" ? null : { rule: v },
                      });
                    }}
                  >
                    <SelectTrigger className="h-8 text-[12px]">
                      <SelectValue placeholder="Does not repeat" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" className="text-xs">
                        Does not repeat
                      </SelectItem>
                      <SelectItem value="daily" className="text-xs">
                        Daily
                      </SelectItem>
                      <SelectItem value="weekly" className="text-xs">
                        Weekly
                      </SelectItem>
                      <SelectItem value="monthly" className="text-xs">
                        Monthly
                      </SelectItem>
                      <SelectItem value="weekdays" className="text-xs">
                        Weekdays (Mon-Fri)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                {teams.length > 0 && (
                  <Field label="Team">
                    <Select
                      value={effectiveTeamId || "none"}
                      onValueChange={(v) => {
                        const newTeamId = v === "none" ? null : v;
                        // Update local state immediately so AssigneePicker
                        // filters to this team's members without waiting for
                        // the server round-trip to complete.
                        setPendingTeamId(newTeamId);
                        onUpdate(task._id, { teamId: newTeamId });
                      }}
                    >
                      <SelectTrigger className="h-8 text-[12px]">
                        <SelectValue placeholder="No team" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none" className="text-xs">
                          No team
                        </SelectItem>
                        {teams.map((t) => (
                          <SelectItem key={t._id} value={t._id} className="text-xs">
                            {t.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              </div>

              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">Description</p>
                {editingDesc ? (
                  <div className="space-y-1.5">
                    <textarea
                      autoFocus
                      value={descDraft}
                      onChange={(e) => setDescDraft(e.target.value)}
                      rows={5}
                      className="w-full bg-background border border-sky-500/40 rounded-lg px-2.5 py-2 text-[12.5px] text-foreground outline-none resize-none"
                    />
                    <div className="flex items-center gap-2">
                      <button onClick={commitDesc} className="px-2.5 py-1 rounded-md bg-sky-500 hover:bg-sky-400 text-[11px] font-semibold text-black">
                        Save
                      </button>
                      <button
                        onClick={() => {
                          setEditingDesc(false);
                          setDescDraft(task.description || "");
                        }}
                        className="px-2.5 py-1 rounded-md border border-border/40 text-[11px] text-muted-foreground"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p
                    onClick={() => setEditingDesc(true)}
                    className="text-[12.5px] text-foreground/80 leading-relaxed whitespace-pre-wrap cursor-text hover:bg-muted/10 -mx-1 px-1 py-1 rounded transition-colors min-h-[1.5em]"
                  >
                    {task.description || <span className="text-muted-foreground/50">Add a description…</span>}
                  </p>
                )}
              </div>

              {task.issueType !== "subtask" && (
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">
                    Subtasks {subtasks.length > 0 && `· ${subtasks.filter((s) => s.status === "done").length}/${subtasks.length}`}
                  </p>
                  <div className="rounded-lg border border-border/30">
                    {subtasks.map((s) => (
                      <button
                        key={s._id}
                        onClick={() => onOpenIssue(s)}
                        className="w-full flex items-center gap-2 px-2.5 py-2 border-b border-border/20 last:border-0 hover:bg-muted/10 transition-colors text-left"
                      >
                        {s.status === "done" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <Circle className="h-3.5 w-3.5 text-muted-foreground/40 shrink-0" />
                        )}
                        <span className="text-[12px] text-foreground/85 truncate flex-1 min-w-0">{s.title}</span>
                      </button>
                    ))}
                    <InlineCreateRow onCreate={(title) => onCreateSubtask(task._id, title)} />
                  </div>
                </div>
              )}

              <FixVersionSection task={task} onUpdate={onUpdate} />

              <TimeTrackingSection task={task} onUpdate={onUpdate} />

              <CustomFieldsSection task={task} onUpdate={onUpdate} />

              <ChecklistsSection
                task={task}
                members={members}
                onUpdateChecklists={(checklists) => onUpdate(task._id, { checklists })}
              />

              <AttachmentsSection task={task} onUpdate={onUpdate} />

              <IssueLinksSection task={task} allTasks={allTasks} onOpenIssue={onOpenIssue} />

              <WatchersSection task={task} members={members} />

              <LinkedContextPanel task={task} />

              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">Activity</p>
                <ActivityFeed taskId={task._id} />
              </div>

              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">Comments</p>
                <CommentsPanel
                  comments={task.comments || []}
                  members={members}
                  onAdd={(content) => onAddComment(task._id, content)}
                  onDelete={(commentId) => onDeleteComment(task._id, commentId)}
                />
              </div>

              <p className="text-[10px] text-muted-foreground/50 pt-2 border-t border-border/20">
                Created {formatDateTime(task.createdAt)} · Updated {formatDateTime(task.updatedAt)}
              </p>
            </div>
          </motion.div>

          <CloneMoveModal
            task={task}
            mode="clone"
            isOpen={cloneModalOpen}
            onClose={() => setCloneModalOpen(false)}
            onSuccess={() => {
              usePmxStore.getState().fetchTasks();
            }}
          />

          <CloneMoveModal
            task={task}
            mode="move"
            isOpen={moveModalOpen}
            onClose={() => setMoveModalOpen(false)}
            onSuccess={() => {
              onClose();
              usePmxStore.getState().fetchTasks();
            }}
          />

          <TaskTemplateModal
            task={task}
            isOpen={templateModalOpen}
            onClose={() => setTemplateModalOpen(false)}
            onApply={async (patch) => {
              await onUpdate(task._id, patch);
            }}
          />

          <CustomFieldsManagerModal
            isOpen={customFieldsModalOpen}
            onClose={() => setCustomFieldsModalOpen(false)}
          />

          <WorkflowManagerModal
            isOpen={workflowModalOpen}
            onClose={() => setWorkflowModalOpen(false)}
          />
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">{label}</label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
