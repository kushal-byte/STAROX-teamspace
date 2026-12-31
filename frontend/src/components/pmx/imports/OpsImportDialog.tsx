/**
 * Ops → Import. Two ways to bring existing work into the board:
 *  - From a tool: Jira, Linear, Asana, ClickUp or Monday, through the same
 *    one-time connector import { openConnectors } from "@/lib/connectorsModalStore";
import as the Connectors page (connect first, then
 *    import; owner/admin/PM only, with the consent step).
 *  - From a CSV file: any member can upload a CSV export from Trello, Jira,
 *    Asana, Linear, ClickUp or a spreadsheet (backend csvTasks.ts maps the
 *    columns). Re-uploading the same export updates tasks, it doesn't
 *    duplicate them.
 */
import { useEffect, useState } from "react";
import { Upload, Loader2, Download, AlertCircle, CheckCircle2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { usePmxStore, getPmxHeaders } from "@/lib/pmxStore";
import { canLeadWork } from "@/lib/pmxPermissions";
import { CONNECTORS } from "@/pages/Connectors";
import { ImportDialog, fetchImportCatalog, type ImportCatalog } from "./ConnectorImports";
import { openConnectors } from "@/lib/connectorsModalStore";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";
const PM_TOOLS = ["jira", "linear", "asana", "clickup", "monday"];

type Tab = "tool" | "csv";

export default function OpsImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const { projectId, workspaces, role, fetchTasks } = usePmxStore();
  const workspace = workspaces.find((w) => w.projectId === projectId);
  const canImportFromTool = canLeadWork(role);

  const [tab, setTab] = useState<Tab>("tool");
  const [status, setStatus] = useState<Record<string, { connected: boolean }>>({});
  const [catalog, setCatalog] = useState<ImportCatalog | null>(null);
  const [toolImportId, setToolImportId] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ created: number; updated: number; skipped: number; mapping: Record<string, string> } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setResult(null);
    setFile(null);
    fetchImportCatalog().then(setCatalog);
    (async () => {
      try {
        const headers = await getPmxHeaders();
        const res = await fetch(`${API_URL}/pmx/composio/status`, { headers });
        const json = await res.json();
        if (json.success) setStatus(json.data || {});
      } catch { /* tools show as not connected */ }
    })();
  }, [open]);

  const uploadCsv = async () => {
    if (!file || !projectId) return;
    setUploading(true);
    setError(null);
    setResult(null);
    try {
      const token = await (window as any).Clerk?.session?.getToken();
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/imports/csv-tasks`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error || "Import failed");
        return;
      }
      const c = json.data.counts;
      setResult({ created: c.created, updated: c.updated, skipped: c.skipped, mapping: json.mapping || {} });
      await fetchTasks();
      toast({ title: "Tasks imported", description: `${c.created} new, ${c.updated} updated from ${file.name}.` });
    } catch {
      setError("Upload failed — check your network and try again");
    } finally {
      setUploading(false);
    }
  };

  const tools = CONNECTORS.filter((c) => PM_TOOLS.includes(c.id));

  return (
    <>
      <Dialog open={open && !toolImportId} onOpenChange={(o) => { if (!o && !uploading) onClose(); }}>
        <DialogContent className="bg-card border-border/60 text-foreground max-w-lg rounded-2xl">
          <DialogHeader className="text-left">
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Download className="h-4 w-4 text-primary" /> Import into Ops
            </DialogTitle>
            <DialogDescription className="text-xs">
              Bring your existing issues and cards into this board — once, with links back to where they came from.
            </DialogDescription>
          </DialogHeader>

          <div className="flex gap-1 rounded-lg bg-muted/30 p-1 w-fit">
            {(["tool", "csv"] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${tab === t ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {t === "tool" ? "From a tool" : "From a CSV file"}
              </button>
            ))}
          </div>

          {tab === "tool" ? (
            <div className="space-y-2">
              {!canImportFromTool && (
                <p className="rounded-lg border border-border/50 bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
                  Importing from a connected tool can be started by workspace owners, admins and product managers. You can still import a CSV.
                </p>
              )}
              {tools.map((tool) => {
                const connected = !!status[tool.id]?.connected;
                const Icon = tool.Icon;
                return (
                  <div key={tool.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/40 bg-card/30 px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <Icon />
                      <div>
                        <p className="text-sm font-medium">{tool.name}</p>
                        <p className="text-[11px] text-muted-foreground">{connected ? "Connected" : "Not connected"}</p>
                      </div>
                    </div>
                    {connected ? (
                      <button
                        disabled={!canImportFromTool || !catalog}
                        onClick={() => setToolImportId(tool.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/15 disabled:opacity-50"
                      >
                        <Download className="h-3 w-3" /> Import
                      </button>
                    ) : (
                      <button onClick={() => { onClose(); openConnectors(); }} className="text-xs font-semibold text-primary hover:underline">
                        Connect
                      </button>
                    )}
                  </div>
                );
              })}
              <p className="pt-1 text-[11px] text-muted-foreground">
                Imports run in the background — follow progress under <button onClick={() => { onClose(); openConnectors("yours"); }} className="text-primary hover:underline">Connectors</button>.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Upload a CSV export from Trello, Jira, Asana, Linear, ClickUp or a spreadsheet. We look for a title column
                (Summary, Title, Name or Card Name) and pick up status, priority, labels, type, due date and description when present.
              </p>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-3 text-xs hover:bg-muted/30">
                <Upload className="h-4 w-4 text-muted-foreground" />
                <span className="truncate">{file ? file.name : "Choose a .csv file"}</span>
                <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { setFile(e.target.files?.[0] || null); setResult(null); setError(null); }} />
              </label>
              {error && (
                <div className="flex items-start gap-1.5 rounded-lg border border-destructive/20 bg-destructive/5 px-2.5 py-2 text-[11px] text-destructive">
                  <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" /><span>{error}</span>
                </div>
              )}
              {result && (
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-[11px] text-foreground">
                  <p className="flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    {result.created} new · {result.updated} updated{result.skipped ? ` · ${result.skipped} skipped (no title)` : ""}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    Columns used: {Object.entries(result.mapping).map(([field, col]) => `${col} → ${field}`).join(", ")}
                  </p>
                </div>
              )}
              <button
                onClick={result ? onClose : uploadCsv}
                disabled={!file || uploading || !projectId}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {uploading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {result ? "Done" : uploading ? "Importing…" : "Import tasks"}
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ImportDialog
        connectorId={toolImportId}
        catalog={catalog}
        projectId={workspace ? projectId : null}
        workspaceName={workspace?.name}
        onClose={() => setToolImportId(null)}
        onStarted={() => { setToolImportId(null); onClose(); }}
      />
    </>
  );
}
