import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  Video, Plus, Zap, Clock, Users, Copy, Check, Share2, Trash2, X, ExternalLink, Loader2, CalendarDays, ArrowUpRight, Hash, Radio,
} from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { GoogleMeetIcon, ZoomIcon, TeamsIcon, JitsiIcon } from "@/components/pmx/connectorIcons";
import { useWireStore } from "./wireStore";
import { confirmDialog } from "@/lib/dialogs";
import {
  fetchMeetings, createMeeting, deleteMeeting, shareMeeting,
  type WireMeeting, type MeetingProvider, type CreateMeetingPayload,
} from "./api";

// ── Providers ───────────────────────────────────────────────────────────────

const PROVIDERS: {
  id: MeetingProvider;
  label: string;
  icon: () => JSX.Element;
  /** Where the user creates a room themselves; absent = STAROX generates it. */
  createUrl?: string;
  blurb: string;
}[] = [
  { id: "jitsi", label: "Jitsi", icon: JitsiIcon, blurb: "Instant link, no account needed" },
  { id: "google_meet", label: "Google Meet", icon: GoogleMeetIcon, createUrl: "https://meet.google.com/new", blurb: "Create in Meet, paste the link" },
  { id: "zoom", label: "Zoom", icon: ZoomIcon, createUrl: "https://zoom.us/meeting/schedule", blurb: "Schedule in Zoom, paste the link" },
  { id: "teams", label: "Teams", icon: TeamsIcon, createUrl: "https://teams.microsoft.com/l/meeting/new", blurb: "Create in Teams, paste the link" },
];
const providerMeta = (id: MeetingProvider) => PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];

// ── Time helpers ────────────────────────────────────────────────────────────

const endOf = (m: WireMeeting) => new Date(new Date(m.startAt).getTime() + m.durationMin * 60000);
const isLive = (m: WireMeeting, now: number) => new Date(m.startAt).getTime() <= now && endOf(m).getTime() > now;
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const fmtTime = (d: Date | string) => new Date(d).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function dayLabel(d: Date) {
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (sameDay(d, now)) return "Today";
  if (sameDay(d, tomorrow)) return "Tomorrow";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}
function countdown(ms: number) {
  if (ms <= 0) return "now";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${String(s % 60).padStart(2, "0")}s`;
}
const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

// ── Small pieces ────────────────────────────────────────────────────────────

function Avatar({ name, avatar, size = 28, className }: { name?: string; avatar?: string; size?: number; className?: string }) {
  return avatar ? (
    <img src={avatar} alt={name || ""} style={{ width: size, height: size }} className={cn("rounded-full object-cover ring-2 ring-background", className)} />
  ) : (
    <span
      style={{ width: size, height: size, fontSize: size * 0.4 }}
      className={cn("rounded-full ring-2 ring-background bg-gradient-to-br from-sky-500/60 to-indigo-500/60 text-white font-semibold flex items-center justify-center", className)}
    >
      {(name || "?")[0]?.toUpperCase()}
    </span>
  );
}

/** Countdown ring: fills over the last hour before a meeting starts, full
 *  and pulsing once it is live. */
function CountdownRing({ msUntil, live }: { msUntil: number; live: boolean }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const pct = live ? 1 : Math.max(0, Math.min(1, 1 - msUntil / 3600000));
  return (
    <div className="relative h-28 w-28 shrink-0">
      <svg viewBox="0 0 100 100" className="h-28 w-28 -rotate-90">
        <defs>
          <linearGradient id="mtgRing" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#818cf8" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="6" className="stroke-border/40" />
        <circle
          cx="50" cy="50" r={r} fill="none" strokeWidth="6" strokeLinecap="round" stroke="url(#mtgRing)"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)} className="transition-[stroke-dashoffset] duration-1000"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {live ? (
          <>
            <span className="text-[11px] font-bold tracking-[0.2em] text-red-400 animate-pulse">LIVE</span>
            <span className="text-[10px] text-muted-foreground mt-0.5">in progress</span>
          </>
        ) : (
          <>
            <span className="text-[15px] font-bold text-foreground tabular-nums leading-none">{countdown(msUntil)}</span>
            <span className="text-[9.5px] uppercase tracking-wider text-muted-foreground mt-1">until start</span>
          </>
        )}
      </div>
    </div>
  );
}

/** Attendee avatars — a stack normally, a slow orbit while the call is live. */
function AttendeeCloud({ people, live }: { people: { userId: string; name: string; avatar?: string }[]; live: boolean }) {
  const reduce = useReducedMotion();
  const shown = people.slice(0, 6);
  if (!shown.length) return <span className="text-[11px] text-muted-foreground">No attendees yet</span>;
  if (!live || reduce) {
    return (
      <div className="flex items-center">
        <div className="flex -space-x-2">
          {shown.map((p) => <Avatar key={p.userId} name={p.name} avatar={p.avatar} />)}
        </div>
        {people.length > shown.length && <span className="ml-2 text-[11px] text-muted-foreground">+{people.length - shown.length}</span>}
      </div>
    );
  }
  return (
    <motion.div className="relative h-20 w-20" animate={{ rotate: 360 }} transition={{ duration: 24, repeat: Infinity, ease: "linear" }}>
      {shown.map((p, i) => {
        const a = (i / shown.length) * Math.PI * 2;
        return (
          <motion.div
            key={p.userId}
            className="absolute"
            style={{ left: 40 + Math.cos(a) * 30 - 12, top: 40 + Math.sin(a) * 30 - 12 }}
            animate={{ rotate: -360 }}
            transition={{ duration: 24, repeat: Infinity, ease: "linear" }}
          >
            <Avatar name={p.name} avatar={p.avatar} size={24} />
          </motion.div>
        );
      })}
      <span className="absolute inset-0 m-auto h-3 w-3 rounded-full bg-red-400 shadow-[0_0_16px_4px_rgba(248,113,113,0.5)] animate-pulse" />
    </motion.div>
  );
}

// ── Day river ───────────────────────────────────────────────────────────────

function DayRiver({ meetings, now, onSelect, selectedId }: { meetings: WireMeeting[]; now: number; onSelect: (m: WireMeeting) => void; selectedId?: string }) {
  const reduce = useReducedMotion();
  const today = new Date(now);
  const todays = meetings.filter((m) => sameDay(new Date(m.startAt), today));
  // Window: 8:00–20:00, stretched to cover anything scheduled outside it —
  // and the current hour, so the now-line is never off the edge.
  let startH = Math.min(8, today.getHours());
  let endH = Math.max(20, today.getHours() + 1);
  for (const m of todays) {
    startH = Math.min(startH, new Date(m.startAt).getHours());
    endH = Math.max(endH, Math.ceil(endOf(m).getHours() + endOf(m).getMinutes() / 60));
  }
  endH = Math.min(24, Math.max(endH, startH + 4));
  const span = (endH - startH) * 60;
  const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), startH).getTime();
  const pos = (t: number) => ((t - dayStart) / 60000 / span) * 100;
  const nowPct = pos(now);
  const hours = Array.from({ length: endH - startH + 1 }, (_, i) => startH + i);

  return (
    <div className="relative rounded-2xl border border-border/30 bg-card/20 px-4 pt-4 pb-3 overflow-hidden">
      <div className="flex items-baseline justify-between mb-3">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">Today's river</p>
        <p className="text-[10.5px] text-muted-foreground/70">{todays.length ? `${todays.length} meeting${todays.length === 1 ? "" : "s"} today` : "Nothing scheduled today"}</p>
      </div>
      <div className="relative h-16">
        {/* hour ticks */}
        {hours.map((h) => (
          <div key={h} className="absolute top-0 bottom-4 border-l border-border/25" style={{ left: `${pos(dayStart + (h - startH) * 3600000)}%` }}>
            <span className="absolute bottom-[-16px] -translate-x-1/2 text-[9.5px] text-muted-foreground/60 tabular-nums">
              {new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric" })}
            </span>
          </div>
        ))}
        {/* flowing base line */}
        <div className="absolute left-0 right-0 top-[26px] h-px bg-gradient-to-r from-transparent via-sky-500/30 to-transparent" />
        {/* meetings */}
        {todays.map((m) => {
          const left = Math.max(0, pos(new Date(m.startAt).getTime()));
          const width = Math.max(2.5, pos(endOf(m).getTime()) - left);
          const live = isLive(m, now);
          const past = endOf(m).getTime() < now;
          return (
            <button
              key={m._id}
              onClick={() => onSelect(m)}
              title={`${m.title} · ${fmtTime(m.startAt)}`}
              style={{ left: `${left}%`, width: `${width}%` }}
              className={cn(
                "absolute top-[14px] h-6 rounded-full px-2 text-left text-[10.5px] font-medium truncate transition-all",
                live
                  ? "bg-gradient-to-r from-red-500/80 to-pink-500/70 text-white shadow-[0_0_18px_rgba(248,113,113,0.55)]"
                  : past
                    ? "bg-muted/40 text-muted-foreground/70"
                    : "bg-gradient-to-r from-sky-500/70 to-indigo-500/60 text-white shadow-[0_0_14px_rgba(56,189,248,0.35)] hover:shadow-[0_0_22px_rgba(56,189,248,0.6)]",
                selectedId === m._id && "ring-2 ring-foreground/70"
              )}
            >
              {m.title}
            </button>
          );
        })}
        {/* now line */}
        {nowPct >= 0 && nowPct <= 100 && (
          <div className="absolute top-0 bottom-4 w-px bg-red-400" style={{ left: `${nowPct}%` }}>
            {!reduce && (
              <motion.span
                className="absolute -top-1 -left-[5px] h-2.5 w-2.5 rounded-full bg-red-400"
                animate={{ boxShadow: ["0 0 0 0 rgba(248,113,113,0.6)", "0 0 0 8px rgba(248,113,113,0)"] }}
                transition={{ duration: 1.8, repeat: Infinity }}
              />
            )}
            {reduce && <span className="absolute -top-1 -left-[5px] h-2.5 w-2.5 rounded-full bg-red-400" />}
          </div>
        )}
      </div>
      <div className="h-4" />
    </div>
  );
}

// ── Schedule modal ──────────────────────────────────────────────────────────

function ScheduleModal({ onClose, onCreated }: { onClose: () => void; onCreated: (m: WireMeeting) => void }) {
  const projectId = usePmxStore((s) => s.projectId);
  const members = usePmxStore((s) => s.members);
  const channels = useWireStore((s) => s.conversations).filter((c) => c.type === "channel");
  const selfId = (window as any).Clerk?.user?.id as string | undefined;
  const { toast } = useToast();

  const soon = new Date(Math.ceil(Date.now() / (15 * 60000)) * 15 * 60000);
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState(toLocalInput(soon));
  const [duration, setDuration] = useState(30);
  const [provider, setProvider] = useState<MeetingProvider>("jitsi");
  const [joinUrl, setJoinUrl] = useState("");
  const [attendees, setAttendees] = useState<string[]>(selfId ? [selfId] : []);
  const [shareTo, setShareTo] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const meta = providerMeta(provider);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async () => {
    if (!projectId || saving) return;
    if (meta.createUrl && !joinUrl.trim()) {
      toast({ variant: "destructive", title: `Paste the ${meta.label} link`, description: `Create the room in ${meta.label} first, then paste its link.` });
      return;
    }
    setSaving(true);
    const payload: CreateMeetingPayload = {
      title: title.trim() || "Quick sync",
      provider,
      startAt: new Date(when).toISOString(),
      durationMin: duration,
      attendeeIds: attendees,
      joinUrl: joinUrl.trim() || undefined,
      description: description.trim() || undefined,
      shareToConversationId: shareTo || undefined,
    };
    const json = await createMeeting(projectId, payload).catch(() => null);
    setSaving(false);
    if (!json?.success) {
      toast({ variant: "destructive", title: "Couldn't schedule", description: json?.error || "Please try again." });
      return;
    }
    onCreated(json.data);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-border bg-card shadow-2xl"
      >
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/70 to-transparent" />
        <div className="flex items-start justify-between gap-3 px-6 pt-5">
          <div>
            <h2 className="text-[16px] font-bold text-foreground">Schedule a meeting</h2>
            <p className="text-[11.5px] text-muted-foreground mt-0.5">Attendees get a notification; share it to a channel to drop a join card in Wire.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/40">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-5">
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What's this about? e.g. Design review — onboarding v2"
            className="w-full bg-transparent text-[18px] font-semibold text-foreground placeholder:text-muted-foreground/40 outline-none border-b border-border/40 focus:border-sky-500/60 pb-2 transition-colors"
          />

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">When</span>
              <input
                type="datetime-local"
                value={when}
                onChange={(e) => setWhen(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-border/50 bg-background/60 px-3 py-2 text-[12.5px] text-foreground outline-none focus:border-sky-500/50 [color-scheme:dark]"
              />
            </label>
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">Length</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {[15, 30, 45, 60, 90].map((d) => (
                  <button
                    key={d}
                    onClick={() => setDuration(d)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors",
                      duration === d ? "border-sky-500/50 bg-sky-500/15 text-sky-300" : "border-border/50 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {d}m
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <span className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">Where</span>
            <div className="mt-1.5 grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PROVIDERS.map((p) => {
                const Icon = p.icon;
                const active = provider === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => setProvider(p.id)}
                    className={cn(
                      "group relative flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 transition-all",
                      active ? "border-sky-500/60 bg-sky-500/10 shadow-[0_0_24px_-6px_rgba(56,189,248,0.6)]" : "border-border/40 hover:border-border hover:-translate-y-0.5"
                    )}
                  >
                    <span className="[&>svg]:h-9 [&>svg]:w-9"><Icon /></span>
                    <span className="text-[11.5px] font-semibold text-foreground">{p.label}</span>
                    {active && <Check className="absolute top-1.5 right-1.5 h-3.5 w-3.5 text-sky-400" />}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">{meta.blurb}</p>
            {meta.createUrl && (
              <div className="mt-2 flex gap-2">
                <input
                  value={joinUrl}
                  onChange={(e) => setJoinUrl(e.target.value)}
                  placeholder={`Paste ${meta.label} link`}
                  className="flex-1 rounded-lg border border-border/50 bg-background/60 px-3 py-2 text-[12px] text-foreground outline-none focus:border-sky-500/50"
                />
                <a
                  href={meta.createUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-border/50 px-3 py-2 text-[11.5px] font-medium text-foreground hover:bg-muted/30"
                >
                  Create in {meta.label} <ArrowUpRight className="h-3 w-3" />
                </a>
              </div>
            )}
          </div>

          <div>
            <span className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">Who</span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {members.map((m) => {
                const on = attendees.includes(m.userId);
                return (
                  <button
                    key={m.userId}
                    onClick={() => setAttendees((a) => (on ? a.filter((x) => x !== m.userId) : [...a, m.userId]))}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-[11.5px] transition-colors",
                      on ? "border-sky-500/50 bg-sky-500/10 text-foreground" : "border-border/40 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Avatar name={m.name} avatar={m.avatar} size={20} className="ring-0" />
                    {m.userId === selfId ? "You" : m.name}
                  </button>
                );
              })}
              {!members.length && <span className="text-[11px] text-muted-foreground">No workspace members loaded.</span>}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">Share to channel</span>
              <select
                value={shareTo}
                onChange={(e) => setShareTo(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-border/50 bg-background/60 px-3 py-2 text-[12px] text-foreground outline-none focus:border-sky-500/50"
              >
                <option value="">Don't post</option>
                {channels.map((c) => (
                  <option key={c._id} value={c._id}>#{c.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">Agenda (optional)</span>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Decide scope for v2"
                className="mt-1.5 w-full rounded-lg border border-border/50 bg-background/60 px-3 py-2 text-[12px] text-foreground outline-none focus:border-sky-500/50"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border/40 px-6 py-3.5">
          <button onClick={onClose} className="rounded-lg px-3 py-2 text-[12px] font-medium text-muted-foreground hover:text-foreground">Cancel</button>
          <button
            onClick={submit}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 px-4 py-2 text-[12px] font-semibold text-black transition-colors"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarDays className="h-3.5 w-3.5" />} Schedule
          </button>
        </div>
      </motion.div>
    </div>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────

/**
 * Wire › Meetings.
 *
 * Built around time rather than a list: the next meeting is the hero with a
 * live countdown ring, today is a "river" with a moving now-line, and
 * everything else stacks by day below. Instant meetings are Jitsi rooms
 * (real, account-free links); Meet/Zoom/Teams rooms are created in the
 * provider and pasted — see routes/meetings.ts for why nothing is faked.
 */
export default function WireMeetings() {
  const projectId = usePmxStore((s) => s.projectId);
  const members = usePmxStore((s) => s.members);
  const channels = useWireStore((s) => s.conversations).filter((c) => c.type === "channel");
  const { toast } = useToast();
  const reduce = useReducedMotion();
  const now = useNow(1000);
  const [searchParams, setSearchParams] = useSearchParams();

  const [meetings, setMeetings] = useState<WireMeeting[] | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [instantBusy, setInstantBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get("open"));
  const [copied, setCopied] = useState(false);
  const [shareTarget, setShareTarget] = useState("");

  const load = async () => {
    if (!projectId) return;
    const json = await fetchMeetings(projectId).catch(() => null);
    setMeetings(json?.success ? json.data : []);
  };
  useEffect(() => {
    setMeetings(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    const open = searchParams.get("open");
    if (open) setSelectedId(open);
  }, [searchParams]);

  const memberById = useMemo(() => new Map(members.map((m) => [m.userId, m])), [members]);
  const peopleOf = (m: WireMeeting) => m.attendeeIds.map((id) => ({ userId: id, name: memberById.get(id)?.name || "Guest", avatar: memberById.get(id)?.avatar }));

  const list = meetings || [];
  const live = list.filter((m) => isLive(m, now));
  const upcoming = list.filter((m) => new Date(m.startAt).getTime() > now);
  const past = list.filter((m) => endOf(m).getTime() <= now).reverse();
  const hero = live[0] || upcoming[0] || null;
  const selected = list.find((m) => m._id === selectedId) || null;
  const selectedMissing = !!selectedId && meetings !== null && !selected;

  const grouped = useMemo(() => {
    const g: { label: string; items: WireMeeting[] }[] = [];
    for (const m of upcoming) {
      const label = dayLabel(new Date(m.startAt));
      const found = g.find((x) => x.label === label);
      if (found) found.items.push(m);
      else g.push({ label, items: [m] });
    }
    return g;
  }, [upcoming]);

  const select = (m: WireMeeting | null) => {
    setSelectedId(m?._id || null);
    setCopied(false);
    setShareTarget("");
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (m) next.set("open", m._id);
      else next.delete("open");
      return next;
    }, { replace: true });
  };

  const join = (m: WireMeeting) => window.open(m.joinUrl, "_blank", "noopener,noreferrer");

  const instant = async () => {
    if (!projectId || instantBusy) return;
    setInstantBusy(true);
    const selfId = (window as any).Clerk?.user?.id;
    const json = await createMeeting(projectId, {
      title: "Instant meeting",
      provider: "jitsi",
      startAt: new Date().toISOString(),
      durationMin: 30,
      attendeeIds: selfId ? [selfId] : [],
    }).catch(() => null);
    setInstantBusy(false);
    if (!json?.success) {
      toast({ variant: "destructive", title: "Couldn't start a meeting", description: json?.error || "Please try again." });
      return;
    }
    setMeetings((prev) => [...(prev || []), json.data]);
    select(json.data);
    join(json.data);
  };

  const copyLink = async (m: WireMeeting) => {
    try {
      await navigator.clipboard.writeText(m.joinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked — the link is visible to copy by hand */
    }
  };

  const share = async (m: WireMeeting) => {
    if (!shareTarget) return;
    const json = await shareMeeting(m._id, shareTarget).catch(() => null);
    if (json?.success) {
      toast({ title: "Posted to channel", description: `#${channels.find((c) => c._id === shareTarget)?.name || "channel"}` });
      setMeetings((prev) => (prev || []).map((x) => (x._id === m._id ? { ...x, sharedToConversationIds: [...x.sharedToConversationIds, shareTarget] } : x)));
      setShareTarget("");
    } else toast({ variant: "destructive", title: "Couldn't share", description: json?.error || "Please try again." });
  };

  const cancel = async (m: WireMeeting) => {
    if (!await confirmDialog(`Cancel "${m.title}"?`)) return;
    const json = await deleteMeeting(m._id).catch(() => null);
    if (json?.success) {
      setMeetings((prev) => (prev || []).filter((x) => x._id !== m._id));
      select(null);
    }
  };

  return (
    <div className="relative h-full overflow-y-auto bg-background">
      {/* atmosphere */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[420px] overflow-hidden">
        <motion.div
          className="absolute -top-40 left-1/3 h-[420px] w-[620px] rounded-full blur-3xl"
          style={{ background: "radial-gradient(circle, rgba(99,102,241,0.14) 0%, transparent 65%)" }}
          animate={reduce ? undefined : { x: [0, 80, 0], opacity: [0.6, 1, 0.6] }}
          transition={{ duration: 26, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.div
          className="absolute -top-24 right-10 h-[300px] w-[420px] rounded-full blur-3xl"
          style={{ background: "radial-gradient(circle, rgba(56,189,248,0.12) 0%, transparent 65%)" }}
          animate={reduce ? undefined : { x: [0, -60, 0], opacity: [0.5, 0.9, 0.5] }}
          transition={{ duration: 30, repeat: Infinity, ease: "easeInOut", delay: 2 }}
        />
      </div>

      <div className="relative max-w-[1000px] mx-auto px-4 sm:px-6 py-7">
        {/* header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-sky-500/25 to-indigo-500/25 border border-sky-500/30 flex items-center justify-center shadow-[0_0_28px_-6px_rgba(99,102,241,0.7)]">
                <Video className="h-[18px] w-[18px] text-sky-300" />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">Meetings</h1>
              {live.length > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/30 bg-red-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-red-400">
                  <Radio className="h-3 w-3 animate-pulse" /> {live.length} live
                </span>
              )}
            </div>
            <p className="text-[12.5px] text-muted-foreground mt-1.5">Start a room in one click, schedule on Meet, Zoom or Teams, and drop join cards into any channel.</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={instant}
              disabled={instantBusy}
              className="group relative inline-flex items-center gap-1.5 overflow-hidden rounded-xl px-4 py-2.5 text-[12.5px] font-semibold text-white disabled:opacity-60"
            >
              <span aria-hidden className="absolute inset-0 bg-gradient-to-r from-sky-500 via-indigo-500 to-fuchsia-500 bg-[length:200%_100%] transition-[background-position] duration-700 group-hover:bg-[position:100%_0]" />
              <span className="relative flex items-center gap-1.5">
                {instantBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />} Instant meeting
              </span>
            </button>
            <button
              onClick={() => setScheduling(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border/50 bg-card/40 px-4 py-2.5 text-[12.5px] font-semibold text-foreground hover:border-sky-500/40 hover:bg-sky-500/[0.06] transition-colors"
            >
              <Plus className="h-4 w-4" /> Schedule
            </button>
          </div>
        </div>

        {/* hero */}
        <div className="mt-6">
          {meetings === null ? (
            <div className="h-44 rounded-3xl border border-border/30 bg-card/20 animate-pulse" />
          ) : hero ? (
            <div className="relative rounded-3xl p-px overflow-hidden">
              {/* rotating conic border */}
              {!reduce && (
                <motion.div
                  aria-hidden
                  className="absolute -inset-[60%]"
                  style={{ background: isLive(hero, now) ? "conic-gradient(from 0deg, #f87171, #ec4899, transparent 40%, #f87171)" : "conic-gradient(from 0deg, #38bdf8, #818cf8, transparent 40%, #38bdf8)" }}
                  animate={{ rotate: 360 }}
                  transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
                />
              )}
              <div className="relative rounded-3xl bg-card/95 backdrop-blur-xl px-6 py-6 flex flex-col sm:flex-row sm:items-center gap-6">
                <CountdownRing msUntil={new Date(hero.startAt).getTime() - now} live={isLive(hero, now)} />
                <div className="min-w-0 flex-1">
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sky-400/90">
                    {isLive(hero, now) ? "Happening now" : "Next up"}
                  </p>
                  <h2 className="mt-1 text-[22px] font-bold tracking-tight text-foreground truncate">{hero.title}</h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> {dayLabel(new Date(hero.startAt))} · {fmtTime(hero.startAt)}–{fmtTime(endOf(hero))}</span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="[&>svg]:h-4 [&>svg]:w-4">{(() => { const I = providerMeta(hero.provider).icon; return <I />; })()}</span>
                      {providerMeta(hero.provider).label}
                    </span>
                  </div>
                  {hero.description && <p className="mt-2 text-[12.5px] text-foreground/80 line-clamp-2">{hero.description}</p>}
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button
                      onClick={() => join(hero)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-[13px] font-bold transition-transform hover:-translate-y-0.5",
                        isLive(hero, now) ? "bg-red-500 text-white shadow-[0_8px_30px_-8px_rgba(248,113,113,0.8)]" : "bg-sky-500 text-black shadow-[0_8px_30px_-8px_rgba(56,189,248,0.8)]"
                      )}
                    >
                      <Video className="h-4 w-4" /> Join
                    </button>
                    <button onClick={() => select(hero)} className="text-[12px] font-medium text-muted-foreground hover:text-foreground">Details</button>
                  </div>
                </div>
                <div className="sm:self-center">
                  <AttendeeCloud people={peopleOf(hero)} live={isLive(hero, now)} />
                </div>
              </div>
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-3xl border border-dashed border-border/50 bg-card/20 px-6 py-10 text-center">
              <div className="mx-auto mb-4 flex items-center justify-center gap-2">
                {PROVIDERS.map((p, i) => (
                  <motion.span
                    key={p.id}
                    className="[&>svg]:h-10 [&>svg]:w-10"
                    animate={reduce ? undefined : { y: [0, -6, 0] }}
                    transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.25, ease: "easeInOut" }}
                  >
                    <p.icon />
                  </motion.span>
                ))}
              </div>
              <h2 className="text-[16px] font-bold text-foreground">No meetings on the horizon</h2>
              <p className="mt-1.5 text-[12.5px] text-muted-foreground max-w-md mx-auto">
                Spin up an instant room — the link works for anyone, no account — or schedule one on the tool your team already uses.
              </p>
            </div>
          )}
        </div>

        {/* river */}
        {meetings !== null && (
          <div className="mt-4">
            <DayRiver meetings={list} now={now} onSelect={select} selectedId={selectedId || undefined} />
          </div>
        )}

        {/* upcoming */}
        <div className="mt-8 grid lg:grid-cols-[1fr_320px] gap-6">
          <div className="space-y-6 min-w-0">
            {grouped.map((g) => (
              <section key={g.label}>
                <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">{g.label}</p>
                <div className="space-y-2">
                  {g.items.map((m) => {
                    const P = providerMeta(m.provider).icon;
                    return (
                      <motion.button
                        key={m._id}
                        layout
                        onClick={() => select(m)}
                        className={cn(
                          "group w-full flex items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors",
                          selectedId === m._id ? "border-sky-500/50 bg-sky-500/[0.07]" : "border-border/30 bg-card/20 hover:border-sky-500/30 hover:bg-card/40"
                        )}
                      >
                        <div className="w-14 shrink-0 text-center">
                          <p className="text-[13px] font-bold text-foreground tabular-nums">{fmtTime(m.startAt)}</p>
                          <p className="text-[10px] text-muted-foreground">{m.durationMin}m</p>
                        </div>
                        <span className="h-9 w-px bg-gradient-to-b from-sky-500/60 to-indigo-500/20" />
                        <span className="[&>svg]:h-7 [&>svg]:w-7 shrink-0"><P /></span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-foreground truncate">{m.title}</p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {m.attendeeIds.length} attendee{m.attendeeIds.length === 1 ? "" : "s"}
                            {m.sharedToConversationIds.length > 0 && ` · shared in ${m.sharedToConversationIds.length} channel${m.sharedToConversationIds.length === 1 ? "" : "s"}`}
                          </p>
                        </div>
                        <div className="flex -space-x-2 shrink-0">
                          {peopleOf(m).slice(0, 3).map((p) => <Avatar key={p.userId} name={p.name} avatar={p.avatar} size={24} />)}
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              </section>
            ))}
            {meetings !== null && !grouped.length && (
              <p className="text-[12px] text-muted-foreground">No upcoming meetings.</p>
            )}
            {past.length > 0 && (
              <details className="group">
                <summary className="cursor-pointer list-none text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground hover:text-foreground">
                  Earlier · {past.length}
                </summary>
                <div className="mt-2 space-y-1.5">
                  {past.slice(0, 20).map((m) => (
                    <button key={m._id} onClick={() => select(m)} className="w-full flex items-center justify-between gap-3 rounded-xl border border-border/20 px-3 py-2 text-left opacity-70 hover:opacity-100">
                      <span className="truncate text-[12px] text-foreground">{m.title}</span>
                      <span className="shrink-0 text-[10.5px] text-muted-foreground">{new Date(m.startAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {fmtTime(m.startAt)}</span>
                    </button>
                  ))}
                </div>
              </details>
            )}
          </div>

          {/* detail panel */}
          <div className="lg:sticky lg:top-4 self-start">
            <AnimatePresence mode="wait">
              {selected ? (
                <motion.div
                  key={selected._id}
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12 }}
                  transition={{ duration: 0.16 }}
                  className="rounded-2xl border border-border/40 bg-card/40 backdrop-blur p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[14px] font-bold text-foreground">{selected.title}</p>
                      <p className="text-[11.5px] text-muted-foreground mt-0.5">
                        {dayLabel(new Date(selected.startAt))} · {fmtTime(selected.startAt)}–{fmtTime(endOf(selected))}
                      </p>
                    </div>
                    <button onClick={() => select(null)} aria-label="Close details" className="p-1 rounded text-muted-foreground hover:text-foreground">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {selected.description && <p className="mt-3 text-[12px] text-foreground/80 whitespace-pre-wrap">{selected.description}</p>}

                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-border/40 bg-background/50 px-2.5 py-2">
                    <span className="[&>svg]:h-5 [&>svg]:w-5 shrink-0">{(() => { const I = providerMeta(selected.provider).icon; return <I />; })()}</span>
                    <span className="flex-1 min-w-0 truncate text-[11px] text-muted-foreground font-mono">{selected.joinUrl}</span>
                    <button onClick={() => copyLink(selected)} aria-label="Copy link" className="p-1 rounded text-muted-foreground hover:text-foreground">
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <button
                    onClick={() => join(selected)}
                    className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 py-2 text-[12.5px] font-bold text-black"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Join
                  </button>

                  <p className="mt-4 mb-1.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground"><Users className="h-3 w-3" /> Attendees</p>
                  <div className="flex flex-wrap gap-1.5">
                    {peopleOf(selected).map((p) => (
                      <span key={p.userId} className="inline-flex items-center gap-1.5 rounded-full border border-border/40 py-0.5 pl-0.5 pr-2 text-[11px] text-foreground/90">
                        <Avatar name={p.name} avatar={p.avatar} size={18} className="ring-0" /> {p.name}
                      </span>
                    ))}
                    {!selected.attendeeIds.length && <span className="text-[11px] text-muted-foreground">None</span>}
                  </div>

                  <p className="mt-4 mb-1.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground"><Share2 className="h-3 w-3" /> Share to Wire</p>
                  <div className="flex gap-1.5">
                    <select
                      value={shareTarget}
                      onChange={(e) => setShareTarget(e.target.value)}
                      className="flex-1 min-w-0 rounded-lg border border-border/50 bg-background/60 px-2 py-1.5 text-[11.5px] text-foreground outline-none"
                    >
                      <option value="">Pick a channel…</option>
                      {channels.map((c) => (
                        <option key={c._id} value={c._id}>#{c.name}{selected.sharedToConversationIds.includes(c._id) ? " (shared)" : ""}</option>
                      ))}
                    </select>
                    <button
                      onClick={() => share(selected)}
                      disabled={!shareTarget}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-sky-500/40 px-2.5 text-[11.5px] font-medium text-sky-400 disabled:opacity-40 hover:bg-sky-500/10"
                    >
                      <Hash className="h-3 w-3" /> Post
                    </button>
                  </div>

                  <button onClick={() => cancel(selected)} className="mt-4 inline-flex items-center gap-1 text-[11.5px] text-red-400/80 hover:text-red-400">
                    <Trash2 className="h-3 w-3" /> Cancel meeting
                  </button>
                </motion.div>
              ) : selectedMissing ? (
                <div className="rounded-2xl border border-dashed border-border/40 p-4 text-[12px] text-muted-foreground">
                  That meeting was cancelled or is outside the current window.
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-border/30 p-4 text-[12px] text-muted-foreground">
                  Pick a meeting to see its link, attendees and share options.
                </div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {scheduling && (
        <ScheduleModal
          onClose={() => setScheduling(false)}
          onCreated={(m) => {
            setScheduling(false);
            setMeetings((prev) => [...(prev || []), m].sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt)));
            select(m);
            toast({ title: "Meeting scheduled", description: `${m.title} · ${fmtTime(m.startAt)}` });
          }}
        />
      )}
    </div>
  );
}
