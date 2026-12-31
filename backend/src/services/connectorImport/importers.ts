/**
 * Per-tool importers for one-time connector imports.
 *
 * Each importer knows how to (a) list what the user can pick — projects,
 * boards, workspaces — and (b) read one page of one picked resource into
 * normalized records. Paging state is returned as an opaque `next` value the
 * runner persists after every page, so an import interrupted by a restart
 * resumes where it stopped instead of starting over.
 *
 * Rules, all deliberate:
 *  - **Read-only tools only.** Every slug below is a list/get/search/query
 *    tool, checked against the Composio catalog. No write tool is reachable
 *    from this module.
 *  - **Defensive parsing.** Composio wraps provider responses differently
 *    per toolkit (`data.issues`, `data.response_data.issues`, ...), so arrays
 *    are found by key rather than by a fixed path.
 */
import { executeTool } from "../../lib/composio";
import type { PmxImportKind, PmxImportedItemType } from "../../models/Pmx";

export type TaskStatus = "todo" | "in_progress" | "done";
export type TaskPriority = "highest" | "high" | "medium" | "low" | "lowest";
export type TaskIssueType = "epic" | "story" | "task" | "bug" | "subtask";

export interface ImportRecord {
  itemType: PmxImportedItemType;
  externalId: string;
  /** Human key shown in the source tool ("ENG-42"). */
  externalKey?: string;
  title?: string;
  text: string;
  status?: string;
  /** Only for itemType "issue" — drives the Ops task's status. */
  statusCategory?: TaskStatus;
  priority?: TaskPriority;
  issueType?: TaskIssueType;
  labels?: string[];
  url?: string;
  container?: string;
  remoteCreatedAt?: Date;
  remoteUpdatedAt?: Date;
  meta?: Record<string, any>;
}

export interface ImportResource {
  id: string;
  name: string;
  hint?: string;
}

export interface PageResult {
  records: ImportRecord[];
  /** Opaque resume token for the next page; undefined = this resource is done. */
  next?: any;
  /** What the provider says exists, when it tells us. */
  total?: number;
}

export interface Importer {
  kind: PmxImportKind;
  /** What a picker offers. Absent = the importer reads one implicit "everything" resource. */
  listResources?: (connectedAccountId: string) => Promise<ImportResource[]>;
  fetchPage: (ctx: { connectedAccountId: string; resource: ImportResource; next?: any }) => Promise<PageResult>;
}

// ── Parsing helpers ─────────────────────────────────────────────────────────

const TEXT_CAP = 4000;

export function clamp(text: unknown, cap = TEXT_CAP): string {
  const flat = String(text ?? "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return flat.length > cap ? `${flat.slice(0, cap)}…` : flat;
}

export function stripHtml(html: unknown): string {
  return String(html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Find the first array stored under any of `keys`, searching a few levels
 *  deep — Composio nests provider payloads inconsistently per toolkit. */
export function findArray(value: any, keys: string[], depth = 0): any[] {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object" || depth > 3) return [];
  for (const key of keys) {
    if (Array.isArray(value[key])) return value[key];
  }
  for (const nested of ["data", "response_data", "result", "results", "body"]) {
    if (value[nested] && typeof value[nested] === "object") {
      const found = findArray(value[nested], keys, depth + 1);
      if (found.length) return found;
    }
  }
  return [];
}

/** Same idea for a scalar (a cursor, a total). */
export function findValue(value: any, keys: string[], depth = 0): any {
  if (!value || typeof value !== "object" || depth > 3) return undefined;
  for (const key of keys) {
    if (value[key] !== undefined && value[key] !== null) return value[key];
  }
  for (const nested of ["data", "response_data", "result", "body", "page_info", "pageInfo", "pages", "meta", "next_page"]) {
    if (value[nested] && typeof value[nested] === "object") {
      const found = findValue(value[nested], keys, depth + 1);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function toDate(value: unknown): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  // Unix seconds (Intercom, Stripe, Slack) vs milliseconds (ClickUp) vs ISO.
  if (typeof value === "number" || /^\d+(\.\d+)?$/.test(String(value))) {
    const n = Number(value);
    const d = new Date(n < 1e12 ? n * 1000 : n);
    return isNaN(d.getTime()) ? undefined : d;
  }
  const d = new Date(String(value));
  return isNaN(d.getTime()) ? undefined : d;
}

function priorityFrom(raw: unknown): TaskPriority | undefined {
  const v = String(raw ?? "").toLowerCase();
  if (!v) return undefined;
  if (/highest|urgent|blocker|critical|^1$/.test(v)) return "highest";
  if (/high|major|^2$/.test(v)) return "high";
  if (/medium|normal|^3$/.test(v)) return "medium";
  if (/lowest|trivial/.test(v)) return "lowest";
  if (/low|minor|^4$/.test(v)) return "low";
  return undefined;
}

function issueTypeFrom(raw: unknown): TaskIssueType {
  const v = String(raw ?? "").toLowerCase();
  if (v.includes("epic")) return "epic";
  if (v.includes("story")) return "story";
  if (v.includes("bug") || v.includes("defect")) return "bug";
  if (v.includes("sub")) return "subtask";
  return "task";
}

/** Status name -> one of the three categories every tool can express. */
function statusFromName(raw: unknown): TaskStatus {
  const v = String(raw ?? "").toLowerCase();
  if (/done|complete|closed|resolved|shipped|released|cancel/.test(v)) return "done";
  if (/progress|doing|review|started|working|active|testing|qa/.test(v)) return "in_progress";
  return "todo";
}

/** Jira Cloud v3 descriptions are Atlassian Document Format JSON. */
function adfToText(node: any): string {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(adfToText).join("");
  const own = node.type === "text" ? node.text || "" : "";
  const children = Array.isArray(node.content) ? node.content.map(adfToText).join("") : "";
  const block = ["paragraph", "heading", "listItem", "codeBlock", "blockquote"].includes(node.type) ? "\n" : "";
  return own + children + block;
}

const PAGE = 100;

// ── Project management → Ops backlog ────────────────────────────────────────

const jira: Importer = {
  kind: "tasks",
  listResources: async (acc) => {
    const data = await executeTool("JIRA_GET_ALL_PROJECTS", acc, {});
    return findArray(data, ["values", "projects"])
      .map((p: any) => ({ id: p?.key || p?.id, name: p?.name || p?.key, hint: p?.key }))
      .filter((r: ImportResource) => r.id);
  },
  fetchPage: async ({ connectedAccountId, resource, next }) => {
    const startAt = typeof next === "number" ? next : 0;
    const data = await executeTool<any>("JIRA_SEARCH_FOR_ISSUES_USING_JQL_POST", connectedAccountId, {
      jql: `project = "${resource.id.replace(/"/g, "")}" ORDER BY created ASC`,
      start_at: startAt,
      max_results: PAGE,
      fields: ["summary", "description", "status", "priority", "issuetype", "labels", "created", "updated", "parent"],
    });
    const issues = findArray(data, ["issues"]);
    const total = findValue(data, ["total"]);
    const records: ImportRecord[] = issues.map((i: any) => {
      const f = i?.fields || {};
      // `self` is the REST URL (https://site/rest/api/3/issue/10001); the
      // browse URL a person can open shares its origin.
      let url: string | undefined;
      try { url = i?.self && i?.key ? `${new URL(i.self).origin}/browse/${i.key}` : undefined; } catch { url = undefined; }
      const category = f?.status?.statusCategory?.key;
      return {
        itemType: "issue",
        externalId: String(i?.id || i?.key),
        externalKey: i?.key,
        title: clamp(f.summary, 300) || i?.key || "Untitled issue",
        text: clamp(typeof f.description === "string" ? f.description : adfToText(f.description)),
        status: f?.status?.name,
        statusCategory: category === "done" ? "done" : category === "indeterminate" ? "in_progress" : category ? "todo" : statusFromName(f?.status?.name),
        priority: priorityFrom(f?.priority?.name),
        issueType: issueTypeFrom(f?.issuetype?.name),
        labels: Array.isArray(f.labels) ? f.labels.map(String) : [],
        url,
        container: resource.name,
        remoteCreatedAt: toDate(f.created),
        remoteUpdatedAt: toDate(f.updated),
        meta: f?.parent?.key ? { parentKey: f.parent.key } : undefined,
      } as ImportRecord;
    });
    const nextStart = startAt + issues.length;
    const more = issues.length > 0 && (typeof total === "number" ? nextStart < total : issues.length === PAGE);
    return { records, next: more ? nextStart : undefined, total: typeof total === "number" ? total : undefined };
  },
};

const LINEAR_STATE: Record<string, TaskStatus> = {
  backlog: "todo", unstarted: "todo", triage: "todo", started: "in_progress", completed: "done", canceled: "done",
};

const linear: Importer = {
  kind: "tasks",
  // LINEAR_LIST_LINEAR_ISSUES filters by project only, and most teams keep
  // issues outside projects — so Linear imports the whole workspace.
  fetchPage: async ({ connectedAccountId, next }) => {
    const data = await executeTool<any>("LINEAR_LIST_LINEAR_ISSUES", connectedAccountId, {
      first: PAGE,
      ...(typeof next === "string" ? { after: next } : {}),
    });
    const issues = findArray(data, ["issues", "nodes"]);
    const records: ImportRecord[] = issues.map((i: any) => ({
      itemType: "issue",
      externalId: String(i?.id || i?.identifier),
      externalKey: i?.identifier,
      title: clamp(i?.title, 300) || i?.identifier || "Untitled issue",
      text: clamp(i?.description),
      status: i?.state?.name,
      statusCategory: LINEAR_STATE[String(i?.state?.type || "").toLowerCase()] || statusFromName(i?.state?.name),
      priority: priorityFrom(i?.priority === 0 ? "" : i?.priorityLabel || i?.priority),
      issueType: issueTypeFrom((i?.labels?.nodes || []).map((l: any) => l?.name).join(" ")),
      labels: (i?.labels?.nodes || i?.labels || []).map((l: any) => l?.name || l).filter((l: any) => typeof l === "string"),
      url: i?.url,
      container: i?.team?.name || "Linear",
      remoteCreatedAt: toDate(i?.createdAt),
      remoteUpdatedAt: toDate(i?.updatedAt),
    }));
    const hasNext = findValue(data, ["hasNextPage", "has_next_page"]);
    const cursor = findValue(data, ["endCursor", "end_cursor"]);
    return { records, next: hasNext !== false && cursor && issues.length > 0 ? cursor : undefined };
  },
};

const asana: Importer = {
  kind: "tasks",
  listResources: async (acc) => {
    const ws = findArray(await executeTool("ASANA_GET_MULTIPLE_WORKSPACES", acc, { limit: 100 }), ["workspaces"]);
    const out: ImportResource[] = [];
    for (const w of ws.slice(0, 10)) {
      const projects = findArray(
        await executeTool("ASANA_GET_WORKSPACE_PROJECTS", acc, { workspace_gid: String(w?.gid), limit: 100 }),
        ["projects"]
      );
      for (const p of projects) if (p?.gid) out.push({ id: String(p.gid), name: p?.name || p.gid, hint: w?.name });
    }
    return out;
  },
  fetchPage: async ({ connectedAccountId, resource, next }) => {
    const data = await executeTool<any>("ASANA_GET_TASKS_FROM_A_PROJECT", connectedAccountId, {
      project_gid: resource.id,
      limit: PAGE,
      opt_fields: ["name", "notes", "completed", "tags.name", "permalink_url", "created_at", "modified_at", "memberships.section.name", "resource_subtype"],
      ...(typeof next === "string" ? { offset: next } : {}),
    });
    const tasks = findArray(data, ["tasks"]);
    const records: ImportRecord[] = tasks.map((t: any) => {
      const section = t?.memberships?.[0]?.section?.name;
      return {
        itemType: "issue",
        externalId: String(t?.gid),
        title: clamp(t?.name, 300) || "Untitled task",
        text: clamp(t?.notes),
        status: t?.completed ? "Completed" : section || "Open",
        statusCategory: t?.completed ? "done" : statusFromName(section),
        issueType: t?.resource_subtype === "milestone" ? "epic" : "task",
        labels: (t?.tags || []).map((x: any) => x?.name).filter(Boolean),
        url: t?.permalink_url,
        container: resource.name,
        remoteCreatedAt: toDate(t?.created_at),
        remoteUpdatedAt: toDate(t?.modified_at),
      } as ImportRecord;
    });
    const offset = findValue(data, ["offset"]);
    return { records, next: tasks.length > 0 && typeof offset === "string" ? offset : undefined };
  },
};

const clickup: Importer = {
  kind: "tasks",
  listResources: async (acc) => {
    const teams = findArray(await executeTool("CLICKUP_GET_AUTHORIZED_TEAMS_WORKSPACES", acc, {}), ["teams"]);
    return teams.map((t: any) => ({ id: String(t?.id), name: t?.name || String(t?.id), hint: "workspace" })).filter((r) => r.id);
  },
  fetchPage: async ({ connectedAccountId, resource, next }) => {
    const page = typeof next === "number" ? next : 0;
    const data = await executeTool<any>("CLICKUP_GET_FILTERED_TEAM_TASKS", connectedAccountId, {
      team_Id: resource.id,
      page,
      include_closed: true,
      subtasks: true,
      order_by: "created",
      reverse: true,
      include_markdown_description: true,
    });
    const tasks = findArray(data, ["tasks"]);
    const records: ImportRecord[] = tasks.map((t: any) => {
      const type = String(t?.status?.type || "").toLowerCase();
      return {
        itemType: "issue",
        externalId: String(t?.id),
        externalKey: t?.custom_id || undefined,
        title: clamp(t?.name, 300) || "Untitled task",
        text: clamp(t?.markdown_description || t?.text_content || t?.description),
        status: t?.status?.status,
        statusCategory: type === "closed" || type === "done" ? "done" : type === "open" ? "todo" : statusFromName(t?.status?.status),
        priority: priorityFrom(t?.priority?.priority),
        issueType: t?.parent ? "subtask" : "task",
        labels: (t?.tags || []).map((x: any) => x?.name).filter(Boolean),
        url: t?.url,
        container: t?.list?.name || resource.name,
        remoteCreatedAt: toDate(t?.date_created),
        remoteUpdatedAt: toDate(t?.date_updated),
      } as ImportRecord;
    });
    const lastPage = findValue(data, ["last_page"]);
    const more = tasks.length > 0 && lastPage !== true && tasks.length >= PAGE;
    return { records, next: more ? page + 1 : undefined };
  },
};

const monday: Importer = {
  kind: "tasks",
  listResources: async (acc) => {
    const boards = findArray(await executeTool("MONDAY_LIST_BOARDS", acc, { limit: 100, state: "active" }), ["boards"]);
    return boards.map((b: any) => ({ id: String(b?.id), name: b?.name || String(b?.id) })).filter((r) => r.id);
  },
  // MONDAY_LIST_BOARD_ITEMS has no paging parameter — one call per board.
  fetchPage: async ({ connectedAccountId, resource }) => {
    const data = await executeTool<any>("MONDAY_LIST_BOARD_ITEMS", connectedAccountId, { board_id: Number(resource.id) });
    const items = findArray(data, ["items"]);
    const records: ImportRecord[] = items.map((it: any) => {
      const cols: any[] = Array.isArray(it?.column_values) ? it.column_values : [];
      const statusCol = cols.find((c) => c?.type === "status" || /status/i.test(String(c?.id || c?.title || "")));
      const statusText = statusCol?.text;
      return {
        itemType: "issue",
        externalId: String(it?.id),
        title: clamp(it?.name, 300) || "Untitled item",
        text: clamp(cols.filter((c) => c?.text && c !== statusCol).map((c) => `${c?.title || c?.id}: ${c.text}`).join("\n")),
        status: statusText,
        statusCategory: /done|complete/i.test(String(statusText)) ? "done" : /working|progress|stuck|review/i.test(String(statusText)) ? "in_progress" : "todo",
        issueType: "task",
        labels: it?.group?.title ? [String(it.group.title)] : [],
        container: resource.name,
        remoteCreatedAt: toDate(it?.created_at),
        remoteUpdatedAt: toDate(it?.updated_at),
      } as ImportRecord;
    });
    return { records };
  },
};

export const IMPORTERS: Record<string, Importer> = {
  jira, linear, asana, clickup, monday,
};

/** The implicit resource for importers with no picker. */
export const ALL_RESOURCE: ImportResource = { id: "all", name: "Everything" };
