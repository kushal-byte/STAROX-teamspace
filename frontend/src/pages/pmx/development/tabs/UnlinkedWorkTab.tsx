import { useEffect, useState } from "react";
import { usePmxStore } from "@/lib/pmxStore";
import { GitPullRequest, GitCommit, Link2, Lightbulb } from "lucide-react";
import { fetchUnlinkedWork, linkDevelopmentItem } from "../api";

interface UnlinkedWorkTabProps {
  projectId: string;
  repo: string;
}

// §14 — "never automatically invent links." The heuristic match from
// resolveCrossLinks is only ever shown as a pre-filled suggestion; linking
// always requires this explicit confirm action.
export default function UnlinkedWorkTab({ projectId, repo }: UnlinkedWorkTabProps) {
  const { tasks, fetchTasks } = usePmxStore();
  const [data, setData] = useState<{ prs: any[]; commits: any[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [pickedTaskId, setPickedTaskId] = useState<Record<string, string>>({});

  const load = () => {
    setLoading(true);
    fetchUnlinkedWork(projectId, repo).then((json) => {
      if (json.success) setData(json.data);
      setLoading(false);
    });
  };

  useEffect(() => { fetchTasks(); }, [fetchTasks]);
  useEffect(load, [projectId, repo]);

  const doLink = async (id: string, opts: { prUrl?: string; commitSha?: string }) => {
    const taskId = pickedTaskId[id];
    if (!taskId) return;
    setLinkingId(id);
    const json = await linkDevelopmentItem(projectId, { taskId, ...opts });
    setLinkingId(null);
    if (json.success) load();
  };

  if (loading && !data) return <p className="text-[12px] text-muted-foreground py-8 text-center">Loading unlinked work…</p>;
  if (!data || (data.prs.length === 0 && data.commits.length === 0)) {
    return <p className="text-[12px] text-muted-foreground py-8 text-center">Everything recent is linked to a PMX work item.</p>;
  }

  const TaskPicker = ({ id }: { id: string }) => (
    <select
      value={pickedTaskId[id] || ""}
      onChange={(e) => setPickedTaskId((prev) => ({ ...prev, [id]: e.target.value }))}
      className="h-7 bg-background border border-border rounded-md px-1.5 text-[11px] text-foreground focus:outline-none"
    >
      <option value="">Link to…</option>
      {tasks.map((t) => (
        <option key={t._id} value={t._id}>{t.key ? `${t.key} — ${t.title}` : t.title}</option>
      ))}
    </select>
  );

  return (
    <div className="space-y-4">
      {data.prs.length > 0 && (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-1.5">Unlinked pull requests · {data.prs.length}</p>
          <div className="border-t border-border/30">
            {data.prs.map((p) => (
              <div key={p.url} className="flex items-center gap-2.5 py-2 border-b border-border/20 last:border-0">
                <GitPullRequest className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
                <span className="text-[12px] text-foreground/85 truncate flex-1 min-w-0">#{p.number} {p.title}</span>
                {p.suggestedTask && (
                  <button
                    onClick={() => setPickedTaskId((prev) => ({ ...prev, [p.url]: p.suggestedTask.key ? tasks.find((t) => t.key === p.suggestedTask.key)?._id || "" : "" }))}
                    title="Suggested match — not confirmed"
                    className="flex items-center gap-1 text-[10.5px] text-purple-400 hover:text-purple-300 transition-colors shrink-0"
                  >
                    <Lightbulb className="h-3 w-3" /> {p.suggestedTask.key}
                  </button>
                )}
                <TaskPicker id={p.url} />
                <button
                  onClick={() => doLink(p.url, { prUrl: p.url })}
                  disabled={!pickedTaskId[p.url] || linkingId === p.url}
                  className="flex items-center gap-1 h-7 px-2 rounded-md bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-[11px] font-medium transition-colors shrink-0"
                >
                  <Link2 className="h-3 w-3" /> Link
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {data.commits.length > 0 && (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-1.5">Unlinked commits · {data.commits.length}</p>
          <div className="border-t border-border/30">
            {data.commits.map((c) => (
              <div key={c.sha} className="flex items-center gap-2.5 py-2 border-b border-border/20 last:border-0">
                <GitCommit className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
                <span className="text-[10.5px] font-mono text-muted-foreground/60 shrink-0">{c.sha.slice(0, 7)}</span>
                <span className="text-[12px] text-foreground/85 truncate flex-1 min-w-0">{c.message?.split("\n")[0]}</span>
                {c.suggestedTask && (
                  <button
                    onClick={() => setPickedTaskId((prev) => ({ ...prev, [c.sha]: c.suggestedTask.key ? tasks.find((t) => t.key === c.suggestedTask.key)?._id || "" : "" }))}
                    title="Suggested match — not confirmed"
                    className="flex items-center gap-1 text-[10.5px] text-purple-400 hover:text-purple-300 transition-colors shrink-0"
                  >
                    <Lightbulb className="h-3 w-3" /> {c.suggestedTask.key}
                  </button>
                )}
                <TaskPicker id={c.sha} />
                <button
                  onClick={() => doLink(c.sha, { commitSha: c.sha })}
                  disabled={!pickedTaskId[c.sha] || linkingId === c.sha}
                  className="flex items-center gap-1 h-7 px-2 rounded-md bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-[11px] font-medium transition-colors shrink-0"
                >
                  <Link2 className="h-3 w-3" /> Link
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
