import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Plus } from "lucide-react";
import ModuleOutlet from "@/components/pmx/ModuleOutlet";
import { usePmxStore } from "@/lib/pmxStore";
import { canManageWorkspace } from "@/lib/pmxPermissions";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import OpsImportDialog from "@/components/pmx/imports/OpsImportDialog";
import OpsMoreMenu from "@/components/pmx/OpsMoreMenu";
import OpsTabsEditor from "@/components/pmx/OpsTabsEditor";
import QuickBar from "@/pages/pmx/ops/QuickBar";
import { OPS_TOOLS } from "@/lib/opsTools";
import { applyOpsTabLayout, defaultPresetFor, loadOpsTabLayout, saveOpsTabLayout, simpleLayout, type OpsTabLayout } from "@/lib/opsTabs";

/** These pages have their own add button; Q still works on them. */
const HAS_OWN_ADD = ["today", "board", "backlog"];

/**
 * Ops shell: a short tab strip (Today, Board, Plan and one team tool), a
 * More menu with everything else, and Add, which works from every tool.
 */
export default function OpsLayout() {
  const location = useLocation();
  const { projectId, workspaces, role, teams, fetchTeams } = usePmxStore();

  // "All Work" is workspace-wide: Owner/Admin only, same as its server route.
  const tabs = OPS_TOOLS.filter((t) => !t.adminOnly || canManageWorkspace(role));
  // Scoped URLs (/pmx/<workspace>/ops/board) carry one more segment.
  const segments = location.pathname.split("/");
  const activeTabPath = segments[segments.indexOf("ops") + 1] || "today";
  const activeTab = tabs.find((t) => t.path === activeTabPath);
  const [importOpen, setImportOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const canAdd = role !== "viewer";

  // The person's own choice of tabs for this workspace, if they made one.
  const [tabLayout, setTabLayout] = useState<OpsTabLayout | null>(() => loadOpsTabLayout(projectId));
  useEffect(() => { setTabLayout(loadOpsTabLayout(projectId)); }, [projectId]);
  const changeTabLayout = (layout: OpsTabLayout | null) => {
    setTabLayout(layout);
    saveOpsTabLayout(projectId, layout);
  };
  useEffect(() => { if (projectId && teams.length === 0) void fetchTeams(); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  const selfId = (window as any).Clerk?.user?.id as string | undefined;
  const myTeamNames = teams
    .filter((t) => selfId && (t.memberUserIds?.includes(selfId) || t.leadUserIds?.includes(selfId)))
    .map((t) => t.name);
  const purpose = workspaces.find((w) => w.projectId === projectId)?.purpose;
  const teamDefault = defaultPresetFor({ teamNames: myTeamNames, purpose });
  const effectiveLayout = tabLayout ?? simpleLayout(tabs.map((t) => t.path), teamDefault.preset?.id);
  const { visible } = applyOpsTabLayout(tabs, effectiveLayout);
  // A tool opened from More or a link joins the strip while it is open.
  const shownTabs = activeTab && !visible.includes(activeTab) ? [...visible, activeTab] : visible;

  // On a narrow screen the strip scrolls; keep the open tool in view.
  const tabStrip = useRef<HTMLElement>(null);
  useEffect(() => {
    const strip = tabStrip.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (strip && tab) strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
  }, [activeTabPath, shownTabs.length]);

  // Q adds work from anywhere in Ops. On Today the box is already there.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "q" || e.ctrlKey || e.metaKey || e.altKey || !canAdd) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      const inline = document.querySelector<HTMLInputElement>('[data-testid="quick-bar"]');
      if (inline) inline.focus();
      else setAddOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canAdd]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      <div className="sticky top-0 z-20 shrink-0 border-b border-border/50">
        <div className="mx-auto flex max-w-[1300px] items-center gap-2 px-4 py-2 md:px-6">
          <nav ref={tabStrip} aria-label="Ops" data-tour="tabs" className="relative min-w-0 overflow-x-auto scrollbar-none">
            <div className="flex min-w-max items-center gap-1">
              {shownTabs.map((tab) => {
                const active = activeTabPath === tab.path;
                return (
                  <Link
                    key={tab.path}
                    to={`/pmx/ops/${tab.path}`}
                    title={tab.hint}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-colors",
                      active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    )}
                  >
                    <tab.icon className="h-4 w-4" />
                    {tab.name}
                  </Link>
                );
              })}
            </div>
          </nav>
          <OpsMoreMenu tools={tabs.filter((t) => !visible.includes(t))} onImport={() => setImportOpen(true)} />
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {/* Choosing tabs needs more room than a phone has. */}
            <div className="hidden sm:block">
              <OpsTabsEditor
                tabs={tabs}
                layout={effectiveLayout}
                activePath={activeTabPath}
                onChange={changeTabLayout}
                defaultLabel={`Today, Board, Plan and one tool for your team (from ${teamDefault.reason})`}
                usingDefault={!tabLayout}
              />
            </div>
            {canAdd && !HAS_OWN_ADD.includes(activeTabPath) && (
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                title="Add a task or run a command (Q)"
                aria-label="Add task"
                className="flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-[13px] font-medium text-foreground hover:bg-muted/60"
              >
                <Plus className="h-4 w-4" /> <span className="hidden sm:inline">Add task</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* relative: hidden labels inside must scroll with this pane, not stretch the page around it. */}
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <ModuleOutlet />
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        {/* Overflow stays visible so the command list can hang below. */}
        <DialogContent className="top-[22%] max-w-xl translate-y-0 overflow-visible">
          <DialogTitle className="text-base">Add or update work</DialogTitle>
          <DialogDescription className="text-[13px]">Try “Call Priya tomorrow !high”, or type / for commands.</DialogDescription>
          <QuickBar autoFocus onRan={() => setAddOpen(false)} />
        </DialogContent>
      </Dialog>

      <OpsImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
