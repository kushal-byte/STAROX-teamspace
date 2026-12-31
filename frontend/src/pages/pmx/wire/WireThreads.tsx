import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import Avatar from "@/components/pmx/Avatar";
import { MessageSquareText } from "lucide-react";
import { fetchThreadsOverview } from "./api";
import { useWireStore } from "./wireStore";
import { formatRelativeTime } from "../sources/utils";

export default function WireThreads() {
  const projectId = usePmxStore((s) => s.projectId);
  const members = usePmxStore((s) => s.members);
  const navigate = useNavigate();
  const [roots, setRoots] = useState<any[] | null>(null);

  useEffect(() => {
    if (!projectId) return;
    setRoots(null);
    fetchThreadsOverview(projectId).then((json) => json.success && setRoots(json.data));
  }, [projectId]);

  const memberName = (userId: string) => members.find((m) => m.userId === userId)?.name || "Unknown";

  const open = (root: any) => {
    if (!root.conversationId) return;
    const path = root.conversationType === "channel" ? `/pmx/wire/channel/${root.conversationId}` : `/pmx/wire/${root.conversationType}/${root.conversationId}`;
    useWireStore.getState().openContextPanel("thread", root._id);
    navigate(path);
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-2xl mx-auto px-6 py-6">
        <h1 className="text-lg font-bold text-foreground">Threads</h1>
        <p className="text-[12.5px] text-muted-foreground mt-0.5">Conversations you started or replied to.</p>

        <div className="mt-5 space-y-0.5">
          {roots === null ? (
            <p className="text-[12.5px] text-muted-foreground py-8 text-center">Loading…</p>
          ) : roots.length === 0 ? (
            <div className="text-center py-14">
              <MessageSquareText className="h-6 w-6 text-muted-foreground/30 mx-auto mb-2" />
              <p className="text-[13px] text-foreground/80 font-medium">No threads yet</p>
              <p className="text-[12px] text-muted-foreground mt-0.5">Reply to a message to start a thread — it'll show up here.</p>
            </div>
          ) : (
            roots.map((root) => {
              const convLabel = root.conversationType === "channel" ? `#${root.conversationName}` : root.conversationName || "Direct message";
              return (
                <button key={root._id} onClick={() => open(root)}
                  className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left hover:bg-muted/15 transition-colors">
                  <Avatar size="lg" className="mt-0.5" member={members.find((m) => m.userId === root.senderId) ?? { name: memberName(root.senderId), userId: root.senderId }} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[12.5px] font-semibold text-foreground/90">{memberName(root.senderId)}</span>
                      <span className="text-[10.5px] text-muted-foreground/60">in {convLabel}</span>
                    </div>
                    <p className="text-[12.5px] text-foreground/80 truncate mt-0.5">{root.body || "Shared a file"}</p>
                    <p className="text-[11px] text-sky-400 mt-0.5">{root.replyCount} {root.replyCount === 1 ? "reply" : "replies"}</p>
                  </div>
                  <span className="text-[10.5px] text-muted-foreground/50 shrink-0">{formatRelativeTime(root.updatedAt)}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
