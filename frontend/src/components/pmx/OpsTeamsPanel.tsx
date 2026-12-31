import { useState } from "react";
import { usePmxStore, type PmxTeam, type PmxWorkspaceMember } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";
import { Plus, Trash2, Crown, Loader2, ChevronDown, Network } from "lucide-react";

import { confirmDialog } from "@/lib/dialogs";
// Lives at /pmx/ops/team, viewable by everyone (real team rosters are
// useful context for the whole team) — but editing (create/delete a team,
// add/remove members, assign leads) is Owner/Admin only, matching the
// backend's canManageWorkspace gate on the teams CRUD routes exactly.
export function OpsTeamsPanel({ canManage }: { canManage: boolean }) {
  const { teams, teamsLoading, members, createTeam, updateTeam, deleteTeam } = usePmxStore();
  const { toast } = useToast();
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [saving, setSaving] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setSaving(true);
    const ok = await createTeam({ name: newName.trim(), description: newDesc.trim() || undefined });
    setSaving(false);
    if (ok) {
      setNewName("");
      setNewDesc("");
      setCreating(false);
      toast({ title: "Team created" });
    } else {
      toast({ variant: "destructive", title: "Couldn't create team", description: "A team with that name may already exist." });
    }
  };

  const handleDelete = async (team: PmxTeam) => {
    const defaultNote = team.isDefault
      ? " It'll be recreated automatically the next time someone joins/switches to the matching role."
      : "";
    if (!await confirmDialog(`Delete "${team.name}"? Its tasks keep their department tag and stay visible via that fallback.${defaultNote}`)) return;
    const ok = await deleteTeam(team._id);
    toast(ok ? { title: "Team deleted" } : { variant: "destructive", title: "Couldn't delete team" });
  };

  return (
    <section>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <Network className="h-3.5 w-3.5 text-sky-400" />
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">
            Teams {teams.length > 0 && `· ${teams.length}`}
          </h2>
        </div>
        {canManage && (
          <button
            onClick={() => setCreating((c) => !c)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary hover:bg-primary/90 px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-colors shrink-0"
          >
            <Plus className="h-3.5 w-3.5" /> New team
          </button>
        )}
      </div>

      {creating && canManage && (
        <div className="rounded-xl border border-dashed border-border p-3.5 space-y-2.5 mb-3">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Team name, e.g. Research"
            className="w-full h-9 bg-background border border-border focus:border-ring rounded-lg px-3 text-sm text-foreground focus:outline-none placeholder:text-muted-foreground"
          />
          <input
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Description (optional)"
            className="w-full h-9 bg-background border border-border focus:border-ring rounded-lg px-3 text-sm text-foreground focus:outline-none placeholder:text-muted-foreground"
          />
          <div className="flex items-center gap-2">
            <button onClick={handleCreate} disabled={saving || !newName.trim()} className="h-8 px-3 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground text-xs font-semibold transition-colors">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Create"}
            </button>
            <button onClick={() => setCreating(false)} className="h-8 px-3 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">Cancel</button>
          </div>
        </div>
      )}

      {teamsLoading && teams.length === 0 ? (
        <div className="py-6 flex justify-center"><Loader2 className="h-4 w-4 text-muted-foreground animate-spin" /></div>
      ) : teams.length === 0 ? (
        <p className="text-xs text-muted-foreground py-2">No teams yet.</p>
      ) : (
        <div className="rounded-xl border border-border divide-y divide-border/30">
          {teams.map((team) => (
            <TeamRow
              key={team._id}
              team={team}
              members={members}
              canManage={canManage}
              expanded={expandedId === team._id}
              onToggle={() => setExpandedId(expandedId === team._id ? null : team._id)}
              onUpdate={updateTeam}
              onDelete={() => handleDelete(team)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function TeamRow({
  team, members, canManage, expanded, onToggle, onUpdate, onDelete,
}: {
  team: PmxTeam;
  members: PmxWorkspaceMember[];
  canManage: boolean;
  expanded: boolean;
  onToggle: () => void;
  onUpdate: (teamId: string, opts: { leadUserIds?: string[]; memberUserIds?: string[] }) => Promise<boolean>;
  onDelete: () => void;
}) {
  const toggleMember = (userId: string) => {
    const on = team.memberUserIds.includes(userId);
    const nextMembers = on ? team.memberUserIds.filter((id) => id !== userId) : [...team.memberUserIds, userId];
    const nextLeads = on ? team.leadUserIds.filter((id) => id !== userId) : team.leadUserIds;
    onUpdate(team._id, { memberUserIds: nextMembers, leadUserIds: nextLeads });
  };
  const toggleLead = (userId: string) => {
    const on = team.leadUserIds.includes(userId);
    const nextLeads = on ? team.leadUserIds.filter((id) => id !== userId) : [...team.leadUserIds, userId];
    // A lead is always also a member.
    const nextMembers = on ? team.memberUserIds : [...new Set([...team.memberUserIds, userId])];
    onUpdate(team._id, { leadUserIds: nextLeads, memberUserIds: nextMembers });
  };

  // Read-only view for non-managers: just the roster and who leads it.
  const rosterMembers = members.filter((m) => team.memberUserIds.includes(m.userId));

  return (
    <div>
      <button onClick={onToggle} className="w-full flex items-center gap-3 p-3.5 text-left">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-foreground truncate flex items-center gap-1.5">
            {team.name}
            {team.isDefault && <span className="text-[9.5px] uppercase font-mono text-muted-foreground/50">default</span>}
          </p>
          {team.description && <p className="text-[11px] text-muted-foreground truncate mt-0.5">{team.description}</p>}
        </div>
        <span className="text-[11px] text-muted-foreground shrink-0">
          {team.memberUserIds.length} member{team.memberUserIds.length === 1 ? "" : "s"} · {team.leadUserIds.length} lead{team.leadUserIds.length === 1 ? "" : "s"}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 text-muted-foreground shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>

      {expanded && (
        <div className="px-3.5 pb-3.5 space-y-1">
          {canManage ? (
            members.map((m) => {
              const isMember = team.memberUserIds.includes(m.userId);
              const isLead = team.leadUserIds.includes(m.userId);
              return (
                <div key={m._id} className="flex items-center gap-2.5 py-1.5">
                  <span className="text-[12.5px] text-foreground/85 truncate flex-1 min-w-0">{m.name}</span>
                  <button
                    onClick={() => toggleMember(m.userId)}
                    className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full border transition-colors ${
                      isMember ? "border-sky-500/30 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {isMember ? "On team" : "Add"}
                  </button>
                  <button
                    onClick={() => toggleLead(m.userId)}
                    title="Lead"
                    className={`p-1 rounded transition-colors ${isLead ? "text-amber-400" : "text-muted-foreground/40 hover:text-muted-foreground"}`}
                  >
                    <Crown className={`h-3.5 w-3.5 ${isLead ? "fill-amber-400" : ""}`} />
                  </button>
                </div>
              );
            })
          ) : rosterMembers.length === 0 ? (
            <p className="text-[12px] text-muted-foreground py-1.5">Nobody on this team yet.</p>
          ) : (
            rosterMembers.map((m) => (
              <div key={m._id} className="flex items-center gap-2.5 py-1.5">
                <span className="text-[12.5px] text-foreground/85 truncate flex-1 min-w-0">{m.name}</span>
                {team.leadUserIds.includes(m.userId) && <Crown className="h-3.5 w-3.5 text-amber-400 fill-amber-400" />}
              </div>
            ))
          )}
          {canManage && (
            <button onClick={onDelete} className="mt-2 flex items-center gap-1.5 text-[11.5px] text-muted-foreground hover:text-destructive transition-colors">
              <Trash2 className="h-3.5 w-3.5" /> Delete team
            </button>
          )}
        </div>
      )}
    </div>
  );
}
