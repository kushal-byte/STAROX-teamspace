import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePmxStore, PMX_ROLE_LABELS, type PmxWorkspaceMember } from "@/lib/pmxStore";
import { DEPARTMENT_COLORS } from "@/lib/pmxExecutionHealth";
import { Users, Loader2, MessageCircle } from "lucide-react";
import { getOrCreateDm } from "@/pages/pmx/wire/api";
import MemberProfilePanel from "@/components/pmx/MemberProfilePanel";
import { OpsTeamsPanel } from "@/components/pmx/OpsTeamsPanel";
import { canManageWorkspace } from "@/lib/pmxPermissions";

export default function PmxTeam() {
  const { members, membersLoading, fetchMembers, tasks, projectId, role, fetchTeams } = usePmxStore();
  const navigate = useNavigate();
  const selfId = (window as any).Clerk?.user?.id;
  const [profileMember, setProfileMember] = useState<PmxWorkspaceMember | null>(null);

  const message = async (userId: string) => {
    if (!projectId) return;
    const json = await getOrCreateDm(projectId, userId);
    if (json.success) navigate(`/pmx/wire/dm/${json.data._id}`);
  };

  useEffect(() => {
    fetchMembers();
    fetchTeams();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Task assignment is a role-name string, not a real member id — so this
  // is a department workload view, not per-person assignment.
  const departmentLoad = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tasks) {
      if (t.status === "done") continue;
      counts.set(t.department, (counts.get(t.department) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [tasks]);

  return (
    <div className="flex flex-col min-h-full bg-background">
      <div className="w-full max-w-[1160px] mx-auto px-5 sm:px-8 pt-4 pb-16">
        <div className="flex items-center gap-2">
          <div className="h-6 w-6 rounded-md bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
            <Users className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-foreground">Team</h1>
        </div>
        <p className="text-xs text-muted-foreground mt-1 max-w-xl">
          Who's here, and which team has the most open work.
        </p>

        <div className="mt-4 space-y-6">
          <OpsTeamsPanel canManage={canManageWorkspace(role)} />

          <section>
            <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground mb-2">
              Members {members.length > 0 && `· ${members.length}`}
            </h2>
            {membersLoading && members.length === 0 ? (
              <div className="py-8 flex items-center justify-center">
                <Loader2 className="h-4 w-4 text-muted-foreground animate-spin" />
              </div>
            ) : (
              <div className="border-t border-border/30">
                {members.map((m) => (
                  <button
                    key={m._id}
                    onClick={() => setProfileMember(m)}
                    className="group w-full flex items-center gap-2.5 py-2.5 border-b border-border/20 last:border-0 text-left"
                  >
                    {m.avatar ? (
                      <img src={m.avatar} alt="" className="h-6 w-6 rounded-full shrink-0 object-cover" />
                    ) : (
                      <div className="h-6 w-6 rounded-full bg-sky-500/15 border border-sky-500/25 flex items-center justify-center shrink-0 text-[10px] font-bold text-sky-400">
                        {m.name?.[0]?.toUpperCase() || "?"}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] text-foreground/90 truncate">{m.name}</p>
                      <p className="text-[10.5px] text-muted-foreground/70 truncate">{m.email}</p>
                    </div>
                    <span className="text-[9.5px] uppercase font-mono text-muted-foreground/60 shrink-0">
                      {PMX_ROLE_LABELS[m.role] || m.role}
                    </span>
                    {m.userId !== selfId && (
                      <span
                        role="button"
                        onClick={(e) => { e.stopPropagation(); message(m.userId); }}
                        aria-label={`Message ${m.name}`} title="Message"
                        className="opacity-0 group-hover:opacity-100 touch-reveal p-1 rounded text-muted-foreground/50 hover:text-sky-400 transition-all shrink-0 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground mb-2">
              Open work by department
            </h2>
            {departmentLoad.length === 0 ? (
              <p className="text-[12.5px] text-muted-foreground">No open tasks.</p>
            ) : (
              <div className="space-y-2">
                {departmentLoad.map(([dept, count]) => {
                  const max = departmentLoad[0][1];
                  return (
                    <div key={dept} className="flex items-center gap-3">
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded border w-24 sm:w-36 shrink-0 truncate ${DEPARTMENT_COLORS[dept as keyof typeof DEPARTMENT_COLORS] || "text-muted-foreground bg-muted/20 border-border/30"}`}
                      >
                        {dept}
                      </span>
                      <div className="h-1.5 flex-1 rounded-full bg-muted/40 overflow-hidden">
                        <div className="h-full rounded-full bg-sky-500" style={{ width: `${(count / max) * 100}%` }} />
                      </div>
                      <span className="text-[11px] text-muted-foreground tabular-nums w-6 text-right shrink-0">{count}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {profileMember && (
        <MemberProfilePanel
          projectId={projectId}
          member={profileMember}
          onClose={() => setProfileMember(null)}
          onMessage={(userId) => { setProfileMember(null); message(userId); }}
        />
      )}
    </div>
  );
}
