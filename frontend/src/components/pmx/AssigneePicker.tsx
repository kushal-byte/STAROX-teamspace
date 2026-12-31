import { useMemo, useState } from "react";
import { usePmxStore, type PmxWorkspaceMember, type PmxTeam } from "@/lib/pmxStore";
import { ChevronDown, User, Check } from "lucide-react";

// Real team members only — never invents a user (§11). Shows a "Suggested"
// affordance (team membership + role match + open-task count only, never a
// competence score, §25) when one is available. Replaces the duplicated
// inline <Select> that used to live in CreateIssueModal/IssueDetailDrawer.
export function AssigneePicker({
  value, teamId, department, suggestedUserId, onChange, disabled,
}: {
  value?: string;
  teamId?: string;
  department?: string;
  suggestedUserId?: string;
  onChange: (userId: string | undefined) => void;
  disabled?: boolean;
}) {
  const { members, teams, tasks } = usePmxStore();
  const [open, setOpen] = useState(false);

  const team: PmxTeam | undefined = teamId
    ? teams.find((t) => t._id === teamId)
    : teams.find((t) => t.name === department);
  const eligible: PmxWorkspaceMember[] = team
    ? members.filter((m) => team.memberUserIds.includes(m.userId) || team.leadUserIds.includes(m.userId))
    : members;

  const openCountByUser = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tasks) {
      if (t.status === "done" || !t.assigneeUserId) continue;
      counts.set(t.assigneeUserId, (counts.get(t.assigneeUserId) || 0) + 1);
    }
    return counts;
  }, [tasks]);

  const current = members.find((m) => m.userId === value);
  const suggested = suggestedUserId ? members.find((m) => m.userId === suggestedUserId) : undefined;

  if (eligible.length === 0) {
    return <p className="text-xs text-muted-foreground italic">No {department || team?.name || "team"} members are currently available.</p>;
  }

  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 h-9 px-2.5 rounded-lg border border-border bg-background text-sm text-left disabled:opacity-60"
      >
        {current ? (
          <>
            {current.avatar ? <img src={current.avatar} alt="" className="h-5 w-5 rounded-full object-cover" /> : <div className="h-5 w-5 rounded-full bg-muted flex items-center justify-center"><User className="h-3 w-3" /></div>}
            <span className="flex-1 truncate">{current.name}</span>
          </>
        ) : (
          <span className="flex-1 text-muted-foreground">Unassigned</span>
        )}
        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1 w-full rounded-lg border border-border bg-popover shadow-xl py-1 z-30 max-h-56 overflow-y-auto">
          <button onClick={() => { onChange(undefined); setOpen(false); }} className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted/40 transition-colors text-left">
            Unassigned
          </button>
          {suggested && suggested.userId !== value && (
            <button
              onClick={() => { onChange(suggested.userId); setOpen(false); }}
              className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-sm text-sky-400 hover:bg-sky-500/10 transition-colors text-left"
            >
              <span>Suggested: {suggested.name}</span>
              <span className="text-[10px] text-muted-foreground">{openCountByUser.get(suggested.userId) || 0} active</span>
            </button>
          )}
          {eligible.map((m) => (
            <button
              key={m._id}
              onClick={() => { onChange(m.userId); setOpen(false); }}
              className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-sm text-popover-foreground hover:bg-muted/40 transition-colors text-left"
            >
              <span className="flex items-center gap-2 min-w-0">
                {m.userId === value && <Check className="h-3 w-3 text-primary shrink-0" />}
                <span className="truncate">{m.name}</span>
              </span>
              <span className="text-[10px] text-muted-foreground shrink-0">{openCountByUser.get(m.userId) || 0} active</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
