/**
 * Ops progress: points, level, streak and badges for one person.
 *
 * Everything is worked out from real task history, so nothing extra is
 * stored and nobody can type in a score. The rules are deliberately small
 * enough to explain in one sentence each (see POINTS), and hard to game:
 *   - a task counts once, on the day it was FIRST finished, so reopening and
 *     closing it again earns nothing and can't keep a streak alive;
 *   - it only counts while it is still done and not deleted;
 *   - it counts for the person it is assigned to, whoever ticked it.
 * Team numbers are totals only. There is no ranking of people on purpose.
 */
import { PmxExecutionTaskModel, PmxTaskEventModel } from "../models/Pmx";

export const POINTS = { task: 10, subtask: 5, highPriority: 5, onTime: 5 } as const;
export const DAILY_GOAL = 3;

export interface ProgressTask {
  id: string;
  status: string;
  priority?: string;
  issueType?: string;
  assigneeUserId?: string | null;
  dueDate?: Date | string | null;
}
export interface DoneEvent {
  taskId: string;
  by: string;
  at: Date | string;
}
export interface OpsBadge {
  id: string;
  name: string;
  hint: string;
  have: number;
  need: number;
  earned: boolean;
}
export interface OpsProgress {
  points: number;
  level: number;
  levelStart: number;
  nextLevelAt: number;
  streak: number;
  dailyGoal: number;
  doneToday: number;
  doneTotal: number;
  /** Last 7 days, oldest first. */
  week: Array<{ day: string; count: number }>;
  teamDoneThisWeek: number;
  badges: OpsBadge[];
}

/** A valid IANA zone, or UTC. */
export function safeTimeZone(tz: unknown): string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** YYYY-MM-DD in the person's own time zone. */
export function dayIn(date: Date | string, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(date));
}

const shiftDay = (day: string, by: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};
const isWeekend = (day: string): boolean => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

/** Points needed to reach a level: 0, 100, 300, 600, 1000… */
export const levelStart = (level: number): number => 50 * level * (level - 1);

export function levelFor(points: number): number {
  let level = 1;
  while (points >= levelStart(level + 1)) level++;
  return level;
}

/**
 * Working days in a row with something finished. Weekends off never break a
 * streak (finishing something on one still adds to it), and today only
 * counts once something is done, so it can't look broken in the morning.
 */
export function streakFrom(days: Set<string>, today: string): number {
  let streak = 0;
  let day = today;
  if (!days.has(day)) day = shiftDay(day, -1);
  for (;;) {
    if (days.has(day)) streak++;
    else if (!isWeekend(day)) return streak;
    day = shiftDay(day, -1);
  }
}

export function pointsFor(task: ProgressTask, doneDay: string): number {
  let p: number = task.issueType === "subtask" ? POINTS.subtask : POINTS.task;
  if (task.priority === "high" || task.priority === "highest") p += POINTS.highPriority;
  if (finishedOnTime(task, doneDay)) p += POINTS.onTime;
  return p;
}

// Due dates are picked as calendar days and stored as UTC midnight.
const finishedOnTime = (task: ProgressTask, doneDay: string): boolean =>
  !!task.dueDate && doneDay <= new Date(task.dueDate).toISOString().slice(0, 10);

export function computeProgress(input: {
  tasks: ProgressTask[];
  doneEvents: DoneEvent[];
  userId: string;
  now?: Date;
  timeZone?: string;
  /** Points and days earned outside Ops (customer work, crmProgress.ts). */
  extra?: { points: number; days: Set<string> };
}): OpsProgress {
  const tz = safeTimeZone(input.timeZone);
  const today = dayIn(input.now ?? new Date(), tz);

  const first = new Map<string, DoneEvent>();
  for (const e of input.doneEvents) {
    const seen = first.get(e.taskId);
    if (!seen || new Date(e.at) < new Date(seen.at)) first.set(e.taskId, e);
  }

  const lastWeek = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6));
  const mine: Array<{ task: ProgressTask; day: string }> = [];
  let teamDoneThisWeek = 0;
  for (const task of input.tasks) {
    const event = first.get(task.id);
    if (task.status !== "done" || !event) continue;
    const day = dayIn(event.at, tz);
    if (day >= lastWeek[0] && day <= today) teamDoneThisWeek++;
    if ((task.assigneeUserId || event.by) === input.userId) mine.push({ task, day });
  }

  const points = mine.reduce((sum, m) => sum + pointsFor(m.task, m.day), input.extra?.points ?? 0);
  const level = levelFor(points);
  const days = new Set([...mine.map((m) => m.day), ...(input.extra?.days ?? [])]);
  const streak = streakFrom(days, today);
  const onTime = mine.filter((m) => finishedOnTime(m.task, m.day)).length;
  const bugs = mine.filter((m) => m.task.issueType === "bug").length;

  const badge = (id: string, name: string, hint: string, have: number, need: number): OpsBadge =>
    ({ id, name, hint, have: Math.min(have, need), need, earned: have >= need });

  return {
    points,
    level,
    levelStart: levelStart(level),
    nextLevelAt: levelStart(level + 1),
    streak,
    dailyGoal: DAILY_GOAL,
    doneToday: mine.filter((m) => m.day === today).length,
    doneTotal: mine.length,
    week: lastWeek.map((day) => ({ day, count: mine.filter((m) => m.day === day).length })),
    teamDoneThisWeek,
    badges: [
      badge("first", "First win", "Finish your first task", mine.length, 1),
      badge("ten", "Ten down", "Finish 10 tasks", mine.length, 10),
      badge("ontime", "On time", "Finish 5 tasks by their due date", onTime, 5),
      badge("bugs", "Bug squasher", "Fix 5 bugs", bugs, 5),
      badge("streak", "Full week", "Reach a 5-day streak", streak, 5),
      badge("fifty", "Fifty club", "Finish 50 tasks", mine.length, 50),
    ],
  };
}

export async function getOpsProgress(projectId: string, userId: string, timeZone?: string, extra?: { points: number; days: Set<string> }): Promise<OpsProgress> {
  const [tasks, events] = await Promise.all([
    PmxExecutionTaskModel.find({ projectId, isDeleted: false, status: "done" })
      .select("status priority issueType assigneeUserId dueDate").lean(),
    PmxTaskEventModel.find({ projectId, field: "status", to: "done" }).select("taskId by at").lean(),
  ]);
  return computeProgress({
    tasks: (tasks as any[]).map((t) => ({ ...t, id: String(t._id) })),
    doneEvents: events as any[],
    userId,
    timeZone,
    extra,
  });
}
