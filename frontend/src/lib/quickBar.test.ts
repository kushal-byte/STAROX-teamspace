import { describe, expect, it } from "vitest";
import { QUICK_COMMANDS, dueLabel, findMember, findTask, parseQuick, parseWhen, planToday, suggestCommands, type QuickContext } from "./quickBar";

// Wednesday, 30 December 2026, late evening local time.
const now = new Date(2026, 11, 30, 23, 30);
const ctx: QuickContext = {
  now,
  selfId: "me1",
  members: [
    { userId: "me1", name: "Asha Rao" },
    { userId: "u2", name: "Ben Li" },
    { userId: "u3", name: "Sam One" },
    { userId: "u4", name: "Sam Two" },
  ],
  tasks: [
    { _id: "a", key: "ACME-7", title: "Referral program", status: "in_progress" },
    { _id: "b", key: "ACME-12", title: "Checkout fails on Safari", status: "todo" },
    { _id: "c", key: "ACME-13", title: "Checkout copy", status: "todo" },
    { _id: "d", key: "ACME-14", title: "Old thing", status: "done" },
  ],
  pages: [{ name: "Today", path: "today" }, { name: "Plan", path: "backlog" }, { name: "Roadmap", path: "roadmap" }],
};
const parse = (s: string) => parseQuick(s, ctx) as any;

describe("adding work in plain words", () => {
  it("reads date, priority, person and label", () => {
    expect(parse("Fix the login page friday !high @me #mobile")).toEqual({
      kind: "create",
      task: { title: "Fix the login page", issueType: "task", priority: "high", assigneeUserId: "me1", assigneeName: "Asha Rao", dueDate: "2027-01-01", labels: ["mobile"] },
    });
  });
  it("only treats a date as a date at the end", () => {
    expect(parse("Monday report").task).toMatchObject({ title: "Monday report" });
    expect(parse("Monday report").task.dueDate).toBeUndefined();
    expect(parse("Send report by monday").task).toMatchObject({ title: "Send report", dueDate: "2027-01-04" });
    expect(parse("friday").task).toMatchObject({ title: "friday" });
  });
  it("keeps things it does not recognise in the title", () => {
    expect(parse("Ask @nobody about #12 !soon").task).toMatchObject({ title: "Ask @nobody about #12 !soon", labels: [] });
    expect(parse("Tell @sam").task.assigneeUserId).toBeUndefined();
    expect(parse("Email a@b.com").task.title).toBe("Email a@b.com");
  });
  it("needs a title", () => {
    expect(parse("").kind).toBe("empty");
    expect(parse("!high @me").kind).toBe("incomplete");
    expect(parse("/bug").kind).toBe("incomplete");
  });
});

describe("dates", () => {
  it.each([
    ["today", "2026-12-30"], ["tomorrow", "2026-12-31"], ["wed", "2027-01-06"], ["next week", "2027-01-06"],
    ["in 3 days", "2027-01-02"], ["in 2 weeks", "2027-01-13"], ["jan 5", "2027-01-05"], ["5 january", "2027-01-05"],
    ["dec 30", "2026-12-30"], ["dec 29", "2027-12-29"], ["2027-02-28", "2027-02-28"],
  ])("%s", (said, day) => expect(parseWhen(said, now)).toBe(day));
  it.each(["feb 31", "2027-02-31", "soon", "mon amour", "wedge", "13"])("%s is not a date", (s) => expect(parseWhen(s, now)).toBeUndefined());
});

describe("slash commands", () => {
  it("every listed example works", () => {
    for (const c of QUICK_COMMANDS) {
      const got = parseQuick(c.usage.replace("@name", "@ben"), ctx);
      expect(got.kind, c.usage).not.toBe("incomplete");
    }
  });
  it("runs each command", () => {
    expect(parse("/bug Login broken !urgent").task).toMatchObject({ issueType: "bug", priority: "highest", title: "Login broken" });
    expect(parse("/done 12")).toMatchObject({ kind: "done", task: { _id: "b" } });
    expect(parse("/DONE acme-7")).toMatchObject({ kind: "done", task: { _id: "a" } });
    expect(parse("/start safari")).toMatchObject({ kind: "start", task: { _id: "b" } });
    expect(parse("/assign 12 @ben")).toMatchObject({ kind: "assign", userId: "u2" });
    expect(parse("/assign referral program @me")).toMatchObject({ kind: "assign", task: { _id: "a" }, userId: "me1" });
    expect(parse("/due 12 jan 5")).toMatchObject({ kind: "due", dueDate: "2027-01-05" });
    expect(parse("/block 12 waiting for access")).toMatchObject({ kind: "block", reason: "waiting for access" });
    expect(parse("/unblock 12").kind).toBe("unblock");
    expect(parse("/go plan")).toMatchObject({ kind: "go", path: "backlog" });
    expect(parse("/go road")).toMatchObject({ path: "roadmap" });
  });
  it("never guesses: says what is missing instead", () => {
    for (const s of ["/done", "/done 99", "/done checkout", "/done 14", "/assign 12", "/assign 12 @sam", "/due 12", "/due 12 someday", "/block 12", "/go", "/go nowhere", "/nope", "/"]) {
      expect(parse(s).kind, s).toBe("incomplete");
    }
  });
  it("suggests while the command is being typed", () => {
    expect(suggestCommands("/")).toHaveLength(QUICK_COMMANDS.length);
    expect(suggestCommands("/d").map((c) => c.id)).toEqual(["done", "due"]);
    expect(suggestCommands("/done ")).toEqual([]);
    expect(suggestCommands("hello")).toEqual([]);
  });
});

describe("finding things", () => {
  it("people: exact first name wins, ambiguous names match nobody", () => {
    expect(findMember("@ben", ctx)?.userId).toBe("u2");
    expect(findMember("@samone", ctx)?.userId).toBe("u3");
    expect(findMember("@sam", ctx)).toBeUndefined();
    expect(findMember("@me", { members: ctx.members })).toBeUndefined();
  });
  it("tasks: 2 must not match ACME-12", () => {
    expect(findTask("2", ctx.tasks)).toBeUndefined();
    expect(findTask("#7", ctx.tasks)?._id).toBe("a");
  });
});

describe("planToday", () => {
  const t = (over: any) => ({ _id: "x", title: "T", status: "todo", priority: "medium", assigneeUserId: "me1", ...over });
  it("late first, then started, then priority", () => {
    const plan = planToday([
      t({ _id: "low", priority: "low" }), t({ _id: "high", priority: "high" }), t({ _id: "going", status: "in_progress" }),
      t({ _id: "late", priority: "low", dueDate: "2026-12-01T00:00:00.000Z" }),
      t({ _id: "stuck", isBlocked: true }), t({ _id: "review", status: "review" }), t({ _id: "done", status: "done" }),
      t({ _id: "theirs", assigneeUserId: "u2" }), t({ _id: "free", assigneeUserId: undefined }), t({ _id: "epic", issueType: "epic" }),
    ], "me1", "2026-12-30");
    expect(plan.next?._id).toBe("late");
    expect(plan.list.map((x) => x._id)).toEqual(["going", "high", "low"]);
    expect(plan.waiting.map((x) => x._id).sort()).toEqual(["review", "stuck"]);
    expect(plan.unassigned.map((x) => x._id)).toEqual(["free"]);
  });
  it("has nothing for someone who is not signed in", () => {
    expect(planToday([t({ assigneeUserId: undefined })], undefined, "2026-12-30").next).toBeUndefined();
  });
  it("labels due days", () => {
    expect(dueLabel("2026-12-30", "2026-12-30")).toEqual({ text: "Today", late: false });
    expect(dueLabel("2026-12-20", "2026-12-30")).toEqual({ text: "10 days late", late: true });
    expect(dueLabel("2027-01-02", "2026-12-30")?.text).toBe("Saturday");
    expect(dueLabel("2027-03-02", "2026-12-30")?.text).toBe("Mar 2");
    expect(dueLabel(undefined, "2026-12-30")).toBeNull();
  });
});
