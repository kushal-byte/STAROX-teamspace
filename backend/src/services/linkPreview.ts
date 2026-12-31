import fetch from "node-fetch";
import type { IWireLink } from "../models/WireModel.js";

// Any /pmx/... path is STAROX's own app, wherever it's hosted — a Wire user
// only ever pastes links to their own workspace, so this is a reliable
// signal without needing to know the deployed frontend origin.
function isInternal(url: URL): boolean {
  return url.pathname.startsWith("/pmx/");
}

const SECTION_LABELS: Record<string, string> = {
  ops: "OPS", wire: "WIRE",
};
const OPS_TAB_LABELS: Record<string, string> = {
  summary: "Summary", backlog: "Backlog", board: "Execution Board", sprints: "Sprints",
  development: "Development", timeline: "Timeline", team: "Team", releases: "Releases",
};

async function buildInternalLinkPreview(url: URL): Promise<Partial<IWireLink>> {
  const parts = url.pathname.split("/").filter(Boolean); // ["pmx","ops","board"]
  const section = parts[1];
  const sub = parts[2];
  const sectionLabel = SECTION_LABELS[section] || "STAROX";

  const subLabel = section === "ops" ? OPS_TAB_LABELS[sub] : undefined;
  return { title: subLabel ? `${sectionLabel} · ${subLabel}` : sectionLabel, description: "Open in STAROX" };
}

function extractMeta(html: string, name: string): string | undefined {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']*)["']`, "i");
  const match = html.match(re) || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${name}["']`, "i"));
  return match?.[1]?.trim();
}

async function fetchExternalLinkPreview(url: URL): Promise<Partial<IWireLink>> {
  try {
    const res = await fetch(url.toString(), {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; StaroxWireBot/1.0)" },
      signal: AbortSignal.timeout(3000),
    });
    const html = (await res.text()).slice(0, 80_000);
    const title = extractMeta(html, "og:title") || html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
    const description = extractMeta(html, "og:description") || extractMeta(html, "description");
    const image = extractMeta(html, "og:image");
    return { title, description, image };
  } catch {
    return {};
  }
}

// Best-effort — a failed fetch still leaves a bare, real link (domain only),
// never a fabricated title/description.
export async function buildLinkPreview(rawUrl: string): Promise<IWireLink> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const url = new URL(rawUrl);
    const internal = isInternal(url);
    const extra = internal ? await buildInternalLinkPreview(url) : await fetchExternalLinkPreview(url);
    return { id, url: rawUrl, domain: url.hostname, isInternal: internal, ...extra };
  } catch {
    return { id, url: rawUrl, isInternal: false };
  }
}

const URL_RE = /https?:\/\/[^\s<>"')]+/g;
export function extractUrls(text: string): string[] {
  return Array.from(new Set(text.match(URL_RE) || [])).slice(0, 5);
}
