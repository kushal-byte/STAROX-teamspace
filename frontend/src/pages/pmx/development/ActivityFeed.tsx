import { GitCommit, GitPullRequest, GitMerge } from "lucide-react";

interface ActivityEvent {
  type: string;
  text: string;
  repo: string;
  url?: string;
  at: string;
}

const ICON: Record<string, typeof GitCommit> = {
  commit: GitCommit,
  pr_opened: GitPullRequest,
  pr_merged: GitMerge,
};

function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.round(hrs / 24)}d`;
}

export default function ActivityFeed({ events }: { events: ActivityEvent[] }) {
  if (events.length === 0) {
    return <p className="text-[12px] text-muted-foreground/60 py-2">No recent activity.</p>;
  }
  return (
    <div className="space-y-0.5">
      {events.map((e, i) => {
        const Icon = ICON[e.type] || GitCommit;
        const content = (
          <>
            <Icon className="h-3 w-3 text-muted-foreground/60 shrink-0" />
            <span className="text-[12px] text-foreground/80 truncate flex-1 min-w-0">{e.text}</span>
            <span className="text-[9.5px] font-mono text-muted-foreground/50 shrink-0">{e.repo}</span>
            <span className="text-[10px] text-muted-foreground/50 shrink-0 w-8 text-right">{timeAgo(e.at)}</span>
          </>
        );
        return e.url ? (
          <a key={i} href={e.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 py-1.5 hover:bg-muted/10 -mx-1 px-1 rounded transition-colors">
            {content}
          </a>
        ) : (
          <div key={i} className="flex items-center gap-2 py-1.5">
            {content}
          </div>
        );
      })}
    </div>
  );
}
