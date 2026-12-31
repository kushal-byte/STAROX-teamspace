import { memo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import { cn } from "@/lib/utils";
import {
  MessageSquare, SmilePlus, MoreHorizontal, Pencil, Trash2, Link as LinkIcon, MailQuestion, Bookmark, BookmarkCheck, Pin, PinOff, BellRing, FileText, Image as ImageIcon, Video, ExternalLink,
} from "lucide-react";
import Avatar from "@/components/pmx/Avatar";
import { SharedCard } from "./SharedCard";
import { useWireStore, WireMessage } from "./wireStore";
import { markConversationUnreadFrom } from "./api";
import { useWireExtras, formatWhen } from "./wireExtras";
import { TimePickerMenu } from "./TimePickerMenu";
import { toast } from "@/hooks/use-toast";
import { formatRelativeTime } from "../sources/utils";

import { confirmDialog } from "@/lib/dialogs";
const QUICK_EMOJI = ["👍", "❤️", "🎉", "👀", "✅"];

function fileIconFor(fileType: string) {
  if (fileType.startsWith("image/")) return ImageIcon;
  if (fileType.startsWith("video/")) return Video;
  return FileText;
}
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
function formatTimeOnly(dateStr: string): string {
  return new Date(dateStr).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
// Memoized — the store only creates a new object reference for the one
// message that actually changed (reaction, edit, etc.), so wrapping this in
// memo means a reaction on message A never re-renders messages B through Z
// in the same conversation.
export const MessageRow = memo(function MessageRow({ message, conversationId, inThread, grouped }: { message: WireMessage; conversationId: string; inThread?: boolean; grouped?: boolean }) {
  const members = usePmxStore((s) => s.members);
  const navigate = useNavigate();
  const selfId = (window as any).Clerk?.user?.id;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.body);
  const [reactOpen, setReactOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  // Menus open upward for messages in the lower half of the screen, so the
  // scroll area never clips them.
  const [menuUp, setMenuUp] = useState(false);
  const placeMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenuUp(r.top > window.innerHeight / 2);
  };
  const savedEntry = useWireExtras((s) => s.saved[message._id]);
  const isSaved = savedEntry !== undefined;
  const remindAt = savedEntry || null;

  const saveWith = async (at?: Date) => {
    setSaveOpen(false);
    const ok = await useWireExtras.getState().save(message, at ?? null);
    if (!ok) toast({ variant: "destructive", title: "Couldn't save the message" });
    else toast({ title: at ? `Reminder set for ${formatWhen(at.toISOString())}` : "Saved for later", description: "Find it under Saved in the Wire sidebar." });
  };
  const togglePin = async () => {
    setMoreOpen(false);
    const ok = await useWireExtras.getState().pin(message, !message.pinnedAt);
    if (!ok) toast({ variant: "destructive", title: "Couldn't update the pin" });
  };

  const sender = members.find((m) => m.userId === message.senderId);
  // A mirrored Slack message has no workspace member behind it, so the
  // author comes from the payload instead of the member list.
  const isExternal = message.origin === "slack";
  const authorName = isExternal ? message.externalAuthor?.name || "Slack" : sender?.name || "Unknown";
  const authorPresence = useWireStore((s) => s.presenceByUserId[message.senderId]);
  const isSelf = !isExternal && message.senderId === selfId;
  const isDm = useWireStore((s) => s.conversations.find((c) => c._id === conversationId)?.type === "dm");
  const otherMemberId = useWireStore((s) =>
    s.conversations.find((c) => c._id === conversationId)?.memberIds.find((id) => id !== selfId)
  );
  const otherPresence = useWireStore((s) => (otherMemberId ? s.presenceByUserId[otherMemberId] : undefined));

  const threadRootId = message.parentMessageId || message._id;

  const submitEdit = async () => {
    setEditing(false);
    if (draft.trim() !== message.body) await useWireStore.getState().editMessage(message._id, draft.trim());
  };

  const remove = async () => {
    if (!await confirmDialog("Delete this message?")) return;
    await useWireStore.getState().deleteMessage(message._id);
  };

  const copyLink = async () => {
    const conv = useWireStore.getState().conversations.find((c) => c._id === conversationId);
    const base = conv?.type === "channel" ? `channel/${conv._id}` : `${conv?.type}/${conversationId}`;
    const url = `${window.location.origin}/pmx/wire/${base}?m=${message._id}`;
    try { await navigator.clipboard.writeText(url); } catch { /* clipboard unavailable — no-op */ }
    setMoreOpen(false);
  };

  const markUnread = async () => {
    await markConversationUnreadFrom(conversationId, message._id);
    useWireStore.getState().refreshConversations();
    setMoreOpen(false);
  };

  const react = (emoji: string) => {
    useWireStore.getState().react(message._id, emoji);
    setReactOpen(false);
  };

  return (
    <div id={`msg-${message._id}`} className={cn("group relative flex items-start gap-3 px-2 rounded-lg hover:bg-muted/20 transition-colors", grouped ? "py-0.5" : "py-1.5 mt-1.5")}>
      {grouped ? (
        <span className="w-8 shrink-0 flex items-center justify-center pt-1">
          <span className="hidden group-hover:inline whitespace-nowrap text-[10px] text-muted-foreground tabular-nums">{formatTimeOnly(message.createdAt)}</span>
        </span>
      ) : (
        <Avatar
          size="lg"
          className="mt-0.5"
          member={isExternal ? { name: authorName, avatar: message.externalAuthor?.avatar } : sender ?? { name: authorName, userId: message.senderId }}
        />
      )}
      <div className="min-w-0 flex-1">
        {!grouped && (
          <div className="flex items-baseline gap-1.5">
            <span className="text-[14px] font-semibold text-foreground">{authorName}</span>
            {!isExternal && authorPresence?.customStatus?.emoji && (
              <span className="text-xs select-none" title={authorPresence.customStatus.text || ""}>
                {authorPresence.customStatus.emoji}
              </span>
            )}
            {isExternal && (
              <span
                title="Mirrored from the linked Slack channel"
                className="text-[9px] font-semibold uppercase tracking-wide rounded px-1 py-px border border-[#4A154B]/40 bg-[#4A154B]/15 text-[#d89ddb]"
              >
                Slack
              </span>
            )}
            <span className="text-[12px] text-muted-foreground" title={new Date(message.createdAt).toLocaleString()}>{formatRelativeTime(message.createdAt)}</span>
            {message.isUrgentOverride && (
              <span className="text-[9.5px] font-semibold text-amber-400 bg-amber-400/10 border border-amber-400/30 rounded px-1 py-0.5" title="Sent as an urgent notification">
                Urgent
              </span>
            )}
            {message.isEdited && <span className="text-[11.5px] text-muted-foreground">(edited)</span>}
            {message._pending && <span className="text-[11.5px] text-muted-foreground">Sending…</span>}
            {message._failed && <span className="text-[11.5px] text-red-500">Failed to send</span>}
          </div>
        )}
        {grouped && (message.isEdited || message._pending || message._failed) && (
          <div className="flex items-baseline gap-1.5 -mt-0.5">
            {message.isEdited && <span className="text-[11.5px] text-muted-foreground">(edited)</span>}
            {message._pending && <span className="text-[11.5px] text-muted-foreground">Sending…</span>}
            {message._failed && <span className="text-[11.5px] text-red-500">Failed to send</span>}
          </div>
        )}

        {editing ? (
          <div className="mt-0.5 flex items-center gap-1.5">
            <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitEdit()}
              className="flex-1 bg-background border border-sky-500/40 rounded-md px-2 py-1 text-[13px] text-foreground outline-none" />
            <button onClick={submitEdit} className="text-[11px] text-sky-400 font-medium">Save</button>
            <button onClick={() => setEditing(false)} className="text-[11px] text-muted-foreground">Cancel</button>
          </div>
        ) : (
          message.body && <MessageBody text={message.body} mentions={message.mentions} />
        )}

        {isDm && isSelf && otherPresence?.isDnd && !message.isUrgentOverride && !message._pending && !message._failed && (
          <div className="mt-1 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => useWireStore.getState().notifyAnyway(conversationId, message._id)}
              className="text-[11px] font-medium text-sky-400 hover:text-sky-300 hover:underline flex items-center gap-1 transition-colors"
            >
              Notify anyway
            </button>
            <span className="text-[10px] text-muted-foreground/60">(recipient in DND)</span>
          </div>
        )}

        {message._failed && (
          <button onClick={() => useWireStore.getState().retrySend(message._tempId!)} className="mt-0.5 text-[12.5px] text-primary hover:underline font-medium">
            Retry
          </button>
        )}

        {message.attachments.map((a) => (
          <div key={a.id} className="mt-1.5 max-w-xs">
            {a.fileType.startsWith("image/") ? (
              a.url ? (
                <a href={a.url} target="_blank" rel="noreferrer"><img src={a.url} alt={a.filename} className="rounded-lg max-h-52 border border-border/30" /></a>
              ) : (
                <div className="rounded-lg h-24 bg-muted/20 animate-pulse" />
              )
            ) : (
              <a href={a.url || undefined} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg border border-border/40 bg-card/20 px-3 py-2 hover:border-border/70 transition-colors">
                {(() => { const Icon = fileIconFor(a.fileType); return <Icon className="h-4 w-4 text-muted-foreground/60 shrink-0" />; })()}
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] text-foreground/85 truncate">{a.filename}</p>
                  <p className="text-[10px] text-muted-foreground/60">{formatSize(a.size)}</p>
                </div>
              </a>
            )}
          </div>
        ))}

        {message.links.map((l) => (
          <button key={l.id} onClick={() => (l.isInternal ? navigate(new URL(l.url).pathname + new URL(l.url).search) : window.open(l.url, "_blank"))}
            className="mt-1.5 flex w-full max-w-sm flex-col gap-0.5 rounded-lg border border-border/40 bg-card/20 px-3 py-2 text-left hover:border-sky-500/30 transition-colors">
            {l.isInternal && <p className="text-[9.5px] font-semibold uppercase tracking-wider text-sky-400/80">{l.title?.split(" · ")[0] || "STAROX"}</p>}
            <p className="text-[12.5px] font-medium text-foreground/90 truncate">{l.title || l.url}</p>
            {l.description && <p className="text-[11px] text-muted-foreground line-clamp-2">{l.description}</p>}
            <p className="text-[10px] text-muted-foreground/60 flex items-center gap-1">{l.isInternal ? <>Open <ExternalLink className="h-2.5 w-2.5" /></> : l.domain}</p>
          </button>
        ))}

        {message.sharedRef && <SharedCard item={message.sharedRef} />}

        {message.reactions.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            {message.reactions.map((r) => (
              <button key={r.emoji} onClick={() => react(r.emoji)}
                className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] transition-colors ${r.userIds.includes(selfId) ? "border-sky-500/40 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:border-border/70"}`}>
                <span>{r.emoji}</span><span>{r.userIds.length}</span>
              </button>
            ))}
          </div>
        )}

        {(message.pinnedAt || isSaved) && (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px]">
            {message.pinnedAt && (
              <span className="inline-flex items-center gap-1 text-amber-400/90"><Pin className="h-2.5 w-2.5" /> Pinned</span>
            )}
            {isSaved && (
              <span className="inline-flex items-center gap-1 text-sky-400/90">
                {remindAt ? <><BellRing className="h-2.5 w-2.5" /> Reminder {formatWhen(remindAt)}</> : <><BookmarkCheck className="h-2.5 w-2.5" /> Saved</>}
              </span>
            )}
          </div>
        )}

        {!inThread && message.replyCount > 0 && (
          <button onClick={() => useWireStore.getState().openContextPanel("thread", threadRootId)} className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-primary hover:underline font-medium">
            <MessageSquare className="h-3 w-3" /> {message.replyCount} {message.replyCount === 1 ? "reply" : "replies"}
          </button>
        )}
      </div>

      {!message._pending && !message._failed && (
        <div className="absolute -top-3 right-2 hidden group-hover:flex items-center gap-0.5 rounded-lg border border-border/50 bg-card shadow-sm px-0.5 py-0.5">
          {!inThread && (
            <button onClick={() => useWireStore.getState().openContextPanel("thread", threadRootId)} title="Reply in thread" className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors">
              <MessageSquare className="h-3.5 w-3.5" />
            </button>
          )}
          <div className="relative">
            <button onClick={() => setReactOpen((o) => !o)} title="React" className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors">
              <SmilePlus className="h-3.5 w-3.5" />
            </button>
            {reactOpen && (
              <div className="absolute right-0 top-full mt-1 flex items-center gap-0.5 rounded-lg border border-border bg-popover shadow-xl px-1.5 py-1 z-20">
                {QUICK_EMOJI.map((e) => <button key={e} onClick={() => react(e)} className="text-sm hover:scale-125 transition-transform">{e}</button>)}
              </div>
            )}
          </div>
          <div className="relative">
            <button
              onClick={(e) => { placeMenu(e); setSaveOpen((o) => !o); setMoreOpen(false); setReactOpen(false); }}
              title={isSaved ? "Saved: change reminder or remove" : "Save for later or remind me"}
              aria-label="Save for later"
              className={cn("p-1 rounded hover:bg-muted/30 transition-colors", isSaved ? "text-sky-400" : "text-muted-foreground hover:text-foreground")}
            >
              {isSaved ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
            </button>
            {saveOpen && (
              <TimePickerMenu
                className={cn("absolute right-0", menuUp ? "bottom-full mb-1" : "top-full mt-1")}
                title="Remind me about this"
                onPick={(at) => saveWith(at)}
                extra={
                  <div className="mt-1 border-t border-border/60 pt-1">
                    {!isSaved ? (
                      <button onClick={() => saveWith()} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40">
                        <Bookmark className="h-3 w-3" /> Save without reminder
                      </button>
                    ) : (
                      <button onClick={() => { setSaveOpen(false); void useWireExtras.getState().unsave(message._id); }} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-red-400 hover:bg-muted/40">
                        <Trash2 className="h-3 w-3" /> Remove from saved
                      </button>
                    )}
                  </div>
                }
              />
            )}
          </div>
          <div className="relative">
            <button onClick={(e) => { placeMenu(e); setMoreOpen((o) => !o); setSaveOpen(false); setReactOpen(false); }} title="More" className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors">
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
            {moreOpen && (
              <div role="menu" className={cn("absolute right-0 w-44 rounded-lg border border-border bg-popover shadow-xl py-1 z-20", menuUp ? "bottom-full mb-1" : "top-full mt-1")}>
                {isSelf && (
                  <button onClick={() => { setEditing(true); setMoreOpen(false); }} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors">
                    <Pencil className="h-3 w-3" /> Edit
                  </button>
                )}
                <button onClick={() => { setMoreOpen(false); remove(); }} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-red-400 hover:bg-muted/40 transition-colors">
                  <Trash2 className="h-3 w-3" /> Delete
                </button>
                <button onClick={togglePin} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors">
                  {message.pinnedAt ? <><PinOff className="h-3 w-3" /> Unpin</> : <><Pin className="h-3 w-3" /> Pin to conversation</>}
                </button>
                <button onClick={copyLink} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors">
                  <LinkIcon className="h-3 w-3" /> Copy link
                </button>
                <button onClick={markUnread} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors">
                  <MailQuestion className="h-3 w-3" /> Mark unread
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

// Markdown-lite: **bold**, *italic*, `code` — a plain-text round trip
// (never stored as HTML/markdown, just interpreted at render time), so it
// stays compatible with search, export, and every other place message body
// text is read as-is.
function renderFormatting(text: string, keyPrefix: string): React.ReactNode[] {
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match;
  let i = 0;
  while ((match = re.exec(text))) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    if (match[1] !== undefined) nodes.push(<strong key={`${keyPrefix}-${i++}`} className="font-semibold">{match[1]}</strong>);
    else if (match[2] !== undefined) nodes.push(<em key={`${keyPrefix}-${i++}`}>{match[2]}</em>);
    else if (match[3] !== undefined) nodes.push(<code key={`${keyPrefix}-${i++}`} className="px-1 py-0.5 rounded bg-muted/40 text-[12px] font-mono">{match[3]}</code>);
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function MessageBody({ text, mentions }: { text: string; mentions: string[] }) {
  const members = usePmxStore((s) => s.members);
  const names = (mentions || []).map((id) => members.find((m) => m.userId === id)?.name).filter(Boolean) as string[];

  const escapedNames = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const patterns: string[] = ["@channel\\b", "@here\\b"];
  if (escapedNames.length > 0) {
    patterns.push(`@(?:${escapedNames.join("|")})\\b`);
  }
  patterns.push("@[a-zA-Z0-9_-]+");

  const combinedRe = new RegExp(`(${patterns.join("|")})`, "gi");
  const parts: Array<{ text: string; kind: "text" | "broadcast" | "user" | "group" }> = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = combinedRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ text: text.slice(lastIndex, match.index), kind: "text" });
    }
    const token = match[0];
    const lower = token.toLowerCase();
    if (lower === "@channel" || lower === "@here") {
      parts.push({ text: token, kind: "broadcast" });
    } else if (names.some((n) => lower === `@${n.toLowerCase()}`)) {
      parts.push({ text: token, kind: "user" });
    } else {
      parts.push({ text: token, kind: "group" });
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) {
    parts.push({ text: text.slice(lastIndex), kind: "text" });
  }

  return (
    <p className="text-[14px] text-foreground/90 leading-relaxed whitespace-pre-wrap break-words">
      {parts.map((p, i) => {
        if (p.kind === "broadcast") {
          return (
            <span key={i} className="inline-flex items-center text-amber-400 font-semibold bg-amber-500/15 border border-amber-500/30 rounded px-1 py-0.5 mx-0.5 text-[11.5px] select-none">
              {p.text}
            </span>
          );
        }
        if (p.kind === "user") {
          return (
            <span key={i} className="inline-flex items-center text-sky-400 font-medium bg-sky-500/15 border border-sky-500/25 rounded px-1 py-0.5 mx-0.5 text-[11.5px]">
              {p.text}
            </span>
          );
        }
        if (p.kind === "group") {
          return (
            <span key={i} className="inline-flex items-center text-indigo-400 font-medium bg-indigo-500/15 border border-indigo-500/25 rounded px-1 py-0.5 mx-0.5 text-[11.5px]">
              {p.text}
            </span>
          );
        }
        return <span key={i}>{renderFormatting(p.text, `f${i}`)}</span>;
      })}
    </p>
  );
}
