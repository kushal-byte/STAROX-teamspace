/**
 * GitHub REST API client for Ops/Development — a thin, hand-rolled `fetch`
 * wrapper (mirrors the header/error-handling convention already used by
 * every other integration in this backend: Slack, Notion, Google, and
 * GitHub's own OAuth routes in workspaces/pmx/routes/github.ts). No SDK
 * dependency (e.g. @octokit/rest) is used, to stay consistent with that
 * existing convention.
 *
 * Every exported function takes a raw `token: string`, never a userId —
 * callers resolve PmxGithubConnectionModel once and pass the token down, so
 * this module has no Mongoose/model dependency and stays a pure API client.
 *
 * None of these functions throw for expected failure modes (rate limit,
 * missing scope, missing permission, revoked token, 404) — they return a
 * GhResult so callers render real, honest UI states instead of a generic
 * error screen.
 */

const GITHUB_API = "https://api.github.com";

export type GhResult<T> =
  | { ok: true; data: T; rateRemaining: number | null }
  | { ok: false; kind: "rate_limited"; resetAt: Date | null }
  | { ok: false; kind: "forbidden_scope"; message: string }
  | { ok: false; kind: "unauthorized" }
  | { ok: false; kind: "not_found" }
  | { ok: false; kind: "upstream_error"; status: number };

async function ghFetch<T>(token: string, path: string, opts: { method?: string } = {}): Promise<GhResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${GITHUB_API}${path}`, {
      method: opts.method || "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
    });
  } catch {
    return { ok: false, kind: "upstream_error", status: 0 };
  }

  const remainingHeader = res.headers.get("x-ratelimit-remaining");
  const rateRemaining = remainingHeader !== null ? Number(remainingHeader) : null;

  if (res.status === 401) return { ok: false, kind: "unauthorized" };
  if (res.status === 404) return { ok: false, kind: "not_found" };

  if (res.status === 403) {
    // GitHub uses 403 for two very different things: rate-limit exhaustion
    // (rateRemaining === 0) and a genuine permission/scope gap (e.g.
    // Dependabot alerts disabled on the repo, or the token lacks
    // security_events). Distinguish them so callers can show the right
    // message instead of a generic "forbidden".
    if (rateRemaining === 0) {
      const resetHeader = res.headers.get("x-ratelimit-reset");
      const resetAt = resetHeader ? new Date(Number(resetHeader) * 1000) : null;
      return { ok: false, kind: "rate_limited", resetAt };
    }
    let message = "Access forbidden";
    try {
      const body = (await res.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      /* body wasn't JSON — keep the generic message */
    }
    return { ok: false, kind: "forbidden_scope", message };
  }

  if (res.status === 429) {
    const resetHeader = res.headers.get("x-ratelimit-reset");
    const resetAt = resetHeader ? new Date(Number(resetHeader) * 1000) : null;
    return { ok: false, kind: "rate_limited", resetAt };
  }

  if (!res.ok) return { ok: false, kind: "upstream_error", status: res.status };

  const data = (await res.json()) as T;
  return { ok: true, data, rateRemaining };
}

export interface GhPullRequest {
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed";
  merged_at: string | null;
  merge_commit_sha?: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  html_url: string;
  draft: boolean;
  user: { login: string; avatar_url: string } | null;
  requested_reviewers?: Array<{ login: string }>;
  labels?: Array<{ name: string }>;
  base?: { ref: string };
  head?: { ref: string };
}

export interface GhReview {
  id: number;
  user: { login: string } | null;
  state: "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED" | "DISMISSED" | "PENDING";
  submitted_at: string;
}

export interface GhCommit {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string } | null };
  author: { login: string; avatar_url: string } | null;
}

export interface GhDeployment {
  id: number;
  environment: string;
  created_at: string;
  ref: string;
  sha: string;
}

export interface GhRelease {
  id: number;
  name: string | null;
  tag_name: string;
  published_at: string | null;
  created_at: string;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  body: string | null;
}

export interface GhDependabotAlert {
  number: number;
  state: "open" | "fixed" | "dismissed" | "auto_dismissed";
  security_advisory: { severity: "low" | "medium" | "high" | "critical"; summary: string };
  security_vulnerability: { package: { name: string }; vulnerable_version_range: string };
  html_url: string;
  created_at: string;
}

export interface GhRepoDetail {
  id: number;
  full_name: string;
  default_branch: string;
  open_issues_count: number;
  pushed_at: string;
  html_url: string;
  private: boolean;
  language: string | null;
}

export function listPullRequests(
  token: string,
  owner: string,
  repo: string,
  opts: { state?: "open" | "closed" | "all"; perPage?: number; page?: number } = {}
): Promise<GhResult<GhPullRequest[]>> {
  const params = new URLSearchParams({
    state: opts.state || "all",
    sort: "updated",
    direction: "desc",
    per_page: String(opts.perPage || 100),
    page: String(opts.page || 1),
  });
  return ghFetch<GhPullRequest[]>(token, `/repos/${owner}/${repo}/pulls?${params}`);
}

export function listPullRequestReviews(token: string, owner: string, repo: string, prNumber: number): Promise<GhResult<GhReview[]>> {
  return ghFetch<GhReview[]>(token, `/repos/${owner}/${repo}/pulls/${prNumber}/reviews`);
}

export function getPullRequestDetail(token: string, owner: string, repo: string, prNumber: number): Promise<GhResult<GhPullRequest>> {
  return ghFetch<GhPullRequest>(token, `/repos/${owner}/${repo}/pulls/${prNumber}`);
}

export function listCommits(
  token: string,
  owner: string,
  repo: string,
  opts: { perPage?: number; page?: number; /** Branch, tag or sha; the default branch when left out. */ sha?: string } = {}
): Promise<GhResult<GhCommit[]>> {
  const params = new URLSearchParams({ per_page: String(opts.perPage || 100), page: String(opts.page || 1) });
  if (opts.sha) params.set("sha", opts.sha);
  return ghFetch<GhCommit[]>(token, `/repos/${owner}/${repo}/commits?${params}`);
}

export interface GhCommitDetail extends GhCommit {
  stats?: { additions: number; deletions: number };
  files?: Array<{ filename: string; status: string; additions: number; deletions: number }>;
}

/** One commit with the files it changed. */
export function getCommit(token: string, owner: string, repo: string, sha: string): Promise<GhResult<GhCommitDetail>> {
  return ghFetch<GhCommitDetail>(token, `/repos/${owner}/${repo}/commits/${encodeURIComponent(sha)}`);
}

export function listDeployments(
  token: string,
  owner: string,
  repo: string,
  opts: { perPage?: number; page?: number } = {}
): Promise<GhResult<GhDeployment[]>> {
  const params = new URLSearchParams({ per_page: String(opts.perPage || 50), page: String(opts.page || 1) });
  return ghFetch<GhDeployment[]>(token, `/repos/${owner}/${repo}/deployments?${params}`);
}

export function listReleases(
  token: string,
  owner: string,
  repo: string,
  opts: { perPage?: number; page?: number } = {}
): Promise<GhResult<GhRelease[]>> {
  const params = new URLSearchParams({ per_page: String(opts.perPage || 30), page: String(opts.page || 1) });
  return ghFetch<GhRelease[]>(token, `/repos/${owner}/${repo}/releases?${params}`);
}

export function listDependabotAlerts(token: string, owner: string, repo: string): Promise<GhResult<GhDependabotAlert[]>> {
  return ghFetch<GhDependabotAlert[]>(token, `/repos/${owner}/${repo}/dependabot/alerts?state=open&per_page=100`);
}

export function getRepo(token: string, owner: string, repo: string): Promise<GhResult<GhRepoDetail>> {
  return ghFetch<GhRepoDetail>(token, `/repos/${owner}/${repo}`);
}

export interface GhBranch {
  name: string;
  commit: { sha: string };
  protected: boolean;
}

export function listBranches(
  token: string,
  owner: string,
  repo: string,
  opts: { perPage?: number; page?: number } = {}
): Promise<GhResult<GhBranch[]>> {
  const params = new URLSearchParams({ per_page: String(opts.perPage || 100), page: String(opts.page || 1) });
  return ghFetch<GhBranch[]>(token, `/repos/${owner}/${repo}/branches?${params}`);
}

export interface GhPullRequestFile {
  filename: string;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
  additions: number;
  deletions: number;
  changes: number;
}

export function listPullRequestFiles(token: string, owner: string, repo: string, prNumber: number): Promise<GhResult<GhPullRequestFile[]>> {
  return ghFetch<GhPullRequestFile[]>(token, `/repos/${owner}/${repo}/pulls/${prNumber}/files?per_page=100`);
}

export function listPullRequestCommits(token: string, owner: string, repo: string, prNumber: number): Promise<GhResult<GhCommit[]>> {
  return ghFetch<GhCommit[]>(token, `/repos/${owner}/${repo}/pulls/${prNumber}/commits?per_page=100`);
}

export interface GhCheckRun {
  name: string;
  status: "queued" | "in_progress" | "completed";
  conclusion: "success" | "failure" | "neutral" | "cancelled" | "skipped" | "timed_out" | "action_required" | null;
  html_url: string;
}

// Checks API only (what GitHub Actions and most modern CI report) — the
// legacy Commit Status API is a different endpoint and deliberately not
// covered here (see plan's scope-down); a repo using only that shows
// "Not available" rather than this silently returning nothing usable.
export function listCheckRuns(token: string, owner: string, repo: string, ref: string): Promise<GhResult<{ check_runs: GhCheckRun[] }>> {
  return ghFetch<{ check_runs: GhCheckRun[] }>(token, `/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}/check-runs?per_page=50`);
}

export interface GhTreeEntry {
  path: string;
  type: "blob" | "tree" | "commit";
  sha: string;
  size?: number;
}

export interface GhTree {
  sha: string;
  tree: GhTreeEntry[];
  truncated: boolean;
}

// Used by the GitHub Intelligence Agent (sourceIntelligence/githubAgent.ts)
// to build a structural understanding of a repo. `ref` is normally the
// repo's default branch name — GitHub's tree endpoint accepts a branch name
// directly, not just a commit SHA. `truncated: true` means the repo has more
// entries than GitHub will return in one call (very large repos) — the
// agent records this as a coverage gap rather than silently pretending the
// tree is complete.
export function getTreeRecursive(token: string, owner: string, repo: string, ref: string): Promise<GhResult<GhTree>> {
  return ghFetch<GhTree>(token, `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
}

export interface GhFileContent {
  content: string; // base64-encoded when encoding === "base64"
  encoding: "base64" | string;
  size: number;
  sha: string;
}

export function getFileContents(token: string, owner: string, repo: string, path: string, ref?: string): Promise<GhResult<GhFileContent>> {
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  return ghFetch<GhFileContent>(token, `/repos/${owner}/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}${query}`);
}

// A connected repo source's `name` is GitHub's `full_name` verbatim
// (already "owner/repo" — confirmed at the point it's created in
// PmxSources.tsx's onSelectRepo). Split first; fall back to parsing `url`
// only if that doesn't look right. Never throws — callers must treat a
// null return as a real, displayable "this source isn't a valid GitHub
// repo" state.
export function parseOwnerRepo(input: { name?: string; url?: string }): { owner: string; repo: string } | null {
  if (input.name) {
    const parts = input.name.split("/").filter(Boolean);
    if (parts.length === 2) return { owner: parts[0], repo: parts[1] };
  }
  if (input.url) {
    const stripped = input.url.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    const parts = stripped.split("/").filter(Boolean);
    if (parts.length >= 2) return { owner: parts[0], repo: parts[1] };
  }
  return null;
}
