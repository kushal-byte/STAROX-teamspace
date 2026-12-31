import { Users2 } from "lucide-react";
import { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { PmxExecutionTask, PmxWorkspaceMember, PmxTeam } from "@/lib/pmxStore";

// §4/§24 — workload visibility only, never a performance score. A "Team
// capacity" button opens a right-side drawer instead of a permanent block
// on the board. Active task count + due-soon count per real team member,
// computed from data already loaded on the Board (no new backend route,
// no extra fetch on open).
export function TeamCapacityPanel({ teams, tasks, members }: { teams: PmxTeam[]; tasks: PmxExecutionTask[]; members: PmxWorkspaceMember[] }) {
  if (teams.length === 0) return null;

  const rowsFor = (team: PmxTeam) => {
    const memberIds = [...new Set([...team.memberUserIds, ...team.leadUserIds])];
    return memberIds
      .map((userId) => {
        const member = members.find((m) => m.userId === userId);
        const myTasks = tasks.filter((t) => t.assigneeUserId === userId && t.status !== "done");
        const dueSoon = myTasks.filter((t) => {
          if (!t.dueDate) return false;
          const days = (new Date(t.dueDate).getTime() - Date.now()) / 86_400_000;
          return days >= 0 && days <= 3;
        }).length;
        return { userId, name: member?.name || "Unknown", active: myTasks.length, dueSoon };
      })
      .sort((a, b) => b.active - a.active);
  };

  return (
    <Sheet>
      <SheetTrigger asChild>
        <button className="h-7 px-2.5 rounded-lg border border-border/40 text-[11px] text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors flex items-center gap-1.5">
          <Users2 className="h-3 w-3" /> Team capacity
        </button>
      </SheetTrigger>
      <SheetContent side="right" className="w-[340px] sm:max-w-[340px] overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="text-sm">Team capacity</SheetTitle>
        </SheetHeader>
        <div className="mt-4 space-y-5">
          {teams.map((team) => {
            const rows = rowsFor(team);
            if (rows.length === 0) return null;
            return (
              <div key={team._id}>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 mb-1.5">{team.name}</p>
                <div className="space-y-1.5">
                  {rows.map((r) => (
                    <div key={r.userId} className="flex items-center justify-between text-[12px]">
                      <span className="text-foreground/85">{r.name}</span>
                      <span className="text-muted-foreground">
                        {r.active} assigned{r.dueSoon > 0 && <span className="text-amber-400"> · {r.dueSoon} due soon</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}
