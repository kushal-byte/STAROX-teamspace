

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

export function formatRelativeTime(dateStr: string | Date | undefined): string {
  if (!dateStr) return "—";
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return "—";
  const diffMinutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMinutes < 1) return "just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return "yesterday";
  if (diffDays < 30) return `${diffDays}d ago`;
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function formatShortDate(dateStr: string | Date | undefined): string {
  if (!dateStr) return "—";
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function formatDateTime(dateStr: string | Date | undefined): string {
  if (!dateStr) return "—";
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return "—";
  return `${date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })} · ${date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

/* ── Source status — derived from real IPmxInput fields, never invented ── */
export type SourceStatus = "connected" | "syncing" | "needs_attention" | "disconnected";

export const STATUS_META: Record<SourceStatus, { label: string; dot: string; text: string }> = {
  connected: { label: "Connected", dot: "bg-emerald-400", text: "text-emerald-400" },
  syncing: { label: "Syncing", dot: "bg-sky-400 animate-pulse", text: "text-sky-400" },
  needs_attention: { label: "Needs attention", dot: "bg-amber-400", text: "text-amber-400" },
  disconnected: { label: "Disconnected", dot: "bg-muted-foreground/40", text: "text-muted-foreground" },
};

export { API_URL };
