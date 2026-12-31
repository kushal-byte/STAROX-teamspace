import { useEffect, useState } from "react";
import { Loader2, Link2, Unlink, RefreshCw, AlertTriangle } from "lucide-react";
import { getPmxHeaders } from "@/lib/pmxStore";

import { confirmDialog } from "@/lib/dialogs";
const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

interface SlackLinkStatus {
  linked: boolean;
  canLink?: boolean;
  slackChannelId?: string;
  slackChannelName?: string;
  pushEnabled?: boolean;
  inboundActive?: boolean;
  mirrored?: number;
  inbound?: number;
  lastSyncedAt?: string;
  lastSyncError?: string;
}

/**
 * Mirror this conversation to a Slack channel, both ways.
 *
 * Shows the two things a user cannot otherwise tell apart: whether inbound
 * events are actually subscribed (without them Slack messages only arrive on
 * a manual sync), and whether outbound push is on — which is separately
 * toggleable because posting into someone's Slack is a bigger commitment
 * than reading from it.
 */
export function SlackLinkPanel({ conversationId }: { conversationId: string }) {
  const [status, setStatus] = useState<SlackLinkStatus | null>(null);
  const [channels, setChannels] = useState<{ id: string; name: string; isPrivate: boolean }[]>([]);
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/wire/conversations/${conversationId}/slack`, { headers });
      const json = await res.json();
      if (json.success) setStatus(json.data);
      // A failed status read must resolve the loading state, not spin
      // forever — the panel shows the reason instead.
      else { setStatus({ linked: false, canLink: false }); setError(json.error || "Couldn't load sync status"); }
    } catch {
      setStatus({ linked: false, canLink: false });
      setError("Couldn't load sync status");
    }
  };

  useEffect(() => { load(); }, [conversationId]);

  const call = async (kind: string, path: string, init: RequestInit, after?: (data: any) => void) => {
    setBusy(kind);
    setError(null);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}${path}`, { ...init, headers });
      const json = await res.json();
      if (json.success) after?.(json.data);
      else setError(json.error || "Request failed");
    } catch {
      setError("Request failed — check your network.");
    } finally {
      setBusy(null);
      load();
    }
  };

  const loadChannels = async () => {
    setPicking(true);
    setBusy("channels");
    setError(null);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/wire/slack/channels`, { headers });
      const json = await res.json();
      if (json.success) setChannels(json.data || []);
      else setError(json.error || "Couldn't load Slack channels");
    } catch {
      setError("Couldn't load Slack channels");
    } finally {
      setBusy(null);
    }
  };

  if (!status) {
    return <div className="py-3 text-center"><Loader2 className="h-3.5 w-3.5 animate-spin mx-auto text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-2">
      <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Slack mirror</label>

      {!status.linked ? (
        !status.canLink ? (
          <p className="text-[11.5px] text-muted-foreground leading-relaxed">
            Connect Slack on the Connectors page to mirror this channel.
          </p>
        ) : !picking ? (
          <button
            onClick={loadChannels}
            className="w-full inline-flex items-center justify-center gap-1.5 h-8 rounded-lg border border-border hover:bg-muted/40 text-[11.5px] font-medium text-foreground transition-colors"
          >
            <Link2 className="h-3.5 w-3.5" /> Link a Slack channel
          </button>
        ) : (
          <div className="space-y-1.5">
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              disabled={busy === "channels"}
              className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-[11.5px] text-foreground focus:outline-none focus:border-ring"
            >
              <option value="">{busy === "channels" ? "Loading…" : "Select a channel…"}</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>#{c.name}{c.isPrivate ? " (private)" : ""}</option>
              ))}
            </select>
            <button
              onClick={() => {
                const channel = channels.find((c) => c.id === selected);
                if (!channel) return;
                call("link", `/pmx/wire/conversations/${conversationId}/slack`, {
                  method: "POST",
                  body: JSON.stringify({ slackChannelId: channel.id, slackChannelName: channel.name }),
                }, () => setPicking(false));
              }}
              disabled={!selected || busy === "link"}
              className="w-full inline-flex items-center justify-center gap-1.5 h-8 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground text-[11.5px] font-semibold transition-colors"
            >
              {busy === "link" && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Link
            </button>
          </div>
        )
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-foreground truncate">
              #{status.slackChannelName || status.slackChannelId}
            </span>
            <span
              className={`shrink-0 text-[9px] font-semibold rounded px-1.5 py-0.5 border ${
                status.inboundActive
                  ? "text-emerald-400 border-emerald-500/25 bg-emerald-500/5"
                  : "text-amber-400 border-amber-500/25 bg-amber-500/5"
              }`}
            >
              {status.inboundActive ? "Two-way" : "Manual pull"}
            </span>
          </div>

          <p className="text-[10.5px] text-muted-foreground">
            {status.mirrored ?? 0} mirrored · {status.inbound ?? 0} from Slack
          </p>

          <label className="flex items-center gap-2 text-[11.5px] text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={!!status.pushEnabled}
              onChange={(e) =>
                call("push", `/pmx/wire/conversations/${conversationId}/slack`, {
                  method: "PATCH",
                  body: JSON.stringify({ pushEnabled: e.target.checked }),
                })
              }
              className="accent-sky-500"
            />
            Post messages typed here into Slack
          </label>

          {status.lastSyncError && (
            <p className="flex items-start gap-1 text-[10.5px] text-amber-400/90 leading-relaxed">
              <AlertTriangle className="h-3 w-3 shrink-0 mt-px" /> {status.lastSyncError}
            </p>
          )}

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => call("sync", `/pmx/wire/conversations/${conversationId}/slack/sync`, { method: "POST" })}
              disabled={!!busy}
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-7 rounded-lg border border-border hover:bg-muted/40 text-[11px] font-medium text-foreground transition-colors disabled:opacity-50"
            >
              {busy === "sync" ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Sync now
            </button>
            <button
              onClick={async () => {
                if (!await confirmDialog("Unlink this Slack channel? Messages already in either place stay where they are.")) return;
                call("unlink", `/pmx/wire/conversations/${conversationId}/slack`, { method: "DELETE" });
              }}
              disabled={!!busy}
              className="inline-flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-lg border border-border/60 hover:border-destructive/40 hover:text-destructive text-[11px] font-medium text-muted-foreground transition-colors disabled:opacity-50"
            >
              {busy === "unlink" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Unlink className="h-3 w-3" />}
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-[10.5px] text-red-400 leading-relaxed">{error}</p>}
    </div>
  );
}
