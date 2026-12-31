import { OPS_TOOLS } from "@/lib/opsTools";
import { openConnectors } from "@/lib/connectorsModalStore";
import { Suspense, useState, useEffect } from "react";
import { useFocusMode } from "@/lib/focusMode";
import { FocusModeButtons, FocusModeExitPill } from "@/components/pmx/FocusModeControls";
import { useIsMobile } from "@/hooks/use-mobile";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import PmxErrorBoundary from "@/components/pmx/PmxErrorBoundary";
import { motion, AnimatePresence } from "framer-motion";
import {
  Loader2, Settings, Command, Layers, MessageCircle, Plus, X, Zap, Plug,
} from "lucide-react";
import { usePmxStore, PMX_ROLE_LABELS } from "@/lib/pmxStore";
import { usePmxLiveSync } from "@/lib/pmxLiveSync";
import Sidebar, { SIDEBAR_W_EXPANDED, SIDEBAR_W_COLLAPSED } from "@/components/Sidebar";
import { useSidebarStore } from "@/lib/sidebarStore";
import { type Product } from "@/components/pmx/ProductSwitcher";
import NotificationBell from "@/components/pmx/NotificationBell";
import QuickTour from "@/components/pmx/QuickTour";

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}



export default function PmxLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const focus = useFocusMode((st) => st.focus);
  const { fetchAll, fetchWorkspaces, workspaces, workspacesLoading, workspacesFailed, projectId, setProjectId, openTabIds, closeWorkspaceTab } = usePmxStore();
  const { collapsed, searchOpen, openSearch, closeSearch, toggleSearch } = useSidebarStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [workspacesFetched, setWorkspacesFetched] = useState(false);
  const isMobile = useIsMobile();

  const activeWorkspace = workspaces.find((w) => w.projectId === projectId);

  const dynamicPmxNav = [
    { name: "Ops",      icon: Zap,           path: "/pmx/ops",  shortcut: "g x" as string | undefined },
    ...OPS_TOOLS.map((t) => ({ name: `Ops · ${t.name}`, icon: t.icon, path: `/pmx/ops/${t.path}`, shortcut: undefined as string | undefined })),
    { name: "Wire",       icon: MessageCircle, path: "/pmx/wire", shortcut: "g w" },
    { name: "Workspaces", icon: Layers,        path: "/pmx/products", shortcut: undefined },
    { name: "Connectors", icon: Plug,          path: "/pmx/connectors", shortcut: "g c" },
    { name: "Settings",   icon: Settings,      path: "/pmx/settings", shortcut: "g ," },
  ];

  const products: Product[] = workspaces.map((w) => ({
    id: w.projectId,
    name: w.name,
    category: PMX_ROLE_LABELS[w.role],
    stage: "",
    workspace: `${w.memberCount} ${w.memberCount === 1 ? "member" : "members"}`,
    lastSynced: timeAgo(w.updatedAt),
  }));
  // Only ever show a tab for a workspace that's actually real — an open
  // "tab" pointing at a projectId with no materialized workspace (fresh,
  // or since deleted) has nothing to show, so it's dropped rather than
  // rendered as a blank/placeholder pill.
  const realOpenTabIds = openTabIds.filter((id) => products.some((p) => p.id === id));

  // Teammates' edits (tasks, board, sprints, members...) stream in live.
  usePmxLiveSync(projectId);

  // Initial fetch of all state data
  useEffect(() => {
    // fetchWorkspaces runs once here (not again inside fetchAll) so the
    // first-run gate below can wait on it.
    fetchAll({ skipWorkspaces: true });
    fetchWorkspaces().finally(() => setWorkspacesFetched(true));
  }, [fetchAll, fetchWorkspaces]);

  // Warm the other modules' code while the browser is idle, so switching
  // Wire and Ops never waits on a chunk download.
  useEffect(() => {
    const warm = () => {
      void import("@/components/pmx/WireLayout");
      void import("@/pages/pmx/wire/ConversationView");
      void import("@/components/pmx/OpsLayout");
      void import("@/pages/pmx/PmxOpsSummary");
      void import("@/pages/pmx/PmxBacklog");
      void import("@/pages/pmx/PmxExecution");
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(warm, { timeout: 4000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(warm, 2500);
    return () => window.clearTimeout(t);
  }, []);

  // First-run gate. Everything under /pmx assumes a workspace exists — the
  // sidebar, the tab strip and every Ops page key off one. A user with none is sent to the setup
  // questionnaire instead of a shell full of dead nav. Waits for the first
  // fetchWorkspaces to actually resolve so an empty initial store never
  // flashes onboarding at someone who does have workspaces.
  useEffect(() => {
    if (!workspacesFetched || workspacesLoading) return;
    // A failed request also leaves the list empty; that isn't a new user.
    if (workspaces.length === 0 && !workspacesFailed) navigate("/pmx/onboarding", { replace: true });
  }, [workspacesFetched, workspacesLoading, workspacesFailed, workspaces.length, navigate]);

  // A browser that has never been here (new device, cleared storage) remembers
  // no workspace, and one that has may remember a workspace that was deleted
  // or that this person was removed from. Open the first one they do have.
  // The second check runs once, on the first list: a workspace created later
  // is selected a moment before it shows up here.
  useEffect(() => {
    if (projectId === "default" && workspaces.length > 0) setProjectId(workspaces[0].projectId);
  }, [projectId, workspaces, setProjectId]);
  useEffect(() => {
    if (!workspacesFetched) return;
    const { projectId: current, workspaces: mine } = usePmxStore.getState();
    if (mine.length > 0 && !mine.some((w) => w.projectId === current)) setProjectId(mine[0].projectId);
  }, [workspacesFetched, setProjectId]);

  // Keyboard Shortcuts (Linear-style)
  useEffect(() => {
    let lastKey = "";
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const isCmdOrCtrlK = (e.ctrlKey || e.metaKey) && key === "k";

      if (isCmdOrCtrlK) {
        e.preventDefault();
        // Ignore when typing in inputs/textareas
        if (
          document.activeElement?.tagName === "INPUT" ||
          document.activeElement?.tagName === "TEXTAREA" ||
          (document.activeElement as HTMLElement)?.isContentEditable
        ) {
          return;
        }
        toggleSearch();
        return;
      }

      // Ignore if user is typing in inputs/textareas
      if (
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA" ||
        (document.activeElement as HTMLElement)?.isContentEditable
      ) {
        return;
      }

      // Linear-style two-key shortcuts: e.g. "g" then "o"
      if (lastKey === "g") {
        e.preventDefault();
        if (key === "x") navigate("/pmx/ops");
        if (key === "w") navigate("/pmx/wire");
        if (key === "c") openConnectors();
        if (key === ",") navigate("/pmx/settings");
        lastKey = "";
      } else if (key === "g") {
        lastKey = "g";
        // Reset key combo after 800ms
        setTimeout(() => {
          if (lastKey === "g") lastKey = "";
        }, 800);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [navigate, toggleSearch]);

  // Focus mode / full screen shortcuts work everywhere, even while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey) return;
      if (e.key.toLowerCase() === "f") { e.preventDefault(); useFocusMode.getState().toggleFocus(); }
      else if (e.key === "Enter") { e.preventDefault(); useFocusMode.getState().toggleFullScreen(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (workspacesFetched && workspacesFailed && workspaces.length === 0) {
    return (
      <div role="alert" className="flex h-dvh flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <h1 className="text-[18px] font-semibold text-foreground">Can't reach the server right now</h1>
        <p className="max-w-sm text-[13.5px] text-muted-foreground">Your workspaces are safe. Check your connection, then try again.</p>
        <button
          type="button"
          disabled={workspacesLoading}
          onClick={() => window.location.reload()}
          className="h-9 rounded-lg bg-primary px-4 text-[13px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
        >
          Try again
        </button>
      </div>
    );
  }

  // h-dvh (not h-screen/100vh) so the root doesn't cover the area a mobile
  // on-screen keyboard occupies — keeps Wire's composer and any other
  // bottom-pinned input reachable instead of hidden behind the keyboard.
  return (
    <div className="h-dvh w-screen bg-background flex overflow-hidden">
      
      {/* Dynamic Sidebar (hidden in focus mode) */}
      {!focus && <Sidebar />}
      <FocusModeExitPill />
      <QuickTour />

      {/* ── MAIN WORKSPACE CONTENT ────────────────────────────────── */}
      <div
        className="flex-grow flex flex-col min-w-0 transition-all duration-[220ms] ease-[cubic-bezier(0.4,0,0.2,1)]"
        style={{ marginLeft: isMobile || focus ? 0 : collapsed ? SIDEBAR_W_COLLAPSED : SIDEBAR_W_EXPANDED, paddingTop: isMobile && !focus ? 56 : 0 }}
      >
        
        {/* Topbar Header */}
        <header data-focus={focus} className="hidden md:flex data-[focus=true]:!hidden h-14 items-center justify-between border-b border-border/50 px-6 bg-background/80 backdrop-blur-md shrink-0 select-none relative z-20">
          <div className="flex items-center gap-3">
            <button
              onClick={() => openSearch()}
              className="flex items-center gap-2.5 w-64 px-3 py-1.5 rounded-xl bg-muted/40 hover:bg-muted/65 border border-border hover:border-border/80 text-muted-foreground text-left text-xs transition-colors"
            >
              <Command className="h-3.5 w-3.5 text-muted-foreground/60" />
              <span className="flex-1">Search workspace (Cmd+K)</span>
              <kbd className="hidden lg:inline-block px-1.5 py-0.5 rounded-lg bg-muted border border-border text-[9px] text-muted-foreground font-mono">
                ⌘K
              </kbd>
            </button>
            <div className="flex items-center gap-1 max-w-[420px] overflow-x-auto scrollbar-none">
              {realOpenTabIds.map((id) => {
                const tabProduct = products.find((p) => p.id === id);
                const active = id === projectId;
                return (
                  <div
                    key={id}
                    onClick={() => setProjectId(id)}
                    className={`group flex shrink-0 items-center gap-1 rounded-lg border py-1.5 pl-2.5 pr-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? "border-border bg-muted/60 text-foreground"
                        : "border-transparent text-muted-foreground hover:bg-muted/30 hover:text-foreground/80"
                    }`}
                  >
                    <Layers className="h-3 w-3 shrink-0 text-muted-foreground" />
                    <span className="max-w-[110px] truncate">{tabProduct?.name}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const wasLast = realOpenTabIds.length === 1;
                        closeWorkspaceTab(id);
                        // No Home page any more — the workspace manager is
                        // where you go when nothing is open.
                        if (wasLast) navigate("/pmx/products");
                      }}
                      title="Close tab"
                      className="rounded p-0.5 opacity-0 transition-opacity hover:bg-muted-foreground/20 group-hover:opacity-100 touch-reveal"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                );
              })}
              <button
                onClick={() => navigate("/pmx/products")}
                title="All workspaces"
                className="flex shrink-0 items-center justify-center h-[26px] w-[26px] rounded-lg border border-transparent text-muted-foreground hover:bg-muted/30 hover:text-foreground/80 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <FocusModeButtons />
            <div className="h-4 w-px bg-border" />
            <NotificationBell />
          </div>
        </header>

        {/* Dynamic Nested Page Content */}
        <main className="flex-1 overflow-y-auto bg-background relative z-10 scroll-smooth">
          <PmxErrorBoundary resetKey={location.pathname}>
            {/* Route pages are lazy chunks: keep the shell up while one loads. */}
            <Suspense fallback={<div className="flex h-full items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>}>
              <Outlet />
            </Suspense>
          </PmxErrorBoundary>
        </main>
      </div>

      {/* ── COMMAND PALETTE SEARCH MODAL ────────────────────────────── */}
      <AnimatePresence>
        {searchOpen && (
          <div className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] px-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => closeSearch()}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            />
            
            <motion.div
              initial={{ scale: 0.96, opacity: 0, y: -20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: -20 }}
              transition={{ duration: 0.15 }}
              className="w-full max-w-lg rounded-xl border border-border bg-card/95 backdrop-blur-xl shadow-2xl relative z-10 overflow-hidden"
            >
              <div className="flex items-center border-b border-border px-3">
                <Command className="h-4 w-4 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Where do you want to go?"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="flex-1 bg-transparent border-0 py-3 px-2 text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:ring-0"
                  autoFocus
                />
                <button
                  onClick={() => closeSearch()}
                  className="p-1 rounded text-muted-foreground hover:bg-muted text-[10px] uppercase font-mono border border-border"
                >
                  esc
                </button>
              </div>

              <div className="max-h-60 overflow-y-auto p-2 space-y-0.5">
                {dynamicPmxNav
                  .filter((item) => item.name.toLowerCase().includes(searchQuery.toLowerCase()))
                  .map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.path}
                        onClick={() => {
                          closeSearch();
                          setSearchQuery("");
                          navigate(item.path);
                        }}
                        className="w-full flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                      >
                        <div className="flex items-center gap-2.5">
                          <Icon className="h-4 w-4 text-muted-foreground" />
                          <span>Go to {item.name}</span>
                        </div>
                        <span className="text-[10px] text-muted-foreground bg-muted border border-border rounded px-1.5 font-mono">
                          {item.shortcut}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
