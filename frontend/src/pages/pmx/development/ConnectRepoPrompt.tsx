import { useEffect, useState } from "react";
import { Github, ArrowRight, ShieldAlert } from "lucide-react";
import { getPmxHeaders, usePmxStore } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";
import ConnectorBrowserDrawer from "../sources/ConnectorBrowserDrawer";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

// Empty-state CTA when no repository is connected yet — reuses the same
// GitHub picker drawer Sources uses, rather than a forked connect flow.
export default function ConnectRepoPrompt({ onConnected }: { onConnected: () => void }) {
  const { projectId, fetchInputs } = usePmxStore();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);

  const onSelectRepo = async (repo: { name: string; url: string }): Promise<boolean> => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/inputs`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: repo.name, type: "repo", url: repo.url }),
      });
      const json = await res.json();
      if (json.success) {
        toast({ title: "Repository connected", description: `"${repo.name}" is now syncing.` });
        fetchInputs();
        onConnected();
        return true;
      }
      toast({ variant: "destructive", title: "Error", description: json.error || "Failed to connect repository." });
      return false;
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Failed to connect repository." });
      return false;
    }
  };

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center px-6 py-16">
      <div className="p-3 rounded-2xl bg-muted/40 border border-border/40">
        <Github className="h-6 w-6 text-muted-foreground" />
      </div>
      <h2 className="text-sm font-bold text-foreground">No repository connected</h2>
      <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
        Connect a GitHub repository to see real pull requests, commits, deployments, and engineering health here.
      </p>
      <button
        onClick={() => setOpen(true)}
        className="mt-1 flex items-center gap-1.5 rounded-lg bg-primary hover:bg-primary/90 px-4 py-2 text-xs font-medium text-primary-foreground transition-all"
      >
        Connect a repository <ArrowRight className="h-3.5 w-3.5" />
      </button>
      <ConnectorBrowserDrawer open={open} onClose={() => setOpen(false)} onSelectRepo={onSelectRepo} />
    </div>
  );
}

// One-time, tab-scoped reconnect prompt shown inside the Vulnerabilities tab
// for a user who's already connected to GitHub but granted only the
// original "repo read:user" scope (no security_events) — never a forced
// global reconnect, per the user's own decision on how to roll this out.
export function VulnerabilitiesReconnectBanner({ onReconnected }: { onReconnected: () => void }) {
  const { toast } = useToast();
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.source !== "starox-github-oauth") return;
      setConnecting(false);
      if (e.data.success) {
        toast({ title: "GitHub reconnected", description: "Vulnerability scanning is now enabled." });
        onReconnected();
      } else {
        toast({ variant: "destructive", title: "GitHub", description: e.data.error || "Reconnect failed" });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reconnect = async () => {
    setConnecting(true);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/github/reconnect-url`, { headers });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      const popup = window.open(json.url, "github-oauth", "width=600,height=720");
      if (!popup) {
        toast({ variant: "destructive", title: "GitHub", description: "Popup blocked — allow popups and try again" });
        setConnecting(false);
      }
    } catch {
      toast({ variant: "destructive", title: "GitHub", description: "Couldn't start reconnect" });
      setConnecting(false);
    }
  };

  return (
    <div className="flex items-center gap-3 rounded-lg border border-amber-500/25 bg-amber-500/[0.05] px-4 py-3 mb-3">
      <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0" />
      <p className="text-[12px] text-foreground/85 flex-1">
        Reconnect GitHub to enable vulnerability scanning — your current connection doesn't include Dependabot alert access.
      </p>
      <button
        onClick={reconnect}
        disabled={connecting}
        className="shrink-0 rounded-md bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-[11.5px] font-semibold text-black transition-colors disabled:opacity-60"
      >
        {connecting ? "Connecting…" : "Reconnect"}
      </button>
    </div>
  );
}
