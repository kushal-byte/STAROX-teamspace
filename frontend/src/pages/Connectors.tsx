import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Search, Check, Plug, ChevronDown, AlertCircle, Loader2, Download, Radio, Plus, Unplug, FolderGit2 } from "lucide-react";
import { getPmxHeaders, usePmxStore } from "@/lib/pmxStore";
import { canLeadWork } from "@/lib/pmxPermissions";
import { openConnectors, useConnectorsModal, type ConnectorsTab } from "@/lib/connectorsModalStore";
import { ImportDialog, ImportsPanel, fetchImportCatalog, SLACK_EXPORT_ID, type ImportCatalog } from "@/components/pmx/imports/ConnectorImports";
import { useToast } from "@/components/ui/use-toast";
import GithubRepoPicker from "@/components/pmx/GithubRepoPicker";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

import {
  GitHubIcon,
  SlackIcon,
  JiraIcon,
  LinearIcon,
  AsanaIcon,
  ClickUpIcon,
  MondayIcon,
  GoogleCalendarIcon,
  OutlookCalendarIcon,
} from "@/components/pmx/connectorIcons";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

// ── Connector catalog ────────────────────────────────────────────────────────
// Exported so other pages (e.g. Sources' "Browse connectors" drawer) can
// render the same real catalog rather than inventing their own connector
// list — the values here are the single source of truth for what STAROX
// can actually connect.
export interface ConnectorDef {
  id: string;
  name: string;
  category: string;
  /** One line on what the connector brings into PMX. */
  description: string;
  Icon: React.ComponentType;
  popular?: boolean;
}

export const CATEGORIES = ["Code & delivery", "Communication", "Project management", "Calendar"] as const;

// GitHub and calendars stay live connections; task tools import once (see
// backend services/connectorImport/catalog.ts).
const LIVE_CATEGORIES: ReadonlyArray<string> = ["Code & delivery", "Calendar"];

export const CONNECTORS: ConnectorDef[] = [
  { id: "github", name: "GitHub", category: "Code & delivery", description: "Repos, pull requests and commits — powers Ops → Development", Icon: GitHubIcon, popular: true },
  { id: "slack",   name: "Slack",           category: "Communication", description: "Customer and team conversations", Icon: SlackIcon, popular: true },
  { id: "jira",         name: "Jira",         category: "Project management", description: "Issues, epics and sprint history", Icon: JiraIcon, popular: true },
  { id: "linear",       name: "Linear",       category: "Project management", description: "Issues, projects and cycles", Icon: LinearIcon },
  { id: "asana",        name: "Asana",        category: "Project management", description: "Tasks, projects and goals", Icon: AsanaIcon },
  { id: "clickup",      name: "ClickUp",      category: "Project management", description: "Tasks, docs and workspace lists", Icon: ClickUpIcon },
  { id: "monday",       name: "Monday",       category: "Project management", description: "Boards, items and project status", Icon: MondayIcon },
  // Personal calendars: each teammate connects their own. Their events show
  // on Ops → Calendar for them; teammates see "Busy" only if they opt in.
  { id: "googlecalendar", name: "Google Calendar", category: "Calendar", description: "Your meetings on Ops Calendar, next to due dates", Icon: GoogleCalendarIcon },
  { id: "outlook", name: "Outlook Calendar", category: "Calendar", description: "Microsoft 365 / Outlook meetings on Ops Calendar", Icon: OutlookCalendarIcon },
];

// ── Real connection wiring ───────────────────────────────────────────────────
// Mirrors backend/src/workspaces/pmx/routes/connectors.ts REGISTRY field-for-
// field. Credentials are verified against the real provider API before the
// backend marks anything "connected" — see that file for the actual calls.
interface FieldDef {
  key: string;
  label: string;
  placeholder: string;
  /** Composio's own guidance for the field, shown under the input. */
  description?: string;
  required?: boolean;
  secret?: boolean;
}

/** One connector as Composio describes it. `mode: "oauth"` means there is
 *  nothing to type — the hosted popup handles everything. */
interface CatalogEntry {
  toolkit: string;
  name: string;
  scheme: string;
  mode: "oauth" | "oauth_fields" | "fields" | "unavailable";
  fields: FieldDef[];
}

// ── /pmx/connectors ──────────────────────────────────────────────────────────
// Links to /pmx/connectors open the pop-up and step back to where the user
// came from (or Ops on a direct visit). The ref guards StrictMode's double
// effect from navigating back twice.
export default function ConnectorsRoute() {
  const navigate = useNavigate();
  const location = useLocation();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    openConnectors();
    if (location.key !== "default") navigate(-1);
    else navigate("/pmx/ops/today", { replace: true });
  }, [location.key, navigate]);
  return null;
}

// ── Pop-up ───────────────────────────────────────────────────────────────────
// Mounted once in App.tsx; opened from anywhere via lib/connectorsModalStore.
export function ConnectorsModal() {
  const { open, closeConnectors } = useConnectorsModal();
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) closeConnectors(); }}>
      <DialogContent
        className="bg-card border-border/60 text-foreground w-[calc(100vw-2rem)] max-w-4xl h-[85dvh] flex flex-col p-0 gap-0 rounded-2xl overflow-hidden"
        aria-describedby={undefined}
      >
        <ConnectorsPanel />
      </DialogContent>
    </Dialog>
  );
}

function ConnectorsPanel() {
  const { toast } = useToast();
  const { tab, setTab, query: initialQuery } = useConnectorsModal();
  // The panel mounts with the dialog, so the opener's query seeds it once.
  const [search, setSearch] = useState(initialQuery);

  // Real per-user connection state, fetched from the backend.
  const [status, setStatus] = useState<Record<string, { connected: boolean; label?: string }>>({});
  const [statusLoaded, setStatusLoaded] = useState(false);

  // API-key / token credential modal
  const [credModalId, setCredModalId] = useState<string | null>(null);
  const [credFields, setCredFields] = useState<Record<string, string>>({});
  const [credSubmitting, setCredSubmitting] = useState(false);
  const [credError, setCredError] = useState<string | null>(null);

  // GitHub OAuth (popup flow, same pattern as /pmx/sources). GitHub is the
  // one connector that is still ours end to end — the Development module and
  // source import read raw GitHub tokens, which Composio does not hand out.
  const [githubConnecting, setGithubConnecting] = useState(false);
  const [githubReposOpen, setGithubReposOpen] = useState(false);

  // Every other connector goes through Composio: one hosted popup for OAuth
  // toolkits, or a credential form whose fields Composio itself describes.
  const [catalog, setCatalog] = useState<Record<string, CatalogEntry>>({});
  const [composioConfigured, setComposioConfigured] = useState(true);
  const [composioConnectingId, setComposioConnectingId] = useState<string | null>(null);


  const isConnected = (id: string) => !!status[id]?.connected;

  // One-time imports land in the active workspace.
  const { projectId, workspaces, role } = usePmxStore();
  const activeWorkspace = workspaces.find((w) => w.projectId === projectId);
  const canImport = !!activeWorkspace && canLeadWork(role);
  const [importCatalog, setImportCatalog] = useState<ImportCatalog | null>(null);
  const [importId, setImportId] = useState<string | null>(null);
  const [importsRefresh, setImportsRefresh] = useState(0);
  const isImportable = (id: string) => !!importCatalog?.importable[id];

  const fetchStatus = async () => {
    try {
      const headers = await getPmxHeaders();
      const [composioRes, ghRes] = await Promise.all([
        fetch(`${API_URL}/pmx/composio/status`, { headers }),
        fetch(`${API_URL}/pmx/github/status`, { headers }),
      ]);
      const composioJson = await composioRes.json();
      const ghJson = await ghRes.json();
      const merged: Record<string, { connected: boolean; label?: string }> = composioJson.success ? composioJson.data : {};
      merged.github = ghJson.success ? { connected: !!ghJson.connected, label: ghJson.login } : { connected: false };
      setStatus(merged);
      if (composioJson.success) setComposioConfigured(composioJson.configured !== false);
    } catch { /* leave previous status in place */ }
    finally { setStatusLoaded(true); }
  };

  // What each connector needs from the user, straight from Composio.
  const fetchCatalog = async () => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/composio/catalog`, { headers });
      const json = await res.json();
      if (json.success) {
        setCatalog(json.data || {});
        setComposioConfigured(json.configured !== false);
      }
    } catch { /* connect falls back to an explicit error below */ }
  };

  useEffect(() => {
    fetchStatus();
    fetchCatalog();
    fetchImportCatalog().then(setImportCatalog);
  }, []);

  // Popup completion listeners. GitHub posts back from our own callback;
  // every other connector posts back from /pmx/composio/callback, after
  // which the account still has to be confirmed ACTIVE server-side.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.source === "starox-github-oauth") {
        setGithubConnecting(false);
        if (e.data.success) { toast({ title: "GitHub connected" }); fetchStatus(); }
        else toast({ variant: "destructive", title: "GitHub", description: e.data.error || "Connection failed" });
        return;
      }
      if (e.data?.source === "starox-composio-oauth") {
        const id = e.data.connectorId || composioConnectingId;
        setComposioConnectingId(null);
        if (!e.data.success) {
          toast({ variant: "destructive", title: "Connection failed", description: e.data.error || "Authorization was cancelled" });
          fetchStatus();
          return;
        }
        if (id) finalizeComposio(id);
        else fetchStatus();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [composioConnectingId]);

  // The hosted session can land ACTIVE a beat after the redirect, so the
  // server polls briefly; "Connected" is only shown once it really is.
  const finalizeComposio = async (id: string) => {
    const name = CONNECTORS.find((c) => c.id === id)?.name || "Connector";
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/composio/${id}/finalize`, { method: "POST", headers });
      const json = await res.json();
      if (json.success) toast({ title: `${name} connected` });
      else toast({ variant: "destructive", title: name, description: json.error || "Connection did not complete" });
    } catch {
      toast({ variant: "destructive", title: name, description: "Could not confirm the connection" });
    } finally {
      fetchStatus();
    }
  };

  const connectGithub = async () => {
    setGithubConnecting(true);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/github/auth-url`, { headers });
      const json = await res.json();
      if (!json.success) {
        toast({ variant: "destructive", title: "GitHub", description: json.error || "GitHub OAuth is not configured on the server" });
        setGithubConnecting(false);
        return;
      }
      const popup = window.open(json.url, "github-oauth", "width=600,height=720");
      if (!popup) { toast({ variant: "destructive", title: "GitHub", description: "Popup blocked — allow popups and try again" }); setGithubConnecting(false); }
    } catch {
      toast({ variant: "destructive", title: "GitHub", description: "Failed to start GitHub sign-in" });
      setGithubConnecting(false);
    }
  };

  const connectComposio = async (id: string, fields: Record<string, string> = {}) => {
    const name = CONNECTORS.find((c) => c.id === id)?.name || "Connector";
    setComposioConnectingId(id);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/composio/${id}/connect`, { method: "POST", headers, body: JSON.stringify(fields) });
      const json = await res.json();
      if (!json.success || !json.url) {
        // Surfaced inside the modal when one is open (a bad Zendesk
        // subdomain, say), as a toast otherwise.
        if (credModalId === id) setCredError(json.error || "Could not start authorization");
        else toast({ variant: "destructive", title: name, description: json.error || "Could not start authorization" });
        setComposioConnectingId(null);
        return;
      }
      setCredModalId(null);
      const popup = window.open(json.url, "composio-oauth", "width=600,height=760");
      if (!popup) {
        toast({ variant: "destructive", title: name, description: "Popup blocked — allow popups and try again" });
        setComposioConnectingId(null);
      }
    } catch {
      toast({ variant: "destructive", title: name, description: `Failed to start ${name} sign-in` });
      setComposioConnectingId(null);
    }
  };

  const openConnect = (id: string) => {
    if (id === "github") { connectGithub(); return; }
    const entry = catalog[id];
    if (!composioConfigured) {
      toast({ variant: "destructive", title: "Unavailable", description: "Connectors are off: this server has no COMPOSIO_API_KEY yet. See the README." });
      return;
    }
    if (!entry || entry.mode === "unavailable") {
      toast({ variant: "destructive", title: "Unavailable", description: "This connector can't be reached right now. Try again shortly." });
      return;
    }
    if (entry.mode === "oauth") { connectComposio(id); return; }
    // "oauth_fields" still ends in the popup, but the provider needs a value
    // first (Zendesk's account subdomain), so it goes through the modal too.
    setCredModalId(id);
    setCredFields({});
    setCredError(null);
  };

  const submitCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credModalId) return;
    setCredSubmitting(true);
    setCredError(null);
    if (catalog[credModalId]?.mode === "oauth_fields") {
      await connectComposio(credModalId, credFields);
      setCredSubmitting(false);
      return;
    }
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/composio/${credModalId}/connect`, { method: "POST", headers, body: JSON.stringify(credFields) });
      const json = await res.json();
      if (json.success) {
        toast({ title: "Connected", description: json.label || "Connector linked successfully." });
        setCredModalId(null);
        fetchStatus();
      } else {
        setCredError(json.error || "Connection failed");
      }
    } catch { setCredError("Connection failed — check your network and try again"); }
    finally { setCredSubmitting(false); }
  };

  const disconnect = async (id: string) => {
    try {
      const headers = await getPmxHeaders();
      if (id === "github") await fetch(`${API_URL}/pmx/github/disconnect`, { method: "DELETE", headers });
      // Deletes the Composio connected account too, so the provider grant
      // doesn't outlive the disconnect.
      else await fetch(`${API_URL}/pmx/composio/${id}`, { method: "DELETE", headers });
      toast({ title: "Disconnected" });
      fetchStatus();
    } catch { toast({ variant: "destructive", title: "Error", description: "Failed to disconnect" }); }
  };

  const matches = (c: ConnectorDef, q: string) =>
    c.name.toLowerCase().includes(q) || c.category.toLowerCase().includes(q) || c.description.toLowerCase().includes(q);

  const searchQuery = search.trim().toLowerCase();
  const connected = CONNECTORS.filter((c) => isConnected(c.id));
  const yours = searchQuery ? connected.filter((c) => matches(c, searchQuery)) : connected;
  const searchResults = CONNECTORS.filter((c) => matches(c, searchQuery));
  const popularConnectors = CONNECTORS.filter((c) => c.popular);
  const grouped = CATEGORIES
    .map((category) => ({ category, items: CONNECTORS.filter((c) => c.category === category) }))
    .filter((g) => g.items.length > 0);

  const rowHint = (c: ConnectorDef) => {
    if (LIVE_CATEGORIES.includes(c.category)) return "Live connection";
    if (c.id === "slack") return "Live mirror · history via export";
    if (importCatalog && !isImportable(c.id)) return "Import not available yet";
    return "Imports once";
  };

  const openImport = (id: string) => {
    if (!activeWorkspace) {
      toast({ variant: "destructive", title: "No workspace open", description: "Open a workspace first — imports land in it." });
      return;
    }
    setImportId(id);
  };

  // Import is offered once the tool is connected (Slack's export upload
  // needs no connection at all).
  const importButton = (c: ConnectorDef, active: boolean) => {
    if (!canImport) return null;
    const id = c.id === "slack" ? SLACK_EXPORT_ID : c.id;
    if (!isImportable(id)) return null;
    if (c.id !== "slack" && !active) return null;
    return (
      <button
        onClick={() => openImport(id)}
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
        title={c.id === "slack" ? "Import history from a Slack export file" : `Import ${c.name} data once`}
      >
        <Download className="h-3 w-3" />
        {c.id === "slack" ? "Import export" : "Import"}
      </button>
    );
  };

  const renderCard = (c: ConnectorDef) => {
    const active = isConnected(c.id);
    const Icon = c.Icon;
    const connecting = c.id === "github" ? githubConnecting : composioConnectingId === c.id;
    const label = status[c.id]?.label;
    return (
      <div
        key={c.id}
        className="flex items-start gap-3.5 rounded-xl border border-border/50 bg-background/40 p-4 transition-colors hover:border-border hover:bg-muted/20"
      >
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border/50 bg-card">
          <Icon />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{c.name}</p>
          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{c.description}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[11px] text-muted-foreground/70">{active && label ? label : rowHint(c)}</span>
            {importButton(c, active)}
            {c.id === "github" && active && (
              <button
                onClick={() => setGithubReposOpen((o) => !o)}
                aria-expanded={githubReposOpen}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
              >
                <FolderGit2 className="h-3 w-3" />
                Repositories
                <ChevronDown className={`h-3 w-3 transition-transform ${githubReposOpen ? "rotate-180" : ""}`} />
              </button>
            )}
          </div>
          {c.id === "github" && active && githubReposOpen && <GithubRepoPicker canAdd={canImport} />}
        </div>
        {active ? (
          <button
            onClick={() => disconnect(c.id)}
            title={`Disconnect ${c.name}`}
            aria-label={`Disconnect ${c.name}`}
            className="group flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/10 text-emerald-400 transition-colors hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
          >
            <Check className="h-4 w-4 group-hover:hidden" />
            <Unplug className="hidden h-4 w-4 group-hover:block" />
          </button>
        ) : (
          <button
            onClick={() => openConnect(c.id)}
            disabled={connecting}
            title={`Connect ${c.name}`}
            aria-label={`Connect ${c.name}`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-card text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary disabled:opacity-60"
          >
            {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          </button>
        )}
      </div>
    );
  };

  const grid = (items: ConnectorDef[]) => (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{items.map(renderCard)}</div>
  );

  const countChip = (n: number) => (
    <span className="rounded-md bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{n}</span>
  );

  const sectionTitle = (title: string, extra?: React.ReactNode) => (
    <div className="mb-3 flex items-center gap-2">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {extra}
    </div>
  );

  const emptyState = (title: string, body: string, action: React.ReactNode) => (
    <div className="rounded-2xl border border-dashed border-border/60 bg-card/20 px-6 py-14 text-center">
      <Plug className="mx-auto mb-3 h-7 w-7 text-muted-foreground/50" />
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="mx-auto mb-4 mt-1 max-w-sm text-xs text-muted-foreground">{body}</p>
      {action}
    </div>
  );

  const primaryBtn = "inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90";

  return (
    <>
      {/* Header — the dialog's own close button sits in the top-right corner. */}
      <div className="shrink-0 border-b border-border/40 px-5 pb-4 pt-5 sm:px-6">
        <div className="flex flex-wrap items-center gap-3 pr-8">
          <DialogTitle className="text-xl font-bold">Connectors</DialogTitle>
          <div className="flex items-center gap-0.5 rounded-xl border border-border/50 bg-muted/30 p-0.5" role="tablist">
            {(["yours", "discover"] as ConnectorsTab[]).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === t ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t === "yours" ? "Yours" : "Discover"}
                {t === "yours" && connected.length > 0 && (
                  <span className="rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">{connected.length}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder={tab === "yours" ? "Search your connectors" : "Search connectors"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-border/50 bg-background/60 py-2 pl-9 pr-4 text-sm text-foreground transition-colors placeholder:text-muted-foreground/60 focus:border-primary/40 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 space-y-8 overflow-y-auto px-5 py-5 sm:px-6">
        {tab === "yours" ? (
          <>
            <ImportsPanel projectId={activeWorkspace ? projectId : null} canImport={canImport} refreshKey={importsRefresh} />
            {activeWorkspace && !canLeadWork(role) && (
              <p className="rounded-lg border border-border/50 bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
                Imports can be started by workspace owners, admins and product managers.
              </p>
            )}
            {!statusLoaded ? (
              <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : connected.length === 0 ? (
              emptyState(
                "No connectors yet",
                "Connect the tools your team already uses.",
                <button onClick={() => setTab("discover")} className={primaryBtn}>Discover connectors</button>,
              )
            ) : yours.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">None of your connectors match "{search.trim()}".</p>
            ) : (
              <section>
                {sectionTitle("Connected", countChip(connected.length))}
                {grid(yours)}
              </section>
            )}
          </>
        ) : searchQuery ? (
          searchResults.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">No connector found for "{search.trim()}".</p>
          ) : (
            <section>
              {sectionTitle("Results", countChip(searchResults.length))}
              {grid(searchResults)}
            </section>
          )
        ) : (
          <>
            <section>
              {sectionTitle("Top connectors", countChip(popularConnectors.length))}
              {grid(popularConnectors)}
            </section>
            {grouped.map((group) => (
              <section key={group.category}>
                {sectionTitle(
                  group.category,
                  
                    <span className="inline-flex items-center gap-1 rounded-full border border-border/60 px-1.5 py-px text-[10px] text-muted-foreground">
                      {LIVE_CATEGORIES.includes(group.category)
                        ? <><Radio className="h-2.5 w-2.5" /> Live</>
                        : <><Download className="h-2.5 w-2.5" /> Import once</>}
                    </span>,
                )}
                {grid(group.items)}
              </section>
            ))}
          </>
        )}
      </div>

      <ImportDialog
        connectorId={importId}
        catalog={importCatalog}
        projectId={activeWorkspace ? projectId : null}
        workspaceName={activeWorkspace?.name}
        onClose={() => setImportId(null)}
        onStarted={() => { setImportsRefresh((n) => n + 1); fetchStatus(); }}
      />

      {/* Connect via API key / token */}
      <Dialog open={!!credModalId} onOpenChange={(open) => { if (!open) setCredModalId(null); }}>
        <DialogContent className="bg-card border-border/60 text-foreground max-w-sm rounded-2xl">
          {credModalId && (() => {
            const c = CONNECTORS.find((x) => x.id === credModalId);
            const Icon = c?.Icon;
            const fields = catalog[credModalId]?.fields || [];
            return (
              <>
                <DialogHeader className="text-left">
                  <DialogTitle className="text-base font-bold flex items-center gap-2">
                    {Icon && <Icon />} Connect {c?.name}
                  </DialogTitle>
                  <DialogDescription className="text-xs">
                    {catalog[credModalId]?.mode === "oauth_fields"
                      ? `Needed before ${c?.name} can open its sign-in page.`
                      : `Verified directly against ${c?.name}'s API before anything is saved.`}
                  </DialogDescription>
                </DialogHeader>

                <form onSubmit={submitCredentials} className="space-y-3 mt-2" autoComplete="off">
                  {fields.map((f) => (
                    <div key={f.key}>
                      <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">{f.label}</label>
                      <input
                        required={f.required}
                        type={f.secret ? "password" : "text"}
                        value={credFields[f.key] || ""}
                        onChange={(e) => setCredFields((p) => ({ ...p, [f.key]: e.target.value }))}
                        placeholder={f.placeholder}
                        // Chrome ignores autoComplete="off" when a field name
                        // looks familiar, and was dropping saved values into
                        // the first text input (a Mixpanel service-account
                        // username is not a username it has ever seen). A name
                        // no saved entry can match is what actually stops it.
                        name={`${credModalId}-${f.key}`}
                        autoComplete="new-password"
                        data-1p-ignore
                        data-lpignore="true"
                        className="mt-1 w-full bg-background border border-border focus:border-ring rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none font-mono"
                      />
                      {f.description && (
                        <p className="mt-1 text-[10px] text-muted-foreground leading-relaxed">{f.description}</p>
                      )}
                    </div>
                  ))}
                  {credError && (
                    <div className="flex items-start gap-1.5 rounded-lg border border-destructive/20 bg-destructive/5 px-2.5 py-2 text-[10px] text-destructive">
                      <AlertCircle className="h-3 w-3 shrink-0 mt-0.5" /><span>{credError}</span>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={credSubmitting}
                    className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-lg px-4 py-2.5 text-xs transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    {credSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {credSubmitting
                      ? (catalog[credModalId]?.mode === "oauth_fields" ? "Opening…" : "Verifying…")
                      : "Connect"}
                  </button>
                </form>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </>
  );
}
