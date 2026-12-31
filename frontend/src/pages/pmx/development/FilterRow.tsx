import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RefreshCw } from "lucide-react";

interface FilterRowProps {
  repos: string[];
  repo: string;
  onRepoChange: (v: string) => void;
  range: string;
  onRangeChange: (v: string) => void;
  contributors: string[];
  contributor: string;
  onContributorChange: (v: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  lastSyncedAt: string | null;
}

function timeAgo(iso: string | null): string {
  if (!iso) return "never synced";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  return `${hrs}h ago`;
}

export default function FilterRow({ repos, repo, onRepoChange, range, onRangeChange, contributors, contributor, onContributorChange, onRefresh, refreshing, lastSyncedAt }: FilterRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={repo} onValueChange={onRepoChange}>
        <SelectTrigger className="h-8 w-40 text-[12px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all" className="text-xs">All repositories</SelectItem>
          {repos.map((r) => (
            <SelectItem key={r} value={r} className="text-xs">{r}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={range} onValueChange={onRangeChange}>
        <SelectTrigger className="h-8 w-28 text-[12px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="7d" className="text-xs">Last 7 days</SelectItem>
          <SelectItem value="30d" className="text-xs">Last 30 days</SelectItem>
          <SelectItem value="90d" className="text-xs">Last 90 days</SelectItem>
        </SelectContent>
      </Select>

      {contributors.length > 0 && (
        <Select value={contributor} onValueChange={onContributorChange}>
          <SelectTrigger className="h-8 w-36 text-[12px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="text-xs">All contributors</SelectItem>
            {contributors.map((c) => (
              <SelectItem key={c} value={c} className="text-xs">{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      <div className="ml-auto flex items-center gap-2">
        <span className="text-[10.5px] text-muted-foreground/60">Synced {timeAgo(lastSyncedAt)}</span>
        <button
          onClick={onRefresh}
          disabled={refreshing}
          className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-border/40 text-[11.5px] text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>
    </div>
  );
}
