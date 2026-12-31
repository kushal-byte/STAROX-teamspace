import { openConnectors } from "@/lib/connectorsModalStore";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { getPmxHeaders } from "@/lib/pmxStore";
import { X, Search, Github, Lock, LogOut, ArrowRight, AlertCircle, CheckCircle2 } from "lucide-react";
import { CONNECTORS, CATEGORIES } from "@/pages/Connectors";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

interface GithubRepo {
  id: number;
  fullName: string;
  name: string;
  url: string;
  description: string | null;
  private: boolean;
}

// The only connectors this drawer can complete inline — everything else in
// the catalog needs a credential form, which already lives on /connectors
// and isn't worth duplicating here.
const INLINE_CONNECTABLE = new Set(["github", "slack"]);

interface ConnectorBrowserDrawerProps {
  open: boolean;
  onClose: () => void;
  onSelectRepo: (repo: { name: string; url: string }) => Promise<boolean>;
}

export default function ConnectorBrowserDrawer({ open, onClose, onSelectRepo }: ConnectorBrowserDrawerProps) {
  const [search, setSearch] = useState("");
  const [connStatus, setConnStatus] = useState<Record<string, { connected: boolean; label?: string; avatarUrl?: string }> | null>(
    null
  );
  const [statusLoading, setStatusLoading] = useState(false);
  const [githubRepos, setGithubRepos] = useState<GithubRepo[]>([]);
  const [githubReposLoading, setGithubReposLoading] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [connectingRepoUrl, setConnectingRepoUrl] = useState<string | null>(null);
  const [expandedGithub, setExpandedGithub] = useState(false);

  const fetchStatus = async () => {
    setStatusLoading(true);
    try {
      const headers = await getPmxHeaders();
      // GitHub uses its own OAuth app; Slack is Composio-backed, so its state
      // comes from the shared connector status endpoint.
      const [ghRes, composioRes] = await Promise.all([
        fetch(`${API_URL}/pmx/github/status`, { headers }),
        fetch(`${API_URL}/pmx/composio/status`, { headers }),
      ]);
      const [ghJson, composioJson] = await Promise.all([ghRes.json(), composioRes.json()]);
      const composio: Record<string, { connected?: boolean; label?: string }> = composioJson.success ? composioJson.data : {};
      setConnStatus({
        github: { connected: !!ghJson.success && !!ghJson.connected, label: ghJson.login, avatarUrl: ghJson.avatarUrl },
        slack: { connected: !!composio.slack?.connected, label: composio.slack?.label },
      });
    } catch {
      /* leave previous state in place */
    } finally {
      setStatusLoading(false);
    }
  };

  useEffect(() => {
    if (open && connStatus === null) fetchStatus();
  }, [open, connStatus]);

  useEffect(() => {
    if (!expandedGithub || !connStatus?.github?.connected) return;
    setGithubReposLoading(true);
    setGithubError(null);
    const t = setTimeout(async () => {
      try {
        const headers = await getPmxHeaders();
        const res = await fetch(`${API_URL}/pmx/github/repos?search=${encodeURIComponent(search)}`, { headers });
        const json = await res.json();
        if (json.success) setGithubRepos(json.data);
        else setGithubError(json.error || "Failed to load repositories");
      } catch {
        setGithubError("Failed to load repositories");
      } finally {
        setGithubReposLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [expandedGithub, connStatus?.github?.connected, search]);

  const disconnectGithub = async () => {
    try {
      const headers = await getPmxHeaders();
      await fetch(`${API_URL}/pmx/github/disconnect`, { method: "DELETE", headers });
      setConnStatus((prev) => (prev ? { ...prev, github: { connected: false } } : prev));
      setGithubRepos([]);
      setExpandedGithub(false);
    } catch {
      /* no-op */
    }
  };

  const pickRepo = async (repo: GithubRepo) => {
    setConnectingRepoUrl(repo.url);
    const ok = await onSelectRepo({ name: repo.fullName, url: repo.url });
    setConnectingRepoUrl(null);
    if (ok) onClose();
  };

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CATEGORIES.map((category) => ({
      category,
      items: CONNECTORS.filter((c) => c.category === category && (!q || c.name.toLowerCase().includes(q) || c.category.toLowerCase().includes(q))),
    })).filter((g) => g.items.length > 0);
  }, [search]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div data-sources-overlay className="fixed inset-0 z-50 flex items-stretch justify-end bg-black/60 backdrop-blur-sm">
          <motion.div
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="w-full max-w-lg h-full bg-card border-l border-border/60 shadow-2xl flex flex-col"
          >
            <div className="px-6 py-5 border-b border-border/50 flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-bold text-foreground">Connect a tool</h2>
                <p className="text-xs text-muted-foreground mt-0.5">Pick a GitHub repository, or set up another tool.</p>
              </div>
              <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted/40 hover:text-foreground transition-colors">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-6 py-3 border-b border-border/40 shrink-0">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/50" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search connectors..."
                  className="w-full pl-8 pr-3 py-2 rounded-lg border border-border/50 bg-background text-xs text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-sky-500/40 transition-colors"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-6">
              {githubError && (
                <div className="flex items-start gap-1.5 rounded-lg border border-red-500/20 bg-red-500/5 px-2.5 py-2 text-[10px] text-red-400">
                  <AlertCircle className="h-3 w-3 shrink-0 mt-0.5" />
                  <span>{githubError}</span>
                </div>
              )}

              {grouped.map((group) => (
                <div key={group.category}>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 mb-2">{group.category}</p>
                  <div className="space-y-1.5">
                    {group.items.map((c) => {
                      const status = connStatus?.[c.id];
                      const inline = INLINE_CONNECTABLE.has(c.id);
                      const isGithub = c.id === "github";
                      return (
                        <div key={c.id} className="rounded-lg border border-border/40 bg-background/40">
                          <button
                            onClick={() => {
                              if (isGithub && status?.connected) {
                                setExpandedGithub((v) => !v);
                                return;
                              }
                              if (!inline || !status?.connected) {
                                onClose();
                                openConnectors();
                              }
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-muted/20 transition-colors rounded-lg"
                          >
                            <c.Icon />
                            <span className="text-[12.5px] font-medium text-foreground truncate flex-1 min-w-0">{c.name}</span>
                            {statusLoading && !connStatus ? null : status?.connected ? (
                              <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400 shrink-0">
                                <CheckCircle2 className="h-3 w-3" /> Connected
                              </span>
                            ) : (
                              <span className="text-[10px] text-muted-foreground shrink-0">
                                {inline ? "Connect" : "Set up"} <ArrowRight className="h-2.5 w-2.5 inline" />
                              </span>
                            )}
                          </button>

                          {isGithub && status?.connected && expandedGithub && (
                            <div className="px-3 pb-3 pt-1 border-t border-border/30 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] text-muted-foreground truncate">Signed in as {status.label}</span>
                                <button
                                  onClick={disconnectGithub}
                                  className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-red-400 transition-colors shrink-0"
                                >
                                  <LogOut className="h-3 w-3" /> Disconnect
                                </button>
                              </div>
                              <div className="max-h-48 overflow-y-auto space-y-1 rounded-lg border border-border/30 p-1.5 bg-card/40">
                                {githubReposLoading && (
                                  <div className="flex items-center justify-center py-5">
                                    <div className="h-4 w-4 border-2 border-border border-t-sky-400 rounded-full animate-spin" />
                                  </div>
                                )}
                                {!githubReposLoading && githubRepos.length === 0 && (
                                  <p className="text-[10px] text-muted-foreground text-center py-5">No repositories found.</p>
                                )}
                                {!githubReposLoading &&
                                  githubRepos.map((repo) => (
                                    <button
                                      key={repo.id}
                                      onClick={() => pickRepo(repo)}
                                      disabled={connectingRepoUrl === repo.url}
                                      className="w-full text-left rounded-md px-2.5 py-1.5 hover:bg-muted/30 transition-colors disabled:opacity-60"
                                    >
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <Github className="h-3 w-3 text-muted-foreground shrink-0" />
                                        <span className="text-[11px] font-medium text-foreground truncate">{repo.fullName}</span>
                                        {repo.private && <Lock className="h-2.5 w-2.5 text-muted-foreground shrink-0" />}
                                        {connectingRepoUrl === repo.url && (
                                          <div className="h-2.5 w-2.5 border-2 border-sky-400 border-t-transparent rounded-full animate-spin shrink-0" />
                                        )}
                                      </div>
                                    </button>
                                  ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="px-6 py-3.5 border-t border-border/40 shrink-0 flex items-center justify-between">
              <span className="text-[11px] text-muted-foreground">Need something else?</span>
              <button
                onClick={() => {
                  onClose();
                  openConnectors();
                }}
                className="text-xs font-semibold text-sky-400 hover:text-sky-300 flex items-center gap-1 transition-colors"
              >
                Browse all connectors <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
