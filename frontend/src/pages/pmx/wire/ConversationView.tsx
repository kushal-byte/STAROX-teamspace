import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useLocation, useSearchParams, useNavigate } from "react-router-dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import { PinsButton } from "./PinsButton";
import { usePmxStore } from "@/lib/pmxStore";
import {
  Hash, Lock, Users, Search, Info, Circle, Star, Bell, BellOff,
  MoreHorizontal, UserPlus, Archive, LogOut, MailCheck, ArrowLeft,
} from "lucide-react";
import { useIsCompact } from "@/hooks/use-mobile";
import { useWireStore, setLastConversationId } from "./wireStore";
import { fetchConversation, removeConversationMember, archiveConversation } from "./api";
import Avatar from "@/components/pmx/Avatar";
import { MessageRow } from "./MessageRow";
import { Composer } from "./Composer";
import { SearchPanel } from "./SearchPanel";
import { formatRelativeTime } from "../sources/utils";
import { formatTypingIndicatorText, getActiveTypingUserIds } from "./typingUtils";

import { confirmDialog } from "@/lib/dialogs";
// Stable reference for "no messages yet" — a fresh [] literal every render
// would otherwise look like a change to memoized children downstream.
const EMPTY_MESSAGES: never[] = [];

/** Says something true about a channel nobody has described yet. */
function channelSummary(conv?: { visibility?: string; memberIds: string[] }) {
  if (!conv) return "";
  if (conv.visibility !== "private") return "Open to everyone in this workspace";
  return conv.memberIds.length > 1 ? `Private to ${conv.memberIds.length} people` : "Private, only you can see it";
}

function dateGroupLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startOf = (dt: Date) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export default function ConversationView() {
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const conversationId = (params.channelId || params.conversationId) as string;
  const threadId = params.threadId as string | undefined;
  const selfId = (window as any).Clerk?.user?.id;

  // Individual selectors so this component only re-renders when *its own*
  // conversation/messages actually change — a message arriving in a
  // different conversation, or an unrelated presence blip, must not
  // re-render the whole conversation view (this is the P0 hot path).
  const members = usePmxStore((s) => s.members);
  const projectId = usePmxStore((s) => s.projectId);
  const conv = useWireStore((s) => s.conversations.find((c) => c._id === conversationId));
  const messages = useWireStore((s) => s.messagesByConversation[conversationId]) || EMPTY_MESSAGES;
  const hasMore = useWireStore((s) => s.hasMoreByConversation[conversationId]);
  const typingMap = useWireStore((s) => s.typingUsersByConversation[conversationId]);
  const otherId = conv?.type === "dm" ? conv.memberIds.find((id) => id !== selfId) : undefined;
  const otherPresence = useWireStore((s) => (otherId ? s.presenceByUserId[otherId] : undefined));
  const setActiveConversation = useWireStore((s) => s.setActiveConversation);
  const loadMessages = useWireStore((s) => s.loadMessages);
  const openContextPanel = useWireStore((s) => s.openContextPanel);
  const openSidebar = useWireStore((s) => s.openSidebar);
  const isCompact = useIsCompact();
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [typingTick, setTypingTick] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const didInitialScroll = useRef(false);
  // Captured once per conversation, before markRead runs — the divider must
  // stay put at "where you left off," not slide away the instant the read
  // receipt fires. `conv` (and therefore its lastReadAt) may not exist yet
  // the instant this conversationId becomes active — connect()/navigation
  // resets the conversations list before its own refetch resolves — so this
  // is captured from `conv` reactively, the first time it's actually
  // available for this conversationId, rather than read imperatively on mount.
  const [initialLastReadAt, setInitialLastReadAt] = useState<string | null>(null);
  const capturedForIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!conversationId) return;
    if (projectId) setLastConversationId(projectId, conversationId);
    capturedForIdRef.current = null;
    setInitialLastReadAt(null);
    setActiveConversation(conversationId);
    if (!useWireStore.getState().messagesByConversation[conversationId]) loadMessages(conversationId);
    if (!useWireStore.getState().conversations.some((c) => c._id === conversationId)) {
      fetchConversation(conversationId).then((json) => json.success && useWireStore.getState().refreshConversations());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  useEffect(() => {
    if (conv && capturedForIdRef.current !== conversationId) {
      capturedForIdRef.current = conversationId;
      setInitialLastReadAt(conv.lastReadAt || null);
    }
  }, [conv, conversationId]);

  useEffect(() => {
    if (threadId) openContextPanel("thread", threadId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);

  useEffect(() => {
    if (!moreOpen) return;
    const onClick = (e: MouseEvent) => { if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [moreOpen]);

  const highlightId = (location.state as any)?.highlightMessageId || searchParams.get("m");

  useEffect(() => {
    didInitialScroll.current = false;
  }, [conversationId]);

  // Pin to the newest message. Rows are measured as they mount, so the total
  // height keeps settling for a few frames; re-pin until it stops growing.
  const stickToBottom = useRef(true);
  const pinToBottom = () => {
    let frames = 0;
    let lastHeight = -1;
    const tick = () => {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
      if (el.scrollHeight !== lastHeight || frames < 3) {
        lastHeight = el.scrollHeight;
        if (++frames < 12) requestAnimationFrame(tick);
      }
    };
    tick();
  };

  useEffect(() => {
    if (didInitialScroll.current || messages.length === 0) return;
    didInitialScroll.current = true;
    const target = highlightId ? document.getElementById(`msg-${highlightId}`) : null;
    if (target) {
      stickToBottom.current = false;
      target.scrollIntoView({ block: "center" });
      target.classList.add("bg-sky-500/10");
      setTimeout(() => target.classList.remove("bg-sky-500/10"), 1800);
    } else {
      stickToBottom.current = true;
      pinToBottom();
    }
  }, [messages.length, highlightId]);

  // New message: follow it if the reader was already at the bottom, or if
  // they sent it themselves (like Slack). Reading older history? Stay put.
  const lastMessage = messages[messages.length - 1];
  useEffect(() => {
    if (!didInitialScroll.current || !lastMessage) return;
    if (stickToBottom.current || lastMessage.senderId === selfId) pinToBottom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastMessage?._id]);

  const onScroll = async () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (!el || el.scrollTop > 40 || loadingOlder || !hasMore || messages.length === 0) return;
    setLoadingOlder(true);
    const prevHeight = el.scrollHeight;
    await loadMessages(conversationId, messages[0].createdAt);
    requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight - prevHeight; });
    setLoadingOlder(false);
  };

  // Per-message: does it start a new visual group (own avatar/name/time), a
  // new date divider, and/or sit right after the last-read boundary? All
  // three are cheap, local (only look at the previous message), and never
  // require re-scanning the whole array.
  const rowMeta = useMemo(() => {
    const lastReadAt = initialLastReadAt ? new Date(initialLastReadAt).getTime() : null;
    return messages.map((m, i) => {
      const prev = i > 0 ? messages[i - 1] : null;
      const sameSender = !!prev && prev.senderId === m.senderId && !prev._failed && !m._failed;
      const closeInTime = !!prev && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60 * 1000;
      const sameDay = !!prev && new Date(prev.createdAt).toDateString() === new Date(m.createdAt).toDateString();
      const showUnreadDivider =
        lastReadAt !== null &&
        m.senderId !== selfId &&
        new Date(m.createdAt).getTime() > lastReadAt &&
        (i === 0 || new Date(prev!.createdAt).getTime() <= lastReadAt || prev!.senderId === selfId);
      return {
        grouped: sameSender && closeInTime && sameDay && !showUnreadDivider,
        showDateDivider: i === 0 || !sameDay,
        showUnreadDivider,
      };
    });
  }, [messages, selfId, initialLastReadAt]);

  // Windowed rendering — only messages near the viewport are ever mounted,
  // so a 1,000+ message conversation renders and scrolls as fast as a
  // 30-message one. getItemKey uses the message id (not index) so cached
  // measurements stay correctly associated with each message even after
  // older messages are prepended and every index shifts.
  const rowVirtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rowMeta[i]?.grouped ? 26 : 56) + (rowMeta[i]?.showDateDivider ? 28 : 0) + (rowMeta[i]?.showUnreadDivider ? 28 : 0),
    overscan: 12,
    getItemKey: (index) => messages[index]?._id ?? index,
  });

  const isChannel = conv?.type === "channel";
  const isGroup = conv?.type === "group";
  const otherMember = otherId ? members.find((m) => m.userId === otherId) : undefined;
  const online = otherPresence?.status === "online";

  const title = isChannel ? conv?.name : isGroup ? conv?.name || conv?.memberIds.map((id) => members.find((m) => m.userId === id)?.name || "Someone").join(", ") : otherMember?.name || "Direct message";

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
    const names = activeTypingIds.map((uid) => {
      if (otherMember && otherMember.userId === uid) return otherMember.name || "Someone";
      const m = members.find((x) => x.userId === uid);
      return m?.name || "Someone";
    });
    return formatTypingIndicatorText(names);
  }, [activeTypingIds, members, otherMember]);

  if (!conversationId) return null;

  const leave = async () => {
    if (!conv || !await confirmDialog(`Leave ${isChannel ? `#${conv.name}` : "this group"}?`)) return;
    const json = await removeConversationMember(conv._id, selfId);
    if (json.success) { useWireStore.setState((s) => ({ conversations: s.conversations.filter((c) => c._id !== conv._id) })); navigate("/pmx/wire"); }
    setMoreOpen(false);
  };

  const archive = async () => {
    if (!conv || !await confirmDialog(`Archive #${conv.name}? It can be restored later, but will leave everyone's sidebar.`)) return;
    const json = await archiveConversation(conv._id);
    if (json.success && json.data.isArchived) { useWireStore.setState((s) => ({ conversations: s.conversations.filter((c) => c._id !== conv._id) })); navigate("/pmx/wire"); }
    setMoreOpen(false);
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="shrink-0 flex items-center gap-2 border-b border-border/60 px-4 py-3">
        {isCompact && (
          <button
            onClick={() => openSidebar()}
            aria-label="Back to conversations"
            className="p-1.5 -ml-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}
        {isChannel ? (conv?.visibility === "private" ? <Lock className="h-[18px] w-[18px] text-muted-foreground" /> : <Hash className="h-[18px] w-[18px] text-muted-foreground" />) : isGroup ? (
          <Users className="h-4 w-4 text-muted-foreground/60" />
        ) : (
          <span className="relative">
            <Avatar size="lg" member={otherMember ?? { name: "?" }} />
            <Circle
              className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-card ${
                otherPresence?.status === "away"
                  ? "fill-amber-400 text-amber-400"
                  : online
                    ? "fill-emerald-400 text-emerald-400"
                    : "fill-muted-foreground/30 text-muted-foreground/30"
              }`}
            />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="text-[15px] font-semibold leading-tight text-foreground truncate">{title}</p>
            {!isChannel && !isGroup && otherPresence?.customStatus?.emoji && (
              <span className="text-xs select-none" title={otherPresence.customStatus.text || ""}>
                {otherPresence.customStatus.emoji}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground truncate">
            {isChannel
              ? conv?.description || channelSummary(conv)
              : isGroup
                ? `${conv?.memberIds.length} members`
                : otherPresence?.customStatus?.text
                  ? `${otherPresence.customStatus.emoji ? `${otherPresence.customStatus.emoji} ` : ""}${otherPresence.customStatus.text} · ${otherPresence.status === "away" ? "Away" : online ? "Online" : "Offline"}`
                  : otherPresence?.status === "away"
                    ? "Away"
                    : online
                      ? "Online"
                      : otherPresence?.lastActiveAt
                        ? `Last active ${formatRelativeTime(otherPresence.lastActiveAt)}`
                        : "Offline"}
          </p>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {conv && (
            <button
              onClick={() => useWireStore.getState().toggleStar(conv._id)}
              title={conv.isStarred ? "Unstar" : "Star"}
              className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <Star className={`h-3.5 w-3.5 ${conv.isStarred ? "fill-amber-400 text-amber-400" : ""}`} />
            </button>
          )}
          {conv && <PinsButton conversationId={conv._id} basePath={`/pmx/wire/${conv.type === "channel" ? "channel" : conv.type}/${conv._id}`} />}
          <button onClick={() => openContextPanel(isChannel ? "details" : "members")} title={isChannel ? "Channel details" : "Members"} className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
            {isChannel ? <Info className="h-3.5 w-3.5" /> : <Users className="h-3.5 w-3.5" />}
          </button>
          <button onClick={() => setSearchOpen(true)} title="Search" className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
            <Search className="h-3.5 w-3.5" />
          </button>
          {conv && (
            <button
              onClick={() => useWireStore.getState().toggleMute(conv._id)}
              title={conv.isMuted ? "Unmute notifications" : "Mute notifications"}
              className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              {conv.isMuted ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
            </button>
          )}
          <div className="relative" ref={moreRef}>
            <button onClick={() => setMoreOpen((o) => !o)} title="More" aria-haspopup="menu" aria-expanded={moreOpen} className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
            {moreOpen && conv && (
              <div role="menu" className="absolute right-0 top-full mt-1 w-48 rounded-lg border border-border bg-popover shadow-xl py-1 z-30">
                <button onClick={async () => { await useWireStore.getState().markRead(conv._id); setMoreOpen(false); }} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left">
                  <MailCheck className="h-3 w-3" /> Mark as read
                </button>
                {isChannel && (
                  <button onClick={() => { setMoreOpen(false); openContextPanel("details"); }} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left">
                    <UserPlus className="h-3 w-3" /> Invite people
                  </button>
                )}
                {isChannel && conv.createdBy === selfId && (
                  <button onClick={archive} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left">
                    <Archive className="h-3 w-3" /> Archive channel
                  </button>
                )}
                {(isChannel || isGroup) && (
                  <button onClick={leave} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-red-400 hover:bg-muted/40 transition-colors text-left">
                    <LogOut className="h-3 w-3" /> Leave {isChannel ? "channel" : "group"}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div ref={scrollRef} onScroll={onScroll} data-scroll="instant" className="flex-1 min-h-0 overflow-y-auto px-3 py-3">
        {loadingOlder && <p className="text-center text-[11px] text-muted-foreground/60 pb-2">Loading older messages…</p>}
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <p className="text-[17px] font-semibold text-foreground">{isChannel ? `Welcome to #${title}` : `Say hello to ${title}`}</p>
            <p className="mt-1.5 max-w-sm text-[14px] text-muted-foreground">Write the first message, or press + to share a task, goal or release.</p>
            {isChannel && (
              <button type="button" onClick={() => openContextPanel("details")} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-[13px] font-medium text-foreground hover:bg-muted/40">
                <UserPlus className="h-4 w-4" /> Invite people
              </button>
            )}
          </div>
        ) : (
          <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}>
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const message = messages[virtualRow.index];
              const meta = rowMeta[virtualRow.index];
              return (
                <div
                  key={virtualRow.key}
                  data-index={virtualRow.index}
                  ref={rowVirtualizer.measureElement}
                  style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${virtualRow.start}px)` }}
                  className="pb-0.5"
                >
                  {meta?.showDateDivider && (
                    <div className="flex items-center gap-2.5 py-2 first:pt-0">
                      <div className="flex-1 h-px bg-border/60" />
                      <span className="text-[12px] font-medium text-muted-foreground shrink-0">{dateGroupLabel(message.createdAt)}</span>
                      <div className="flex-1 h-px bg-border/60" />
                    </div>
                  )}
                  {meta?.showUnreadDivider && (
                    <div className="flex items-center gap-2.5 py-2">
                      <div className="flex-1 h-px bg-sky-500/40" />
                      <span className="text-[12px] font-medium text-primary shrink-0">New messages</span>
                      <div className="flex-1 h-px bg-sky-500/40" />
                    </div>
                  )}
                  <MessageRow message={message} conversationId={conversationId} grouped={meta?.grouped} />
                </div>
              );
            })}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {conv?.type === "dm" && otherPresence?.isDnd && (
        <div className="shrink-0 mx-4 mb-2 px-3 py-1.5 rounded-md border border-border/50 bg-muted/20 flex items-center gap-2 text-[11.5px] text-muted-foreground animate-in fade-in duration-150">
          <BellOff className="h-3.5 w-3.5 text-muted-foreground/70 shrink-0" />
          <span className="truncate">
            <strong className="font-semibold text-foreground">{title}</strong> has notifications paused. They'll see your message when they're back.
          </span>
        </div>
      )}

      {typingText ? (
        <div className="shrink-0 px-4 py-1 flex items-center gap-2 text-[11.5px] text-muted-foreground animate-in fade-in duration-150">
          <span className="flex items-center gap-0.5">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-500/80 animate-bounce [animation-delay:-0.3s]" />
            <span className="h-1.5 w-1.5 rounded-full bg-sky-500/80 animate-bounce [animation-delay:-0.15s]" />
            <span className="h-1.5 w-1.5 rounded-full bg-sky-500/80 animate-bounce" />
          </span>
          <span className="font-medium text-muted-foreground/90">{typingText}</span>
        </div>
      ) : null}

      <div className="shrink-0">
        <Composer conversationId={conversationId} placeholder={isChannel ? `Message #${conv?.name}` : `Message ${title}`} />
      </div>

      {searchOpen && <SearchPanel onClose={() => setSearchOpen(false)} />}
    </div>
  );
}
