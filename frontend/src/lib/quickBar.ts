// The Ops quick bar: one text box that adds work and moves it along.
//
//   Fix the login page friday !high @me #mobile     adds a task
//   /done 12                                        finishes a task
//
// Pure parsing only: it turns text into an intent, and the bar shows that
// intent as a preview before anything is saved.

export interface QuickMember { userId: string; name: string }
export interface QuickTask { _id: string; key?: string; title: string; status: string }

export type QuickPriority = "highest" | "high" | "medium" | "low";

export interface QuickNewTask {
  title: string;
  issueType: "task" | "bug";
  priority?: QuickPriority;
  assigneeUserId?: string;
  assigneeName?: string;
  /** YYYY-MM-DD */
  dueDate?: string;
  labels: string[];
}

export type QuickIntent =
  | { kind: "empty" }
  | { kind: "create"; task: QuickNewTask }
  | { kind: "done" | "start" | "unblock"; task: QuickTask }
  | { kind: "block"; task: QuickTask; reason: string }
  | { kind: "assign"; task: QuickTask; userId: string; name: string }
  | { kind: "due"; task: QuickTask; dueDate: string }
  | { kind: "go"; path: string; name: string }
  /** Not ready to run yet; the message says what is missing. */
  | { kind: "incomplete"; message: string };

export interface QuickCommand { id: string; usage: string; description: string }

export const QUICK_COMMANDS: QuickCommand[] = [
  { id: "task", usage: "/task Write the launch email friday", description: "Add a task" },
  { id: "bug", usage: "/bug Checkout fails on Safari !high", description: "Report a bug" },
  { id: "done", usage: "/done 12", description: "Finish a task" },
  { id: "start", usage: "/start 12", description: "Start working on a task" },
  { id: "assign", usage: "/assign 12 @name", description: "Give a task to someone" },
  { id: "due", usage: "/due 12 friday", description: "Set a due date" },
  { id: "block", usage: "/block 12 waiting for access", description: "Say a task is stuck, and why" },
  { id: "unblock", usage: "/unblock 12", description: "Clear a stuck task" },
  { id: "go", usage: "/go roadmap", description: "Open any Ops tool" },
];

export interface QuickContext {
  tasks: QuickTask[];
  members: QuickMember[];
  selfId?: string;
  pages: Array<{ name: string; path: string }>;
  now?: Date;
}

// ── dates ──────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");
/** The calendar day in local time; toISOString() would shift it by zone. */
export const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";

function dayOfMonth(month: number, day: number, now: Date): string | undefined {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let d = new Date(now.getFullYear(), month, day);
  if (d < today) d = new Date(now.getFullYear() + 1, month, day);
  // "feb 31" rolls into March: that isn't a date, so leave the words alone.
  return d.getMonth() === month && d.getDate() === day ? localDay(d) : undefined;
}

/** A whole phrase as a date: today, tomorrow, friday, next week, in 3 days, 20 jan, 2027-01-20. */
export function parseWhen(phrase: string, now = new Date()): string | undefined {
  const p = phrase.trim().toLowerCase();
  const plus = (n: number) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
  if (p === "today") return plus(0);
  if (p === "tomorrow" || p === "tmrw") return plus(1);
  if (p === "next week") return plus(7);
  let m = /^in (\d{1,3}) (day|week)s?$/.exec(p);
  if (m) return plus(Number(m[1]) * (m[2] === "week" ? 7 : 1));
  m = /^(?:next )?([a-z]{3,9})$/.exec(p);
  if (m) {
    const word = m[1];
    const i = WEEKDAYS.findIndex((d) => d === word || d.slice(0, 3) === word || (word.length === 4 && d.startsWith(word)));
    // The next one coming up; on a Friday, "friday" means a week from now.
    if (i >= 0) return plus(((i - now.getDay() + 7) % 7) || 7);
  }
  m = new RegExp(`^${MONTH_RE} (\\d{1,2})$`).exec(p);
  if (m) return dayOfMonth(MONTHS.indexOf(m[1]), Number(m[2]), now);
  m = new RegExp(`^(\\d{1,2}) ${MONTH_RE}$`).exec(p);
  if (m) return dayOfMonth(MONTHS.indexOf(m[2]), Number(m[1]), now);
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return localDay(d) === p ? p : undefined;
  }
  return undefined;
}

/** A date at the END of the text only, so "Monday report" keeps its name. */
function takeTrailingDate(text: string, now: Date): { rest: string; dueDate?: string } {
  const words = text.split(" ");
  for (let take = Math.min(3, words.length - 1); take >= 1; take--) {
    const dueDate = parseWhen(words.slice(-take).join(" "), now);
    if (!dueDate) continue;
    const rest = words.slice(0, -take);
    if (rest.length > 1 && /^(by|due|on)$/i.test(rest[rest.length - 1])) rest.pop();
    return { rest: rest.join(" "), dueDate };
  }
  return { rest: text };
}

// ── people and tasks ───────────────────────────────────────────────────

/** Exact name first, then the only person it could be. Two Sams: nobody. */
export function findMember(query: string, ctx: Pick<QuickContext, "members" | "selfId">): QuickMember | undefined {
  const q = query.replace(/^@/, "").toLowerCase();
  if (!q) return undefined;
  if (q === "me") {
    if (!ctx.selfId) return undefined;
    return { userId: ctx.selfId, name: ctx.members.find((m) => m.userId === ctx.selfId)?.name || "you" };
  }
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const wanted = squash(q);
  if (!wanted) return undefined;
  const exact = ctx.members.filter((m) => squash(m.name) === wanted || squash(m.name.split(" ")[0]) === wanted);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const starts = ctx.members.filter((m) => squash(m.name).startsWith(wanted));
  return starts.length === 1 ? starts[0] : undefined;
}

/** By key (ACME-12), by number (12 or #12), or by words that match one task. */
export function findTask(query: string, tasks: QuickTask[]): QuickTask | undefined {
  const q = query.trim().toLowerCase().replace(/^#/, "");
  if (!q) return undefined;
  const byKey = tasks.find((t) => t.key?.toLowerCase() === q);
  if (byKey) return byKey;
  if (/^\d+$/.test(q)) return tasks.find((t) => t.key?.split("-").pop() === q);
  const open = tasks.filter((t) => t.status !== "done" && t.title.toLowerCase().includes(q));
  return open.length === 1 ? open[0] : undefined;
}

// ── the parser ─────────────────────────────────────────────────────────

const PRIORITIES: Record<string, QuickPriority> = {
  urgent: "highest", highest: "highest", high: "high", medium: "medium", med: "medium", low: "low",
};

function parseNewTask(text: string, issueType: "task" | "bug", ctx: QuickContext): QuickIntent {
  const task: QuickNewTask = { title: "", issueType, labels: [] };
  const words: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const priority = /^!([a-z]+)$/i.exec(word) && PRIORITIES[word.slice(1).toLowerCase()];
    if (priority) { task.priority = priority; continue; }
    if (/^@[\w.-]+$/.test(word)) {
      const who = findMember(word, ctx);
      // Unknown names stay in the title, where the typo can be seen.
      if (who) { task.assigneeUserId = who.userId; task.assigneeName = who.name; continue; }
    }
    // "#12" is a reference to a task, not a label.
    if (/^#[a-z][\w-]*$/i.test(word)) { task.labels.push(word.slice(1).toLowerCase()); continue; }
    words.push(word);
  }
  const { rest, dueDate } = takeTrailingDate(words.join(" "), ctx.now ?? new Date());
  task.title = rest.trim();
  if (dueDate) task.dueDate = dueDate;
  if (!task.title) return { kind: "incomplete", message: issueType === "bug" ? "Say what is broken." : "Say what needs doing." };
  return { kind: "create", task };
}

export function parseQuick(input: string, ctx: QuickContext): QuickIntent {
  const text = input.trim();
  if (!text) return { kind: "empty" };
  if (!text.startsWith("/")) return parseNewTask(text, "task", ctx);

  const [, name = "", args = ""] = /^\/(\S*)\s*([\s\S]*)$/.exec(text) ?? [];
  const command = name.toLowerCase();
  const rest = args.trim();
  const [first = "", ...more] = rest.split(/\s+/);
  const after = more.join(" ");
  const missing = (what: string): QuickIntent => ({ kind: "incomplete", message: what });
  const noTask = (q: string): QuickIntent => missing(q ? `No single open task matches "${q}". Try its number.` : "Which task? Type its number or part of its name.");

  switch (command) {
    case "task": return parseNewTask(rest, "task", ctx);
    case "bug": return parseNewTask(rest, "bug", ctx);
    case "done":
    case "start":
    case "unblock": {
      const task = findTask(rest, ctx.tasks);
      if (!task) return noTask(rest);
      if (command === "done" && task.status === "done") return missing(`"${task.title}" is already done.`);
      return { kind: command, task };
    }
    case "block": {
      const task = findTask(first, ctx.tasks);
      if (!task) return noTask(first);
      return after ? { kind: "block", task, reason: after } : missing("What is it waiting for?");
    }
    case "assign": {
      // The person comes last, so a task can be found by several words.
      const who = more.length ? findMember(more[more.length - 1], ctx) : undefined;
      const task = findTask(more.length ? [first, ...more.slice(0, -1)].join(" ") : first, ctx.tasks);
      if (!task) return noTask(first);
      return who ? { kind: "assign", task, userId: who.userId, name: who.name } : missing("Who should do it? Add @name or @me.");
    }
    case "due": {
      const task = findTask(first, ctx.tasks);
      if (!task) return noTask(first);
      const dueDate = parseWhen(after, ctx.now);
      return dueDate ? { kind: "due", task, dueDate } : missing("When? Try tomorrow, friday or 20 jan.");
    }
    case "go": {
      const q = rest.toLowerCase();
      const page = q ? ctx.pages.find((p) => p.name.toLowerCase() === q || p.path === q) ?? ctx.pages.find((p) => p.name.toLowerCase().startsWith(q) || p.path.startsWith(q)) : undefined;
      return page ? { kind: "go", path: page.path, name: page.name } : missing("Where to? Try board, plan or roadmap.");
    }
    default:
      return missing(`"/${name}" isn't a command. Type / to see them all.`);
  }
}

/** What pressing Enter will do, in words. */
export function describeIntent(intent: QuickIntent): string {
  switch (intent.kind) {
    case "create": return intent.task.issueType === "bug" ? "Report bug" : "Add task";
    case "done": return `Finish "${intent.task.title}"`;
    case "start": return `Start "${intent.task.title}"`;
    case "unblock": return `Clear "${intent.task.title}"`;
    case "block": return `Mark "${intent.task.title}" as stuck: ${intent.reason}`;
    case "assign": return `Give "${intent.task.title}" to ${intent.name}`;
    case "due": return `Make "${intent.task.title}" due ${intent.dueDate}`;
    case "go": return `Open ${intent.name}`;
    case "incomplete": return intent.message;
    default: return "";
  }
}

/** Commands to suggest while the command word itself is being typed. */
export function suggestCommands(input: string): QuickCommand[] {
  const m = /^\/([a-z]*)$/i.exec(input);
  return m ? QUICK_COMMANDS.filter((c) => c.id.startsWith(m[1].toLowerCase())) : [];
}

// ── what to do next ────────────────────────────────────────────────────

export interface TodayTask {
  _id: string;
  title: string;
  status: string;
  priority: string;
  issueType?: string;
  assigneeUserId?: string;
  dueDate?: string;
  isBlocked?: boolean;
  rank?: number;
}

const RANK: Record<string, number> = { highest: 0, high: 1, medium: 2, low: 3, lowest: 4 };
/** Due dates are calendar days stored as UTC midnight. */
export const dueDay = (t: { dueDate?: string }) => (t.dueDate ? new Date(t.dueDate).toISOString().slice(0, 10) : undefined);

/**
 * One person's open work, split the way they'd think about it. Late work
 * comes first, then anything already started, then priority and date.
 */
export function planToday<T extends TodayTask>(tasks: T[], userId: string | undefined, today: string) {
  const mine = tasks.filter((t) => userId && t.assigneeUserId === userId && t.status !== "done" && t.issueType !== "epic");
  const late = (t: T) => Number(!!dueDay(t) && dueDay(t)! < today);
  const order = (a: T, b: T) =>
    late(b) - late(a) ||
    Number(b.status === "in_progress") - Number(a.status === "in_progress") ||
    (RANK[a.priority] ?? 2) - (RANK[b.priority] ?? 2) ||
    (dueDay(a) ?? "9999").localeCompare(dueDay(b) ?? "9999") ||
    (a.rank ?? 0) - (b.rank ?? 0);
  const free = mine.filter((t) => !t.isBlocked && t.status !== "review").sort(order);
  return {
    next: free[0],
    list: free.slice(1),
    waiting: mine.filter((t) => t.isBlocked || t.status === "review").sort(order),
    unassigned: tasks.filter((t) => !t.assigneeUserId && t.status === "todo" && t.issueType !== "epic").sort(order),
  };
}

export function dueLabel(day: string | undefined, today: string): { text: string; late: boolean } | null {
  if (!day) return null;
  const diff = Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
  if (diff < 0) return { text: diff === -1 ? "Yesterday" : `${-diff} days late`, late: true };
  if (diff === 0) return { text: "Today", late: false };
  if (diff === 1) return { text: "Tomorrow", late: false };
  const d = new Date(`${day}T00:00:00Z`);
  return { text: d.toLocaleDateString("en-US", { timeZone: "UTC", ...(diff < 7 ? { weekday: "long" } : { month: "short", day: "numeric" }) }), late: false };
}
