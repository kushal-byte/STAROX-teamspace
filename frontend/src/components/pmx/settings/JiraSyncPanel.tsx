import { useEffect, useState } from "react";
import { Loader2, RefreshCw, Link2, Unlink, ArrowUpRight, AlertTriangle } from "lucide-react";
import { getPmxHeaders } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

interface JiraStatus {
  linked: boolean;
  canLink?: boolean;
  jiraProjectKey?: string;
  jiraProjectName?: string;
  syncUserId?: string;
  inboundActive?: boolean;
  linkedTasks?: number;
  needsAttention?: number;
  lastSyncedAt?: string;
  lastSyncError?: string;
}

interface JiraProject {
  key: string;
  name: string;
}

/**
 * Jira two-way sync controls.
 *
 * Deliberately explicit about three things the user cannot otherwise see:
 * whose connection the sync runs as (a Jira project is shared, Composio
 * connections are per-user), whether inbound events are actually live, and
 * when the last sync happened — so a silent, half-working sync isn't
 * mistaken for a healthy one.
 */
export function JiraSyncPanel({ projectId }: { projectId: string }) {
  const { toast } = useToast();
  const [status, setStatus] = useState<JiraStatus | null>(null);
  const [projects, setProjects] = useState<JiraProject[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [selectedKey, setSelectedKey] = useState("");
  const [busy, setBusy] = useState<null | "link" | "unlink" | "push" | "sync">(null);

  const load = async () => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/jira/status?projectId=${encodeURIComponent(projectId)}`, { headers });
      const json = await res.json();
      if (json.success) setStatus(json.data);
    } catch {
      /* leave previous status in place */
    }
  };

  useEffect(() => { load(); }, [projectId]);

  const loadProjects = async () => {
    setLoadingProjects(true);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/jira/projects`, { headers });
      const json = await res.json();
      if (json.success) setProjects(json.data || []);
      else toast({ variant: "destructive", title: "Jira", description: json.error });
    } catch {
      toast({ variant: "destructive", title: "Jira", description: "Couldn't load your Jira projects." });
    } finally {
      setLoadingProjects(false);
    }
  };

  const call = async (
    kind: "link" | "unlink" | "push" | "sync",
    path: string,
    init: RequestInit,
    onOk: (data: any) => void
  ) => {
    setBusy(kind);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}${path}`, { ...init, headers });
      const json = await res.json();
      if (json.success) onOk(json.data);
      else toast({ variant: "destructive", title: "Jira", description: json.error || "Request failed" });
    } catch {
      toast({ variant: "destructive", title: "Jira", description: "Request failed — check your network." });
    } finally {
      setBusy(null);
      load();
    }
  };

  if (!status) {
    return <div className="py-8 text-center"><Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" /></div>;
  }

  if (!status.linked) {
    return (
      <div className="space-y-3">
        {!status.canLink ? (
          <p className="text-[13px] text-muted-foreground leading-relaxed">
            Connect Jira on the Connectors page first, then come back to choose which project this workspace mirrors to.
          </p>
        ) : (
          <>
            <p className="text-[13px] text-muted-foreground leading-relaxed">
              Mirror Ops tasks to a Jira project. Pushing creates issues; changes made in Jira come back automatically.
              The sync runs as <span className="text-foreground">your</span> Jira connection.
            </p>
            {projects.length === 0 ? (
              <button
                onClick={loadProjects}
                disabled={loadingProjects}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-border hover:bg-muted/40 text-[12px] font-medium text-foreground transition-colors disabled:opacity-60"
              >
                {loadingProjects && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Choose a Jira project
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <select
                  value={selectedKey}
                  onChange={(e) => setSelectedKey(e.target.value)}
                  className="flex-1 bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-ring"
                >
                  <option value="">Select a project…</option>
                  {projects.map((p) => (
                    <option key={p.key} value={p.key}>{p.name} ({p.key})</option>
                  ))}
                </select>
                <button
                  onClick={() => {
                    const picked = projects.find((p) => p.key === selectedKey);
                    if (!picked) return;
                    call("link", "/pmx/jira/link", {
                      method: "POST",
                      body: JSON.stringify({ projectId, jiraProjectKey: picked.key, jiraProjectName: picked.name }),
                    }, (data) => {
                      toast({
                        title: `Linked to ${picked.key}`,
                        description: data?.inboundActive
                          ? "Jira changes will sync back automatically."
                          : "Pushing works, but inbound events couldn't be subscribed — use Sync now to pull changes.",
                      });
                    });
                  }}
                  disabled={!selectedKey || busy === "link"}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[12px] font-semibold transition-colors disabled:opacity-60"
                >
                  {busy === "link" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                  Link
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border/60 bg-card/30 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-foreground">
              {status.jiraProjectName || status.jiraProjectKey}{" "}
              <span className="text-muted-foreground font-normal">({status.jiraProjectKey})</span>
            </p>
            <p className="text-[11.5px] text-muted-foreground mt-1">
              {status.linkedTasks} task{status.linkedTasks === 1 ? "" : "s"} mirrored ·{" "}
              {status.lastSyncedAt ? `last synced ${new Date(status.lastSyncedAt).toLocaleString()}` : "never synced"}
            </p>
          </div>
          <span
            className={`shrink-0 text-[10px] font-semibold rounded px-2 py-0.5 border ${
              status.inboundActive
                ? "text-emerald-400 border-emerald-500/25 bg-emerald-500/5"
                : "text-amber-400 border-amber-500/25 bg-amber-500/5"
            }`}
          >
            {status.inboundActive ? "Two-way" : "Push only"}
          </span>
        </div>

        {!status.inboundActive && (
          <p className="text-[11.5px] text-amber-400/90 mt-2.5 leading-relaxed">
            Inbound events aren't subscribed, so Jira-side changes only arrive when you hit Sync now.
          </p>
        )}

        {(status.lastSyncError || (status.needsAttention ?? 0) > 0) && (
          <p className="flex items-start gap-1.5 text-[11.5px] text-amber-400/90 mt-2.5 leading-relaxed">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
            <span>
              {status.lastSyncError}
              {(status.needsAttention ?? 0) > 0 && ` ${status.needsAttention} task(s) need attention.`}
            </span>
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => call("push", "/pmx/jira/push", { method: "POST", body: JSON.stringify({ projectId }) }, (data) => {
            toast({
              title: "Pushed to Jira",
              description: `${data.pushed} created, ${data.updated} updated${data.failed?.length ? `, ${data.failed.length} failed` : ""}.`,
            });
          })}
          disabled={!!busy}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[12px] font-semibold transition-colors disabled:opacity-60"
        >
          {busy === "push" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUpRight className="h-3.5 w-3.5" />}
          Push unsynced tasks
        </button>

        <button
          onClick={() => call("sync", "/pmx/jira/sync", { method: "POST", body: JSON.stringify({ projectId }) }, (data) => {
            toast({
              title: "Synced from Jira",
              description: `${data.applied} updated${data.conflicts ? `, ${data.conflicts} kept local` : ""} of ${data.checked} checked.`,
            });
          })}
          disabled={!!busy}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-border hover:bg-muted/40 text-[12px] font-medium text-foreground transition-colors disabled:opacity-60"
        >
          {busy === "sync" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Sync now
        </button>

        <button
          onClick={() => call("unlink", `/pmx/jira/link?projectId=${encodeURIComponent(projectId)}`, { method: "DELETE" }, () => {
            setProjects([]); setSelectedKey("");
            toast({ title: "Jira unlinked", description: "Issues already in Jira were left untouched." });
          })}
          disabled={!!busy}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-border/60 hover:border-destructive/40 hover:text-destructive text-[12px] font-medium text-muted-foreground transition-colors disabled:opacity-60"
        >
          {busy === "unlink" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unlink className="h-3.5 w-3.5" />}
          Unlink
        </button>
      </div>

      <p className="text-[11px] text-muted-foreground/70 leading-relaxed">
        Status maps by Jira's status category: To Do, In Progress, Done. Review has no Jira equivalent, so a task in
        review stays in review when Jira says "in progress". If both sides change between syncs, the newer edit wins and
        the other is recorded rather than dropped.
      </p>
    </div>
  );
}
