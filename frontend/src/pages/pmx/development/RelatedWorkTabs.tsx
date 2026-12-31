import { GitPullRequest, ListChecks, GitCommit, Github, Rocket, ShieldAlert, PackageCheck, GitBranch, FileCode2, Users, MessageSquare, Target, Link2Off, Waypoints } from "lucide-react";
import { cn } from "@/lib/utils";
import PullRequestsTab from "./tabs/PullRequestsTab";
import CommitsTab from "./tabs/CommitsTab";
import RepositoriesTab from "./tabs/RepositoriesTab";
import DeploymentsTab from "./tabs/DeploymentsTab";
import VulnerabilitiesTab from "./tabs/VulnerabilitiesTab";
import IssuesTab from "./tabs/IssuesTab";
import ReleasesTab from "./tabs/ReleasesTab";
import BranchesTab from "./tabs/BranchesTab";
import FilesTab from "./tabs/FilesTab";
import ContributorsTab from "./tabs/ContributorsTab";
import ReviewsTab from "./tabs/ReviewsTab";
import PlannedVsActualTab from "./tabs/PlannedVsActualTab";
import UnlinkedWorkTab from "./tabs/UnlinkedWorkTab";
import DevelopmentGraph from "./DevelopmentGraph";

export const RELATED_WORK_TABS = [
  { id: "pull-requests", label: "Pull Requests", icon: GitPullRequest },
  { id: "issues", label: "Issues", icon: ListChecks },
  { id: "commits", label: "Commits", icon: GitCommit },
  { id: "branches", label: "Branches", icon: GitBranch },
  { id: "files", label: "Files", icon: FileCode2 },
  { id: "reviews", label: "Reviews", icon: MessageSquare },
  { id: "contributors", label: "Contributors", icon: Users },
  { id: "planned-vs-actual", label: "Planned vs Actual", icon: Target },
  { id: "unlinked", label: "Unlinked Work", icon: Link2Off },
  { id: "graph", label: "Graph", icon: Waypoints },
  { id: "repositories", label: "Repositories", icon: Github },
  { id: "deployments", label: "Deployments", icon: Rocket },
  { id: "vulnerabilities", label: "Vulnerabilities", icon: ShieldAlert },
  { id: "releases", label: "Releases", icon: PackageCheck },
] as const;

export type RelatedWorkTabId = (typeof RELATED_WORK_TABS)[number]["id"];

interface RelatedWorkTabsProps {
  projectId: string;
  tab: RelatedWorkTabId;
  onTabChange: (tab: RelatedWorkTabId) => void;
  repo: string;
  contributor: string;
  onOpenPr: (pr: { number: number; repo: string }) => void;
  visibleTabs: readonly RelatedWorkTabId[];
}

export default function RelatedWorkTabs({ projectId, tab, onTabChange, repo, contributor, onOpenPr, visibleTabs }: RelatedWorkTabsProps) {
  const tabs = RELATED_WORK_TABS.filter((t) => visibleTabs.includes(t.id));
  return (
    <div className="rounded-lg border border-border/40 bg-card/10">
      <div className="flex items-center gap-0.5 overflow-x-auto scrollbar-none border-b border-border/30 px-2">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => onTabChange(t.id)}
              className={cn(
                "flex items-center gap-1.5 px-2.5 py-2.5 text-[11.5px] font-medium border-b-2 whitespace-nowrap transition-colors",
                active ? "border-sky-400 text-sky-400" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              <t.icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>
      <div className="px-3.5 py-3">
        {tab === "pull-requests" && <PullRequestsTab projectId={projectId} repo={repo} contributor={contributor} onOpenPr={(pr) => onOpenPr({ number: pr.number, repo: pr.repo })} />}
        {tab === "issues" && <IssuesTab />}
        {tab === "commits" && <CommitsTab projectId={projectId} repo={repo} contributor={contributor} />}
        {tab === "branches" && <BranchesTab projectId={projectId} repo={repo} onOpenPr={onOpenPr} />}
        {tab === "files" && <FilesTab projectId={projectId} repo={repo} />}
        {tab === "reviews" && <ReviewsTab projectId={projectId} repo={repo} onOpenPr={onOpenPr} />}
        {tab === "contributors" && <ContributorsTab projectId={projectId} repo={repo} />}
        {tab === "planned-vs-actual" && <PlannedVsActualTab projectId={projectId} onOpenPr={onOpenPr} />}
        {tab === "unlinked" && <UnlinkedWorkTab projectId={projectId} repo={repo} />}
        {tab === "graph" && <DevelopmentGraph projectId={projectId} />}
        {tab === "repositories" && <RepositoriesTab projectId={projectId} />}
        {tab === "deployments" && <DeploymentsTab projectId={projectId} repo={repo} />}
        {tab === "vulnerabilities" && <VulnerabilitiesTab projectId={projectId} repo={repo} />}
        {tab === "releases" && <ReleasesTab projectId={projectId} repo={repo} />}
      </div>
    </div>
  );
}
