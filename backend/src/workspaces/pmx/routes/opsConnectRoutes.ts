import { Router } from "express";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import { requireWorkspaceAccess } from "../middleware/workspaceAccess";
import { PmxCalendarShareModel, PmxWorkspaceMemberModel } from "../../../models/Pmx";
import { resolveConnectedAccount } from "../../../lib/composio";
import { CALENDAR_CONNECTORS, fetchCalendarEvents, type CalendarConnector, type ExternalEvent } from "../../../services/opsConnect";

// Ops ↔ outside tools: Customers sync (Stripe / HubSpot) and personal
// calendars on Ops → Calendar. See services/opsConnect.ts for the rules.
export const opsConnectRouter = Router();

// ── Calendars ───────────────────────────────────────────────────────────────

const eventCache = new Map<string, { at: number; events: ExternalEvent[] }>();
const CACHE_MS = 2 * 60 * 1000;

async function eventsFor(userId: string, connectorId: CalendarConnector, from: Date, to: Date): Promise<ExternalEvent[] | null> {
  const conn = await resolveConnectedAccount(userId, connectorId);
  if (!conn) return null;
  const key = `${userId}:${connectorId}:${from.toISOString()}:${to.toISOString()}`;
  const hit = eventCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.events;
  const events = await fetchCalendarEvents(connectorId, conn.connectedAccountId, from, to);
  eventCache.set(key, { at: Date.now(), events });
  if (eventCache.size > 500) eventCache.delete(eventCache.keys().next().value as string);
  return events;
}

// My connected calendars, my sharing choice, and which teammates share busy times.
opsConnectRouter.get("/projects/:projectId/calendar/connections", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const connected: Record<string, boolean> = {};
    for (const c of CALENDAR_CONNECTORS) connected[c] = !!(await resolveConnectedAccount(req.userId!, c));
    const shares = await PmxCalendarShareModel.find({ projectId, shareBusy: true }).select("userId").lean();
    const mine = await PmxCalendarShareModel.findOne({ projectId, userId: req.userId! }).lean();
    res.json({ success: true, data: { connected, shareBusy: !!mine?.shareBusy, sharingUserIds: shares.map((s) => s.userId) } });
  } catch (err) {
    next(err);
  }
});

opsConnectRouter.put("/projects/:projectId/calendar/share", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const shareBusy = req.body?.shareBusy === true;
    await PmxCalendarShareModel.findOneAndUpdate({ projectId, userId: req.userId! }, { $set: { shareBusy } }, { upsert: true });
    res.json({ success: true, data: { shareBusy } });
  } catch (err) {
    next(err);
  }
});

// Events between from and to: mine with titles; teammates who share busy
// times as title-less blocks. A provider that fails is reported, not fatal.
opsConnectRouter.get("/projects/:projectId/calendar/external", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const from = new Date(String(req.query.from || ""));
    const to = new Date(String(req.query.to || ""));
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 62 * 24 * 3600 * 1000) {
      return res.status(400).json({ success: false, error: "Pass from and to (at most two months apart)." });
    }
    const errors: Array<{ provider: string; error: string }> = [];
    const mine: ExternalEvent[] = [];
    for (const c of CALENDAR_CONNECTORS) {
      try {
        const ev = await eventsFor(req.userId!, c, from, to);
        if (ev) mine.push(...ev);
      } catch (err: any) {
        errors.push({ provider: c, error: String(err?.message || err).slice(0, 200) });
      }
    }

    const shares = await PmxCalendarShareModel.find({ projectId, shareBusy: true, userId: { $ne: req.userId! } }).select("userId").lean();
    // Only current members of this workspace.
    const memberIds = new Set((await PmxWorkspaceMemberModel.find({ projectId }).select("userId").lean()).map((m: any) => m.userId));
    const busy: Array<{ userId: string; start: string; end: string; allDay: boolean }> = [];
    for (const s of shares) {
      if (!memberIds.has(s.userId)) continue;
      for (const c of CALENDAR_CONNECTORS) {
        try {
          const ev = await eventsFor(s.userId, c, from, to);
          for (const e of ev || []) busy.push({ userId: s.userId, start: e.start, end: e.end, allDay: e.allDay });
        } catch {
          /* a teammate's broken connection is theirs to fix; skip quietly */
        }
      }
    }
    res.json({ success: true, data: { events: mine, busy, errors } });
  } catch (err) {
    next(err);
  }
});
