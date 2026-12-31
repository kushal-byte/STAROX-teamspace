import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, Lock, Plus, RefreshCw, Search } from "lucide-react";
import { getPmxHeaders, usePmxStore } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

interface GithubRepo {
  id: number;
  fullName: string;
  url: string;
  description: string | null;
  private: boolean;
}

// Repo list shown under a connected GitHub card in the connectors pop-up.
// The full list is loaded once and filtered locally; picking a repo adds it
// as a source in the active workspace, same as the Sources drawer does.
export default function GithubRepoPicker({ canAdd }: { canAdd: boolean }) {
  const { toast } = useToast();
  const { projectId, inputs, fetchInputs } = usePmxStore();
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [addingUrl, setAddingUrl] = useState<string | null>(null);

  const load = async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/github/repos${refresh ? "?refresh=1" : ""}`, { headers });
      const json = await res.json();
      if (json.success) setRepos(json.data);
      else setError(json.error || "Failed to load repositories");
    } catch {
      setError("Failed to load repositories");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    if (projectId) fetchInputs();
  }, []);

  const added = useMemo(
    () => new Set(inputs.filter((i) => i.type === "repo" && i.url).map((i) => i.url!.replace(/\/$/, "").toLowerCase())),
    [inputs],
  );

  const q = filter.trim().toLowerCase();
  const visible = q
    ? repos.filter((r) => r.fullName.toLowerCase().includes(q) || (r.description || "").toLowerCase().includes(q))
    : repos;

  const addRepo = async (repo: GithubRepo) => {
    if (!projectId) return;
    setAddingUrl(repo.url);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/inputs`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: repo.fullName, type: "repo", url: repo.url }),
      });
      const json = await res.json();
      if (json.success) {
        toast({ title: "Repository added", description: `"${repo.fullName}" is now syncing.` });
        fetchInputs();
      } else {
        toast({ variant: "destructive", title: "Couldn't add repository", description: json.error || "Please try again." });
      }
    } catch {
      toast({ variant: "destructive", title: "Couldn't add repository", description: "Please try again." });
    } finally {
      setAddingUrl(null);
    }
  };

  return (
    <div className="mt-3 space-y-2 border-t border-border/40 pt-3">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Filter repositories"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="w-full rounded-lg border border-border/50 bg-background/60 py-1.5 pl-7 pr-2 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-primary/40 focus:outline-none"
          />
        </div>
        <button
          onClick={() => load(true)}
          disabled={loading}
          title="Reload repositories"
          aria-label="Reload repositories"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border/50 text-muted-foreground hover:text-foreground disabled:opacity-60"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>
      {!canAdd && (
        <p className="text-[11px] text-muted-foreground">Open a workspace you can edit to add a repository as a source.</p>
      )}
      <div className="max-h-56 space-y-0.5 overflow-y-auto rounded-lg border border-border/30 bg-card/40 p-1">
        {loading ? (
          <div className="flex justify-center py-5"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
        ) : error ? (
          <p className="py-5 text-center text-[11px] text-destructive">{error}</p>
        ) : visible.length === 0 ? (
          <p className="py-5 text-center text-[11px] text-muted-foreground">No repositories found.</p>
        ) : (
          visible.map((repo) => {
            const isAdded = added.has(repo.url.replace(/\/$/, "").toLowerCase());
            return (
              <div key={repo.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/30">
                <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-foreground" title={repo.fullName}>{repo.fullName}</span>
                {repo.private && <Lock className="h-2.5 w-2.5 shrink-0 text-muted-foreground" />}
                {isAdded ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-emerald-400"><Check className="h-3 w-3" /> Added</span>
                ) : canAdd ? (
                  <button
                    onClick={() => addRepo(repo)}
                    disabled={addingUrl !== null}
                    className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-primary hover:underline disabled:opacity-60"
                  >
                    {addingUrl === repo.url ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />} Add
                  </button>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
