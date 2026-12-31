import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { X, Trash2, ExternalLink, ShieldAlert, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PmxExecutionTask, PmxMilestone, PmxSprint, PmxWorkspaceMember } from "@/lib/pmxStore";
import { computeMilestoneHealth, MILESTONE_STATUS_STYLES, getDirectBlockers, wouldCreateCycle } from "@/lib/pmxTimelineHealth";
import { tasksForMilestone, sprintForTask } from "./timelineUtils";

import { promptDialog } from "@/lib/dialogs";
export type DrawerTarget = { type: "milestone"; id: string } | { type: "task"; id: string } | null;

interface TimelineDetailDrawerProps {
  target: DrawerTarget;
  milestones: PmxMilestone[];
  tasks: PmxExecutionTask[];
  members: PmxWorkspaceMember[];
  sprints: PmxSprint[];
  onClose: () => void;
  onUpdateTask: (id: string, patch: Record<string, any>) => Promise<void>;
  onUpdateMilestone: (id: string, patch: Record<string, any>) => Promise<void>;
  onDeleteMilestone: (m: PmxMilestone) => void;
  onOpenMilestone: (m: PmxMilestone) => void;
  onOpenTask: (t: PmxExecutionTask) => void;
}

export default function TimelineDetailDrawer({
  target,
  milestones,
  tasks,
  members,
  sprints,
  onClose,
  onUpdateTask,
  onUpdateMilestone,
  onDeleteMilestone,
  onOpenMilestone,
  onOpenTask,
}: TimelineDetailDrawerProps) {
  const navigate = useNavigate();
  const [depSearch, setDepSearch] = useState("");

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, onClose]);

  useEffect(() => setDepSearch(""), [target]);

  const milestone = target?.type === "milestone" ? milestones.find((m) => m._id === target.id) : null;
  const task = target?.type === "task" ? tasks.find((t) => t._id === target.id) : null;

  const open = !!milestone || !!task;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-end">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 220 }}
            className="w-[440px] max-w-full h-full max-h-screen bg-card border-l border-border flex flex-col relative z-10"
          >
            {milestone && (
              <MilestoneDetail
                milestone={milestone}
                tasks={tasksForMilestone(milestone, tasks)}
                allTasks={tasks}
                members={members}
                onClose={onClose}
                onUpdate={onUpdateMilestone}
                onDelete={onDeleteMilestone}
                onOpenTask={onOpenTask}
              />
            )}
            {task && (
              <TaskDetail
                task={task}
                allTasks={tasks}
                milestones={milestones}
                members={members}
                sprints={sprints}
                onClose={onClose}
                onUpdate={onUpdateTask}
                onOpenMilestone={(id) => {
                  const m = milestones.find((x) => x._id === id);
                  if (m) onOpenMilestone(m);
                }}
                onOpenTask={onOpenTask}
                onOpenInBacklog={() => navigate(`/pmx/ops/backlog?issue=${task.key || task._id}`)}
                depSearch={depSearch}
                setDepSearch={setDepSearch}
              />
            )}
          </motion.div>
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

function MilestoneDetail({
  milestone,
  tasks,
  allTasks,
  members,
  onClose,
  onUpdate,
  onDelete,
  onOpenTask,
}: {
  milestone: PmxMilestone;
  tasks: PmxExecutionTask[];
  allTasks: PmxExecutionTask[];
  members: PmxWorkspaceMember[];
  onClose: () => void;
  onUpdate: (id: string, patch: Record<string, any>) => Promise<void>;
  onDelete: (m: PmxMilestone) => void;
  onOpenTask: (t: PmxExecutionTask) => void;
}) {
  const health = computeMilestoneHealth(milestone, tasks, allTasks);
  const style = MILESTONE_STATUS_STYLES[health.status];

  return (
    <>
      <div className="shrink-0 flex items-center justify-between border-b border-border/50 px-5 py-3.5">
        <span className="text-[11px] font-mono text-muted-foreground uppercase">Milestone</span>
        <div className="flex items-center gap-1">
          <button onClick={() => onDelete(milestone)} className="p-1.5 rounded-md text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button onClick={onClose} className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin px-5 py-4 space-y-5">
        <h2 className="text-[15px] font-semibold text-foreground leading-snug">{milestone.name}</h2>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <span className={cn("flex items-center gap-1.5 text-[12.5px] font-medium", style.text)}>
              <span className={cn("h-2 w-2 rounded-full", style.dot)} />
              {health.status}
            </span>
          </Field>
          <Field label="Progress">
            <span className="text-[12.5px] font-medium text-foreground">{health.progressPct}% ({health.doneCount}/{health.totalCount})</span>
          </Field>
          <Field label="Owner">
            <Select value={milestone.ownerUserId || "unassigned"} onValueChange={(v) => onUpdate(milestone._id, { ownerUserId: v === "unassigned" ? null : v })}>
              <SelectTrigger className="h-8 text-[12px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unassigned" className="text-xs">Unassigned</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.userId} value={m.userId} className="text-xs">{m.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Start date">
            <input
              type="date"
              defaultValue={milestone.startDate ? milestone.startDate.slice(0, 10) : ""}
              onBlur={(e) => onUpdate(milestone._id, { startDate: e.target.value || null })}
              className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-[12px] text-foreground outline-none"
            />
          </Field>
          <Field label="Target date">
            <input
              type="date"
              defaultValue={milestone.targetDate ? milestone.targetDate.slice(0, 10) : ""}
              onBlur={(e) => onUpdate(milestone._id, { targetDate: e.target.value || null })}
              className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-[12px] text-foreground outline-none"
            />
          </Field>
        </div>

        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">Description</p>
          <textarea
            defaultValue={milestone.description || ""}
            onBlur={(e) => onUpdate(milestone._id, { description: e.target.value })}
            rows={3}
            placeholder="Add a description…"
            className="w-full bg-background border border-border/40 focus:border-sky-500/40 rounded-lg px-2.5 py-2 text-[12.5px] text-foreground outline-none resize-none placeholder:text-muted-foreground/50"
          />
        </div>

        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">
            Work items {tasks.length > 0 && `· ${tasks.length}`}
          </p>
          {tasks.length === 0 ? (
            <p className="text-[12px] text-muted-foreground/60">No work items linked yet.</p>
          ) : (
            <div className="rounded-lg border border-border/30">
              {tasks.map((t) => (
                <button key={t._id} onClick={() => onOpenTask(t)} className="w-full flex items-center gap-2 px-2.5 py-2 border-b border-border/20 last:border-0 hover:bg-muted/10 transition-colors text-left">
                  <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", t.status === "done" ? "bg-emerald-400" : t.isBlocked ? "bg-red-400" : "bg-muted-foreground/40")} />
                  <span className="text-[12px] text-foreground/85 truncate flex-1 min-w-0">{t.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function TaskDetail({
  task,
  allTasks,
  milestones,
  members,
  sprints,
  onClose,
  onUpdate,
  onOpenMilestone,
  onOpenTask,
  onOpenInBacklog,
  depSearch,
  setDepSearch,
}: {
  task: PmxExecutionTask;
  allTasks: PmxExecutionTask[];
  milestones: PmxMilestone[];
  members: PmxWorkspaceMember[];
  sprints: PmxSprint[];
  onClose: () => void;
  onUpdate: (id: string, patch: Record<string, any>) => Promise<void>;
  onOpenMilestone: (id: string) => void;
  onOpenTask: (t: PmxExecutionTask) => void;
  onOpenInBacklog: () => void;
  depSearch: string;
  setDepSearch: (v: string) => void;
}) {
  const blockers = getDirectBlockers(task, allTasks);
  const sprint = sprintForTask(task, sprints);
  const dependencyTasks = (task.dependencyTaskIds || []).map((id) => allTasks.find((t) => t._id === id)).filter((t): t is PmxExecutionTask => !!t);

  const candidates = allTasks.filter(
    (t) =>
      t._id !== task._id &&
      !task.dependencyTaskIds?.includes(t._id) &&
      !wouldCreateCycle(task._id, t._id, allTasks) &&
      depSearch.trim() &&
      t.title.toLowerCase().includes(depSearch.trim().toLowerCase())
  ).slice(0, 6);

  const addDependency = (depId: string) => {
    onUpdate(task._id, { dependencyTaskIds: [...(task.dependencyTaskIds || []), depId] });
    setDepSearch("");
  };
  const removeDependency = (depId: string) => {
    onUpdate(task._id, { dependencyTaskIds: (task.dependencyTaskIds || []).filter((id) => id !== depId) });
  };

  return (
    <>
      <div className="shrink-0 flex items-center justify-between border-b border-border/50 px-5 py-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-mono text-muted-foreground">{task.key || "Work item"}</span>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={onOpenInBacklog} className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors" title="Open in Backlog">
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
          <button onClick={onClose} className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin px-5 py-4 space-y-5">
        <h2 className="text-[15px] font-semibold text-foreground leading-snug">{task.title}</h2>

        {task.isBlocked && (
          <div className="rounded-lg border border-red-500/25 bg-red-500/[0.05] px-3 py-2.5 flex items-start gap-2">
            <ShieldAlert className="h-3.5 w-3.5 text-red-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-red-400">Blocked</p>
              {task.blockedReason && <p className="text-[11.5px] text-muted-foreground/80 mt-0.5">{task.blockedReason}</p>}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Milestone">
            <Select value={task.milestoneId || "none"} onValueChange={(v) => onUpdate(task._id, { milestoneId: v === "none" ? null : v })}>
              <SelectTrigger className="h-8 text-[12px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none" className="text-xs">None</SelectItem>
                {milestones.map((m) => (
                  <SelectItem key={m._id} value={m._id} className="text-xs">{m.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Sprint">
            {sprint ? (
              <button onClick={() => onOpenTask(task)} className="text-[12px] text-sky-400 hover:text-sky-300 transition-colors">{sprint.name} →</button>
            ) : (
              <span className="text-[12px] text-muted-foreground/60">Backlog</span>
            )}
          </Field>
          <Field label="Start date">
            <input
              type="date"
              defaultValue={task.startDate ? task.startDate.slice(0, 10) : ""}
              onBlur={(e) => onUpdate(task._id, { startDate: e.target.value || null })}
              className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-[12px] text-foreground outline-none"
            />
          </Field>
          <Field label="Due date">
            <input
              type="date"
              defaultValue={task.dueDate ? task.dueDate.slice(0, 10) : ""}
              onBlur={(e) => onUpdate(task._id, { dueDate: e.target.value || null })}
              className="w-full h-8 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-[12px] text-foreground outline-none"
            />
          </Field>
        </div>

        <button
          onClick={async () => {
            if (task.isBlocked) return onUpdate(task._id, { isBlocked: false, blockedReason: "" });
            const reason = await promptDialog({ title: "Mark as blocked", label: "Waiting for", placeholder: "e.g. API keys from the client", confirmLabel: "Mark blocked" });
            if (reason === null) return;
            onUpdate(task._id, { isBlocked: true, blockedReason: reason.trim() });
          }}
          className={cn(
            "w-full text-[11.5px] font-medium rounded-lg px-3 py-2 border transition-colors",
            task.isBlocked ? "border-border/40 text-muted-foreground hover:text-foreground" : "border-red-500/25 text-red-400 hover:bg-red-500/10"
          )}
        >
          {task.isBlocked ? "Clear blocked" : "Mark blocked"}
        </button>

        {blockers.length > 0 && (
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">⚠ Waiting on</p>
            <div className="space-y-1">
              {blockers.map((b) => (
                <button key={b._id} onClick={() => onOpenTask(b)} className="w-full text-left text-[12px] text-foreground/85 hover:text-sky-400 transition-colors">
                  {b.title} <span className="text-muted-foreground/60">({b.status})</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">Dependencies</p>
          {dependencyTasks.length > 0 && (
            <div className="space-y-1 mb-2">
              {dependencyTasks.map((d) => (
                <div key={d._id} className="flex items-center gap-2">
                  <button onClick={() => onOpenTask(d)} className="text-[12px] text-foreground/85 hover:text-sky-400 transition-colors truncate flex-1 min-w-0 text-left">
                    {d.status === "done" ? "✓" : "○"} {d.title}
                  </button>
                  <button onClick={() => removeDependency(d._id)} className="text-[10.5px] text-muted-foreground/60 hover:text-red-400 transition-colors shrink-0">
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="relative">
            <input
              value={depSearch}
              onChange={(e) => setDepSearch(e.target.value)}
              placeholder="Search tasks to add a dependency…"
              className="w-full h-8 bg-background border border-border/40 focus:border-sky-500/40 rounded-lg pl-2.5 pr-7 text-[12px] text-foreground outline-none placeholder:text-muted-foreground/50"
            />
            <Plus className="absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/40" />
            {candidates.length > 0 && (
              <div className="absolute z-10 mt-1 w-full rounded-lg border border-border/40 bg-card shadow-xl max-h-40 overflow-y-auto">
                {candidates.map((c) => (
                  <button key={c._id} onClick={() => addDependency(c._id)} className="w-full text-left px-2.5 py-1.5 text-[12px] text-foreground/85 hover:bg-muted/20 transition-colors">
                    {c.title}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

      </div>
    </>
  );
}
