import type { PmxExecutionTask } from "@/lib/pmxStore";

export type BoardView = "all" | "myWork" | "myTeam" | "unassigned" | "blocked";

const VIEWS: { id: BoardView; label: string }[] = [
  { id: "all", label: "All Work" },
  { id: "myWork", label: "My Work" },
  { id: "myTeam", label: "My Team" },
  { id: "unassigned", label: "Unassigned" },
  { id: "blocked", label: "Blocked" },
];

// §14/§15 — "All Work" already means "everything I'm authorized to see"
// since `tasks` is server-scoped by team before it ever reaches this
// component; these are pure client-side quick filters over that.
export function BoardViewTabs({
  view, onChange, counts,
}: {
  view: BoardView;
  onChange: (v: BoardView) => void;
  counts: Record<BoardView, number>;
}) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {VIEWS.map((v) => (
        <button
          key={v.id}
          onClick={() => onChange(v.id)}
          className={`flex items-center gap-1.5 h-7 px-2.5 rounded-lg border text-[11px] font-medium transition-colors ${
            view === v.id ? "border-sky-500/40 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:text-foreground hover:border-border/70"
          }`}
        >
          {v.label}
          <span className="text-[10px] text-muted-foreground/70 tabular-nums">{counts[v.id]}</span>
        </button>
      ))}
    </div>
  );
}

export function applyBoardView(tasks: PmxExecutionTask[], view: BoardView, selfId: string | undefined, myTeamIds: Set<string>): PmxExecutionTask[] {
  switch (view) {
    case "myWork":
      return tasks.filter((t) => t.assigneeUserId === selfId);
    case "myTeam":
      return tasks.filter((t) => (t.teamId ? myTeamIds.has(t.teamId) : false));
    case "unassigned":
      return tasks.filter((t) => !t.assigneeUserId && t.status !== "done");
    case "blocked":
      return tasks.filter((t) => t.isBlocked);
    default:
      return tasks;
  }
}
