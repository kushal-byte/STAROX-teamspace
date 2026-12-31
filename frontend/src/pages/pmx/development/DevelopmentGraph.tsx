import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import { ArrowDown, Target, FileText, ListChecks, GitPullRequest, Files, MessageSquare, Rocket } from "lucide-react";
import { fetchDevelopmentGraph } from "./api";

const NODE_META: Record<string, { icon: typeof Target; label: string }> = {
  decision: { icon: Target, label: "Decision" },
  requirement: { icon: FileText, label: "Requirement" },
  task: { icon: ListChecks, label: "Task" },
  pr: { icon: GitPullRequest, label: "PR" },
  files: { icon: Files, label: "Files" },
  review: { icon: MessageSquare, label: "Review" },
  deployment: { icon: Rocket, label: "Deployment" },
};
const NODE_TYPES = Object.keys(NODE_META);

// §8/§35 — a focused, clickable relationship chain built from real, already-
// linked data only. Deliberately not a pan/zoom canvas (see plan) — no
// graph-rendering library exists in this repo, and this chip-and-arrow idiom
// the rest of the app uses rather than inventing a new
// visual language.
export default function DevelopmentGraph({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const { tasks, fetchTasks } = usePmxStore();
  const [taskId, setTaskId] = useState("");
  const [data, setData] = useState<{ nodes: any[]; edges: any[]; insufficientData: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(new Set());

  useEffect(() => { fetchTasks(); }, [fetchTasks]);

  const candidateTasks = useMemo(() => tasks.filter((t) => (t.linkedPrUrls?.length ?? 0) > 0), [tasks]);

  useEffect(() => {
    if (!taskId) { setData(null); return; }
    let cancelled = false;
    setLoading(true);
    fetchDevelopmentGraph(projectId, taskId).then((json) => {
      if (cancelled) return;
      if (json.success) setData(json.data);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [projectId, taskId]);

  const toggleType = (t: string) => {
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t); else next.add(t);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <select
        value={taskId}
        onChange={(e) => setTaskId(e.target.value)}
        className="h-8 bg-background border border-border rounded-lg px-2 text-[12px] text-foreground focus:outline-none"
      >
        <option value="">Pick a task with linked work…</option>
        {candidateTasks.map((t) => (
          <option key={t._id} value={t._id}>{t.key ? `${t.key} — ${t.title}` : t.title}</option>
        ))}
      </select>

      {candidateTasks.length === 0 && (
        <p className="text-[12px] text-muted-foreground py-4">
          No task has both a product decision and a linked pull request yet — link one from Unlinked Work to build a graph.
        </p>
      )}

      {taskId && (
        <div className="flex flex-wrap items-center gap-1.5">
          {NODE_TYPES.map((t) => {
            const meta = NODE_META[t];
            const on = !hiddenTypes.has(t);
            return (
              <button
                key={t}
                onClick={() => toggleType(t)}
                className={`flex items-center gap-1 text-[10.5px] font-medium px-2 py-1 rounded-full border transition-colors ${
                  on ? "border-sky-500/30 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground/50"
                }`}
              >
                <meta.icon className="h-3 w-3" /> {meta.label}
              </button>
            );
          })}
        </div>
      )}

      {loading && <p className="text-[12px] text-muted-foreground py-8 text-center">Loading…</p>}

      {data?.insufficientData && (
        <p className="text-[12px] text-muted-foreground py-8 text-center">
          Not enough linked relationship data yet — link a PR to this task to build a graph.
        </p>
      )}

      {data && !data.insufficientData && (
        <div className="flex flex-col items-start gap-1">
          {data.nodes
            .filter((n) => !hiddenTypes.has(n.type))
            .map((n, i, arr) => {
              const meta = NODE_META[n.type] || { icon: FileText, label: n.type };
              return (
                <div key={n.id} className="flex flex-col items-start w-full">
                  <button
                    onClick={() => n.link && navigate(n.link)}
                    disabled={!n.link}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-[12px] transition-colors ${
                      n.link ? "border-border/50 hover:border-sky-500/40 hover:bg-sky-500/[0.04] cursor-pointer" : "border-border/30 cursor-default"
                    }`}
                  >
                    <meta.icon className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                    <span className="text-[9.5px] uppercase font-mono text-muted-foreground/50 shrink-0">{meta.label}</span>
                    <span className="text-foreground/90 truncate">{n.label}</span>
                  </button>
                  {i < arr.length - 1 && <ArrowDown className="h-3.5 w-3.5 text-muted-foreground/30 ml-4 my-0.5" />}
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
