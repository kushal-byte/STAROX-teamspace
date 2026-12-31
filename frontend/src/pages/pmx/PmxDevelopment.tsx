import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Code2 } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { isLeadOfAnyTeam } from "@/lib/pmxPermissions";
import PulseRow from "./development/PulseRow";
import HealthBars from "./development/HealthBars";
import NeedsAttentionList from "./development/NeedsAttentionList";
import FilterRow from "./development/FilterRow";
import ActivityFeed from "./development/ActivityFeed";
import RelatedWorkTabs, { RELATED_WORK_TABS, type RelatedWorkTabId } from "./development/RelatedWorkTabs";
import PrDetailDrawer from "./development/PrDetailDrawer";
import ConnectRepoPrompt from "./development/ConnectRepoPrompt";
import CustomizeViewMenu from "./development/CustomizeViewMenu";
import MyWorkSection from "./development/MyWorkSection";
import { fetchPulse, fetchActivity, fetchCommits, triggerSync } from "./development/api";

const DEFAULT_TAB: RelatedWorkTabId = "pull-requests";
const ALL_TAB_IDS = RELATED_WORK_TABS.map((t) => t.id);

// §23 — sensible defaults so nobody has to configure the interface before
// it's useful; still fully editable via "Customize view" afterward.
function defaultTabsFor(role: string | null, isLead: boolean): RelatedWorkTabId[] {
  if (role === "owner" || role === "admin") return [...ALL_TAB_IDS];
  if (role === "product_manager") return ["planned-vs-actual", "releases", "pull-requests", "deployments"];
  if (isLead) return ["pull-requests", "reviews", "planned-vs-actual", "graph", "releases", "unlinked"];
  return ["pull-requests", "reviews", "commits"];
}

export default function PmxDevelopment() {
  const { projectId, inputs, loading, role, teams, fetchTeams } = usePmxStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const selfId = (window as any).Clerk?.user?.id;

  useEffect(() => { fetchTeams(); }, [fetchTeams]);
  const isLead = isLeadOfAnyTeam(selfId, teams);

  const [visibleTabs, setVisibleTabs] = useState<RelatedWorkTabId[]>(() => {
    try {
      const saved = localStorage.getItem("pmx_development_view");
      if (saved) return JSON.parse(saved);
    } catch { /* fall through to default */ }
    return defaultTabsFor(role, isLead);
  });
  // Re-derive the default once role/team-lead status actually resolves
  // (both start unknown on first render) — but never overwrite a view the
  // user already customized (localStorage presence is the signal for that).
  useEffect(() => {
    if (localStorage.getItem("pmx_development_view")) return;
    setVisibleTabs(defaultTabsFor(role, isLead));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, isLead]);

  const saveVisibleTabs = (next: RelatedWorkTabId[]) => {
    setVisibleTabs(next);
    try { localStorage.setItem("pmx_development_view", JSON.stringify(next)); } catch { /* best-effort */ }
  };

  const repos = useMemo(() => inputs.filter((i: any) => i.type === "repo").map((i: any) => i.name), [inputs]);

  const tabParam = searchParams.get("tab") as RelatedWorkTabId | null;
  const tab: RelatedWorkTabId = tabParam && RELATED_WORK_TABS.some((t) => t.id === tabParam) ? tabParam : DEFAULT_TAB;
  const repo = searchParams.get("repo") || "all";
  const range = searchParams.get("range") || "30d";
  const contributor = searchParams.get("contributor") || "all";
  const prNumberParam = searchParams.get("pr");
  const prRepoParam = searchParams.get("prRepo");

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (value === null || value === "all" || value === "") next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: key === "tab" ? false : true });
  };

  const [pulse, setPulse] = useState<any | null>(null);
  const [pulseLoading, setPulseLoading] = useState(true);
  const [activity, setActivity] = useState<any[]>([]);
  const [contributors, setContributors] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadPulse = () => {
    if (!projectId || repos.length === 0) return;
    setPulseLoading(true);
    fetchPulse(projectId, range, repo).then((json) => {
      if (json.success) setPulse(json.data);
      setPulseLoading(false);
    });
  };

  useEffect(loadPulse, [projectId, range, repo, repos.length]);

  useEffect(() => {
    if (!projectId || repos.length === 0) return;
    fetchActivity(projectId, repo).then((json) => json.success && setActivity(json.data));
    fetchCommits(projectId, { repo }).then((json) => json.success && setContributors(json.contributors || []));
  }, [projectId, repo, repos.length]);

  const handleRefresh = async () => {
    if (!projectId) return;
    setRefreshing(true);
    await triggerSync(projectId, repo);
    loadPulse();
    setRefreshing(false);
  };

  const openPr = (pr: { number: number; repo: string }) => {
    const next = new URLSearchParams(searchParams);
    next.set("pr", String(pr.number));
    next.set("prRepo", pr.repo);
    setSearchParams(next);
  };
  const closePr = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("pr");
    next.delete("prRepo");
    setSearchParams(next);
  };

  if (!loading.inputs && repos.length === 0) {
    return (
      <div className="flex flex-col h-full">
        <div className="shrink-0 px-5 sm:px-8 pt-6 pb-3">
          <Header />
        </div>
        <ConnectRepoPrompt onConnected={loadPulse} />
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="shrink-0 px-5 sm:px-8 pt-6 pb-3 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <Header />
          <CustomizeViewMenu visible={visibleTabs} onChange={saveVisibleTabs} />
        </div>
        <FilterRow
          repos={repos}
          repo={repo}
          onRepoChange={(v) => setParam("repo", v)}
          range={range}
          onRangeChange={(v) => setParam("range", v)}
          contributors={contributors}
          contributor={contributor}
          onContributorChange={(v) => setParam("contributor", v)}
          onRefresh={handleRefresh}
          refreshing={refreshing}
          lastSyncedAt={pulse?.staleness?.lastSyncedAt || null}
        />
      </div>

      <div className="flex-1 overflow-y-auto min-h-0 px-5 sm:px-8 pb-10 space-y-4">
        {pulse?.staleness?.rateLimited && (
          <p className="text-[11.5px] text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
            GitHub rate limit reached — showing data from the last successful sync.
          </p>
        )}

        {pulseLoading && !pulse ? (
          <p className="text-[12px] text-muted-foreground py-8 text-center">Loading engineering activity…</p>
        ) : pulse ? (
          <>
            <PulseRow metrics={pulse.metrics} />
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <div className="lg:col-span-2">
                <NeedsAttentionList items={pulse.needsAttention || []} />
              </div>
              <HealthBars health={pulse.health} />
            </div>
          </>
        ) : null}

        <MyWorkSection projectId={projectId!} repo={repo} onOpenPr={openPr} />

        <RelatedWorkTabs
          projectId={projectId!}
          tab={tab}
          onTabChange={(t) => setParam("tab", t === DEFAULT_TAB ? null : t)}
          repo={repo}
          contributor={contributor}
          visibleTabs={visibleTabs}
          onOpenPr={openPr}
        />

        <div className="rounded-lg border border-border/40 bg-card/10 px-3.5 py-3">
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-2">Recent activity</p>
          <ActivityFeed events={activity} />
        </div>
      </div>

      <PrDetailDrawer projectId={projectId!} repo={prRepoParam} number={prNumberParam ? Number(prNumberParam) : null} onClose={closePr} />
    </div>
  );
}

function Header() {
  return (
    <div>
      <div className="flex items-center gap-2">
        <div className="h-6 w-6 rounded-md bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
          <Code2 className="h-3.5 w-3.5 text-sky-400" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-foreground">Development</h1>
      </div>
      <p className="text-xs text-muted-foreground mt-1.5">Pull requests, builds and deploys from your connected repositories.</p>
    </div>
  );
}
