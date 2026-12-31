import { describe, expect, it } from "vitest";
import { computeProgress, dayIn, levelFor, levelStart, safeTimeZone, streakFrom, type DoneEvent, type ProgressTask } from "../../backend/src/services/opsProgress";

const now = new Date("2026-12-30T12:00:00Z"); // Wednesday
const task = (id: string, over: Partial<ProgressTask> = {}): ProgressTask => ({ id, status: "done", priority: "medium", issueType: "task", assigneeUserId: "u1", ...over });
const done = (taskId: string, at = "2026-12-30T09:00:00Z", by = "u1"): DoneEvent => ({ taskId, at, by });
const run = (tasks: ProgressTask[], doneEvents: DoneEvent[], over = {}) => computeProgress({ tasks, doneEvents, userId: "u1", now, ...over });

describe("points", () => {
  it("starts at level 1 with nothing", () => {
    expect(run([], [])).toMatchObject({ points: 0, level: 1, levelStart: 0, nextLevelAt: 100, streak: 0, doneToday: 0, doneTotal: 0 });
  });
  it("adds bonuses for priority and being on time", () => {
    expect(run([task("a")], [done("a")]).points).toBe(10);
    expect(run([task("a", { priority: "highest", dueDate: "2026-12-30T00:00:00Z" })], [done("a")]).points).toBe(20);
    expect(run([task("a", { dueDate: "2026-12-29T00:00:00Z" })], [done("a")]).points).toBe(10);
    expect(run([task("a", { issueType: "subtask" })], [done("a")]).points).toBe(5);
  });
  it("counts a task once, on the day it was first finished", () => {
    const p = run([task("a")], [done("a", "2026-12-30T10:00:00Z"), done("a", "2026-12-21T10:00:00Z"), done("a")]);
    expect(p).toMatchObject({ points: 10, doneTotal: 1, doneToday: 0, streak: 0 });
  });
  it("takes points back when a task is reopened, and ignores undated work", () => {
    expect(run([task("a", { status: "in_progress" })], [done("a")]).points).toBe(0);
    expect(run([task("a")], []).points).toBe(0);
  });
  it("credits the assignee, not whoever ticked it", () => {
    expect(run([task("a", { assigneeUserId: "u2" })], [done("a")])).toMatchObject({ points: 0, teamDoneThisWeek: 1 });
    expect(run([task("a")], [done("a", undefined, "boss")]).points).toBe(10);
    expect(run([task("a", { assigneeUserId: null })], [done("a")]).points).toBe(10);
  });
});

describe("levels", () => {
  it("steps at 100, 300, 600", () => {
    expect([1, 2, 3, 4].map(levelStart)).toEqual([0, 100, 300, 600]);
    expect([0, 99, 100, 299, 300, 600].map(levelFor)).toEqual([1, 1, 2, 2, 3, 4]);
  });
});

describe("streak", () => {
  const s = (days: string[], today = "2026-12-30") => streakFrom(new Set(days), today);
  it("waits for today without breaking", () => {
    expect(s(["2026-12-29", "2026-12-28"])).toBe(2);
    expect(s(["2026-12-30", "2026-12-29"])).toBe(2);
  });
  it("skips weekends but not weekdays", () => {
    expect(s(["2026-12-28", "2026-12-25"], "2026-12-28")).toBe(2);
    expect(s(["2026-12-30", "2026-12-28"])).toBe(1);
    expect(s(["2026-12-28"])).toBe(0);
  });
  it("counts weekend work when there is some", () => {
    expect(s(["2026-12-28", "2026-12-27", "2026-12-25"], "2026-12-28")).toBe(3);
  });
});

describe("time zones", () => {
  it("uses the person's own day", () => {
    expect(dayIn("2026-12-29T20:00:00Z", "Asia/Kolkata")).toBe("2026-12-30");
    expect(run([task("a")], [done("a", "2026-12-29T20:00:00Z")], { timeZone: "Asia/Kolkata" }).doneToday).toBe(1);
    expect(run([task("a")], [done("a", "2026-12-29T20:00:00Z")]).doneToday).toBe(0);
  });
  it("falls back to UTC for bad input", () => {
    for (const bad of ["Not/AZone", "", undefined, 5, "x".repeat(100)]) expect(safeTimeZone(bad)).toBe("UTC");
  });
});

describe("badges and week", () => {
  it("shows progress towards a badge and caps it", () => {
    const tasks = Array.from({ length: 12 }, (_, i) => task(`t${i}`, { issueType: i < 6 ? "bug" : "task" }));
    const p = run(tasks, tasks.map((t) => done(t.id)));
    const b = Object.fromEntries(p.badges.map((x) => [x.id, x]));
    expect(b.ten).toMatchObject({ earned: true, have: 10 });
    expect(b.bugs.earned).toBe(true);
    expect(b.fifty).toMatchObject({ earned: false, have: 12 });
    expect(p.week).toHaveLength(7);
    expect(p.week[6]).toEqual({ day: "2026-12-30", count: 12 });
  });
});
