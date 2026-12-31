// Which Ops tabs a person sees, and in what order. Ops has 18+ tools; most
// teams use a handful. The layout is saved per workspace in this browser, so
// a PM workspace can show roadmap tools while an engineering one shows the
// sprint tools. An unknown or empty saved value falls back to every tab.

export interface OpsTabLayout {
  /** Tab paths in display order (hidden ones included, so order survives). */
  order: string[];
  /** Tab paths the person chose to hide. */
  hidden: string[];
}

export interface OpsTabPreset {
  id: string;
  name: string;
  description: string;
  /** Visible tabs, in order. Everything else is hidden. */
  tabs: string[];
}

export const OPS_TAB_PRESETS: OpsTabPreset[] = [
  {
    id: "essentials",
    name: "Essentials",
    description: "Plan and track work",
    tabs: ["today", "backlog", "board", "sprints", "roadmap", "releases"],
  },
  {
    id: "product",
    name: "Product",
    description: "Feedback to roadmap",
    tabs: ["today", "roadmap", "features", "insights", "objectives", "releases"],
  },
  {
    id: "engineering",
    name: "Engineering",
    description: "Sprints, code, delivery",
    tabs: ["today", "backlog", "board", "sprints", "reports", "development", "automations", "releases"],
  },
  {
    id: "marketing",
    name: "Marketing",
    description: "Campaigns, dates, launches",
    tabs: ["today", "board", "calendar", "timeline", "forms", "insights", "releases"],
  },
  {
    id: "design",
    name: "Design",
    description: "Features, feedback, timeline",
    tabs: ["today", "board", "features", "insights", "roadmap", "timeline"],
  },
  {
    id: "operations",
    name: "Operations",
    description: "Requests, intake, automation",
    tabs: ["today", "board", "forms", "insights", "automations", "calendar"],
  },
  {
    id: "lead",
    name: "Team lead",
    description: "People, capacity, reporting",
    tabs: ["today", "board", "team", "calendar", "timeline", "reports", "dashboards"],
  },
];

const key = (projectId: string) => `starox-ops-tabs:${projectId || "default"}`;

export function loadOpsTabLayout(projectId: string): OpsTabLayout | null {
  try {
    const raw = localStorage.getItem(key(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.order) || !Array.isArray(parsed?.hidden)) return null;
    // "Everything" saved before Today existed was the old default, not a
    // choice against the short strip. Picking Everything again sticks.
    if (!parsed.hidden.length && !parsed.order.includes("today")) return null;
    return { order: parsed.order.filter((x: unknown) => typeof x === "string"), hidden: parsed.hidden.filter((x: unknown) => typeof x === "string") };
  } catch {
    return null;
  }
}

export function saveOpsTabLayout(projectId: string, layout: OpsTabLayout | null) {
  try {
    if (layout) localStorage.setItem(key(projectId), JSON.stringify(layout));
    else localStorage.removeItem(key(projectId));
  } catch { /* storage blocked: the layout just doesn't persist */ }
}

/**
 * Apply a saved layout to the tabs that exist. New tabs added to the app
 * after the layout was saved appear at the end, visible.
 */
export function applyOpsTabLayout<T extends { path: string }>(all: T[], layout: OpsTabLayout | null): { ordered: T[]; visible: T[] } {
  if (!layout) return { ordered: all, visible: all };
  const byPath = new Map(all.map((t) => [t.path, t]));
  const ordered: T[] = [];
  for (const p of layout.order) {
    const t = byPath.get(p);
    if (t) { ordered.push(t); byPath.delete(p); }
  }
  // Today is the front door, so it leads even in layouts saved before it existed.
  const today = byPath.get("today");
  if (today) { ordered.unshift(today); byPath.delete("today"); }
  for (const t of byPath.values()) ordered.push(t);
  const hidden = new Set(layout.hidden);
  const visible = ordered.filter((t) => !hidden.has(t.path));
  return { ordered, visible: visible.length ? visible : ordered };
}

export function layoutFromPreset(allPaths: string[], preset: OpsTabPreset): OpsTabLayout {
  const shown = preset.tabs.filter((p) => allPaths.includes(p));
  const rest = allPaths.filter((p) => !shown.includes(p));
  return { order: [...shown, ...rest], hidden: rest };
}

/** The preset a layout matches exactly, if any (to highlight it). */
export function matchingPreset(allPaths: string[], layout: OpsTabLayout | null): string | null {
  if (!layout) return "all";
  const { visible } = applyOpsTabLayout(allPaths.map((path) => ({ path })), layout);
  const v = visible.map((t) => t.path).join(",");
  if (v === allPaths.join(",") ) return "all";
  for (const p of OPS_TAB_PRESETS) {
    if (p.tabs.filter((x) => allPaths.includes(x)).join(",") === v) return p.id;
  }
  return null;
}

// ── Who sees what by default ─────────────────────────────────────────────
// Before someone picks their own tabs, Ops shows the tools their team uses:
// a marketer sees the marketing set, an engineer the sprint set. Their team
// name decides first; the workspace's purpose decides when they're on no
// team (or a team with a generic name). Anyone can add more with Edit.

// Matched against the words of a team's name ("Growth Marketing" ->
// growth, marketing). A word matches a keyword when it starts with it, so
// "engineers" and "designing" still count.
const TEAM_KEYWORDS: Array<[string[], string]> = [
  [["engineer", "develop", "dev", "backend", "frontend", "platform", "mobile", "qa", "quality", "infra", "devops", "tech", "data", "sre", "security"], "engineering"],
  [["market", "growth", "brand", "content", "social", "seo", "sales", "campaign", "communication", "pr", "events"], "marketing"],
  [["design", "ux", "ui", "creative", "research"], "design"],
  [["product", "pm", "strategy"], "product"],
  [["support", "success", "operation", "ops", "service", "finance", "hr", "people", "legal", "admin"], "operations"],
];

function presetIdForTeam(name: string): string | null {
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (const [keys, id] of TEAM_KEYWORDS) {
    if (words.some((w) => keys.some((k) => (k.length <= 3 ? w === k : w.startsWith(k))))) return id;
  }
  return null;
}

const PURPOSE_PRESET: Record<string, string> = {
  software_development: "engineering",
  product_development: "product",
  product_management: "product",
  design: "design",
  marketing: "marketing",
  research_analysis: "product",
  operations: "operations",
};

export interface OpsDefault {
  preset: OpsTabPreset | null;
  /** Why, in words ("your team Marketing", "this workspace's purpose"). */
  reason: string;
}

export function defaultPresetFor(opts: { teamNames: string[]; purpose?: string | null; canManage?: boolean }): OpsDefault {
  for (const team of opts.teamNames) {
    const hit = presetIdForTeam(team);
    if (hit) {
      const preset = OPS_TAB_PRESETS.find((p) => p.id === hit) || null;
      if (preset) return { preset, reason: `your team "${team}"` };
    }
  }
  // Owners and admins without a team run the whole workspace: show everything.
  if (opts.canManage) return { preset: null, reason: "your admin role" };
  const fromPurpose = opts.purpose ? PURPOSE_PRESET[opts.purpose] : undefined;
  if (fromPurpose) {
    const preset = OPS_TAB_PRESETS.find((p) => p.id === fromPurpose) || null;
    if (preset) return { preset, reason: "this workspace's purpose" };
  }
  return { preset: OPS_TAB_PRESETS[0], reason: "the essentials for everyone" };
}

// ── The simple strip ─────────────────────────────────────────────────────
// What everyone starts with: three tabs plus the one tool their team leans
// on most. Everything else is one click away under More.

const TEAM_TOOL: Record<string, string> = {
  engineering: "sprints",
  product: "roadmap",
  marketing: "calendar",
  design: "features",
  operations: "forms",
  lead: "sprints",
};

export function simpleLayout(allPaths: string[], presetId?: string | null): OpsTabLayout {
  // A tool this workspace does not have falls back to the roadmap.
  const tool = TEAM_TOOL[presetId ?? ""];
  const shown = ["today", "board", "backlog", tool && allPaths.includes(tool) ? tool : "roadmap"].filter((p) => allPaths.includes(p));
  const rest = allPaths.filter((p) => !shown.includes(p));
  return { order: [...shown, ...rest], hidden: rest };
}
