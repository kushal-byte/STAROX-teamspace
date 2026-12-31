import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Hourglass, Play } from "lucide-react";
import { usePmxStore, type PmxExecutionTask } from "@/lib/pmxStore";
import { useAuthStore } from "@/lib/authStore";
import { canManageTeamWork, canMoveTask } from "@/lib/pmxPermissions";
import { dueDay, dueLabel, localDay, planToday } from "@/lib/quickBar";
import { useOpsProgress, type OpsProgress } from "@/lib/opsProgress";
import { Badges, DailyGoal, LastWeek, LevelBar } from "@/components/pmx/ProgressRail";
import { confirmDialog } from "@/lib/dialogs";
import { cn } from "@/lib/utils";
import IssueDetailDrawer from "../backlog/IssueDetailDrawer";
import QuickBar from "./QuickBar";
import { useTaskMoves } from "./useTaskMoves";

const EXAMPLES = ["Write the launch email friday", "/bug Checkout fails on Safari !high", "Call Priya tomorrow #sales"];
const LIST_LIMIT = 6;

function greeting(hour: number): string {
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function Meta({ task, today }: { task: PmxExecutionTask; today: string }) {
  const due = dueLabel(dueDay(task), today);
  const near = due?.text === "Today" || due?.text === "Tomorrow";
  return (
    <span className="flex flex-wrap items-center gap-x-3 text-[12.5px] text-muted-foreground">
      {task.key && <span className="tabular-nums">{task.key}</span>}
      {task.issueType === "bug" && <span>Bug</span>}
      {(task.priority === "highest" || task.priority === "high") && (
        <span className="font-medium text-amber-700 dark:text-amber-400">{task.priority === "highest" ? "Urgent" : "High priority"}</span>
      )}
      {due && (
        <span className={due.late ? "font-medium text-red-600 dark:text-red-400" : undefined}>
          Due {near || due.late ? due.text.toLowerCase() : due.text}
        </span>
      )}
    </span>
  );
}

function TaskRow({ task, today, onOpen, onDone, children }: {
  task: PmxExecutionTask;
  today: string;
  onOpen: () => void;
  onDone?: () => void;
  children?: ReactNode;
}) {
  return (
    <li className="group flex items-center gap-3 border-b border-border/40 py-2.5 last:border-0">
      {onDone && (
        <button
          type="button"
          onClick={onDone}
          aria-label={`Finish ${task.title}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-transparent hover:text-emerald-600 focus-visible:text-emerald-600"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-muted-foreground/45 transition-colors group-hover:border-emerald-500">
            <Check className="h-3 w-3" strokeWidth={3} />
          </span>
        </button>
      )}
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[14px] text-foreground">{task.title}</span>
        <Meta task={task} today={today} />
      </button>
      {children}
    </li>
  );
}

function ProgressRail({ progress, failed, sprint }: {
  progress: OpsProgress | null;
  failed: boolean;
  sprint: { name: string; done: number; total: number } | null;
}) {
  if (!progress) {
    return failed
      ? <p className="text-[13px] text-muted-foreground">Your points couldn't load. Your tasks are fine; refresh to try again.</p>
      : <div className="h-64 animate-pulse rounded-2xl bg-muted/40" aria-hidden />;
  }
  const { streak, dailyGoal, doneToday, week, badges, teamDoneThisWeek } = progress;
  return (
    <div className="space-y-7">
      <DailyGoal done={doneToday} goal={dailyGoal} streak={streak} title={`${dailyGoal - doneToday} more to hit today's goal`} />
      <LevelBar progress={progress} note="10 points a task, 5 more if it's high priority, 5 more if it's on time." />
      <LastWeek week={week} noun="finished" empty="Each task you finish shows up here." />

      <section aria-label="Team">
        <h2 className="text-[14px] font-semibold text-foreground">Together</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {teamDoneThisWeek === 0
            ? "Nothing finished as a team in the last 7 days."
            : `Your team finished ${teamDoneThisWeek} ${teamDoneThisWeek === 1 ? "task" : "tasks"} in the last 7 days.`}
        </p>
        {sprint && sprint.total > 0 && (
          <div className="mt-3">
            <div className="flex justify-between gap-3 text-[13px]">
              <span className="truncate text-foreground">{sprint.name}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{sprint.done} of {sprint.total}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-500" style={{ width: `${(sprint.done / sprint.total) * 100}%` }} />
            </div>
          </div>
        )}
      </section>

      <Badges badges={badges} />
    </div>
  );
}

/** The front door of Ops: one next step, a short list, and how you're doing. */
export default function OpsToday() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const {
    tasks, members, sprints, teams, role, loading, projectId, fetchTasks, fetchSprints, fetchMembers,
    updateTask, deleteTask, addComment, deleteComment, createTask,
  } = usePmxStore();
  const { data, failed, refresh, projectId: progressFor } = useOpsProgress();
  const { finish, start } = useTaskMoves();
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ text: string }>();
  const [showAll, setShowAll] = useState(false);
  const selfId = user?.uid ?? ((window as any).Clerk?.user?.id as string | undefined);

  useEffect(() => {
    void fetchTasks({ silent: tasks.length > 0 });
    void fetchSprints();
    void fetchMembers();
    void refresh(projectId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const now = new Date();
  const today = localDay(now);
  const plan = useMemo(() => planToday(tasks, selfId, today), [tasks, selfId, today]);
  const canWrite = role !== "viewer";
  const canTake = (t: PmxExecutionTask) => {
    const team = teams.find((x) => (t.teamId ? x._id === t.teamId : x.name === t.department));
    return canWrite && canManageTeamWork(role, selfId, team ?? { leadUserIds: [] });
  };
  const grabs = plan.unassigned.filter(canTake);
  const active = sprints.find((s) => s.status === "active");
  const sprintTasks = active ? tasks.filter((t) => t.sprintId === active._id) : [];
  const { next } = plan;
  const list = showAll ? plan.list : plan.list.slice(0, LIST_LIMIT);
  const openTask = tasks.find((t) => t._id === openId) ?? null;
  const firstName = (members.find((m) => m.userId === selfId)?.name || user?.displayName || "").split(" ")[0];
  const count = (next ? 1 : 0) + plan.list.length;
  const firstLoad = loading.tasks && tasks.length === 0;

  return (
    <div className="mx-auto w-full max-w-[1080px] px-5 pb-20 pt-8 sm:px-8">
      <h1 className="text-[26px] font-semibold tracking-tight text-foreground">{greeting(now.getHours())}{firstName ? `, ${firstName}` : ""}</h1>
      <p className="mt-1 text-[14px] text-muted-foreground">
        {firstLoad ? "Getting your work…" : count === 0 ? "You're all clear." : `${count} ${count === 1 ? "task" : "tasks"} on your plate. Start with the first one.`}
      </p>

      <div className="mt-6 grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          {canWrite && <QuickBar draft={draft} />}

          {!firstLoad && !next && canWrite && (
            <section aria-label="Get started" data-tour="next" className="mt-4 rounded-2xl border border-dashed border-border p-6">
              <h2 className="text-[16px] font-semibold text-foreground">{tasks.length === 0 ? "Add your first task" : "What's next?"}</h2>
              <p className="mt-1 text-[13.5px] text-muted-foreground">Type it the way you'd say it. Pick an example to see how it works.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {EXAMPLES.map((text) => (
                  <button key={text} type="button" onClick={() => setDraft({ text })} className="rounded-lg border border-border px-3 py-1.5 text-[13px] text-foreground hover:bg-muted/60">{text}</button>
                ))}
              </div>
            </section>
          )}

          {next && (
            <section aria-label="Up next" data-tour="next" className="mt-4 rounded-2xl border border-primary/30 bg-primary/[0.05] p-5 sm:p-6">
              <p className="text-[13px] font-medium text-primary">{next.status === "in_progress" ? "You're working on" : "Up next"}</p>
              <button type="button" onClick={() => setOpenId(next._id)} className="mt-1 block text-left text-[20px] font-semibold leading-snug text-foreground hover:underline">{next.title}</button>
              <div className="mt-1.5"><Meta task={next} today={today} /></div>
              <div className="mt-5 flex flex-wrap items-center gap-2">
                {canWrite && canMoveTask(role, selfId, next) && (
                  <>
                    {next.status === "todo" && (
                      <button type="button" onClick={() => void start(next._id)} className="flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-[14px] font-medium text-primary-foreground hover:bg-primary/90">
                        <Play className="h-4 w-4" /> Start
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void finish(next._id)}
                      className={cn(
                        "flex h-10 items-center gap-2 rounded-xl px-5 text-[14px] font-medium",
                        next.status === "todo" ? "border border-border text-foreground hover:bg-muted/60" : "bg-primary text-primary-foreground hover:bg-primary/90"
                      )}
                    >
                      <Check className="h-4 w-4" /> Done
                    </button>
                  </>
                )}
              </div>
            </section>
          )}

          {list.length > 0 && (
            <section aria-label="After that" className="mt-8">
              <h2 className="text-[14px] font-semibold text-foreground">After that</h2>
              <ul className="mt-1">
                {list.map((t) => (
                  <TaskRow key={t._id} task={t} today={today} onOpen={() => setOpenId(t._id)} onDone={canWrite ? () => void finish(t._id) : undefined} />
                ))}
              </ul>
              {plan.list.length > LIST_LIMIT && (
                <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-[13px] text-primary hover:underline">
                  {showAll ? "Show fewer" : `Show ${plan.list.length - LIST_LIMIT} more`}
                </button>
              )}
            </section>
          )}

          {plan.waiting.length > 0 && (
            <section aria-label="Waiting" className="mt-8">
              <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-foreground"><Hourglass className="h-4 w-4 text-muted-foreground" /> Waiting on someone</h2>
              <ul className="mt-1">
                {plan.waiting.map((t) => (
                  <TaskRow key={t._id} task={t} today={today} onOpen={() => setOpenId(t._id)}>
                    <span className="max-w-[45%] truncate text-[12.5px] text-muted-foreground">{t.isBlocked ? t.blockedReason || "Stuck" : "In review"}</span>
                  </TaskRow>
                ))}
              </ul>
            </section>
          )}

          {grabs.length > 0 && (
            <section aria-label="Up for grabs" className="mt-8">
              <h2 className="text-[14px] font-semibold text-foreground">Up for grabs</h2>
              <ul className="mt-1">
                {grabs.slice(0, 4).map((t) => (
                  <TaskRow key={t._id} task={t} today={today} onOpen={() => setOpenId(t._id)}>
                    <button type="button" onClick={() => void updateTask(t._id, { assigneeUserId: selfId })} className="h-8 shrink-0 rounded-lg border border-border px-3 text-[13px] text-foreground hover:bg-muted/60">I'll take it</button>
                  </TaskRow>
                ))}
              </ul>
              {grabs.length > 4 && (
                <button type="button" onClick={() => navigate("/pmx/ops/backlog")} className="mt-2 text-[13px] text-primary hover:underline">See all {grabs.length} in Plan</button>
              )}
            </section>
          )}
        </div>

        <aside aria-label="Your progress">
          <ProgressRail
            progress={progressFor === projectId ? data : null}
            failed={failed}
            sprint={active ? { name: active.name, done: sprintTasks.filter((t) => t.status === "done").length, total: sprintTasks.length } : null}
          />
        </aside>
      </div>

      <IssueDetailDrawer
        task={openTask}
        allTasks={tasks}
        members={members}
        sprints={sprints}
        canMoveStatus={openTask ? canMoveTask(role, selfId, openTask) : true}
        onClose={() => setOpenId(null)}
        onUpdate={async (id, patch) => { if (await updateTask(id, patch)) void refresh(projectId); }}
        onDelete={async (t) => {
          if (!await confirmDialog(`Delete "${t.title}"?`)) return;
          if (await deleteTask(t._id)) { setOpenId(null); void refresh(projectId); }
        }}
        onAddComment={(taskId, content) => addComment(taskId, content).then(() => undefined)}
        onDeleteComment={(taskId, commentId) => deleteComment(taskId, commentId).then(() => undefined)}
        onCreateSubtask={async (parentId, title) => { await createTask({ title, description: title, issueType: "subtask", priority: "medium", parentId, assigneeUserId: selfId }); }}
        onOpenIssue={(t) => setOpenId(t._id)}
      />
    </div>
  );
}
