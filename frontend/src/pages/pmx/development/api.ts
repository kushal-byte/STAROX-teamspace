import { getPmxHeaders } from "@/lib/pmxStore";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

// Development's GitHub-backed data is paginated, filter-scoped, and mostly
// consumed by exactly one mounted tab at a time — kept out of the global
// pmxStore (which only holds durably-shared entities like tasks/sprints)
// and fetched locally here instead. Every function below is a thin
// fetch+json wrapper, mirroring the convention already used throughout
// pmxStore.ts and ConnectorBrowserDrawer.tsx.
async function devFetch(projectId: string, path: string, opts: RequestInit = {}) {
  const headers = await getPmxHeaders();
  const res = await fetch(`${API_URL}/pmx/projects/${projectId}/development${path}`, {
    ...opts,
    headers: { ...headers, ...(opts.headers as Record<string, string> | undefined) },
  });
  return res.json();
}

export function fetchPulse(projectId: string, range: string, repo: string) {
  return devFetch(projectId, `/pulse?range=${range}&repo=${encodeURIComponent(repo)}`);
}

export function fetchPullRequests(projectId: string, params: { repo: string; range?: string; contributor?: string; state?: string; page?: number; perPage?: number }) {
  const q = new URLSearchParams({
    repo: params.repo,
    ...(params.contributor ? { contributor: params.contributor } : {}),
    ...(params.state ? { state: params.state } : {}),
    page: String(params.page || 1),
    perPage: String(params.perPage || 20),
  });
  return devFetch(projectId, `/pull-requests?${q}`);
}

export function fetchPullRequestDetail(projectId: string, number: number, repo: string) {
  return devFetch(projectId, `/pull-requests/${number}?repo=${encodeURIComponent(repo)}`);
}

export function fetchCommits(projectId: string, params: { repo: string; contributor?: string; page?: number; perPage?: number }) {
  const q = new URLSearchParams({
    repo: params.repo,
    ...(params.contributor ? { contributor: params.contributor } : {}),
    page: String(params.page || 1),
    perPage: String(params.perPage || 25),
  });
  return devFetch(projectId, `/commits?${q}`);
}

export function fetchDeployments(projectId: string, params: { repo: string; page?: number; perPage?: number }) {
  const q = new URLSearchParams({ repo: params.repo, page: String(params.page || 1), perPage: String(params.perPage || 20) });
  return devFetch(projectId, `/deployments?${q}`);
}

export function fetchRepositories(projectId: string) {
  return devFetch(projectId, `/repositories`);
}

export function fetchReleasesSummary(projectId: string, repo: string) {
  return devFetch(projectId, `/releases-summary?repo=${encodeURIComponent(repo)}`);
}

export function fetchVulnerabilities(projectId: string, repo: string) {
  return devFetch(projectId, `/vulnerabilities?repo=${encodeURIComponent(repo)}`);
}

export function fetchActivity(projectId: string, repo: string, limit = 15) {
  return devFetch(projectId, `/activity?repo=${encodeURIComponent(repo)}&limit=${limit}`);
}

export function triggerSync(projectId: string, repo: string) {
  return devFetch(projectId, `/sync`, { method: "POST", body: JSON.stringify({ repo }) });
}

export function linkDevelopmentItem(projectId: string, payload: { taskId: string; prUrl?: string; commitSha?: string; branchName?: string }) {
  return devFetch(projectId, `/links`, { method: "POST", body: JSON.stringify(payload) });
}

export function fetchUnlinkedWork(projectId: string, repo: string) {
  return devFetch(projectId, `/unlinked?repo=${encodeURIComponent(repo)}`);
}

export function fetchBranches(projectId: string, repo: string) {
  return devFetch(projectId, `/branches?repo=${encodeURIComponent(repo)}`);
}

export function fetchContributors(projectId: string, repo: string) {
  return devFetch(projectId, `/contributors?repo=${encodeURIComponent(repo)}`);
}

export function fetchChecks(projectId: string, prNumber: number, repo: string) {
  return devFetch(projectId, `/checks?pr=${prNumber}&repo=${encodeURIComponent(repo)}`);
}

export function fetchFileChanges(projectId: string, repo: string) {
  return devFetch(projectId, `/files?repo=${encodeURIComponent(repo)}`);
}

export function fetchPlannedVsActual(projectId: string) {
  return devFetch(projectId, `/planned-vs-actual`);
}

export function fetchDevelopmentGraph(projectId: string, taskId: string) {
  return devFetch(projectId, `/graph?task=${encodeURIComponent(taskId)}`);
}
