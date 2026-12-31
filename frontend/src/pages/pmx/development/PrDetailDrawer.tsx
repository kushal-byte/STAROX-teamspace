import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { X, ExternalLink, GitMerge, GitPullRequest, CheckCircle2, XCircle, CircleDashed, FileCode2, Link2 } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { fetchPullRequestDetail, fetchChecks, linkDevelopmentItem } from "./api";

const CHECK_ICON: Record<string, { icon: typeof CheckCircle2; cls: string }> = {
  success: { icon: CheckCircle2, cls: "text-emerald-400" },
  failure: { icon: XCircle, cls: "text-red-400" },
  neutral: { icon: CircleDashed, cls: "text-muted-foreground" },
};

interface PrDetailDrawerProps {
  projectId: string;
  repo: string | null;
  number: number | null;
  onClose: () => void;
}

export default function PrDetailDrawer({ projectId, repo, number, onClose }: PrDetailDrawerProps) {
  const navigate = useNavigate();
  const { tasks, fetchTasks } = usePmxStore();
  const [detail, setDetail] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [checks, setChecks] = useState<any[] | null>(null);
  const [linkTaskId, setLinkTaskId] = useState("");
  const [linking, setLinking] = useState(false);

  const open = !!repo && number !== null;

  useEffect(() => { fetchTasks(); }, [fetchTasks]);

  useEffect(() => {
    if (!open) {
      setDetail(null);
      setChecks(null);
      return;
    }
    setLoading(true);
    fetchPullRequestDetail(projectId, number!, repo!).then((json) => {
      if (json.success) setDetail(json.data);
      setLoading(false);
    });
    fetchChecks(projectId, number!, repo!).then((json) => setChecks(json.success ? json.data : []));
  }, [projectId, repo, number, open]);

  const prUrl = detail?.pr?.html_url as string | undefined;
  const linkedTask = prUrl ? tasks.find((t) => t.linkedPrUrls?.includes(prUrl)) : undefined;

  const handleLink = async () => {
    if (!linkTaskId || !prUrl) return;
    setLinking(true);
    const json = await linkDevelopmentItem(projectId, { taskId: linkTaskId, prUrl });
    setLinking(false);
    if (json.success) { await fetchTasks(); setLinkTaskId(""); }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-end">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 220 }}
            className="w-[460px] max-w-full h-full max-h-screen bg-card border-l border-border flex flex-col relative z-10"
          >
            <div className="shrink-0 flex items-center justify-between border-b border-border/50 px-5 py-3.5">
              <div className="flex items-center gap-2 min-w-0">
                {detail?.pr?.merged_at ? <GitMerge className="h-4 w-4 text-purple-400 shrink-0" /> : <GitPullRequest className="h-4 w-4 text-emerald-400 shrink-0" />}
                <span className="text-[11px] font-mono text-muted-foreground">#{number}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {detail?.pr?.html_url && (
                  <a href={detail.pr.html_url} target="_blank" rel="noreferrer" className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button onClick={onClose} className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin px-5 py-4 space-y-5">
              {loading || !detail ? (
                <p className="text-[12px] text-muted-foreground py-8 text-center">Loading pull request…</p>
              ) : (
                <>
                  <h2 className="text-[15px] font-semibold text-foreground leading-snug">{detail.pr.title}</h2>

                  {detail.pr.body && <p className="text-[12px] text-muted-foreground/80 leading-relaxed whitespace-pre-wrap line-clamp-6">{detail.pr.body}</p>}

                  {detail.crossLinks?.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {detail.crossLinks?.map((c: any) => (
                        <button
                          key={c.key}
                          onClick={() => navigate(c.link)}
                          className="flex items-center gap-1 text-[10.5px] font-mono px-2 py-1 rounded-md border border-sky-500/25 text-sky-400 bg-sky-500/10 hover:bg-sky-500/20 transition-colors"
                        >
                          {c.key}
                          {c.sprint && <span className="text-muted-foreground/70">· {c.sprint.name}</span>}
                        </button>
                      ))}
                    </div>
                  )}

                  {detail.reviews?.length > 0 && (
                    <div>
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">Reviews</p>
                      <div className="space-y-1">
                        {detail.reviews.map((r: any) => (
                          <div key={r.id} className="flex items-center gap-2 text-[12px]">
                            <span className="text-foreground/80">{r.user?.login}</span>
                            <span className="text-muted-foreground/60">{r.state.replace("_", " ").toLowerCase()}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">Checks</p>
                    {checks === null ? (
                      <p className="text-[11.5px] text-muted-foreground">Loading…</p>
                    ) : checks.length === 0 ? (
                      <p className="text-[11.5px] text-muted-foreground">Not available.</p>
                    ) : (
                      <div className="space-y-1">
                        {checks.map((c: any, i: number) => {
                          const meta = CHECK_ICON[c.conclusion as string] || { icon: CircleDashed, cls: "text-muted-foreground" };
                          const Icon = meta.icon;
                          return (
                            <a key={i} href={c.html_url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-[12px] hover:text-sky-400 transition-colors">
                              <Icon className={`h-3.5 w-3.5 shrink-0 ${meta.cls}`} />
                              <span className="text-foreground/85 truncate">{c.name}</span>
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5 flex items-center gap-1.5">
                      <FileCode2 className="h-3 w-3" /> Files changed
                    </p>
                    {detail.files === undefined ? (
                      <p className="text-[11.5px] text-muted-foreground">Not available.</p>
                    ) : detail.files.length === 0 ? (
                      <p className="text-[11.5px] text-muted-foreground">No file data yet.</p>
                    ) : (
                      <div className="space-y-1">
                        {detail.files.map((f: any) => (
                          <div key={f.filename} className="flex items-center gap-2 text-[12px]">
                            <span className="text-foreground/85 font-mono truncate flex-1 min-w-0">{f.filename}</span>
                            <span className="text-emerald-400 shrink-0">+{f.additions}</span>
                            <span className="text-red-400 shrink-0">−{f.deletions}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1.5">Linked work</p>
                    {linkedTask ? (
                      <button onClick={() => navigate(`/pmx/ops/backlog?issue=${linkedTask.key}`)} className="flex items-center gap-1.5 text-[12px] text-sky-400 hover:text-sky-300 transition-colors">
                        <Link2 className="h-3.5 w-3.5" /> {linkedTask.key ? `${linkedTask.key} — ` : ""}{linkedTask.title}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <select
                          value={linkTaskId}
                          onChange={(e) => setLinkTaskId(e.target.value)}
                          className="flex-1 h-8 bg-background border border-border rounded-md px-2 text-[11.5px] text-foreground focus:outline-none"
                        >
                          <option value="">Link this PR to a task…</option>
                          {tasks.map((t) => (
                            <option key={t._id} value={t._id}>{t.key ? `${t.key} — ${t.title}` : t.title}</option>
                          ))}
                        </select>
                        <button onClick={handleLink} disabled={!linkTaskId || linking} className="h-8 px-2.5 rounded-md bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-[11.5px] font-medium transition-colors shrink-0">
                          Link
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
