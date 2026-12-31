import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import { AtSign, MessageSquare, SmilePlus } from "lucide-react";
import { fetchActivity } from "./api";
import { formatRelativeTime } from "../sources/utils";

interface ActivityItem {
  type: "mention" | "reply" | "reaction";
  message: any;
  conversation: any;
  at: string;
}

const TYPE_META: Record<ActivityItem["type"], { icon: typeof AtSign; label: string }> = {
  mention: { icon: AtSign, label: "mentioned you" },
  reply: { icon: MessageSquare, label: "replied to your message" },
  reaction: { icon: SmilePlus, label: "reacted to your message" },
};

export default function WireActivity() {
  const projectId = usePmxStore((s) => s.projectId);
  const members = usePmxStore((s) => s.members);
  const navigate = useNavigate();
  const [items, setItems] = useState<ActivityItem[] | null>(null);

  useEffect(() => {
    if (!projectId) return;
    setItems(null);
    fetchActivity(projectId).then((json) => json.success && setItems(json.data));
  }, [projectId]);

  const memberName = (userId: string) => members.find((m) => m.userId === userId)?.name || "Someone";

  const open = (item: ActivityItem) => {
    if (!item.conversation) return;
    const path = item.conversation.type === "channel" ? `/pmx/wire/channel/${item.conversation._id}` : `/pmx/wire/${item.conversation.type}/${item.conversation._id}`;
    navigate(path, { state: { highlightMessageId: item.message._id } });
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-2xl mx-auto px-6 py-6">
        <h1 className="text-lg font-bold text-foreground">Activity</h1>
        <p className="text-[12.5px] text-muted-foreground mt-0.5">Mentions, replies, and reactions across Wire.</p>

        <div className="mt-5 space-y-0.5">
          {items === null ? (
            <p className="text-[12.5px] text-muted-foreground py-8 text-center">Loading…</p>
          ) : items.length === 0 ? (
            <div className="text-center py-14">
              <AtSign className="h-6 w-6 text-muted-foreground/30 mx-auto mb-2" />
              <p className="text-[13px] text-foreground/80 font-medium">Nothing yet</p>
              <p className="text-[12px] text-muted-foreground mt-0.5">Mentions and replies will show up here.</p>
            </div>
          ) : (
            items.map((item, i) => {
              const meta = TYPE_META[item.type];
              const Icon = meta.icon;
              const convLabel = item.conversation?.type === "channel" ? `#${item.conversation.name}` : "a direct message";
              return (
                <button key={`${item.type}-${item.message._id}-${i}`} onClick={() => open(item)}
                  className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left hover:bg-muted/15 transition-colors">
                  <span className="h-7 w-7 rounded-full bg-muted/40 flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="h-3.5 w-3.5 text-sky-400" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] text-foreground/90">
                      <span className="font-semibold">{memberName(item.message.senderId)}</span> <span className="text-muted-foreground">{meta.label}</span> in {convLabel}
                    </p>
                    {item.message.body && <p className="text-[12px] text-muted-foreground/80 mt-0.5 truncate">{item.message.body}</p>}
                  </div>
                  <span className="text-[10.5px] text-muted-foreground/50 shrink-0">{formatRelativeTime(item.at)}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
