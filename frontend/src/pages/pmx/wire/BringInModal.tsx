import { openConnectors } from "@/lib/connectorsModalStore";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { X, Search, Hash, Lock, Check, Loader2, AlertTriangle, CheckCircle2, ArrowRight, Plug } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { cn } from "@/lib/utils";
import { SlackIcon, TeamsIcon, TrelloIcon, DiscordIcon } from "@/components/pmx/connectorIcons";
import { useWireStore } from "./wireStore";
import {
  fetchSlackChannels,
  fetchSlackLinks,
  importSlackChannels,
  type SlackChannelOption,
  type SlackLinkSummary,
  type SlackImportItem,
} from "./api";

type SourceId = "slack" | "teams" | "trello" | "discord";

const SOURCES: { id: SourceId; label: string; icon: () => JSX.Element; live: boolean; hint: string }[] = [
  { id: "slack", label: "Slack", icon: SlackIcon, live: true, hint: "Channels, two-way" },
  { id: "teams", label: "Teams chat", icon: TeamsIcon, live: false, hint: "Coming soon" },
  { id: "trello", label: "Trello", icon: TrelloIcon, live: false, hint: "Boards as channels — soon" },
  { id: "discord", label: "Discord", icon: DiscordIcon, live: false, hint: "Coming soon" },
];

interface Pick {
  target: "new" | string;
  pushEnabled: boolean;
}

/**
 * "Bring in" — pull several Slack channels into Wire at once.
 *
 * The per-conversation SlackLinkPanel already mirrors one channel, but it is
 * buried in a side panel and handles one at a time. This picker is the
 * front door: tick channels, choose where each lands (a new Wire channel or
 * an existing one) and whether Wire posts flow back out, then one batch call
 * links them and backfills recent history. Results are per channel — a plan
 * cap or an already-linked channel fails that row, not the batch.
 */
export default function BringInModal({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const projectId = usePmxStore((s) => s.projectId);
  const conversations = useWireStore((s) => s.conversations);
  const refreshConversations = useWireStore((s) => s.refreshConversations);

  const [source, setSource] = useState<SourceId>("slack");
  const [channels, setChannels] = useState<SlackChannelOption[] | null>(null);
  const [links, setLinks] = useState<SlackLinkSummary[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [needsConnect, setNeedsConnect] = useState(false);
  const [query, setQuery] = useState("");
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<{ slackChannelId: string; ok: boolean; error?: string; conversationId?: string }[] | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    (async () => {
      const [ch, ln] = await Promise.all([fetchSlackChannels().catch(() => null), fetchSlackLinks(projectId).catch(() => null)]);
      if (!active) return;
      if (ln?.success) setLinks(ln.data || []);
      if (ch?.success) setChannels(ch.data || []);
      else {
        const msg = ch?.error || "Couldn't load Slack channels.";
        setNeedsConnect(/connect slack/i.test(msg));
        setLoadError(msg);
        setChannels([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [projectId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const linkedBySlackId = useMemo(() => new Map(links.map((l) => [l.slackChannelId, l])), [links]);
  const linkedConvIds = useMemo(() => new Set(links.map((l) => l.conversationId)), [links]);
  const wireChannels = conversations.filter((c) => c.type === "channel" && !linkedConvIds.has(c._id));

  const visible = (channels || []).filter((c) => !query.trim() || c.name.toLowerCase().includes(query.trim().toLowerCase()));
  const pickedIds = Object.keys(picks);

  const toggle = (c: SlackChannelOption) =>
    setPicks((prev) => {
      const next = { ...prev };
      if (next[c.id]) delete next[c.id];
      else next[c.id] = { target: "new", pushEnabled: true };
      return next;
    });

  const submit = async () => {
    if (!projectId || !pickedIds.length || submitting) return;
    setSubmitting(true);
    const items: SlackImportItem[] = pickedIds.map((id) => {
      const ch = channels!.find((c) => c.id === id)!;
      return { slackChannelId: id, slackChannelName: ch.name, isPrivate: ch.isPrivate, target: picks[id].target, pushEnabled: picks[id].pushEnabled };
    });
    const json = await importSlackChannels(projectId, items).catch(() => null);
    setSubmitting(false);
    if (!json?.success) {
      setLoadError(json?.error || "Couldn't bring those channels in.");
      return;
    }
    setResults(json.data.results || []);
    await refreshConversations();
  };

  const nameFor = (slackId: string) => channels?.find((c) => c.id === slackId)?.name || slackId;
  const okCount = results?.filter((r) => r.ok).length || 0;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={onClose}>
      <div
        className="relative w-full max-w-3xl h-[min(640px,88vh)] flex overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Source rail ─────────────────────────────────────────── */}
        <aside className="hidden sm:flex w-52 shrink-0 flex-col border-r border-border/50 bg-background/40 p-3">
          <p className="px-1 text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground mb-2">Bring in from</p>
          <div className="space-y-1">
            {SOURCES.map((s) => {
              const Icon = s.icon;
              return (
                <button
                  key={s.id}
                  disabled={!s.live}
                  onClick={() => setSource(s.id)}
                  className={cn(
                    "w-full flex items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors",
                    source === s.id ? "bg-sky-500/10 ring-1 ring-sky-500/30" : "hover:bg-muted/30",
                    !s.live && "opacity-45 cursor-not-allowed hover:bg-transparent"
                  )}
                >
                  <span className="[&>svg]:h-7 [&>svg]:w-7">
                    <Icon />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-semibold text-foreground">{s.label}</span>
                    <span className="block text-[10.5px] text-muted-foreground truncate">{s.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <button
            onClick={() => { onClose(); openConnectors(); }}
            className="mt-2 flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-muted/30"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border/60"><Plug className="h-3.5 w-3.5 text-muted-foreground" /></span>
            <span className="min-w-0">
              <span className="block text-[12.5px] font-semibold text-foreground">Other apps</span>
              <span className="block text-[10.5px] text-muted-foreground">Jira, Intercom, a Slack export. Then share items with +</span>
            </span>
          </button>
          <p className="mt-auto px-1 text-[10.5px] leading-relaxed text-muted-foreground/70">
            Mirrored channels stay in sync both ways. Unlinking never deletes messages on either side.
          </p>
        </aside>

        {/* ── Main pane ───────────────────────────────────────────── */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="shrink-0 flex items-start justify-between gap-3 border-b border-border/50 px-5 py-4">
            <div>
              <h2 className="text-[15px] font-bold text-foreground">Bring Slack channels into Wire</h2>
              <p className="text-[11.5px] text-muted-foreground mt-0.5">Pick channels, choose where each lands, and whether Wire replies post back to Slack.</p>
            </div>
            <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors">
              <X className="h-4 w-4" />
            </button>
          </div>

          {results ? (
            <div className="flex-1 overflow-y-auto px-5 py-5">
              <div className="flex items-center gap-2.5 mb-4">
                <div className="h-9 w-9 rounded-full bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center">
                  <CheckCircle2 className="h-[18px] w-[18px] text-emerald-400" />
                </div>
                <div>
                  <p className="text-[13.5px] font-semibold text-foreground">
                    {okCount} of {results.length} channel{results.length === 1 ? "" : "s"} brought in
                  </p>
                  <p className="text-[11px] text-muted-foreground">Recent history was backfilled. New Slack messages arrive live when inbound events are active.</p>
                </div>
              </div>
              <div className="space-y-1.5">
                {results.map((r) => (
                  <div key={r.slackChannelId} className="flex items-center justify-between gap-3 rounded-xl border border-border/40 bg-background/30 px-3 py-2.5">
                    <span className="flex items-center gap-2 min-w-0 text-[12.5px] text-foreground">
                      {r.ok ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" /> : <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0" />}
                      <span className="truncate">#{nameFor(r.slackChannelId)}</span>
                      {!r.ok && <span className="text-[11px] text-red-400/90 truncate">{r.error}</span>}
                    </span>
                    {r.ok && r.conversationId && (
                      <button
                        onClick={() => {
                          onClose();
                          navigate(`/pmx/wire/channel/${r.conversationId}`);
                        }}
                        className="shrink-0 flex items-center gap-1 text-[11.5px] font-medium text-sky-400 hover:text-sky-300"
                      >
                        Open <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : channels === null ? (
            <div className="flex-1 flex items-center justify-center text-[12px] text-muted-foreground gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading your Slack channels…
            </div>
          ) : needsConnect ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-8">
              <span className="[&>svg]:h-12 [&>svg]:w-12 mb-4">
                <SlackIcon />
              </span>
              <h3 className="text-[14px] font-semibold text-foreground">Connect Slack first</h3>
              <p className="text-[12px] text-muted-foreground mt-1.5 max-w-xs leading-relaxed">
                One connection covers every channel you can see. STAROX only mirrors the channels you pick here.
              </p>
              <button
                onClick={() => {
                  onClose();
                  openConnectors();
                }}
                className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 px-3.5 py-2 text-[12px] font-semibold text-black transition-colors"
              >
                <Plug className="h-3.5 w-3.5" /> Open Connectors
              </button>
            </div>
          ) : (
            <>
              <div className="shrink-0 px-5 pt-4 pb-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/60" />
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${channels.length} channels…`}
                    className="w-full rounded-xl border border-border/50 bg-background/50 pl-9 pr-3 py-2 text-[12.5px] text-foreground placeholder:text-muted-foreground/60 outline-none focus:border-sky-500/50"
                  />
                </div>
                {loadError && (
                  <p className="mt-2 flex items-center gap-1.5 text-[11px] text-red-400">
                    <AlertTriangle className="h-3 w-3" /> {loadError}
                  </p>
                )}
              </div>

              <div className="flex-1 overflow-y-auto px-5 pb-3 space-y-1.5">
                {visible.length === 0 && <p className="py-10 text-center text-[12px] text-muted-foreground">No channels match.</p>}
                {visible.map((c) => {
                  const linked = linkedBySlackId.get(c.id);
                  const pick = picks[c.id];
                  return (
                    <div
                      key={c.id}
                      className={cn(
                        "rounded-xl border transition-colors",
                        pick ? "border-sky-500/40 bg-sky-500/[0.05]" : "border-border/40 bg-background/20",
                        linked && "opacity-60"
                      )}
                    >
                      <button
                        disabled={!!linked}
                        onClick={() => toggle(c)}
                        className="w-full flex items-center gap-3 px-3 py-2.5 text-left disabled:cursor-default"
                      >
                        <span
                          className={cn(
                            "h-[18px] w-[18px] rounded-md border flex items-center justify-center shrink-0 transition-colors",
                            pick ? "bg-sky-500 border-sky-500" : "border-border"
                          )}
                        >
                          {pick && <Check className="h-3 w-3 text-black" />}
                        </span>
                        {c.isPrivate ? <Lock className="h-3.5 w-3.5 text-muted-foreground shrink-0" /> : <Hash className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
                        <span className="flex-1 min-w-0 truncate text-[13px] font-medium text-foreground">{c.name}</span>
                        {linked && (
                          <span className="shrink-0 text-[10.5px] font-medium text-emerald-400/90 bg-emerald-500/10 border border-emerald-500/20 rounded-full px-2 py-0.5">
                            Already in Wire
                          </span>
                        )}
                      </button>
                      {pick && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-sky-500/15 px-3 py-2 pl-[42px]">
                          <label className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                            Lands in
                            <select
                              value={pick.target}
                              onChange={(e) => setPicks((p) => ({ ...p, [c.id]: { ...p[c.id], target: e.target.value } }))}
                              className="rounded-md border border-border/60 bg-background px-2 py-1 text-[11.5px] text-foreground outline-none focus:border-sky-500/50"
                            >
                              <option value="new">New channel #{c.name}</option>
                              {wireChannels.map((w) => (
                                <option key={w._id} value={w._id}>
                                  Existing #{w.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={pick.pushEnabled}
                              onChange={(e) => setPicks((p) => ({ ...p, [c.id]: { ...p[c.id], pushEnabled: e.target.checked } }))}
                              className="accent-sky-500"
                            />
                            Post Wire replies back to Slack
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="shrink-0 flex items-center justify-between gap-3 border-t border-border/50 px-5 py-3">
                <span className="text-[11.5px] text-muted-foreground">
                  {pickedIds.length ? `${pickedIds.length} selected` : "Nothing selected yet"}
                </span>
                <button
                  onClick={submit}
                  disabled={!pickedIds.length || submitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 px-4 py-2 text-[12px] font-semibold text-black transition-colors"
                >
                  {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowRight className="h-3.5 w-3.5" />}
                  Bring in {pickedIds.length || ""}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
