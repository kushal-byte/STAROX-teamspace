/**
 * Pure computation over already-cached GitHub data (PmxGithubSync docs) plus
 * real STAROX task/milestone data — no GitHub or AI calls happen in this
 * file. Kept separate from the route handler so the Engineering
 * Pulse/Health/Needs-Attention logic is unit-testable in isolation and the
 * thresholds/formulas live in one place.
 */
import type { GhPullRequest, GhCommit, GhDeployment, GhDependabotAlert, GhRelease, GhBranch } from "./github";

export interface RepoBundle {
  inputId: string;
  owner: string;
  repo: string;
  pullRequests: GhPullRequest[];
  commits: GhCommit[];
  deployments: GhDeployment[];
  releases: GhRelease[];
  dependabotAlerts: GhDependabotAlert[];
  dependabotAccessible: boolean;
  everHadDeployments: boolean;
  branches: GhBranch[];
}

export type RangeKey = "7d" | "30d" | "90d";

export function rangeToMs(range: RangeKey): number {
  if (range === "7d") return 7 * 24 * 60 * 60 * 1000;
  if (range === "90d") return 90 * 24 * 60 * 60 * 1000;
  return 30 * 24 * 60 * 60 * 1000;
}

interface Metric {
  value: number | null;
  changePct: number | null;
  available: boolean;
  label: string;
}

export interface PulsePayload {
  metrics: {
    commits: Metric;
    pullRequests: Metric;
    cycleTimeHours: Metric;
    deployments: Metric;
    openBugs: { value: number; breakdown: string; available: true };
    releaseStatus: { label: string; sublabel: string; available: boolean };
  };
  health: {
    delivery: number | null;
    quality: number | null;
    releaseReadiness: number | null;
  };
}

export interface NeedsAttentionItem {
  type: "stale_pr" | "critical_vuln" | "unestimated" | "overdue_release";
  severity: "critical" | "high" | "medium";
  title: string;
  detail: string;
  link: string;
  score: number;
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current > 0 ? null : 0; // "+new" case handled by caller via null
  return Math.round(((current - previous) / previous) * 100);
}

function inWindow(iso: string | null | undefined, start: number, end: number): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= start && t < end;
}

// Counts + %-change with a minimum-sample "not enough data" gate — a
// %-change computed from 1-2 data points is noise, not signal.
function countMetric(label: string, currentCount: number, prevCount: number, minSample = 3): Metric {
  if (currentCount < minSample) return { value: currentCount, changePct: null, available: false, label };
  return { value: currentCount, changePct: pctChange(currentCount, prevCount), available: true, label };
}

export function computePulse(
  repos: RepoBundle[],
  range: RangeKey,
  openBugCount: number,
  criticalVulnCount: number,
  nearestMilestone: { name: string; taskCount: number; done: number } | null,
  reviewsByPr: Map<number, { approvedOrCommented: boolean; changesRequested: boolean }>
): PulsePayload {
  const windowMs = rangeToMs(range);
  const now = Date.now();
  const curStart = now - windowMs;
  const prevStart = now - windowMs * 2;

  const allCommits = repos.flatMap((r) => r.commits);
  const allPrs = repos.flatMap((r) => r.pullRequests);
  const allDeployments = repos.flatMap((r) => r.deployments);
  const everHadDeployments = repos.some((r) => r.everHadDeployments);

  const commitsCur = allCommits.filter((c) => inWindow(c.commit?.author?.date, curStart, now)).length;
  const commitsPrev = allCommits.filter((c) => inWindow(c.commit?.author?.date, prevStart, curStart)).length;

  const prsOpenedCur = allPrs.filter((p) => inWindow(p.created_at, curStart, now)).length;
  const prsOpenedPrev = allPrs.filter((p) => inWindow(p.created_at, prevStart, curStart)).length;

  const mergedCur = allPrs.filter((p) => p.merged_at && inWindow(p.merged_at, curStart, now));
  const cycleHours = mergedCur
    .map((p) => (new Date(p.merged_at!).getTime() - new Date(p.created_at).getTime()) / 3_600_000)
    .filter((h) => h >= 0);
  const cycleMedian = median(cycleHours);

  const deploymentsCur = allDeployments.filter((d) => inWindow(d.created_at, curStart, now)).length;
  const deploymentsPrev = allDeployments.filter((d) => inWindow(d.created_at, prevStart, curStart)).length;

  const deploymentsMetric: Metric = everHadDeployments
    ? { value: deploymentsCur, changePct: pctChange(deploymentsCur, deploymentsPrev), available: true, label: "Deployments" }
    : { value: null, changePct: null, available: false, label: "Deployments" };

  const releaseStatus = nearestMilestone
    ? {
        label: nearestMilestone.name,
        sublabel: nearestMilestone.taskCount === 0 ? "Not started" : `${nearestMilestone.done}/${nearestMilestone.taskCount} tasks done`,
        available: true,
      }
    : { label: "No releases planned", sublabel: "", available: false };

  // Delivery: throughput + cycle-time-vs-24h reference, needs >=3 merged PRs.
  let delivery: number | null = null;
  if (mergedCur.length >= 3 && cycleMedian !== null) {
    const cycleScore = Math.max(0, 100 - Math.max(0, cycleMedian - 24) * 1.5);
    const throughputScore = Math.min(100, (mergedCur.length / Math.max(1, prsOpenedCur)) * 100);
    delivery = Math.round(Math.min(100, cycleScore * 0.7 + throughputScore * 0.3));
  }

  // Quality: review-pushback rate over sampled reviewed PRs + vuln ratio.
  let quality: number | null = null;
  const reviewedEntries = Array.from(reviewsByPr.values());
  const totalVulns = criticalVulnCount >= 0 ? criticalVulnCount : 0;
  if (reviewedEntries.length >= 3) {
    const cleanRate = reviewedEntries.filter((r) => !r.changesRequested).length / reviewedEntries.length;
    const vulnPenalty = totalVulns > 0 ? Math.min(40, totalVulns * 10) : 0;
    quality = Math.round(Math.max(0, cleanRate * 100 - vulnPenalty));
  } else if (totalVulns > 0) {
    quality = Math.round(Math.max(0, 100 - Math.min(60, totalVulns * 15)));
  }

  // Release readiness: nearest milestone completion minus a small penalty
  // for open critical vulns; null if there's nothing upcoming to assess.
  let releaseReadiness: number | null = null;
  if (nearestMilestone && nearestMilestone.taskCount > 0) {
    const completionPct = (nearestMilestone.done / nearestMilestone.taskCount) * 100;
    releaseReadiness = Math.round(Math.max(0, completionPct - Math.min(30, criticalVulnCount * 10)));
  }

  return {
    metrics: {
      commits: countMetric("Commits", commitsCur, commitsPrev),
      pullRequests: countMetric("Pull requests", prsOpenedCur, prsOpenedPrev),
      cycleTimeHours:
        mergedCur.length >= 3 && cycleMedian !== null
          ? { value: Math.round(cycleMedian * 10) / 10, changePct: null, available: true, label: "Cycle time (hrs)" }
          : { value: null, changePct: null, available: false, label: "Cycle time (hrs)" },
      deployments: deploymentsMetric,
      openBugs: {
        value: openBugCount + criticalVulnCount,
        breakdown: `${openBugCount} bug${openBugCount === 1 ? "" : "s"} + ${criticalVulnCount} critical vulnerability${criticalVulnCount === 1 ? "" : "ies"}`,
        available: true,
      },
      releaseStatus,
    },
    health: { delivery, quality, releaseReadiness },
  };
}

export function computeNeedsAttention(
  repos: RepoBundle[],
  unestimatedActiveSprintCount: number,
  overdueReleaseTasks: number,
  developmentTabLinks: { pullRequests: string; vulnerabilities: string; sprints: string; releases: string }
): NeedsAttentionItem[] {
  const candidates: NeedsAttentionItem[] = [];
  const now = Date.now();
  const twoDaysMs = 2 * 24 * 60 * 60 * 1000;

  for (const r of repos) {
    for (const pr of r.pullRequests) {
      if (pr.state !== "open") continue;
      const staleMs = now - new Date(pr.updated_at).getTime();
      if (staleMs > twoDaysMs) {
        const daysStale = Math.floor(staleMs / (24 * 60 * 60 * 1000));
        candidates.push({
          type: "stale_pr",
          severity: "high",
          title: `PR #${pr.number} awaiting review`,
          detail: `${pr.title} · stale ${daysStale}d in ${r.owner}/${r.repo}`,
          link: developmentTabLinks.pullRequests,
          score: daysStale,
        });
      }
    }
    for (const alert of r.dependabotAlerts) {
      if (alert.state === "open" && alert.security_advisory?.severity === "critical") {
        candidates.push({
          type: "critical_vuln",
          severity: "critical",
          title: `Critical vulnerability in ${r.owner}/${r.repo}`,
          detail: alert.security_advisory.summary,
          link: developmentTabLinks.vulnerabilities,
          score: 1000,
        });
      }
    }
  }

  if (unestimatedActiveSprintCount > 0) {
    candidates.push({
      type: "unestimated",
      severity: "medium",
      title: `${unestimatedActiveSprintCount} item${unestimatedActiveSprintCount === 1 ? "" : "s"} in the active sprint have no estimate`,
      detail: "Add story points so sprint capacity reflects real scope.",
      link: developmentTabLinks.sprints,
      score: unestimatedActiveSprintCount,
    });
  }

  if (overdueReleaseTasks > 0) {
    candidates.push({
      type: "overdue_release",
      severity: "high",
      title: `${overdueReleaseTasks} task${overdueReleaseTasks === 1 ? "" : "s"} overdue for the next release`,
      detail: "These are past their due date and still not done.",
      link: developmentTabLinks.releases,
      score: overdueReleaseTasks * 10,
    });
  }

  const severityRank: Record<NeedsAttentionItem["severity"], number> = { critical: 2, high: 1, medium: 0 };
  return candidates.sort((a, b) => severityRank[b.severity] - severityRank[a.severity] || b.score - a.score).slice(0, 5);
}
