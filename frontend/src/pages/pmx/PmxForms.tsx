import { useEffect, useMemo, useRef, useState } from "react";
import { usePmxStore, getPmxHeaders, PMX_ROLE_LABELS, type PmxWorkspaceMember, type PmxTeam } from "@/lib/pmxStore";
import { useAuthStore } from "@/lib/authStore";
import { useToast } from "@/components/ui/use-toast";
import { canManageWorkspace, isTeamLead } from "@/lib/pmxPermissions";
import { ClipboardList, Loader2, Bug, Sparkles, HelpCircle, Check, UserPlus, ChevronDown, Search, X } from "lucide-react";
import Avatar from "@/components/pmx/Avatar";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

type SubmissionType = "bug" | "feature" | "question";
type Priority = "low" | "medium" | "high";

interface Submission {
  _id: string;
  submitterName: string;
  type: SubmissionType;
  title: string;
  description: string;
  status: "open" | "resolved";
  createdAt: string;
  assigneeUserId?: string;
  dueDate?: string;
  priority?: Priority;
}

const TYPE_META: Record<SubmissionType, { label: string; icon: typeof Bug; color: string }> = {
  bug: { label: "Bug", icon: Bug, color: "text-red-400 bg-red-500/10 border-red-500/20" },
  feature: { label: "Feature request", icon: Sparkles, color: "text-sky-400 bg-sky-500/10 border-sky-500/20" },
  question: { label: "Question", icon: HelpCircle, color: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
};

// A member's team name, when they belong to one — falls back to their role
// label so the subtitle is never blank, but a real team name is preferred
// (matches the spec's "Engineering" / "Design" examples over a raw role).
function teamNameForMember(userId: string, teams: PmxTeam[]): string | undefined {
  return teams.find((t) => t.memberUserIds.includes(userId) || t.leadUserIds.includes(userId))?.name;
}

type FormFilter = "all" | "mine" | "unassigned";

export default function PmxForms() {
  const { projectId, members, fetchMembers, teams, fetchTeams, role, assignFormSubmission } = usePmxStore();
  const { user } = useAuthStore();
  const { toast } = useToast();
  const submitterName = user?.displayName || user?.email?.split("@")[0] || "Anonymous";
  const selfId: string | undefined = (window as any).Clerk?.user?.id;

  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [type, setType] = useState<SubmissionType>("feature");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [newAssigneeId, setNewAssigneeId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [filter, setFilter] = useState<FormFilter>("all");
  const [assigningId, setAssigningId] = useState<string | null>(null);

  useEffect(() => {
    fetchMembers();
    fetchTeams();
  }, [fetchMembers, fetchTeams]);

  // Who the current user is actually permitted to assign a form to —
  // mirrors the PATCH /forms/:formId/assign route's own check exactly
  // (owner/admin: anyone; team lead: members of a team they lead; a
  // regular member: no one) so the dropdown never offers a choice the
  // server will 403 on, and a regular user gains no new capability just
  // because this field exists.
  const assignableMembers = useMemo(() => {
    if (canManageWorkspace(role)) return members;
    const ledIds = new Set<string>();
    for (const t of teams) {
      if (isTeamLead(selfId, t)) {
        t.memberUserIds.forEach((id) => ledIds.add(id));
        t.leadUserIds.forEach((id) => ledIds.add(id));
      }
    }
    return members.filter((m) => ledIds.has(m.userId));
  }, [role, teams, members, selfId]);

  const load = async () => {
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/forms/submissions`, { headers });
      const json = await res.json();
      if (json.success) setSubmissions(json.data || []);
    } catch {
      /* keep whatever was last loaded */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    try {
      const headers = await getPmxHeaders();
      const res = await fetch(`${API_URL}/pmx/projects/${projectId}/forms/submissions`, {
        method: "POST",
        headers,
        body: JSON.stringify({ type, title: title.trim(), description: description.trim(), submitterName }),
      });
      const json = await res.json();
      if (json.success) {
        let created: Submission = json.data;
        if (newAssigneeId) {
          const assigned = await assignFormSubmission(created._id, { assigneeUserId: newAssigneeId });
          if (assigned) created = { ...created, assigneeUserId: newAssigneeId };
          else toast({ variant: "destructive", title: "Submitted, but couldn't assign", description: "You may not have permission to assign to that person." });
        }
        setSubmissions((prev) => [created, ...prev]);
        setTitle("");
        setDescription("");
        setNewAssigneeId("");
        toast({ title: "Submitted" });
      } else {
        toast({ variant: "destructive", title: "Couldn't submit", description: json.error || "Please try again." });
      }
    } catch {
      toast({ variant: "destructive", title: "Couldn't submit", description: "Please try again." });
    } finally {
      setSubmitting(false);
    }
  };

  const resolve = async (id: string) => {
    setSubmissions((prev) => prev.map((s) => (s._id === id ? { ...s, status: "resolved" } : s)));
    try {
      const headers = await getPmxHeaders();
      await fetch(`${API_URL}/pmx/projects/${projectId}/forms/submissions/${id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ status: "resolved" }),
      });
    } catch {
      load();
    }
  };

  const assign = async (id: string, opts: { assigneeUserId: string; dueDate?: string; priority?: Priority }) => {
    const ok = await assignFormSubmission(id, opts);
    if (ok) {
      setAssigningId(null);
      load();
      toast({ title: "Assigned" });
    } else {
      toast({ variant: "destructive", title: "Couldn't assign", description: "Please try again." });
    }
  };

  const visibleSubmissions =
    filter === "mine" ? submissions.filter((s) => s.assigneeUserId === selfId)
    : filter === "unassigned" ? submissions.filter((s) => !s.assigneeUserId)
    : submissions;

  return (
    <div className="flex flex-col min-h-full bg-background">
      <div className="w-full max-w-[1160px] mx-auto px-5 sm:px-8 pt-8 pb-16">
        <div className="flex items-center gap-2">
          <div className="h-6 w-6 rounded-md bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
            <ClipboardList className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Forms</h1>
        </div>
        <p className="text-xs text-muted-foreground mt-1.5 max-w-xl">
          Submit a request to the team — a bug, a feature idea, or a question.
        </p>

        <div className="mt-8 grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-8 items-start">
          <form onSubmit={submit} className="rounded-lg border border-border/40 bg-card/10 p-4 space-y-3">
            <div className="flex items-center gap-1.5">
              {(Object.keys(TYPE_META) as SubmissionType[]).map((t) => {
                const meta = TYPE_META[t];
                const Icon = meta.icon;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setType(t)}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                      type === t ? meta.color : "border-border/40 text-muted-foreground hover:text-foreground hover:border-border"
                    }`}
                  >
                    <Icon className="h-3 w-3" /> {meta.label}
                  </button>
                );
              })}
            </div>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title"
              className="w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Details (optional)"
              rows={4}
              className="w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none resize-none"
            />
            <div>
              <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Assignee</label>
              <div className="mt-1">
                <SearchableAssigneeSelect
                  members={assignableMembers}
                  teams={teams}
                  value={newAssigneeId}
                  onChange={setNewAssigneeId}
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={!title.trim() || submitting}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 py-2 text-xs font-semibold text-black transition-colors"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Submit
            </button>
          </form>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">
                Submissions {submissions.length > 0 && `· ${submissions.length}`}
              </h2>
              <div className="flex items-center gap-1">
                {([
                  { id: "all", label: "All" },
                  { id: "mine", label: "Assigned to me" },
                  { id: "unassigned", label: "Unassigned" },
                ] as { id: FormFilter; label: string }[]).map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setFilter(f.id)}
                    className={`text-[11px] font-medium px-2 py-1 rounded-full border transition-colors ${
                      filter === f.id ? "border-sky-500/30 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            {loading ? (
              <div className="py-10 flex items-center justify-center">
                <Loader2 className="h-4 w-4 text-muted-foreground animate-spin" />
              </div>
            ) : visibleSubmissions.length === 0 ? (
              <p className="text-[12.5px] text-muted-foreground py-4">
                {filter === "mine" ? "Nothing assigned to you." : filter === "unassigned" ? "Everything is assigned." : "No submissions yet."}
              </p>
            ) : (
              <div className="border-t border-border/30">
                {visibleSubmissions.map((s) => {
                  const meta = TYPE_META[s.type];
                  const Icon = meta.icon;
                  const assignee = members.find((m) => m.userId === s.assigneeUserId);
                  return (
                    <div key={s._id} className="py-3 border-b border-border/20 last:border-0">
                      <div className="flex items-start gap-2.5">
                        <div className={`h-6 w-6 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${meta.color}`}>
                          <Icon className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] font-medium text-foreground/90 truncate">{s.title}</p>
                          {s.description && (
                            <p className="text-[11px] text-muted-foreground/75 mt-0.5 line-clamp-2">{s.description}</p>
                          )}
                          <p className="text-[10.5px] text-muted-foreground/60 mt-1">
                            {s.submitterName} · {new Date(s.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                            {s.dueDate && <> · due {new Date(s.dueDate).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</>}
                            {s.priority && <> · {s.priority} priority</>}
                          </p>
                          {assignee && (
                            <div className="flex items-center gap-1.5 mt-1.5">
                              <Avatar member={assignee} size="xs" />
                              <span className="text-[10.5px] text-foreground/75">
                                {assignee.name}
                                {teamNameForMember(assignee.userId, teams) && <span className="text-muted-foreground/60"> · {teamNameForMember(assignee.userId, teams)}</span>}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          {s.status === "resolved" ? (
                            <span className="flex items-center gap-1 text-[10.5px] text-emerald-400 mt-0.5">
                              <Check className="h-3 w-3" /> Resolved
                            </span>
                          ) : (
                            <button
                              onClick={() => resolve(s._id)}
                              className="text-[10.5px] text-muted-foreground hover:text-foreground transition-colors mt-0.5"
                            >
                              Mark resolved
                            </button>
                          )}
                          <button
                            onClick={() => setAssigningId(assigningId === s._id ? null : s._id)}
                            className="flex items-center gap-1 text-[10.5px] text-muted-foreground hover:text-foreground transition-colors"
                          >
                            <UserPlus className="h-3 w-3" /> {assignee ? "Reassign" : "Assign"}
                          </button>
                        </div>
                      </div>
                      {assigningId === s._id && (
                        <AssignPicker
                          members={members}
                          initialAssigneeUserId={s.assigneeUserId}
                          initialDueDate={s.dueDate}
                          initialPriority={s.priority}
                          onCancel={() => setAssigningId(null)}
                          onAssign={(opts) => assign(s._id, opts)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Searchable, real-members-only assignee dropdown for the submission form's
// left panel. `members` is already filtered by the caller to who the
// current user is permitted to assign to — this component never widens it.
function SearchableAssigneeSelect({
  members, teams, value, onChange,
}: {
  members: PmxWorkspaceMember[];
  teams: PmxTeam[];
  value: string;
  onChange: (userId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const current = members.find((m) => m.userId === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => {
      const team = teamNameForMember(m.userId, teams);
      return m.name.toLowerCase().includes(q) || (team && team.toLowerCase().includes(q)) || PMX_ROLE_LABELS[m.role]?.toLowerCase().includes(q);
    });
  }, [members, teams, query]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 bg-background border border-border/50 hover:border-border rounded-lg px-3 py-2 text-xs text-left transition-colors"
      >
        {current ? (
          <>
            <Avatar member={current} size="xs" />
            <span className="flex-1 truncate text-foreground">{current.name}</span>
          </>
        ) : (
          <span className="flex-1 text-muted-foreground">No assignee</span>
        )}
        {current && (
          <span
            role="button"
            onClick={(e) => { e.stopPropagation(); onChange(""); }}
            className="text-muted-foreground/60 hover:text-foreground shrink-0"
            title="Clear assignment"
          >
            <X className="h-3 w-3" />
          </span>
        )}
        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1 w-full rounded-lg border border-border bg-popover shadow-xl z-30 overflow-hidden">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-border/40">
            <Search className="h-3 w-3 text-muted-foreground/50 shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or team..."
              className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
            />
          </div>
          <div className="max-h-56 overflow-y-auto py-1">
            <button
              type="button"
              onClick={() => { onChange(""); setOpen(false); setQuery(""); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted/40 transition-colors text-left"
            >
              {!value && <Check className="h-3 w-3 text-primary shrink-0" />}
              No assignee
            </button>
            {filtered.length === 0 ? (
              <p className="px-3 py-2 text-xs text-muted-foreground/70 italic">
                {members.length === 0 ? "No one you can assign to yet." : "No matches."}
              </p>
            ) : (
              filtered.map((m) => {
                const team = teamNameForMember(m.userId, teams);
                return (
                  <button
                    type="button"
                    key={m.userId}
                    onClick={() => { onChange(m.userId); setOpen(false); setQuery(""); }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-muted/40 transition-colors text-left"
                  >
                    {m.userId === value ? <Check className="h-3 w-3 text-primary shrink-0" /> : <span className="w-3 shrink-0" />}
                    <Avatar member={m} size="sm" />
                    <span className="min-w-0">
                      <span className="block truncate text-foreground">{m.name}</span>
                      <span className="block truncate text-[10.5px] text-muted-foreground">{team || PMX_ROLE_LABELS[m.role] || m.role}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AssignPicker({
  members, initialAssigneeUserId, initialDueDate, initialPriority, onCancel, onAssign,
}: {
  members: { userId: string; name: string; role: string }[];
  initialAssigneeUserId?: string;
  initialDueDate?: string;
  initialPriority?: Priority;
  onCancel: () => void;
  onAssign: (opts: { assigneeUserId: string; dueDate?: string; priority?: Priority }) => void;
}) {
  const [assigneeUserId, setAssigneeUserId] = useState(initialAssigneeUserId || "");
  const [dueDate, setDueDate] = useState(initialDueDate ? initialDueDate.slice(0, 10) : "");
  const [priority, setPriority] = useState<Priority>(initialPriority || "medium");

  return (
    <div className="mt-2.5 ml-8 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border p-2.5">
      <select
        value={assigneeUserId}
        onChange={(e) => setAssigneeUserId(e.target.value)}
        className="h-8 bg-background border border-border rounded-lg px-2 text-[11.5px] text-foreground focus:outline-none focus:border-ring"
      >
        <option value="">Select a person…</option>
        {members.map((m) => (
          <option key={m.userId} value={m.userId}>{m.name} — {PMX_ROLE_LABELS[m.role as keyof typeof PMX_ROLE_LABELS] || m.role}</option>
        ))}
      </select>
      <input
        type="date"
        value={dueDate}
        onChange={(e) => setDueDate(e.target.value)}
        className="h-8 bg-background border border-border rounded-lg px-2 text-[11.5px] text-foreground focus:outline-none focus:border-ring"
      />
      <select
        value={priority}
        onChange={(e) => setPriority(e.target.value as Priority)}
        className="h-8 bg-background border border-border rounded-lg px-2 text-[11.5px] text-foreground focus:outline-none focus:border-ring"
      >
        <option value="low">Low priority</option>
        <option value="medium">Medium priority</option>
        <option value="high">High priority</option>
      </select>
      <button
        onClick={() => assigneeUserId && onAssign({ assigneeUserId, dueDate: dueDate || undefined, priority })}
        disabled={!assigneeUserId}
        className="h-8 px-3 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground text-[11.5px] font-semibold transition-colors"
      >
        Assign
      </button>
      <button onClick={onCancel} className="h-8 px-2 text-[11.5px] text-muted-foreground hover:text-foreground transition-colors">
        Cancel
      </button>
    </div>
  );
}
