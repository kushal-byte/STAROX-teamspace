import { useState, useEffect } from "react";
import { Link2, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore, type PmxExecutionTask, type PmxIssueLink } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";
import { getTypeIcon } from "@/lib/pmxTaskDisplay";

interface IssueLinksSectionProps {
  task: PmxExecutionTask;
  allTasks: PmxExecutionTask[];
  onOpenIssue: (task: PmxExecutionTask) => void;
}

const LINK_TYPE_LABELS: Record<string, { label: string; inverse: string; color: string }> = {
  blocks: { label: "blocks", inverse: "is blocked by", color: "text-red-400 bg-red-500/10 border-red-500/30" },
  is_blocked_by: { label: "is blocked by", inverse: "blocks", color: "text-amber-400 bg-amber-500/10 border-amber-500/30" },
  relates_to: { label: "relates to", inverse: "relates to", color: "text-sky-400 bg-sky-500/10 border-sky-500/30" },
  duplicates: { label: "duplicates", inverse: "is duplicated by", color: "text-purple-400 bg-purple-500/10 border-purple-500/30" },
  is_duplicated_by: { label: "is duplicated by", inverse: "duplicates", color: "text-purple-400 bg-purple-500/10 border-purple-500/30" },
  clones: { label: "clones", inverse: "is cloned by", color: "text-zinc-400 bg-zinc-500/10 border-zinc-500/30" },
  is_cloned_by: { label: "is cloned by", inverse: "clones", color: "text-zinc-400 bg-zinc-500/10 border-zinc-500/30" },
  cloned_by: { label: "is cloned by", inverse: "clones", color: "text-zinc-400 bg-zinc-500/10 border-zinc-500/30" },
};

export default function IssueLinksSection({ task, allTasks, onOpenIssue }: IssueLinksSectionProps) {
  const { fetchTaskLinks, createTaskLink, deleteTaskLink } = usePmxStore();
  const { toast } = useToast();
  const [links, setLinks] = useState<PmxIssueLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [addingLink, setAddingLink] = useState(false);
  const [linkType, setLinkType] = useState<string>("blocks");
  const [targetTaskId, setTargetTaskId] = useState<string>("");

  const loadLinks = async () => {
    try {
      setLoading(true);
      const res = await fetchTaskLinks(task._id);
      setLinks(res);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLinks();
  }, [task._id]);

  const handleCreateLink = async () => {
    if (!targetTaskId) return;
    try {
      // createTaskLink toasts both outcomes itself.
      if (!(await createTaskLink(task._id, targetTaskId, linkType))) return;
      setAddingLink(false);
      setTargetTaskId("");
      await loadLinks();
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to link issue", description: err.message });
    }
  };

  const handleDeleteLink = async (linkId: string) => {
    try {
      if (!(await deleteTaskLink(task._id, linkId))) throw new Error("The link could not be removed.");
      toast({ title: "Link removed." });
      await loadLinks();
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to remove link", description: err.message });
    }
  };

  const eligibleTasks = allTasks.filter((t) => t._id !== task._id);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1.5">
          <Link2 className="h-3.5 w-3.5" /> Issue Links
        </p>
        {!addingLink && (
          <button
            onClick={() => setAddingLink(true)}
            className="text-[11px] text-sky-400 hover:text-sky-300 font-medium inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="h-3 w-3" /> Link issue
          </button>
        )}
      </div>

      {addingLink && (
        <div className="p-3 rounded-lg border border-sky-500/30 bg-muted/20 space-y-2.5">
          <p className="text-[11px] font-semibold text-foreground">Link this issue</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={linkType}
              onChange={(e) => setLinkType(e.target.value)}
              className="bg-background border border-border/50 rounded px-2 py-1 text-[11.5px] text-foreground outline-none"
            >
              <option value="blocks">blocks</option>
              <option value="is_blocked_by">is blocked by</option>
              <option value="relates_to">relates to</option>
              <option value="duplicates">duplicates</option>
              <option value="is_duplicated_by">is duplicated by</option>
              <option value="clones">clones</option>
            </select>

            <select
              value={targetTaskId}
              onChange={(e) => setTargetTaskId(e.target.value)}
              className="bg-background border border-border/50 rounded px-2 py-1 text-[11.5px] text-foreground outline-none truncate"
            >
              <option value="">Select target issue...</option>
              {eligibleTasks.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.key ? `[${t.key}] ` : ""}{t.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={handleCreateLink}
              disabled={!targetTaskId}
              className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-black text-[11px] font-semibold disabled:opacity-50"
            >
              Link
            </button>
            <button
              onClick={() => {
                setAddingLink(false);
                setTargetTaskId("");
              }}
              className="px-2.5 py-1 rounded border border-border/40 text-muted-foreground text-[11px]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {links.length > 0 ? (
        <div className="space-y-1.5">
          {links.map((link) => {
            // The server already orients linkType from this task's side.
            const targetId = link.counterpartId;
            const targetTask = allTasks.find((t) => t._id === targetId);
            const meta = LINK_TYPE_LABELS[link.linkType] || {
              label: link.linkType,
              inverse: link.linkType,
              color: "text-muted-foreground bg-muted/20 border-border/40",
            };
            const displayRelationship = meta.label;

            return (
              <div
                key={link._id}
                className="flex items-center gap-2 p-2 rounded-lg border border-border/30 bg-card/40 hover:bg-muted/20 transition-colors text-[12px]"
              >
                <span
                  className={cn(
                    "text-[10px] font-medium px-1.5 py-0.5 rounded border capitalize shrink-0",
                    meta.color
                  )}
                >
                  {displayRelationship}
                </span>

                {targetTask ? (
                  <button
                    onClick={() => onOpenIssue(targetTask)}
                    className="flex-1 min-w-0 text-left flex items-center gap-1.5 text-foreground hover:text-sky-400 transition-colors"
                  >
                    <span className="shrink-0">{getTypeIcon(targetTask.type || targetTask.issueType)}</span>
                    <span className="text-[11px] font-mono text-muted-foreground shrink-0">{targetTask.key || "—"}</span>
                    <span className="truncate">{targetTask.title}</span>
                  </button>
                ) : (
                  <span className="flex-1 min-w-0 text-muted-foreground/60 italic truncate">
                    {link.counterpart.key !== "???" ? `${link.counterpart.key} ${link.counterpart.title}` : link.counterpart.title}
                  </span>
                )}

                <button
                  onClick={() => handleDeleteLink(link._id)}
                  className="p-1 text-muted-foreground/40 hover:text-red-400 rounded transition-colors shrink-0"
                  title="Remove link"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-[11.5px] text-muted-foreground/60 italic">No linked issues.</p>
      )}
    </div>
  );
}
