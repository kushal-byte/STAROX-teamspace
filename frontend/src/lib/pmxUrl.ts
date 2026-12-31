// Pretty workspace URLs, done at the history layer.
//
//   internal (what <Routes>, useLocation, every Link/navigate in the app use)
//     /pmx/ops/board
//   displayed (the address bar, Link hrefs, copied links)
//     /pmx/<workspace-name>/ops/board
//
// A custom history (used via unstable_HistoryRouter) translates in both
// directions, so route definitions and links never carry the workspace.
// Workspace slugs are the plain name unless it collides with another of the
// user's workspaces or a reserved route segment, then "<name>-<6 of id>".

import { usePmxStore, type PmxWorkspaceSummary } from "@/lib/pmxStore";

type Action = "POP" | "PUSH" | "REPLACE";
interface Path { pathname: string; search: string; hash: string }
interface Loc extends Path { state: unknown; key: string }
type To = string | Partial<Path>;
type Listener = (update: { action: Action; location: Loc }) => void;

// Every top-level segment the /pmx route tree (and its siblings) defines.
// Anything else in that position is taken to be a workspace slug.
const RESERVED = new Set([
  "products", "ops", "wire", "settings", "connectors", "join", "invite", "onboarding",
]);
// Cross-workspace or pre-workspace screens — never get a workspace prefix.
const GLOBAL = new Set(["products", "join", "invite", "onboarding"]);

const SLUG_CACHE_KEY = "pmx_workspace_slugs";

// Keep identical to backend lib/slugify.ts.
export function slugify(text: string): string {
  return (text || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

// ── Workspace slugs ──────────────────────────────────────────────────────
type WsLite = Pick<PmxWorkspaceSummary, "projectId" | "name">;

function slugFor(ws: WsLite, all: WsLite[]): string {
  const base = slugify(ws.name) || "workspace";
  const collides = RESERVED.has(base) || all.some((o) => o.projectId !== ws.projectId && (slugify(o.name) || "workspace") === base);
  return collides ? `${base}-${ws.projectId.replace(/-/g, "").slice(0, 6).toLowerCase()}` : base;
}

// Last-known workspace list, cached so a cold load of /pmx/acme/ops can
// resolve "acme" before the workspaces request returns.
function knownWorkspaces(): WsLite[] {
  const live = usePmxStore.getState().workspaces;
  if (live.length) return live;
  try {
    const raw = localStorage.getItem(SLUG_CACHE_KEY);
    return raw ? (JSON.parse(raw) as WsLite[]) : [];
  } catch {
    return [];
  }
}

export function resolveWorkspaceSlug(slug: string, list: WsLite[] = knownWorkspaces()): WsLite | null {
  const s = decodeURIComponent(slug).toLowerCase();
  return (
    list.find((w) => slugFor(w, list) === s) ||
    list.find((w) => w.projectId.toLowerCase() === s) ||
    // A link made by a teammate whose own list made the slug suffixed (or not).
    list.find((w) => (slugify(w.name) || "workspace") === s) ||
    list.find((w) => s.endsWith("-" + w.projectId.replace(/-/g, "").slice(0, 6).toLowerCase())) ||
    null
  );
}

function slugForProject(projectId: string): string | null {
  const list = knownWorkspaces();
  const ws = list.find((w) => w.projectId === projectId);
  return ws ? slugFor(ws, list) : null;
}

// ── Translation ──────────────────────────────────────────────────────────
// Slug seen in the address bar on load / back-forward, for WorkspaceUrlSync
// to switch the active workspace to.
let urlSlug: string | null = null;

// Opening /pmx/<other-workspace>/... (pasted link, bookmark, back/forward)
// switches the active workspace to it — once the user's list is known, so a
// slug for a workspace they aren't in is simply ignored.
function applyUrlSlug() {
  if (!urlSlug) return;
  const { workspaces, projectId, setProjectId } = usePmxStore.getState();
  if (!workspaces.length) return;
  const ws = resolveWorkspaceSlug(urlSlug, workspaces);
  urlSlug = null;
  if (!ws) return;
  if (ws.projectId !== projectId) setProjectId(ws.projectId);
}

/** Displayed → internal. Idempotent on internal paths. */
export function toInternalPath(pathname: string): { pathname: string; slug: string | null } {
  const parts = pathname.split("/");
  // ["", "pmx", seg, ...rest]
  if (parts[1] !== "pmx" || !parts[2] || RESERVED.has(parts[2])) {
    return { pathname, slug: null };
  }
  const slug = parts[2];
  const rest = parts.slice(3);
  const internal = rest.length ? ["", "pmx", ...rest].join("/") : "/pmx";
  return { pathname: internal, slug };
}

/** Internal → displayed. Leaves the path untouched when names aren't known yet. */
export function toDisplayPath(pathname: string): string {
  const parts = pathname.split("/");
  if (parts[1] !== "pmx") return pathname;

  const first = parts[2];
  if (!first || GLOBAL.has(first) || !RESERVED.has(first)) return pathname;

  const rest = parts.slice(2);
  // A slug from the address bar still waiting on the workspace list wins,
  // so the bar doesn't flash the previously-active workspace meanwhile.
  const s = urlSlug ? decodeURIComponent(urlSlug) : slugForProject(usePmxStore.getState().projectId);
  return s ? ["", "pmx", encodeURIComponent(s), ...rest].join("/") : ["", "pmx", ...rest].join("/");
}

// ── History ──────────────────────────────────────────────────────────────
function parseTo(to: To): Path {
  if (typeof to !== "string") return { pathname: to.pathname || "/", search: to.search || "", hash: to.hash || "" };
  const u = new URL(to, "http://x");
  return { pathname: u.pathname, search: u.search, hash: u.hash };
}
function href(p: Path) { return p.pathname + p.search + p.hash; }
function randomKey() { return Math.random().toString(36).slice(2, 10); }

function readWindowLocation(): Loc {
  const { pathname, search, hash } = window.location;
  const { pathname: internal, slug } = toInternalPath(pathname);
  setUrlSlug(slug);
  const st = window.history.state as { usr?: unknown; key?: string } | null;
  return { pathname: internal, search, hash, state: st?.usr ?? null, key: st?.key || "default" };
}

function setUrlSlug(slug: string | null) {
  urlSlug = slug;
  applyUrlSlug();
}

function createPmxHistory() {
  const listeners = new Set<Listener>();
  let idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  let action: Action = "POP";
  let location = readWindowLocation();
  if (window.history.state?.idx == null) {
    window.history.replaceState({ ...(window.history.state || {}), idx }, "");
  }

  const write = (kind: "push" | "replace", to: To, state: unknown) => {
    const parsed = parseTo(to);
    const internal = { ...parsed, pathname: toInternalPath(parsed.pathname).pathname };
    // A user-initiated push means the store's workspace is now the truth.
    // Replaces are left alone: route redirects (/pmx → /pmx/ops) fire before the workspace list has loaded and
    // must not drop a slug the user opened.
    if (kind === "push") urlSlug = null;
    const key = randomKey();
    if (kind === "push") idx += 1;
    const histState = { usr: state, key, idx };
    const display = href({ ...internal, pathname: toDisplayPath(internal.pathname) });
    try {
      if (kind === "push") window.history.pushState(histState, "", display);
      else window.history.replaceState(histState, "", display);
    } catch {
      window.location.assign(display);
      return;
    }
    action = kind === "push" ? "PUSH" : "REPLACE";
    location = { ...internal, state: state ?? null, key };
    listeners.forEach((fn) => fn({ action, location }));
  };

  window.addEventListener("popstate", () => {
    idx = (window.history.state as { idx?: number } | null)?.idx ?? idx;
    action = "POP";
    location = readWindowLocation();
    listeners.forEach((fn) => fn({ action, location }));
  });

  return {
    get action() { return action; },
    get location() { return location; },
    createHref(to: To) {
      const p = parseTo(to);
      return href({ ...p, pathname: toDisplayPath(toInternalPath(p.pathname).pathname) });
    },
    encodeLocation(to: To) {
      const p = parseTo(to);
      return { pathname: p.pathname, search: p.search, hash: p.hash };
    },
    push(to: To, state?: unknown) { write("push", to, state); },
    replace(to: To, state?: unknown) { write("replace", to, state); },
    go(delta: number) { window.history.go(delta); },
    back() { window.history.go(-1); },
    forward() { window.history.go(1); },
    listen(fn: Listener) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    /** Internal location for the address bar's current entry. */
    current() { return location; },
  };
}

export const pmxHistory = createPmxHistory();

/** Re-renders the address bar for the same internal location — after a
 *  workspace switch or rename. No navigation. */
export function refreshDisplayedUrl() {
  const loc = pmxHistory.current();
  const display = href({ ...loc, pathname: toDisplayPath(loc.pathname) });
  const now = window.location.pathname + window.location.search + window.location.hash;
  if (display !== now) {
    try { window.history.replaceState(window.history.state, "", display); } catch { /* ignore */ }
  }
}

// Keep the address bar in step with the store, and cache the slug map.
usePmxStore.subscribe((state, prev) => {
  if (state.workspaces !== prev.workspaces && state.workspaces.length) {
    try {
      localStorage.setItem(SLUG_CACHE_KEY, JSON.stringify(state.workspaces.map((w) => ({ projectId: w.projectId, name: w.name }))));
    } catch { /* storage unavailable */ }
  }
  if (state.workspaces !== prev.workspaces) applyUrlSlug();
  if (state.projectId !== prev.projectId || state.workspaces !== prev.workspaces) refreshDisplayedUrl();
});
