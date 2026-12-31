import { useEffect, useRef, useState } from "react";
import { usePmxStore } from "@/lib/pmxStore";
import { Plus, Paperclip, Link2, ArrowUp, X, Share2, Loader2, Bold, Italic, Code, SmilePlus, Clock } from "lucide-react";
import { useWireStore } from "./wireStore";
import { uploadAttachment, WireAttachmentRef, createMeeting, fetchUserGroups, type WireUserGroup } from "./api";
import { ShareStaroxItemPicker } from "./ShareStaroxItemPicker";

import { promptDialog } from "@/lib/dialogs";
import { replaceShortcodes, searchShortcodes } from "./emojiShortcodes";
import { TimePickerMenu } from "./TimePickerMenu";
import { cancelScheduled, fetchScheduled, formatWhen, scheduleMessage, type ScheduledItem } from "./wireExtras";
import { toast } from "@/hooks/use-toast";
const QUICK_EMOJI = ["😀", "😂", "👍", "🙏", "🎉", "👀", "🚀", "❤️", "✅", "🔥", "😅", "🤔"];

// Per-conversation draft text, kept OUTSIDE React state entirely — plain,
// synchronous, module-level. ConversationView doesn't unmount on a route
// param change (same component, React Router just re-renders it), so
// without this a draft could leak from one conversation into the next;
// with it, each conversation keeps exactly what was typed, restored on
// return, at zero re-render cost to type into.
const drafts = new Map<string, string>();

export function Composer({
  conversationId,
  parentMessageId,
  placeholder,
  compact,
  onSent,
}: {
  conversationId: string;
  parentMessageId?: string;
  placeholder?: string;
  compact?: boolean;
  onSent?: () => void;
}) {
  const members = usePmxStore((s) => s.members);
  const projectId = usePmxStore((s) => s.projectId);
  const [userGroups, setUserGroups] = useState<WireUserGroup[]>([]);
  const [text, setText] = useState(() => drafts.get(conversationId) || "");
  const [upload, setUpload] = useState<{ file: File; progress: number; attachment?: WireAttachmentRef; error?: string } | null>(null);
  const [mentionIds, setMentionIds] = useState<string[]>([]);
  const [plusOpen, setPlusOpen] = useState(false);
  const [sharePicker, setSharePicker] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  // ":roc" → emoji suggestions; activeIndex drives ↑/↓/Enter/Tab in either picker.
  const [emojiQuery, setEmojiQuery] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  // Scheduled send: the time menu beside Send, and this person's pending
  // scheduled messages for this conversation.
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduled, setScheduled] = useState<ScheduledItem[]>([]);
  const [scheduledOpen, setScheduledOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchScheduled(conversationId).then((json) => {
      if (alive && json?.success) setScheduled(json.data.filter((i: ScheduledItem) => (i.parentMessageId || undefined) === parentMessageId));
    }).catch(() => {});
    return () => { alive = false; };
  }, [conversationId, parentMessageId]);
  // Drop entries once their time passes (the worker posts them).
  useEffect(() => {
    if (!scheduled.length) return;
    const t = window.setInterval(() => setScheduled((list) => list.filter((i) => new Date(i.sendAt).getTime() > Date.now())), 15_000);
    return () => window.clearInterval(t);
  }, [scheduled.length]);

  const scheduleSend = async (at: Date) => {
    setScheduleOpen(false);
    const body = replaceShortcodes(text.trim());
    if (!body) return;
    const json = await scheduleMessage(conversationId, { body, sendAt: at.toISOString(), mentions: mentionIds, parentMessageId }).catch(() => null);
    if (!json?.success) {
      toast({ variant: "destructive", title: "Couldn't schedule", description: json?.error || "Try again." });
      return;
    }
    setText("");
    drafts.delete(conversationId);
    setMentionIds([]);
    setScheduled((list) => [...list, json.data].sort((a, b) => +new Date(a.sendAt) - +new Date(b.sendAt)));
    toast({ title: `Scheduled for ${formatWhen(json.data.sendAt)}`, description: "It sends even if you close STAROX." });
  };
  const cancelOne = async (item: ScheduledItem) => {
    setScheduled((list) => list.filter((i) => i._id !== item._id));
    const json = await cancelScheduled(item._id).catch(() => null);
    if (json?.success) {
      // Put the text back so it can be edited or sent now.
      if (!text.trim()) setText(item.body);
    } else {
      toast({ variant: "destructive", title: "Already sent or cancelled" });
    }
  };
  const emojiRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef<number>(0);

  const reportTyping = (isTyping: boolean) => {
    useWireStore.getState().sendTyping(conversationId, isTyping);
  };

  useEffect(() => {
    if (!projectId) return;
    fetchUserGroups(projectId).then((res) => {
      if (res.success && Array.isArray(res.data)) setUserGroups(res.data);
    }).catch(() => {});
  }, [projectId]);

  // Restore this conversation's draft whenever we're pointed at a different
  // one — the textarea's own local state is otherwise conversation-agnostic.
  useEffect(() => {
    setText(drafts.get(conversationId) || "");
    setUpload(null);
    setMentionIds([]);
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      reportTyping(false);
    };
  }, [conversationId]);

  useEffect(() => {
    if (!plusOpen) return;
    const onClick = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setPlusOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [plusOpen]);

  useEffect(() => {
    if (!emojiOpen) return;
    const onClick = (e: MouseEvent) => { if (emojiRef.current && !emojiRef.current.contains(e.target as Node)) setEmojiOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [emojiOpen]);

  const uploading = !!upload && !upload.attachment && !upload.error;

  const send = async () => {
    if ((!text.trim() && !upload?.attachment) || uploading) return;
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    reportTyping(false);
    const body = replaceShortcodes(text.trim());
    setEmojiQuery(null);
    // `/meet [title]` — start an instant (Jitsi) room and drop its join card
    // here. The server posts the card, so nothing else is sent.
    const meet = /^\/meet(?:\s+(.*))?$/i.exec(body);
    if (meet && !upload) {
      const projectId = usePmxStore.getState().projectId;
      const selfId = (window as any).Clerk?.user?.id;
      setText("");
      drafts.delete(conversationId);
      onSent?.();
      const json = await createMeeting(projectId, {
        title: meet[1]?.trim() || "Quick sync",
        provider: "jitsi",
        startAt: new Date().toISOString(),
        durationMin: 30,
        attendeeIds: selfId ? [selfId] : [],
        shareToConversationId: conversationId,
      }).catch(() => null);
      if (!json?.success) setText(body);
      return;
    }
    const attachment = upload?.attachment;
    setText("");
    drafts.delete(conversationId);
    setUpload(null);
    setMentionIds([]);
    onSent?.();
    await useWireStore.getState().send({ conversationId, body, mentions: mentionIds, parentMessageId, attachment });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const emojiList = emojiQuery !== null ? searchShortcodes(emojiQuery) : [];
    const listLen = emojiList.length || (mentionQuery !== null ? allMentionCandidates.length : 0);
    if (listLen > 0) {
      if (e.key === "ArrowDown") { e.preventDefault(); setActiveIndex((i) => (i + 1) % listLen); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setActiveIndex((i) => (i - 1 + listLen) % listLen); return; }
      if (e.key === "Escape") { e.preventDefault(); setEmojiQuery(null); setMentionQuery(null); return; }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const idx = Math.min(activeIndex, listLen - 1);
        if (emojiList.length) pickEmojiCode(emojiList[idx].emoji);
        else {
          const c = allMentionCandidates[idx];
          if (c.type === "user") pickMention(c.userId!, c.token);
          else pickSpecialMention(c.token);
        }
        return;
      }
    } else if (mentionQuery !== null && e.key === "Escape") {
      setMentionQuery(null);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") { e.preventDefault(); wrapSelection("**"); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i") { e.preventDefault(); wrapSelection("*"); return; }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const onChange = (value: string) => {
    setText(value);
    drafts.set(conversationId, value);
    const cursor = inputRef.current?.selectionStart ?? value.length;
    const upToCursor = value.slice(0, cursor);
    const match = upToCursor.match(/@([\w\s]{0,20})$/);
    setMentionQuery(match ? match[1] : null);
    const emojiMatch = upToCursor.match(/(?:^|\s):([a-z0-9_+-]{2,30})$/i);
    setEmojiQuery(emojiMatch ? emojiMatch[1] : null);
    setActiveIndex(0);

    const now = Date.now();
    if (value.trim().length > 0) {
      if (now - lastTypingSentRef.current > 2000) {
        lastTypingSentRef.current = now;
        reportTyping(true);
      }
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        reportTyping(false);
      }, 3000);
    } else {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      reportTyping(false);
    }
  };

  const pickMention = (userId: string, name: string) => {
    const cursor = inputRef.current?.selectionStart ?? text.length;
    const upToCursor = text.slice(0, cursor);
    const replaced = upToCursor.replace(/@([\w\s]{0,20})$/, `@${name} `);
    const next = replaced + text.slice(cursor);
    setText(next);
    drafts.set(conversationId, next);
    setMentionIds((prev) => Array.from(new Set([...prev, userId])));
    setMentionQuery(null);
    inputRef.current?.focus();
  };

  const pickSpecialMention = (token: string) => {
    const cursor = inputRef.current?.selectionStart ?? text.length;
    const upToCursor = text.slice(0, cursor);
    const replaced = upToCursor.replace(/@([\w\s]{0,20})$/, `@${token} `);
    const next = replaced + text.slice(cursor);
    setText(next);
    drafts.set(conversationId, next);
    setMentionQuery(null);
    inputRef.current?.focus();
  };

  const addLink = async () => {
    setPlusOpen(false);
    const url = (await promptDialog({ title: "Add a link", placeholder: "https://…", confirmLabel: "Add" }))?.trim();
    if (url) onChange(text ? `${text} ${url}` : url);
  };

  // Wraps the current selection (or inserts an empty pair at the cursor) in
  // markdown-lite syntax — MessageBody renders **bold**/*italic*/`code`
  // back out, so this stays a plain-text round trip, never a rich editor.
  const wrapSelection = (marker: string) => {
    const el = inputRef.current;
    if (!el) return;
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = `${text.slice(0, start)}${marker}${text.slice(start, end)}${marker}${text.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + marker.length, end + marker.length);
    });
  };

  // Replace the ":partial" before the cursor with the picked emoji.
  const pickEmojiCode = (emoji: string) => {
    const el = inputRef.current;
    const cursor = el?.selectionStart ?? text.length;
    const before = text.slice(0, cursor).replace(/:([a-z0-9_+-]{2,30})$/i, `${emoji} `);
    const next = before + text.slice(cursor);
    setText(next);
    drafts.set(conversationId, next);
    setEmojiQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };

  const insertEmoji = (emoji: string) => {
    const el = inputRef.current;
    const cursor = el?.selectionStart ?? text.length;
    const next = `${text.slice(0, cursor)}${emoji}${text.slice(cursor)}`;
    onChange(next);
    setEmojiOpen(false);
    requestAnimationFrame(() => el?.focus());
  };

  // Upload starts the instant a file is picked, not when Send is clicked —
  // the composer stays fully usable (typing, other sends) the whole time;
  // only *this* message's Send is briefly gated on the upload finishing.
  const onFilePicked = async (file: File) => {
    setUpload({ file, progress: 0 });
    const result = await uploadAttachment(conversationId, file, (progress) => setUpload((prev) => (prev?.file === file ? { ...prev, progress } : prev)));
    setUpload((prev) => (prev?.file === file ? { ...prev, attachment: result.data, error: result.success ? undefined : result.error || "Upload failed" } : prev));
  };

  const q = (mentionQuery || "").trim().toLowerCase();
  const specialCandidates = mentionQuery !== null ? [
    { id: "channel", type: "special" as const, token: "channel", label: "@channel", desc: "Notify all channel members" },
    { id: "here", type: "special" as const, token: "here", label: "@here", desc: "Notify online members" },
  ].filter((s) => !q || s.token.includes(q)) : [];

  const groupCandidates = mentionQuery !== null ? userGroups
    .filter((g) => !q || g.handle.includes(q) || g.name.toLowerCase().includes(q))
    .slice(0, 3)
    .map((g) => ({
      id: `group-${g._id || g.handle}`,
      type: "group" as const,
      token: g.handle,
      label: `@${g.handle}`,
      desc: `${g.name} (${g.memberIds.length} members)`,
    })) : [];

  const userCandidates = mentionQuery !== null ? members
    .filter((m) => !q || m.name.toLowerCase().includes(q))
    .slice(0, 5)
    .map((m) => ({
      id: m.userId,
      type: "user" as const,
      userId: m.userId,
      token: m.name,
      label: m.name,
      desc: undefined,
    })) : [];

  const allMentionCandidates = [...specialCandidates, ...groupCandidates, ...userCandidates];
  const emojiSuggestions = emojiQuery !== null ? searchShortcodes(emojiQuery) : [];

  return (
    <div className={compact ? "p-2" : "px-4 pb-4 pt-1"}>
      {scheduled.length > 0 && (
        <div className="mb-1.5">
          <button onClick={() => setScheduledOpen((o) => !o)} className="inline-flex items-center gap-1.5 rounded-full border border-border/50 px-2.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground hover:border-border transition-colors">
            <Clock className="h-3 w-3 text-sky-400" />
            {scheduled.length === 1 ? `1 scheduled message · ${formatWhen(scheduled[0].sendAt)}` : `${scheduled.length} scheduled messages`}
          </button>
          {scheduledOpen && (
            <div className="mt-1.5 space-y-1 rounded-lg border border-border/50 bg-card/30 p-1.5">
              {scheduled.map((i) => (
                <div key={i._id} className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-muted/30">
                  <span className="shrink-0 text-[10.5px] text-sky-400">{formatWhen(i.sendAt)}</span>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-foreground/85">{i.body}</span>
                  <button onClick={() => cancelOne(i)} title="Cancel and move back to the message box" className="shrink-0 text-[11px] text-muted-foreground hover:text-red-400">Cancel</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {upload && (
        <div className="mb-1.5 flex items-center gap-2 rounded-lg border border-border/40 bg-card/20 px-2.5 py-1.5 w-fit">
          {uploading ? <Loader2 className="h-3.5 w-3.5 text-muted-foreground/60 animate-spin" /> : <Paperclip className="h-3.5 w-3.5 text-muted-foreground/60" />}
          <span className="text-[11.5px] text-foreground/80 truncate max-w-[180px]">{upload.file.name}</span>
          <span className="text-[10.5px] text-muted-foreground/60 shrink-0">{upload.error ? "Failed" : uploading ? `Uploading… ${upload.progress}%` : "Ready"}</span>
          <button onClick={() => setUpload(null)} aria-label="Remove attachment" className="text-muted-foreground/50 hover:text-red-400 transition-colors">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <div className="relative rounded-xl border border-border bg-card focus-within:border-primary/60 transition-colors">
        {emojiSuggestions.length > 0 && (
          <div role="listbox" aria-label="Emoji suggestions" className="absolute bottom-full left-2 mb-1 w-64 rounded-lg border border-border bg-popover shadow-xl py-1 z-20 max-h-64 overflow-y-auto">
            <p className="px-2.5 pb-1 pt-0.5 text-[10px] uppercase tracking-wide text-muted-foreground/70">Emoji matching :{emojiQuery}</p>
            {emojiSuggestions.map((s, i) => (
              <button
                key={s.code}
                role="option"
                aria-selected={i === activeIndex}
                onMouseDown={(e) => { e.preventDefault(); pickEmojiCode(s.emoji); }}
                onMouseEnter={() => setActiveIndex(i)}
                className={`flex w-full items-center gap-2 px-2.5 py-1 text-[12px] text-popover-foreground transition-colors text-left ${i === activeIndex ? "bg-muted/50" : "hover:bg-muted/30"}`}
              >
                <span className="text-[16px] leading-none w-5 text-center">{s.emoji}</span>
                <span className="text-muted-foreground">:{s.code}:</span>
              </button>
            ))}
          </div>
        )}
        {emojiSuggestions.length === 0 && allMentionCandidates.length > 0 && (
          <div className="absolute bottom-full left-2 mb-1 w-64 rounded-lg border border-border bg-popover shadow-xl py-1 z-20 max-h-56 overflow-y-auto">
            {allMentionCandidates.map((c, i) => (
              <button
                key={c.id}
                onMouseEnter={() => setActiveIndex(i)}
                onClick={() => {
                  if (c.type === "user") pickMention(c.userId!, c.token);
                  else pickSpecialMention(c.token);
                }}
                className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-[12px] text-popover-foreground transition-colors text-left ${i === activeIndex ? "bg-muted/50" : "hover:bg-muted/40"}`}
              >
                {c.type === "special" ? (
                  <span className="h-5 w-5 rounded-md bg-amber-500/20 text-amber-400 flex items-center justify-center text-[10px] font-bold shrink-0">@</span>
                ) : c.type === "group" ? (
                  <span className="h-5 w-5 rounded-md bg-sky-500/20 text-sky-400 flex items-center justify-center text-[10px] font-bold shrink-0">#</span>
                ) : (
                  <span className="h-5 w-5 rounded-full bg-muted/40 flex items-center justify-center text-[9px] font-semibold shrink-0">{c.label[0]?.toUpperCase()}</span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-foreground">{c.label}</span>
                    {c.type === "group" && <span className="text-[9.5px] uppercase tracking-wide text-sky-400/80 px-1 py-0.2 bg-sky-500/10 rounded">group</span>}
                  </div>
                  {c.desc && <p className="text-[10px] text-muted-foreground truncate">{c.desc}</p>}
                </div>
              </button>
            ))}
          </div>
        )}
        <textarea
          id={compact ? undefined : "wire-composer-input"}
          ref={inputRef}
          value={text}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder || "Type a message..."}
          rows={compact ? 1 : 2}
          aria-label="Message"
          className="w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-[14px] text-foreground placeholder:text-muted-foreground outline-none"
        />
        <div className="flex items-center justify-between px-2 pb-2">
          <div className="flex items-center gap-0.5">
            <div className="relative" ref={menuRef}>
              <button onClick={() => setPlusOpen((o) => !o)} aria-label="More actions" aria-haspopup="menu" aria-expanded={plusOpen}
                className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50">
                <Plus className="h-4 w-4" />
              </button>
              {plusOpen && (
                <div role="menu" className="absolute bottom-full left-0 mb-1 w-52 rounded-lg border border-border bg-popover shadow-xl py-1 z-20">
                  <button onClick={() => { fileRef.current?.click(); setPlusOpen(false); }} className="flex w-full items-center gap-2 px-3 py-2 text-[13px] text-popover-foreground hover:bg-muted/60 transition-colors">
                    <Paperclip className="h-4 w-4 text-muted-foreground" /> Attach file
                  </button>
                  <button onClick={() => { setSharePicker(true); setPlusOpen(false); }} className="flex w-full items-center gap-2 px-3 py-2 text-[13px] text-popover-foreground hover:bg-muted/60 transition-colors">
                    <Share2 className="h-4 w-4 text-muted-foreground" /> Share STAROX item
                  </button>
                  <button onClick={addLink} className="flex w-full items-center gap-2 px-3 py-2 text-[13px] text-popover-foreground hover:bg-muted/60 transition-colors">
                    <Link2 className="h-4 w-4 text-muted-foreground" /> Add link
                  </button>
                </div>
              )}
            </div>
            <input ref={fileRef} type="file" className="hidden" onChange={(e) => e.target.files?.[0] && onFilePicked(e.target.files[0])} aria-label="Attach file" />
            {!compact && (
              <>
                <div className="h-3.5 w-px bg-border/50 mx-0.5" />
                <button onClick={() => wrapSelection("**")} title="Bold (Ctrl+B)" aria-label="Bold"
                  className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50">
                  <Bold className="h-3.5 w-3.5" />
                </button>
                <button onClick={() => wrapSelection("*")} title="Italic (Ctrl+I)" aria-label="Italic"
                  className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50">
                  <Italic className="h-3.5 w-3.5" />
                </button>
                <button onClick={() => wrapSelection("`")} title="Code" aria-label="Code"
                  className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50">
                  <Code className="h-3.5 w-3.5" />
                </button>
                <div className="relative" ref={emojiRef}>
                  <button onClick={() => setEmojiOpen((o) => !o)} title="Emoji" aria-label="Emoji" aria-haspopup="menu" aria-expanded={emojiOpen}
                    className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50">
                    <SmilePlus className="h-3.5 w-3.5" />
                  </button>
                  {emojiOpen && (
                    <div className="absolute bottom-full left-0 mb-1 grid grid-cols-6 gap-0.5 rounded-lg border border-border bg-popover shadow-xl p-1.5 z-20 w-52">
                      {QUICK_EMOJI.map((e) => (
                        <button key={e} onClick={() => insertEmoji(e)} className="text-base p-1 rounded hover:bg-muted/40 transition-colors">{e}</button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
          <div className="flex items-center gap-1">
          <div className="relative">
            <button
              onClick={() => setScheduleOpen((o) => !o)}
              disabled={!text.trim() || !!upload}
              title={upload ? "Attachments can't be scheduled yet" : "Schedule this message"}
              aria-label="Schedule message"
              className="flex items-center rounded-lg p-2 text-muted-foreground hover:text-foreground hover:bg-muted/30 disabled:opacity-40 transition-colors"
            >
              <Clock className="h-3.5 w-3.5" />
            </button>
            {scheduleOpen && (
              <TimePickerMenu className="absolute bottom-full right-0 mb-1" title="Send later" onPick={scheduleSend} />
            )}
          </div>
          <button onClick={send} disabled={(!text.trim() && !upload?.attachment) || uploading} aria-label="Send message"
            className="flex items-center gap-1.5 rounded-lg bg-primary hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground px-3 py-1.5 text-[13px] font-semibold text-primary-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
            Send <ArrowUp className="h-3.5 w-3.5" />
          </button>
          </div>
        </div>
      </div>
      {sharePicker && (
        <ShareStaroxItemPicker
          onClose={() => setSharePicker(false)}
          onShare={async (sharedRef) => {
            setSharePicker(false);
            onSent?.();
            await useWireStore.getState().send({ conversationId, body: "", parentMessageId, sharedRef });
          }}
        />
      )}
    </div>
  );
}
