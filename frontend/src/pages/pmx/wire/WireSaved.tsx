import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bookmark, BellRing, Check, RotateCcw, Trash2 } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { cn } from "@/lib/utils";
import { fetchSaved, patchSaved, useWireExtras, formatWhen, type SavedItem } from "./wireExtras";
import { formatRelativeTime } from "../sources/utils";

// Saved for later: messages you bookmarked, with reminders first.
// "In progress" and "Done" like Slack's Later list.
export default function WireSaved() {
  const projectId = usePmxStore((s) => s.projectId);
  const members = usePmxStore((s) => s.members);
  const navigate = useNavigate();
  const [tab, setTab] = useState<"open" | "done">("open");
  const [items, setItems] = useState<SavedItem[] | null>(null);

  const load = useCallback(() => {
    if (!projectId) return;
    setItems(null);
    fetchSaved(projectId, tab === "done").then((json) => setItems(json?.success ? json.data : []));
  }, [projectId, tab]);
  useEffect(load, [load]);

  const open = (i: SavedItem) => {
    const kind = i.conversation?.type || "channel";
    navigate(`/pmx/wire/${kind}/${i.conversationId}?m=${i.messageId}`);
  };
  const setDone = async (i: SavedItem, done: boolean) => {
    setItems((list) => (list || []).filter((x) => x._id !== i._id));
    await patchSaved(i._id, { done });
    if (done) useWireExtras.setState((s) => { const { [i.messageId]: _d, ...rest } = s.saved; return { saved: rest }; });
  };
  const remove = async (i: SavedItem) => {
    setItems((list) => (list || []).filter((x) => x._id !== i._id));
    await useWireExtras.getState().unsave(i.messageId);
  };

  const sorted = (items || []).slice().sort((a, b) => {
    // Upcoming reminders first, then newest saves.
    if (a.remindAt && b.remindAt) return +new Date(a.remindAt) - +new Date(b.remindAt);
    if (a.remindAt) return -1;
    if (b.remindAt) return 1;
    return +new Date(b.createdAt) - +new Date(a.createdAt);
  });

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div className="flex items-center gap-2">
          <Bookmark className="h-4 w-4 text-sky-400" />
          <h1 className="text-[16px] font-semibold text-foreground">Saved for later</h1>
        </div>
        <p className="mt-1 text-[12px] text-muted-foreground">Messages you saved. Set a reminder from the bookmark on any message.</p>
        <div className="mt-4 flex gap-1">
          {(["open", "done"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={cn("rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors", tab === t ? "bg-sky-500/10 text-sky-400" : "text-muted-foreground hover:bg-muted/30")}>
              {t === "open" ? "In progress" : "Done"}
            </button>
          ))}
        </div>

        <div className="mt-3 divide-y divide-border/40 rounded-xl border border-border/50">
          {items === null ? (
            <p className="px-4 py-6 text-[12px] text-muted-foreground">Loading…</p>
          ) : sorted.length === 0 ? (
            <p className="px-4 py-8 text-center text-[12.5px] text-muted-foreground">
              {tab === "open" ? "Nothing saved. Hover a message and click the bookmark." : "Nothing marked done yet."}
            </p>
          ) : (
            sorted.map((i) => {
              const overdue = i.remindAt && new Date(i.remindAt).getTime() < Date.now();
              return (
                <div key={i._id} className="group flex items-start gap-3 px-4 py-3 hover:bg-muted/20">
                  <button onClick={() => open(i)} className="min-w-0 flex-1 text-left">
                    <p className="text-[11px] text-muted-foreground">
                      <span className="font-medium text-foreground/85">{members.find((m) => m.userId === i.message.senderId)?.name || "Someone"}</span>
                      {" in "}{i.conversation?.type === "channel" ? `#${i.conversation.name}` : "a direct message"}
                      {" · "}{formatRelativeTime(i.message.createdAt)}
                    </p>
                    <p className="mt-0.5 text-[13px] text-foreground/90 line-clamp-3">{i.message.body || "Attachment"}</p>
                    {i.remindAt && (
                      <p className={cn("mt-1 inline-flex items-center gap-1 text-[11px]", overdue ? "text-amber-400" : "text-sky-400")}>
                        <BellRing className="h-3 w-3" /> {overdue ? "Reminded" : "Reminder"} {formatWhen(i.remindAt)}
                      </p>
                    )}
                  </button>
                  <div className="flex shrink-0 items-center gap-1 opacity-60 group-hover:opacity-100 touch-reveal">
                    {tab === "open" ? (
                      <button onClick={() => setDone(i, true)} title="Mark done" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/40 hover:text-emerald-400"><Check className="h-3.5 w-3.5" /></button>
                    ) : (
                      <button onClick={() => setDone(i, false)} title="Move back to in progress" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/40 hover:text-foreground"><RotateCcw className="h-3.5 w-3.5" /></button>
                    )}
                    <button onClick={() => remove(i)} title="Remove" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/40 hover:text-red-400"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
