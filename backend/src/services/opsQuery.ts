import { PmxSprintModel } from "../models/Pmx";

export interface ParsedQuery {
  mongoFilter: Record<string, any>;
  sort: Record<string, 1 | -1>;
}

export interface VisualFilterRule {
  field: string;
  op: "=" | "!=" | ">" | "<" | ">=" | "<=" | "in" | "not in" | "contains";
  value: string;
}

/**
 * Builds a valid query string from an array of visual filter rules.
 */
export function buildQueryFromRules(rules: VisualFilterRule[], orderBy?: { field: string; dir: "ASC" | "DESC" }): string {
  if (!rules || rules.length === 0) return "";
  const clauses = rules
    .filter((r) => r.field && r.value !== undefined && r.value !== "")
    .map((r) => {
      let val = r.value.trim();
      if (val.startsWith("(") && val.endsWith(")")) {
        // tuple for 'in'
        return `${r.field} ${r.op} ${val}`;
      }
      if (["me()", "openSprints()", "startOfWeek()", "now()"].includes(val)) {
        return `${r.field} ${r.op} ${val}`;
      }
      if (!val.startsWith('"') && !val.startsWith("'") && (val.includes(" ") || val.includes("-"))) {
        val = `"${val}"`;
      }
      return `${r.field} ${r.op} ${val}`;
    });

  let qs = clauses.join(" AND ");
  if (orderBy && orderBy.field) {
    qs += ` ORDER BY ${orderBy.field} ${orderBy.dir || "ASC"}`;
  }
  return qs;
}

/**
 * Turns an Ops text query into a MongoDB filter and sort specification.
 */
export async function parseOpsQuery(
  rawQuery: string,
  projectId: string,
  currentUserId: string
): Promise<ParsedQuery> {
  const defaultResult: ParsedQuery = {
    mongoFilter: { projectId, isDeleted: false },
    sort: { rank: 1, createdAt: -1 },
  };

  if (!rawQuery || !rawQuery.trim()) {
    return defaultResult;
  }

  let text = rawQuery.trim();
  const sort: Record<string, 1 | -1> = {};

  // Extract ORDER BY clause if present
  const orderMatch = text.match(/\s+ORDER\s+BY\s+([a-zA-Z0-9_.]+)(?:\s+(ASC|DESC))?/i);
  if (orderMatch) {
    const sortFieldRaw = orderMatch[1];
    const sortDir = (orderMatch[2] || "ASC").toUpperCase() === "DESC" ? -1 : 1;
    const sortField = mapFieldToDb(sortFieldRaw);
    sort[sortField] = sortDir;
    text = text.slice(0, orderMatch.index).trim();
  } else {
    sort["rank"] = 1;
    sort["createdAt"] = -1;
  }

  if (!text) {
    return { mongoFilter: { projectId, isDeleted: false }, sort };
  }

  // Pre-resolve function values
  let openSprintIds: string[] = [];
  if (text.includes("openSprints()")) {
    const openSprints = await PmxSprintModel.find({
      projectId,
      isDeleted: false,
      status: { $in: ["planned", "active"] },
    }).select("_id");
    openSprintIds = openSprints.map((s) => s._id.toString());
  }

  const startOfWeekDate = getStartOfWeek();
  const nowDate = new Date();

  // Split by OR groups, then AND expressions inside each group
  // Supports e.g. "status = Done OR (assignee = me AND priority = high)"
  // Basic boolean parser:
  const orParts = splitByTopLevel(text, "OR");
  const orFilters: Record<string, any>[] = [];

  for (const orPart of orParts) {
    const andParts = splitByTopLevel(orPart.trim(), "AND");
    const andFilter: Record<string, any> = { projectId, isDeleted: false };

    for (let part of andParts) {
      part = stripOuterParens(part.trim());
      if (!part) continue;

      const expr = parseExpression(part);
      if (!expr) continue;

      const { fieldRaw, op, rawVal } = expr;
      const dbField = mapFieldToDb(fieldRaw);
      const val = resolveVal(rawVal, currentUserId, openSprintIds, startOfWeekDate, nowDate);

      applyCondition(andFilter, dbField, op, val);
    }

    orFilters.push(andFilter);
  }

  let finalMongoFilter: Record<string, any>;
  if (orFilters.length === 0) {
    finalMongoFilter = { projectId, isDeleted: false };
  } else if (orFilters.length === 1) {
    finalMongoFilter = orFilters[0];
  } else {
    finalMongoFilter = { $or: orFilters };
  }

  return { mongoFilter: finalMongoFilter, sort };
}

function mapFieldToDb(field: string): string {
  const lower = field.toLowerCase().trim();
  switch (lower) {
    case "key":
      return "key";
    case "title":
      return "title";
    case "description":
    case "desc":
      return "description";
    case "status":
      return "status";
    case "statusid":
      return "statusId";
    case "priority":
      return "priority";
    case "assignee":
    case "assigneeuserid":
    case "owner":
      return "assigneeUserId";
    case "reporter":
    case "reporteruserid":
      return "reporterUserId";
    case "type":
    case "issuetype":
      return "issueType";
    case "sprint":
    case "sprintid":
      return "sprintId";
    case "milestone":
    case "milestoneid":
      return "milestoneId";
    case "release":
    case "fixversion":
    case "fixversionids":
      return "fixVersionIds";
    case "label":
    case "labels":
      return "labels";
    case "points":
    case "storypoints":
      return "storyPoints";
    case "isblocked":
    case "blocked":
      return "isBlocked";
    case "team":
    case "teamid":
      return "teamId";
    case "duedate":
    case "due":
      return "dueDate";
    case "createdat":
    case "created":
      return "createdAt";
    case "updatedat":
    case "updated":
      return "updatedAt";
    default:
      if (field.startsWith("cf_") || field.startsWith("customFields.")) {
        return field.startsWith("customFields.") ? field : `customFields.${field.slice(3)}`;
      }
      return `customFields.${field}`;
  }
}

function stripOuterParens(str: string): string {
  while (str.startsWith("(") && str.endsWith(")")) {
    let depth = 0;
    let balanced = true;
    for (let i = 0; i < str.length - 1; i++) {
      if (str[i] === "(") depth++;
      else if (str[i] === ")") depth--;
      if (depth === 0) {
        balanced = false;
        break;
      }
    }
    if (balanced) {
      str = str.slice(1, -1).trim();
    } else {
      break;
    }
  }
  return str;
}

function splitByTopLevel(text: string, delimiter: "AND" | "OR"): string[] {
  const result: string[] = [];
  let depth = 0;
  let inQuote = false;
  let quoteChar = "";
  let lastIndex = 0;
  const re = new RegExp(`\\b${delimiter}\\b`, "i");

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ((c === '"' || c === "'") && (i === 0 || text[i - 1] !== "\\")) {
      if (!inQuote) {
        inQuote = true;
        quoteChar = c;
      } else if (c === quoteChar) {
        inQuote = false;
      }
    } else if (!inQuote) {
      if (c === "(") depth++;
      else if (c === ")") depth--;
      else if (depth === 0) {
        const sub = text.slice(i);
        const match = sub.match(re);
        if (match && match.index === 0) {
          result.push(text.slice(lastIndex, i).trim());
          i += match[0].length;
          lastIndex = i;
        }
      }
    }
  }

  if (lastIndex < text.length) {
    result.push(text.slice(lastIndex).trim());
  }
  return result.filter((r) => r.length > 0);
}

function parseExpression(part: string): { fieldRaw: string; op: string; rawVal: string } | null {
  // Support operators: !=, <=, >=, =, <, >, ~ (contains), "not in", "in"
  const opRegex = /^(.*?)\s*(<=|>=|!=|=|~|<|>|\bnot\s+in\b|\bin\b)\s*(.*)$/i;
  const match = part.match(opRegex);
  if (!match) return null;

  return {
    fieldRaw: match[1].trim(),
    op: match[2].trim().toLowerCase(),
    rawVal: match[3].trim(),
  };
}

function resolveVal(
  rawVal: string,
  userId: string,
  openSprintIds: string[],
  startOfWeek: Date,
  now: Date
): any {
  // Check for functions
  if (rawVal.toLowerCase() === "me()") return userId;
  if (rawVal.toLowerCase() === "opensprints()") return openSprintIds;
  if (rawVal.toLowerCase() === "startofweek()") return startOfWeek;
  if (rawVal.toLowerCase() === "now()") return now;

  // Check for list/tuple like (v1, v2, v3)
  if (rawVal.startsWith("(") && rawVal.endsWith(")")) {
    const inner = rawVal.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(",").map((s) => cleanString(s.trim()));
  }

  // Check boolean
  if (rawVal.toLowerCase() === "true") return true;
  if (rawVal.toLowerCase() === "false") return false;
  if (rawVal.toLowerCase() === "null") return null;

  // Check number
  if (/^-?\d+(\.\d+)?$/.test(rawVal)) {
    return Number(rawVal);
  }

  return cleanString(rawVal);
}

function cleanString(str: string): string {
  if ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
    return str.slice(1, -1);
  }
  return str;
}

function applyCondition(filter: Record<string, any>, field: string, op: string, val: any) {
  // Status mapping: if field is status and value is "done", "in_progress", "todo", etc.
  if (field === "status" && typeof val === "string") {
    val = val.toLowerCase().replace(/\s+/g, "_");
    if (val === "in_review" || val === "review") val = "review";
    if (val === "to_do" || val === "todo") val = "todo";
  }

  switch (op) {
    case "=":
      filter[field] = val;
      break;
    case "!=":
      filter[field] = { $ne: val };
      break;
    case ">":
      filter[field] = { $gt: val };
      break;
    case ">=":
      filter[field] = { $gte: val };
      break;
    case "<":
      filter[field] = { $lt: val };
      break;
    case "<=":
      filter[field] = { $lte: val };
      break;
    case "~":
      // Text contains regex
      filter[field] = { $regex: String(val), $options: "i" };
      break;
    case "in":
      if (Array.isArray(val)) {
        filter[field] = { $in: val };
      } else {
        filter[field] = val;
      }
      break;
    case "not in":
      if (Array.isArray(val)) {
        filter[field] = { $nin: val };
      } else {
        filter[field] = { $ne: val };
      }
      break;
    default:
      filter[field] = val;
  }
}

function getStartOfWeek(): Date {
  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1); // Monday
  const d = new Date(now.setDate(diff));
  d.setHours(0, 0, 0, 0);
  return d;
}
