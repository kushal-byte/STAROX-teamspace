/**
 * Ops ↔ outside tools, through each person's own Composio connection:
 *
 *  - Calendars: read a person's own Google Calendar / Outlook events for the
 *    Ops calendar. Titles are only ever shown to that person; teammates get
 *    start/end "Busy" blocks, and only when the person opted in.
 *
 * Composio wraps provider payloads inconsistently and tool slugs differ
 * between toolkit versions, so arrays are found by key and a short list of
 * known slugs is tried in order.
 */
import { executeTool } from "../lib/composio";
import { findArray } from "./connectorImport/importers";

/** Try each tool slug until one exists; rethrow the last error. */
async function executeFirst<T = any>(slugs: string[], acc: string, args: Record<string, any>): Promise<T> {
  let lastErr: unknown;
  for (const slug of slugs) {
    try {
      return await executeTool<T>(slug, acc, args);
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || "");
      // Only fall through on "this tool doesn't exist"; real failures stop.
      if (!/not found|unknown|does not exist|invalid tool|no tool/i.test(msg)) throw err;
    }
  }
  throw lastErr;
}

// ── Calendars ───────────────────────────────────────────────────────────────

export interface ExternalEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  provider: "googlecalendar" | "outlook";
  url?: string;
}

function toIso(v: any): { iso: string | null; allDay: boolean } {
  if (!v) return { iso: null, allDay: false };
  if (typeof v === "string") return { iso: new Date(v).toISOString(), allDay: /^\d{4}-\d{2}-\d{2}$/.test(v) };
  if (v.dateTime) return { iso: new Date(v.timeZone && !/[zZ]|[+-]\d\d:?\d\d$/.test(v.dateTime) ? `${v.dateTime}Z` : v.dateTime).toISOString(), allDay: false };
  if (v.date) return { iso: new Date(`${v.date}T00:00:00Z`).toISOString(), allDay: true };
  return { iso: null, allDay: false };
}

export async function fetchGoogleEvents(acc: string, from: Date, to: Date): Promise<ExternalEvent[]> {
  const data = await executeFirst<any>(["GOOGLECALENDAR_EVENTS_LIST", "GOOGLECALENDAR_LIST_EVENTS", "GOOGLECALENDAR_FIND_EVENT"], acc, {
    calendarId: "primary",
    calendar_id: "primary",
    timeMin: from.toISOString(),
    timeMax: to.toISOString(),
    singleEvents: true,
    orderBy: "startTime",
    maxResults: 250,
  });
  const items = findArray(data, ["items", "events", "event_data"]);
  const out: ExternalEvent[] = [];
  for (const e of items) {
    if (e.status === "cancelled") continue;
    const s = toIso(e.start);
    const en = toIso(e.end);
    if (!s.iso || !en.iso) continue;
    out.push({ id: String(e.id), title: String(e.summary || "Busy"), start: s.iso, end: en.iso, allDay: s.allDay, provider: "googlecalendar", url: e.htmlLink });
  }
  return out;
}

export async function fetchOutlookEvents(acc: string, from: Date, to: Date): Promise<ExternalEvent[]> {
  const data = await executeFirst<any>(["OUTLOOK_GET_CALENDAR_VIEW", "OUTLOOK_LIST_EVENTS", "OUTLOOK_OUTLOOK_LIST_EVENTS"], acc, {
    start_datetime: from.toISOString(),
    end_datetime: to.toISOString(),
    startDateTime: from.toISOString(),
    endDateTime: to.toISOString(),
    top: 250,
  });
  const items = findArray(data, ["value", "events", "items"]);
  const out: ExternalEvent[] = [];
  for (const e of items) {
    if (e.isCancelled) continue;
    const s = toIso(e.start);
    const en = toIso(e.end);
    if (!s.iso || !en.iso) continue;
    // Some tool versions ignore the window; keep only what overlaps it.
    if (new Date(en.iso) < from || new Date(s.iso) > to) continue;
    out.push({ id: String(e.id), title: String(e.subject || "Busy"), start: s.iso, end: en.iso, allDay: !!e.isAllDay || s.allDay, provider: "outlook", url: e.webLink });
  }
  return out;
}

export const CALENDAR_CONNECTORS = ["googlecalendar", "outlook"] as const;
export type CalendarConnector = (typeof CALENDAR_CONNECTORS)[number];

export async function fetchCalendarEvents(connectorId: CalendarConnector, acc: string, from: Date, to: Date): Promise<ExternalEvent[]> {
  return connectorId === "googlecalendar" ? fetchGoogleEvents(acc, from, to) : fetchOutlookEvents(acc, from, to);
}
