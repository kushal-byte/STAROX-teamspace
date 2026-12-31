/**
 * CSV -> Ops tasks. The file-based way into Ops for teams leaving Trello,
 * Jira, Asana, Linear, ClickUp or a spreadsheet: every one of those exports
 * a CSV, and they all name the same handful of columns differently. Columns
 * are matched by name (case-insensitive) against the aliases below; nothing
 * else in the file is needed.
 *
 * Rows become ImportRecords and go through the same writer as connector
 * imports (runner.ts importRecords), so a re-upload of the same export
 * updates tasks instead of duplicating them.
 */
import Papa from "papaparse";
import { createHash } from "node:crypto";
import { clamp, type ImportRecord, type TaskIssueType, type TaskPriority, type TaskStatus } from "./importers";

export const CSV_TASKS_ID = "csv-tasks";
export const MAX_CSV_ROWS = 5_000;

const ALIASES = {
  title: ["summary", "title", "name", "task name", "card name", "task", "issue", "subject"],
  description: ["description", "notes", "card description", "body", "details", "content"],
  status: ["status", "state", "list", "list name", "section/column", "section", "column", "stage", "progress"],
  priority: ["priority"],
  labels: ["labels", "label", "tags", "tag"],
  type: ["issue type", "type", "item type", "work type"],
  key: ["issue key", "key", "identifier", "id", "card id", "task id", "issue id", "card #", "card number"],
  due: ["due date", "due", "due on", "deadline"],
  url: ["url", "link", "card url", "permalink"],
} as const;

type Field = keyof typeof ALIASES;

function headerIndex(headers: string[]): Partial<Record<Field, string>> {
  const norm = new Map(headers.map((h) => [h.trim().toLowerCase(), h]));
  const out: Partial<Record<Field, string>> = {};
  for (const field of Object.keys(ALIASES) as Field[]) {
    for (const alias of ALIASES[field]) {
      const hit = norm.get(alias);
      if (hit) { out[field] = hit; break; }
    }
  }
  return out;
}

function statusFrom(raw: string): TaskStatus {
  const v = raw.toLowerCase();
  if (/done|complete|closed|resolved|shipped|released|archiv|cancel/.test(v)) return "done";
  if (/progress|doing|review|started|working|active|testing|qa/.test(v)) return "in_progress";
  return "todo";
}

function priorityFrom(raw: string): TaskPriority | undefined {
  const v = raw.toLowerCase();
  if (!v) return undefined;
  if (/highest|urgent|blocker|critical|p0/.test(v)) return "highest";
  if (/high|major|p1/.test(v)) return "high";
  if (/medium|normal|p2/.test(v)) return "medium";
  if (/lowest|trivial|p4/.test(v)) return "lowest";
  if (/low|minor|p3/.test(v)) return "low";
  return undefined;
}

function typeFrom(raw: string): TaskIssueType {
  const v = raw.toLowerCase();
  if (v.includes("epic")) return "epic";
  if (v.includes("story")) return "story";
  if (v.includes("bug") || v.includes("defect")) return "bug";
  if (v.includes("sub")) return "subtask";
  return "task";
}

export interface ParsedCsvTasks {
  records: ImportRecord[];
  skipped: number;
  /** Which CSV column fed which task field — shown back to the user. */
  mapping: Partial<Record<Field, string>>;
}

export function parseCsvTasks(buffer: Buffer, fileName: string): ParsedCsvTasks {
  const text = buffer.toString("utf8").replace(/^﻿/, "");
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: "greedy" });
  const headers = parsed.meta.fields || [];
  const mapping = headerIndex(headers);
  if (!mapping.title) {
    throw new Error(`Couldn't find a title column in ${fileName}. Expected one of: Summary, Title, Name, Task Name or Card Name.`);
  }

  const rows = parsed.data.slice(0, MAX_CSV_ROWS);
  let skipped = Math.max(0, parsed.data.length - MAX_CSV_ROWS);
  const records: ImportRecord[] = [];
  const get = (row: Record<string, string>, f: Field) => (mapping[f] ? String(row[mapping[f]!] ?? "").trim() : "");

  for (const row of rows) {
    const title = get(row, "title");
    if (!title) { skipped += 1; continue; }
    const key = get(row, "key");
    const description = get(row, "description");
    // Without an id column, the title + description identify the row, so
    // re-uploading the same export still updates rather than duplicates.
    const externalId = key || createHash("sha1").update(`${title}\n${description}`).digest("hex").slice(0, 24);
    const status = get(row, "status");
    const due = get(row, "due");
    records.push({
      itemType: "issue",
      externalId,
      externalKey: key || undefined,
      title: clamp(title, 300),
      text: clamp(description),
      status: status || undefined,
      statusCategory: statusFrom(status),
      priority: priorityFrom(get(row, "priority")),
      issueType: typeFrom(get(row, "type")),
      labels: get(row, "labels").split(/[,;|]/).map((l) => l.trim()).filter(Boolean).slice(0, 15),
      url: get(row, "url") || undefined,
      container: fileName,
      meta: due && !isNaN(new Date(due).getTime()) ? { due } : undefined,
    });
  }
  return { records, skipped, mapping };
}
