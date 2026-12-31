/**
 * One-time connector imports — the dialog that starts one and the panel
 * that tracks them. Backed by backend/src/workspaces/pmx/routes/imports.ts.
 *
 * Brings another tool's data in once: Jira, Linear, Asana, ClickUp and Monday
 * issues into the Ops backlog, a Slack export into Wire.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Upload, RotateCcw, Trash2, ListChecks, MessageCircle, AlertCircle, CheckCircle2, Download } from "lucide-react";
import { getPmxHeaders } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

export const SLACK_EXPORT_ID = "slack-export";

export type ImportKind = "tasks" | "chat";

export interface ImportCatalog {
  importable: Record<string, { label: string; kind: ImportKind; description: string; picksResources: boolean }>;
  live: string[];
  consent: { version: string; text: string[] };
  limits: { itemsPerImport: number };
}

export interface ImportJob {
  id: string;
  connectorId: string;
  label: string;
  kind: ImportKind;
  resources: Array<{ id: string; name?: string }>;
  status: "queued" | "running" | "completed" | "partial" | "failed" | "interrupted";
  phase: string;
  counts: { fetched: number; created: number; updated: number; skipped: number; failed: number };
  problems: string[];
  inputId?: string;
  wireConversationIds: string[];
  disconnectedAt?: string;
  createdAt: string;
  finishedAt?: string;
}

export async function fetchImportCatalog(): Promise<ImportCatalog | null> {
  try {
    const headers = await getPmxHeaders();
    const res = await fetch(`${API_URL}/pmx/imports/catalog`, { headers });
    const json = await res.json();
    return json.success ? json.data : null;
  } catch {
    return null;
  }
}

const ACTIVE = new Set(["queued", "running"]);

// ── Start-an-import dialog ──────────────────────────────────────────────────

export function ImportDialog({
  connectorId,
  catalog,
  projectId,
  workspaceName,
  onClose,
  onStarted,
}: {
  connectorId: string | null;
  catalog: ImportCatalog | null;
  projectId: string | null;
  workspaceName?: string;
  onClose: () => void;
  onStarted: () => void;
}) {
  const { toast } = useToast();
  const entry = connectorId && catalog ? catalog.importable[connectorId] : undefined;
  const isSlackExport = connectorId === SLACK_EXPORT_ID;

  const [resources, setResources] = useState<Array<{ id: string; name: string; hint?: string }>>([]);
  const [resourcesLoading, setResourcesLoading] = useState(false);
  const [resourcesError, setResourcesError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [disconnectAfter, setDisconnectAfter] = useState(true);
  const [consent, setConsent] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPicked(new Set());
    setConsent(false);
    setFile(null);
    setError(null);
    setUploadPct(null);
    setDisconnectAfter(true);
    setResources([]);
    setResourcesError(null);
    if (!connectorId || !entry?.picksResources) return;

    let cancelled = false;
    (async () => {
      setResourcesLoading(true);
      try {
        const headers = await getPmxHeaders();
        const res = await fetch(`${API_URL}/pmx/imports/${connectorId}/resources`, { headers });
        const json = await res.json();
        if (cancelled) return;
        if (json.success) setResources(json.data || []);
        else setResourcesError(json.error || "Could not load what to import");
      } catch {
        if (!cancelled) setResourcesError("Could not load what to import");
      } finally {
        if (!cancelled) setResourcesLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [connectorId, entry?.picksResources]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const canSubmit =
    !!projectId && consent && !submitting &&
    (isSlackExport ? !!file : !entry?.picksResources || picked.size > 0);

  const startApiImport = async () => {
    const headers = await getPmxHeaders();
    const res = await fetch(`${API_URL}/pmx/projects/${projectId}/imports`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        connectorId,
        resources: resources.filter((r) => picked.has(r.id)).map((r) => ({ id: r.id, name: r.name })),
        disconnectAfter,
        consent: true,
        consentVersion: catalog!.consent.version,
      }),
    });
    return res.json();
  };

  // XHR rather than fetch for upload progress — exports can be large.
  const uploadSlackExport = async (): Promise<any> => {
    const token = await (window as any).Clerk?.session?.getToken();
    const form = new FormData();
    form.append("file", file!);
    form.append("consent", "true");
    form.append("consentVersion", catalog!.consent.version);
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_URL}/pmx/projects/${projectId}/imports/slack-export`);
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) setUploadPct(Math.round((e.loaded / e.total) * 100)); };
      xhr.onload = () => {
        try { resolve(JSON.parse(xhr.responseText)); } catch { reject(new Error("Unexpected server response")); }
      };
      xhr.onerror = () => reject(new Error("Upload failed — check your network and try again"));
      xhr.send(form);
    });
  };

  const submit = async () => {
    if (!canSubmit || !catalog) return;
    setSubmitting(true);
    setError(null);
    try {
      const json = isSlackExport ? await uploadSlackExport() : await startApiImport();
      if (!json?.success) {
        setError(json?.error || "Could not start the import");
        return;
      }
      toast({ title: "Import started", description: `${entry?.label || "Data"} is being imported into ${workspaceName || "this workspace"}.` });
      onStarted();
      onClose();
    } catch (err: any) {
      setError(err?.message || "Could not start the import");
    } finally {
      setSubmitting(false);
      setUploadPct(null);
    }
  };

  return (
    <Dialog open={!!connectorId} onOpenChange={(open) => { if (!open && !submitting) onClose(); }}>
      <DialogContent className="bg-card border-border/60 text-foreground max-w-lg rounded-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader className="text-left">
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <Download className="h-4 w-4 text-primary" /> Import from {entry?.label || "connector"}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {entry?.description} Imported into <span className="font-semibold text-foreground">{workspaceName || "your active workspace"}</span>, once.
          </DialogDescription>
        </DialogHeader>

        {!projectId && (
          <p className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-500">
            Open a workspace first — imports land in the active workspace.
          </p>
        )}

        {isSlackExport && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground leading-relaxed">
              In Slack, a workspace owner or admin exports data from <span className="text-foreground">Settings &amp; administration → Workspace settings → Import/Export Data → Export</span>.
              Upload the .zip here. Public channels are imported; DMs and private channels are skipped.
            </p>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-3 text-xs hover:bg-muted/30">
              <Upload className="h-4 w-4 text-muted-foreground" />
              <span className="truncate">{file ? `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)` : "Choose Slack export .zip"}</span>
              <input
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
            {uploadPct !== null && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-all" style={{ width: `${uploadPct}%` }} />
              </div>
            )}
          </div>
        )}

        {entry?.picksResources && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">What to import</p>
              {resources.length > 1 && (
                <button
                  className="text-[11px] text-primary hover:underline"
                  onClick={() => setPicked(picked.size === resources.length ? new Set() : new Set(resources.map((r) => r.id)))}
                >
                  {picked.size === resources.length ? "Clear" : "Select all"}
                </button>
              )}
            </div>
            {resourcesLoading ? (
              <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…</div>
            ) : resourcesError ? (
              <p className="text-xs text-destructive">{resourcesError}</p>
            ) : resources.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nothing found in this account.</p>
            ) : (
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border/50 p-1.5">
                {resources.map((r) => (
                  <label key={r.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted/40">
                    <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} className="accent-primary" />
                    <span className="flex-1 truncate">{r.name}</span>
                    {r.hint && <span className="text-[10px] text-muted-foreground">{r.hint}</span>}
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {!isSlackExport && (
          <label className="flex cursor-pointer items-start gap-2 text-xs">
            <input type="checkbox" checked={disconnectAfter} onChange={(e) => setDisconnectAfter(e.target.checked)} className="mt-0.5 accent-primary" />
            <span>
              Disconnect {entry?.label} when the import finishes
              <span className="block text-[11px] text-muted-foreground">Recommended — STAROX keeps the imported copy and drops its access to the tool.</span>
            </span>
          </label>
        )}

        {catalog && (
          <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
            <ul className="mb-2.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-muted-foreground">
              {catalog.consent.text.map((line) => <li key={line}>{line}</li>)}
            </ul>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="accent-primary" />
              I agree
            </label>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-1.5 rounded-lg border border-destructive/20 bg-destructive/5 px-2.5 py-2 text-[11px] text-destructive">
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" /><span>{error}</span>
          </div>
        )}

        <button
          onClick={submit}
          disabled={!canSubmit}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 disabled:opacity-50"
        >
          {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {submitting ? (uploadPct !== null ? `Uploading… ${uploadPct}%` : "Starting…") : "Start import"}
        </button>
      </DialogContent>
    </Dialog>
  );
}

// ── Imports panel ───────────────────────────────────────────────────────────

const STATUS_STYLE: Record<ImportJob["status"], string> = {
  queued: "text-muted-foreground",
  running: "text-primary",
  completed: "text-emerald-500",
  partial: "text-amber-500",
  failed: "text-destructive",
  interrupted: "text-amber-500",
};

export function ImportsPanel({
  projectId,
  canImport,
  refreshKey,
}: {
  projectId: string | null;
  canImport: boolean;
  refreshKey: number;
}) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<ImportJob[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<ImportJob | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (!projectId) { setJobs([]); return; }
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/imports`, { headers });
      const json = await res.json();
      if (json.success) setJobs(json.data || []);
    } catch { /* keep the last list */ }
  }, [projectId]);

  useEffect(() => { load(); }, [load, refreshKey]);

  // Poll only while something is moving.
  const anyActive = jobs.some((j) => ACTIVE.has(j.status));
  useEffect(() => {
    if (!anyActive) return;
    timer.current = window.setInterval(load, 3000);
    return () => { if (timer.current) window.clearInterval(timer.current); };
  }, [anyActive, load]);

  const resume = async (job: ImportJob) => {
    setBusyId(job.id);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/imports/${job.id}/resume`, { method: "POST", headers });
      const json = await res.json();
      if (!json.success) toast({ variant: "destructive", title: "Resume failed", description: json.error });
      load();
    } finally { setBusyId(null); }
  };

  const remove = async (job: ImportJob) => {
    setBusyId(job.id);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/imports/${job.id}`, { method: "DELETE", headers });
      const json = await res.json();
      if (json.success) {
        toast({ title: "Import deleted", description: "The imported data and everything created from it were removed." });
      } else {
        toast({ variant: "destructive", title: "Delete failed", description: json.error });
      }
      load();
    } finally {
      setBusyId(null);
      setConfirmDelete(null);
    }
  };

  if (!projectId || jobs.length === 0) return null;

  return (
    <div className="mb-7">
      <p className="mb-2.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Imports in this workspace</p>
      <div className="space-y-2">
        {jobs.map((job) => {
          const active = ACTIVE.has(job.status);
          const done = job.status === "completed" || job.status === "partial";
          return (
            <div key={job.id} className="rounded-xl border border-border/50 bg-card/40 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                    {active ? <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> : job.status === "completed" ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> : null}
                    {job.label}
                    <span className={`text-[11px] font-normal capitalize ${STATUS_STYLE[job.status]}`}>· {job.status}</span>
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {job.phase} · {job.counts.fetched.toLocaleString()} imported
                    {job.counts.created ? ` · ${job.counts.created.toLocaleString()} new` : ""}
                    {job.counts.updated ? ` · ${job.counts.updated.toLocaleString()} updated` : ""}
                    {job.counts.skipped ? ` · ${job.counts.skipped.toLocaleString()} skipped` : ""}
                    {job.disconnectedAt ? " · disconnected" : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {done && job.kind === "tasks" && (
                    <button onClick={() => navigate("/pmx/ops/backlog")} className="inline-flex items-center gap-1 rounded-lg border border-border/60 px-2.5 py-1 text-[11px] font-medium hover:bg-muted/40">
                      <ListChecks className="h-3 w-3" /> Open backlog
                    </button>
                  )}
                  {done && job.kind === "chat" && job.wireConversationIds[0] && (
                    <button onClick={() => navigate(`/pmx/wire/channel/${job.wireConversationIds[0]}`)} className="inline-flex items-center gap-1 rounded-lg border border-border/60 px-2.5 py-1 text-[11px] font-medium hover:bg-muted/40">
                      <MessageCircle className="h-3 w-3" /> Open in Wire
                    </button>
                  )}
                  {canImport && !active && job.connectorId !== SLACK_EXPORT_ID && job.status !== "completed" && (
                    <button disabled={busyId === job.id} onClick={() => resume(job)} className="inline-flex items-center gap-1 rounded-lg border border-border/60 px-2.5 py-1 text-[11px] font-medium hover:bg-muted/40 disabled:opacity-50">
                      <RotateCcw className="h-3 w-3" /> Resume
                    </button>
                  )}
                  {canImport && !active && (
                    <button disabled={busyId === job.id} onClick={() => setConfirmDelete(job)} title="Delete this import and everything it created" className="inline-flex items-center rounded-lg border border-border/60 p-1.5 text-muted-foreground hover:border-destructive/30 hover:text-destructive disabled:opacity-50">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              {job.problems.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-[11px] text-amber-500">
                  {job.problems.slice(0, 4).map((p) => <li key={p}>• {p}</li>)}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <AlertDialog open={!!confirmDelete} onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}>
        <AlertDialogContent className="bg-card border-border/60">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this {confirmDelete?.label} import?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the imported data and everything created from it
              {confirmDelete?.kind === "tasks" ? " — including the Ops tasks it created, even ones edited since" : ""}
              {confirmDelete?.kind === "chat" ? " — including the Wire channels and their messages" : ""}
              .
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmDelete && remove(confirmDelete)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete import
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
