import { useState, useEffect } from "react";
import { Eye, EyeOff, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore, type PmxExecutionTask, type PmxWorkspaceMember } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";

interface WatchersSectionProps {
  task: PmxExecutionTask;
  members: PmxWorkspaceMember[];
}

export default function WatchersSection({ task, members }: WatchersSectionProps) {
  const { toggleTaskWatcher, fetchTaskWatchers } = usePmxStore();
  const { toast } = useToast();
  const selfId: string | undefined = (window as any).Clerk?.user?.id;
  const [watcherIds, setWatcherIds] = useState<string[]>(task.watchers || []);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setWatcherIds(task.watchers || []);
  }, [task.watchers]);

  const isWatching = selfId ? watcherIds.includes(selfId) : false;

  const handleToggle = async () => {
    try {
      setLoading(true);
      const res = await toggleTaskWatcher(task._id);
      if (!res) throw new Error("Could not reach the server.");
      setWatcherIds(res.watchers);
      toast({
        title: res.watching ? "You are now watching this task" : "Stopped watching this task",
        description: res.watching
          ? "You will receive notifications on changes, comments, and mentions."
          : "You will no longer receive watcher updates.",
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to update watching status", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  const watcherMembers = members.filter((m) => watcherIds.includes(m.userId));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5" /> Watchers ({watcherIds.length})
        </p>
        <button
          onClick={handleToggle}
          disabled={loading}
          className={cn(
            "text-[11px] font-medium inline-flex items-center gap-1.5 px-2 py-0.5 rounded border transition-colors",
            isWatching
              ? "border-sky-500/50 bg-sky-500/10 text-sky-400 hover:bg-sky-500/20"
              : "border-border/40 text-muted-foreground hover:text-foreground hover:bg-muted/30"
          )}
        >
          {isWatching ? (
            <>
              <Eye className="h-3 w-3" /> Watching
            </>
          ) : (
            <>
              <EyeOff className="h-3 w-3" /> Watch
            </>
          )}
        </button>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        {watcherMembers.length > 0 ? (
          watcherMembers.map((m) => (
            <div
              key={m.userId}
              title={m.name}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-muted/30 border border-border/30 text-[11px] text-muted-foreground"
            >
              {m.avatar ? (
                <img src={m.avatar} alt="" className="h-4 w-4 rounded-full object-cover" />
              ) : (
                <span className="h-4 w-4 rounded-full bg-sky-500/20 text-sky-400 text-[8.5px] font-bold flex items-center justify-center">
                  {m.name?.[0]?.toUpperCase() || "?"}
                </span>
              )}
              <span className="truncate max-w-[90px]">{m.name}</span>
            </div>
          ))
        ) : (
          <p className="text-[11px] text-muted-foreground/60 italic">No watchers yet.</p>
        )}
      </div>
    </div>
  );
}
