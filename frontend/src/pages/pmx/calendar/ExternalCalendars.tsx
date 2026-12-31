import { useCallback, useEffect, useState } from "react";
import { Plug, Eye, EyeOff, RefreshCw } from "lucide-react";
import { getPmxHeaders } from "@/lib/pmxStore";
import { openConnectors } from "@/lib/connectorsModalStore";
import { GoogleCalendarIcon, OutlookCalendarIcon } from "@/components/pmx/connectorIcons";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

// Personal calendars (Google Calendar, Outlook) on Ops → Calendar. Each
// teammate connects their own. You see your own events with titles;
// teammates appear only as "Busy" blocks, and only if they turned on
// "Share busy times". Backed by routes/opsConnectRoutes.ts.

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

export interface ExternalEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  provider: "googlecalendar" | "outlook";
  url?: string;
}
export interface BusyBlock { userId: string; start: string; end: string; allDay: boolean }

interface Connections { connected: Record<"googlecalendar" | "outlook", boolean>; shareBusy: boolean; sharingUserIds: string[] }

export function useExternalCalendar(projectId: string | null, from: Date, to: Date) {
  const [connections, setConnections] = useState<Connections | null>(null);
  const [events, setEvents] = useState<ExternalEvent[]>([]);
  const [busy, setBusy] = useState<BusyBlock[]>([]);
  const [errors, setErrors] = useState<Array<{ provider: string; error: string }>>([]);
  const [loading, setLoading] = useState(false);
  const fromIso = from.toISOString();
  const toIso = to.toISOString();

  const loadConnections = useCallback(async () => {
    if (!projectId) return;
    try {
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/calendar/connections`, { headers: await getPmxHeaders() });
      const json = await res.json();
      if (json.success) setConnections(json.data);
    } catch { /* offline: panel shows connect buttons */ }
  }, [projectId]);

  const loadEvents = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/calendar/external?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`, { headers: await getPmxHeaders() });
      const json = await res.json();
      if (json.success) { setEvents(json.data.events); setBusy(json.data.busy); setErrors(json.data.errors || []); }
    } catch { /* keep what we have */ } finally {
      setLoading(false);
    }
  }, [projectId, fromIso, toIso]);

  useEffect(() => { void loadConnections(); }, [loadConnections]);
  useEffect(() => { void loadEvents(); }, [loadEvents]);
  // Coming back from the Connectors pop-up or another tab: refresh.
  useEffect(() => {
    const onFocus = () => { void loadConnections(); void loadEvents(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadConnections, loadEvents]);

  const setShareBusy = async (shareBusy: boolean) => {
    if (!projectId) return;
    setConnections((c) => (c ? { ...c, shareBusy } : c));
    await fetch(`${API_URL}/pmx/projects/${projectId}/calendar/share`, {
      method: "PUT",
      headers: await getPmxHeaders(),
      body: JSON.stringify({ shareBusy }),
    }).catch(() => {});
    void loadConnections();
  };

  return { connections, events, busy, errors, loading, refresh: loadEvents, setShareBusy };
}

/** Each local day an item touches (an all-day event's end is exclusive). */
export function daysTouched(startIso: string, endIso: string, allDay: boolean): Date[] {
  const start = new Date(startIso);
  const end = new Date(new Date(endIso).getTime() - (allDay ? 1 : 0));
  const out: Date[] = [];
  const d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  for (let i = 0; i < 62 && d <= end; i++) {
    out.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return out.length ? out : [new Date(start.getFullYear(), start.getMonth(), start.getDate())];
}

export function timeLabel(iso: string, allDay: boolean): string {
  return allDay ? "All day" : new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const PROVIDERS = [
  { id: "googlecalendar" as const, name: "Google Calendar", Icon: GoogleCalendarIcon },
  { id: "outlook" as const, name: "Outlook", Icon: OutlookCalendarIcon },
];

export function ExternalCalendarPanel({
  connections, errors, loading, onRefresh, onShareChange, sharingNames,
}: {
  connections: Connections | null;
  errors: Array<{ provider: string; error: string }>;
  loading: boolean;
  onRefresh: () => void;
  onShareChange: (v: boolean) => void;
  sharingNames: string[];
}) {
  const anyConnected = !!connections && (connections.connected.googlecalendar || connections.connected.outlook);
  return (
    <div className="rounded-xl border border-border/60 bg-card/30 p-3 space-y-2.5" data-testid="external-calendars">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-foreground">Your calendars</p>
        {anyConnected && (
          <button onClick={onRefresh} title="Refresh events" className="rounded p-1 text-muted-foreground hover:bg-muted/40 hover:text-foreground">
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </button>
        )}
      </div>
      <div className="space-y-1.5">
        {PROVIDERS.map((p) => {
          const on = !!connections?.connected[p.id];
          const err = errors.find((e) => e.provider === p.id);
          return (
            <div key={p.id} className="flex items-center gap-2">
              <span className="[&>svg]:h-6 [&>svg]:w-6"><p.Icon /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-foreground">{p.name}</span>
                <span className={cn("block text-[10.5px]", err ? "text-amber-400" : on ? "text-emerald-400" : "text-muted-foreground")}>
                  {err ? "Couldn't read events. Reconnect it." : on ? "Showing your events" : "Not connected"}
                </span>
              </span>
              {(!on || err) && (
                <button
                  onClick={() => openConnectors("discover", p.name)}
                  className="flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-[11px] text-foreground hover:bg-muted/40"
                >
                  <Plug className="h-3 w-3" /> {on ? "Reconnect" : "Connect"}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {anyConnected && (
        <label className="flex items-start gap-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
          <Switch checked={!!connections?.shareBusy} onCheckedChange={onShareChange} className="mt-0.5 scale-75" aria-label="Share busy times with this workspace" />
          <span>
            <span className="flex items-center gap-1 font-medium text-foreground">
              {connections?.shareBusy ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} Share busy times
            </span>
            Teammates see when you're busy, never what the meeting is.
          </span>
        </label>
      )}
      <p className="text-[10.5px] text-muted-foreground">
        {sharingNames.length
          ? `Showing busy times for ${sharingNames.slice(0, 3).join(", ")}${sharingNames.length > 3 ? ` and ${sharingNames.length - 3} more` : ""}.`
          : "Each teammate connects their own calendar here."}
      </p>
    </div>
  );
}
