import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import { MessageCircle, Hash, Lock } from "lucide-react";
import { useWireStore, getLastConversationId } from "./wireStore";
import { CreateChannelModal, NewDmModal } from "./ConversationModals";

// Wire's default screen — never a dashboard. If there's a conversation the
// user was last in, open it directly; the picker below only ever shows for
// a genuinely fresh session (or a workspace with nothing to open yet).
export default function WireHome() {
  const projectId = usePmxStore((s) => s.projectId);
  const navigate = useNavigate();
  const conversations = useWireStore((s) => s.conversations);
  const conversationsLoaded = useWireStore((s) => s.conversationsLoaded);
  const [modal, setModal] = useState<"channel" | "dm" | null>(null);

  useEffect(() => {
    if (!projectId || !conversationsLoaded) return;
    const lastId = getLastConversationId(projectId);
    const last = lastId ? conversations.find((c) => c._id === lastId) : null;
    if (last) {
      navigate(`/pmx/wire/${last.type}/${last._id}`, { replace: true });
      return;
    }
    // No remembered conversation — fall back to whichever channel/DM was
    // most recently active, so returning to an empty-localStorage browser
    // still lands somewhere useful instead of the picker every time.
    if (conversations.length > 0) {
      const mostRecent = conversations[0];
      navigate(`/pmx/wire/${mostRecent.type}/${mostRecent._id}`, { replace: true });
    }
  }, [projectId, conversationsLoaded, conversations, navigate]);

  const channels = conversations.filter((c) => c.type === "channel").slice(0, 6);

  // Still resolving whether there's somewhere to redirect to — render
  // nothing rather than flash the picker underneath it.
  if (!conversationsLoaded || conversations.length > 0) return null;

  return (
    <div className="h-full flex flex-col items-center justify-center text-center px-6">
      <MessageCircle className="h-6 w-6 text-muted-foreground/40 mb-3" />
      <h1 className="text-[15px] font-semibold text-foreground">Welcome to Wire</h1>
      <p className="text-[12.5px] text-muted-foreground mt-1 max-w-xs">Choose a channel or start a conversation.</p>
      <div className="flex items-center gap-2 mt-4">
        <button onClick={() => setModal("dm")} className="rounded-lg bg-primary hover:bg-primary/90 px-3.5 py-1.5 text-[12.5px] font-medium text-primary-foreground transition-colors">
          Start a message
        </button>
        <button onClick={() => setModal("channel")} className="rounded-lg border border-border/50 hover:border-border/80 px-3.5 py-1.5 text-[12.5px] font-medium text-foreground transition-colors">
          Create channel
        </button>
      </div>

      {channels.length > 0 && (
        <div className="mt-8 w-full max-w-xs text-left">
          <p className="text-[11px] text-muted-foreground/70 mb-1.5">Channels</p>
          <div className="space-y-0.5">
            {channels.map((c) => (
              <button
                key={c._id}
                onClick={() => navigate(`/pmx/wire/channel/${c._id}`)}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] text-foreground/80 hover:bg-muted/20 hover:text-foreground transition-colors"
              >
                {c.visibility === "private" ? <Lock className="h-3 w-3 shrink-0 opacity-60" /> : <Hash className="h-3 w-3 shrink-0 opacity-60" />}
                <span className="flex-1 min-w-0 truncate text-left">{c.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {modal === "channel" && <CreateChannelModal onClose={() => setModal(null)} onCreated={(id) => navigate(`/pmx/wire/channel/${id}`)} />}
      {modal === "dm" && <NewDmModal onClose={() => setModal(null)} onCreated={(id) => navigate(`/pmx/wire/dm/${id}`)} />}
    </div>
  );
}
