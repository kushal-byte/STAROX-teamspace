import { useEffect, useState, useMemo } from "react";
import { SlackLinkPanel } from "./SlackLinkPanel";
import { useNavigate } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import Avatar from "@/components/pmx/Avatar";
import { X, MessageSquare, FolderOpen, Link2, Users, Info, FileText, Image, Video, File as FileIcon, UserMinus, UserPlus, Hash, Lock, Star, Bell, BellOff, Archive } from "lucide-react";
import { useWireStore } from "./wireStore";
import { fetchThread, fetchConversationFiles, fetchConversationLinks, addConversationMember, removeConversationMember, updateConversation, archiveConversation, updateConversationSettings } from "./api";
import { MessageRow } from "./MessageRow";
import { Composer } from "./Composer";
import { MemberPicker } from "./ConversationModals";
import { formatRelativeTime } from "../sources/utils";
import { formatTypingIndicatorText, getActiveTypingUserIds } from "./typingUtils";

import { confirmDialog } from "@/lib/dialogs";
const TABS = [
  { id: "thread", icon: MessageSquare, label: "Thread" },
  { id: "files", icon: FolderOpen, label: "Files" },
  { id: "links", icon: Link2, label: "Links" },
  { id: "members", icon: Users, label: "Members" },
  { id: "details", icon: Info, label: "Details" },
] as const;

function iconFor(fileType: string): typeof FileIcon {
  if (fileType.startsWith("image/")) return Image;
  if (fileType.startsWith("video/")) return Video;
  return FileText;
}
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ContextPanel() {
  const contextPanel = useWireStore((s) => s.contextPanel);
  const closeContextPanel = useWireStore((s) => s.closeContextPanel);
  const conv = useWireStore((s) => s.conversations.find((c) => c._id === s.activeConversationId));
  const tab = contextPanel.tab;

  if (!tab) return null;

  return (
    <div className="h-full flex flex-col">
      <div className="shrink-0 flex items-center gap-0.5 border-b border-border/50 px-2 py-1.5">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => useWireStore.getState().openContextPanel(t.id, contextPanel.threadMessageId)}
            title={t.label}
            className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-[10.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50 ${tab === t.id ? "bg-sky-500/15 text-sky-400" : "text-muted-foreground hover:text-foreground"}`}>
            <t.icon className="h-3.5 w-3.5" />
          </button>
        ))}
        <button onClick={closeContextPanel} aria-label="Close panel" className="ml-auto p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-hidden">
        {!conv ? (
          <p className="text-[12px] text-muted-foreground text-center py-8 px-3">Open a conversation to see its {tab}.</p>
        ) : tab === "thread" ? (
          <ThreadTab conversationId={conv._id} messageId={contextPanel.threadMessageId} />
        ) : tab === "files" ? (
          <FilesTab conversationId={conv._id} />
        ) : tab === "links" ? (
          <LinksTab conversationId={conv._id} />
        ) : tab === "members" ? (
          <MembersTab conv={conv} />
        ) : (
          <DetailsTab conv={conv} />
        )}
      </div>
    </div>
  );
}

function ThreadTab({ conversationId, messageId }: { conversationId: string; messageId?: string }) {
  const [data, setData] = useState<{ parent: any; replies: any[] } | null>(null);
  const typingMap = useWireStore((s) => s.typingUsersByConversation[conversationId]);
  const members = usePmxStore((s) => s.members);
  const selfId = (window as any).Clerk?.user?.id;
  const [typingTick, setTypingTick] = useState(0);

  useEffect(() => {
    if (!typingMap || Object.keys(typingMap).length === 0) return;
    const interval = setInterval(() => setTypingTick((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, [typingMap]);

  const activeTypingIds = useMemo(() => {
    return getActiveTypingUserIds(typingMap, Date.now(), selfId);
  }, [typingMap, selfId, typingTick]);

  const typingText = useMemo(() => {
    if (activeTypingIds.length === 0) return "";
    const names = activeTypingIds.map((uid) => members.find((x) => x.userId === uid)?.name || "Someone");
    return formatTypingIndicatorText(names);
  }, [activeTypingIds, members]);

  const load = () => {
    if (!messageId) return;
    fetchThread(messageId).then((json) => json.success && setData(json.data));
  };
  useEffect(load, [messageId]);

  if (!messageId) return <p className="text-[12px] text-muted-foreground text-center py-8 px-3">Reply to a message to start a thread.</p>;
  if (!data) return <p className="text-[12px] text-muted-foreground text-center py-8 px-3">Loading…</p>;

  return (
    <div className="h-full flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-1">
        <MessageRow message={data.parent} conversationId={conversationId} inThread />
        <div className="flex items-center gap-2 py-2">
          <div className="flex-1 h-px bg-border/40" />
          <span className="text-[10.5px] text-muted-foreground/60">{data.replies.length} {data.replies.length === 1 ? "reply" : "replies"}</span>
          <div className="flex-1 h-px bg-border/40" />
        </div>
        {data.replies.map((r) => <MessageRow key={r._id} message={r} conversationId={conversationId} inThread />)}
      </div>
      {typingText ? (
        <div className="shrink-0 px-3 py-1 flex items-center gap-1.5 text-[11px] text-muted-foreground animate-in fade-in duration-150">
          <span className="flex items-center gap-0.5">
            <span className="h-1 w-1 rounded-full bg-sky-500/80 animate-bounce [animation-delay:-0.3s]" />
            <span className="h-1 w-1 rounded-full bg-sky-500/80 animate-bounce [animation-delay:-0.15s]" />
            <span className="h-1 w-1 rounded-full bg-sky-500/80 animate-bounce" />
          </span>
          <span className="font-medium text-muted-foreground/80 truncate">{typingText}</span>
        </div>
      ) : null}
      <div className="shrink-0 border-t border-border/40">
        <Composer conversationId={conversationId} parentMessageId={messageId} placeholder="Reply…" onSent={load} compact />
      </div>
    </div>
  );
}

function FilesTab({ conversationId }: { conversationId: string }) {
  const [messages, setMessages] = useState<any[] | null>(null);
  useEffect(() => { fetchConversationFiles(conversationId).then((json) => json.success && setMessages(json.data)); }, [conversationId]);
  const members = usePmxStore((s) => s.members);
  const memberName = (userId: string) => members.find((m) => m.userId === userId)?.name || "Unknown";

  if (messages === null) return <p className="text-[12px] text-muted-foreground text-center py-8 px-3">Loading…</p>;
  if (messages.length === 0) return <p className="text-[12px] text-muted-foreground text-center py-8 px-3">No files shared here yet.</p>;

  return (
    <div className="overflow-y-auto h-full px-2 py-2 space-y-1">
      {messages.flatMap((m) =>
        m.attachments.map((a: any) => {
          const Icon = iconFor(a.fileType);
          return (
            <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-muted/20 transition-colors">
              <Icon className="h-4 w-4 text-muted-foreground/60 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] text-foreground/85 truncate">{a.filename}</p>
                <p className="text-[10px] text-muted-foreground/60">{memberName(m.senderId)} · {formatRelativeTime(m.createdAt)} · {formatSize(a.size)}</p>
              </div>
            </a>
          );
        })
      )}
    </div>
  );
}

function LinksTab({ conversationId }: { conversationId: string }) {
  const [messages, setMessages] = useState<any[] | null>(null);
  useEffect(() => { fetchConversationLinks(conversationId).then((json) => json.success && setMessages(json.data)); }, [conversationId]);
  const members = usePmxStore((s) => s.members);
  const memberName = (userId: string) => members.find((m) => m.userId === userId)?.name || "Unknown";
  const navigate = useNavigate();

  if (messages === null) return <p className="text-[12px] text-muted-foreground text-center py-8 px-3">Loading…</p>;
  if (messages.length === 0) return <p className="text-[12px] text-muted-foreground text-center py-8 px-3">No links shared here yet.</p>;

  return (
    <div className="overflow-y-auto h-full px-2 py-2 space-y-1">
      {messages.flatMap((m) =>
        m.links.map((l: any) => (
          <button
            key={l.id}
            onClick={() => (l.isInternal ? navigate(new URL(l.url).pathname + new URL(l.url).search) : window.open(l.url, "_blank"))}
            className="flex w-full flex-col gap-0.5 rounded-lg px-2 py-2 text-left hover:bg-muted/20 transition-colors"
          >
            <p className="text-[12px] text-foreground/85 truncate">{l.title || l.url}</p>
            <p className="text-[10px] text-muted-foreground/60">{l.domain} · {memberName(m.senderId)} · {formatRelativeTime(m.createdAt)}</p>
          </button>
        ))
      )}
    </div>
  );
}

function MembersTab({ conv }: { conv: ReturnType<typeof useWireStore.getState>["conversations"][number] }) {
  const members = usePmxStore((s) => s.members);
  const [adding, setAdding] = useState(false);
  const selfId = (window as any).Clerk?.user?.id;

  const addMember = async (userId: string) => {
    const json = await addConversationMember(conv._id, userId);
    if (json.success) useWireStore.getState().patchConversation(conv._id, { memberIds: (json.data.members || []).map((m: any) => m.userId) });
    setAdding(false);
  };
  const removeMember = async (userId: string) => {
    const json = await removeConversationMember(conv._id, userId);
    if (json.success) useWireStore.getState().patchConversation(conv._id, { memberIds: (json.data.members || []).map((m: any) => m.userId) });
  };

  return (
    <div className="h-full flex flex-col">
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
        {conv.memberIds.map((id) => {
          const m = members.find((mm) => mm.userId === id);
          return (
            <div key={id} className="group flex items-center gap-2 rounded-lg px-2 py-1.5">
              <Avatar size="md" member={m ?? { name: "?" }} />
              <span className="flex-1 text-[12.5px] text-foreground/85 truncate">{m?.name || "Unknown"}{id === selfId ? " (you)" : ""}</span>
              {conv.type === "channel" && id !== selfId && (
                <button onClick={() => removeMember(id)} aria-label="Remove member" className="opacity-0 group-hover:opacity-100 touch-reveal p-1 rounded text-muted-foreground/40 hover:text-red-400 transition-all">
                  <UserMinus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {conv.type !== "dm" && (
        <div className="shrink-0 border-t border-border/40 p-2">
          {adding ? (
            <MemberPicker selected={[]} multiple={false} excludeIds={conv.memberIds} onToggle={addMember} />
          ) : (
            <button onClick={() => setAdding(true)} className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border/40 px-3 py-1.5 text-[11.5px] text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors">
              <UserPlus className="h-3.5 w-3.5" /> Add member
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function DetailsTab({ conv }: { conv: ReturnType<typeof useWireStore.getState>["conversations"][number] }) {
  const [name, setName] = useState(conv.name || "");
  const [description, setDescription] = useState(conv.description || "");
  const selfId = (window as any).Clerk?.user?.id;
  const userRole = usePmxStore((s) => s.role);
  const canManage = conv.createdBy === selfId || userRole === "owner" || userRole === "admin";

  const save = async (patch: Record<string, any>) => {
    const json = await updateConversation(conv._id, patch);
    if (json.success) useWireStore.getState().patchConversation(conv._id, patch);
  };

  const leave = async () => {
    if (!await confirmDialog(`Leave #${conv.name}?`)) return;
    const json = await removeConversationMember(conv._id, selfId);
    if (json.success) window.location.href = "/pmx/wire";
  };

  const archive = async () => {
    if (!await confirmDialog(`Archive #${conv.name}? It can be restored later, but will leave everyone's sidebar.`)) return;
    const json = await archiveConversation(conv._id);
    if (json.success && json.data.isArchived) window.location.href = "/pmx/wire";
  };

  if (conv.type !== "channel") {
    return <p className="text-[12px] text-muted-foreground text-center py-8 px-3">Details are only available for channels.</p>;
  }

  return (
    <div className="p-3 space-y-3">
      <div className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
        {conv.visibility === "private" ? <Lock className="h-3.5 w-3.5" /> : <Hash className="h-3.5 w-3.5" />}
        {conv.name}
      </div>
      <div>
        <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() !== conv.name && save({ name: name.trim() })}
          className="w-full mt-1 px-2.5 py-1.5 rounded-lg border border-border/40 bg-background text-[12.5px] text-foreground outline-none" />
      </div>
      <div>
        <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Description</label>
        <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} onBlur={() => description !== conv.description && save({ description })}
          className="w-full mt-1 px-2.5 py-1.5 rounded-lg border border-border/40 bg-background text-[12.5px] text-foreground outline-none resize-none" />
      </div>
      <div className="flex items-center gap-2">
        <button onClick={() => useWireStore.getState().toggleStar(conv._id)}
          className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11.5px] font-medium transition-colors ${conv.isStarred ? "border-amber-500/30 bg-amber-500/10 text-amber-400" : "border-border/40 text-muted-foreground hover:text-foreground"}`}>
          <Star className={`h-3 w-3 ${conv.isStarred ? "fill-amber-400" : ""}`} /> {conv.isStarred ? "Starred" : "Star"}
        </button>
        <button onClick={() => useWireStore.getState().toggleMute(conv._id)}
          className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11.5px] font-medium transition-colors ${conv.isMuted ? "border-border/60 bg-muted/20 text-foreground" : "border-border/40 text-muted-foreground hover:text-foreground"}`}>
          {conv.isMuted ? <BellOff className="h-3 w-3" /> : <Bell className="h-3 w-3" />} {conv.isMuted ? "Muted" : "Mute"}
        </button>
      </div>
      <div className="pt-1 border-t border-border/40">
        <SlackLinkPanel conversationId={conv._id} />
      </div>
      {canManage && (
        <div className="pt-2 border-t border-border/40 space-y-2">
          <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Channel Permissions</label>
          <label className="flex items-start gap-2.5 cursor-pointer select-none text-[12px] text-foreground/80 hover:text-foreground">
            <input
              type="checkbox"
              checked={!!conv.restrictChannelMentionsToAdmins}
              onChange={async (e) => {
                const nextVal = e.target.checked;
                useWireStore.getState().patchConversation(conv._id, { restrictChannelMentionsToAdmins: nextVal });
                await updateConversationSettings(conv._id, { restrictChannelMentionsToAdmins: nextVal });
              }}
              className="mt-0.5 rounded border-border/50 bg-background text-sky-500 focus:ring-sky-500/30"
            />
            <div className="flex-1 leading-snug">
              <span className="font-medium text-foreground block">Restrict @channel & @here</span>
              <span className="text-[11px] text-muted-foreground block">Only channel admins and owners can broadcast to all members.</span>
            </div>
          </label>
        </div>
      )}
      {conv.createdBy === selfId && (
        <button onClick={archive} className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-border/40 hover:bg-muted/20 px-3 py-2 text-[12px] font-medium text-foreground transition-colors">
          <Archive className="h-3.5 w-3.5" /> Archive channel
        </button>
      )}
      <button onClick={leave} className="w-full rounded-lg border border-red-500/30 hover:bg-red-500/10 px-3 py-2 text-[12px] font-medium text-red-400 transition-colors">
        Leave channel
      </button>
    </div>
  );
}
