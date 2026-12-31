import { useEffect, useState } from "react";
import { usePmxStore } from "@/lib/pmxStore";
import { useWireStore } from "./wireStore";
import { X, Bell, Volume2, Tag, Mail, Plus, Hash, Check, Laptop } from "lucide-react";
import { fetchNotificationPreferences, updateNotificationPreferences, WireNotificationPref } from "./api";
import { playNotificationChime } from "./audioNotification";
import { getPushPermission, subscribeToPush, unsubscribeFromPush } from "./webPushClient";

export function NotificationSettingsModal({ onClose }: { onClose: () => void }) {
  const projectId = usePmxStore((s) => s.projectId);
  const activeConversationId = useWireStore((s) => s.activeConversationId);
  const conversations = useWireStore((s) => s.conversations);
  const activeConv = conversations.find((c) => c._id === activeConversationId);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pref, setPref] = useState<WireNotificationPref | null>(null);
  const [newKeyword, setNewKeyword] = useState("");
  const [pushPerm, setPushPerm] = useState<NotificationPermission | "unsupported">(() => getPushPermission());
  const [pushLoading, setPushLoading] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    fetchNotificationPreferences(projectId).then((res) => {
      if (res.success && res.data) {
        setPref(res.data);
      }
      setLoading(false);
    });
  }, [projectId]);

  const save = async (patch: Partial<WireNotificationPref>) => {
    if (!projectId || !pref) return;
    setSaving(true);
    const updated = { ...pref, ...patch };
    setPref(updated);
    await updateNotificationPreferences(projectId, patch);
    setSaving(false);
  };

  const addKeyword = () => {
    const trimmed = newKeyword.trim().toLowerCase();
    if (!trimmed || !pref) return;
    if (!pref.keywords.includes(trimmed)) {
      const next = [...pref.keywords, trimmed];
      save({ keywords: next });
    }
    setNewKeyword("");
  };

  const removeKeyword = (kw: string) => {
    if (!pref) return;
    const next = pref.keywords.filter((k) => k !== kw);
    save({ keywords: next });
  };

  const handleEnablePush = async () => {
    if (!projectId) return;
    setPushLoading(true);
    await subscribeToPush(projectId);
    setPushPerm(getPushPermission());
    setPushLoading(false);
  };

  const handleDisablePush = async () => {
    if (!projectId) return;
    setPushLoading(true);
    await unsubscribeFromPush(projectId);
    setPushPerm(getPushPermission());
    setPushLoading(false);
  };

  const currentChannelOverride = activeConv
    ? pref?.channelOverrides?.find((o) => o.conversationId === activeConv._id)?.level
    : undefined;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-lg bg-card border border-border rounded-xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-border/50 px-4 py-3 shrink-0">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-sky-400" />
            <h2 className="text-[13.5px] font-semibold text-foreground">Notification Preferences</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto flex-1 min-h-0 text-[12.5px]">
          {loading ? (
            <div className="py-12 text-center text-muted-foreground">Loading preferences…</div>
          ) : pref ? (
            <>
              {/* Notification Triggers */}
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-2">
                  Notify me about…
                </label>
                <div className="space-y-1.5">
                  {[
                    { id: "all", title: "All new messages", desc: "Get notified for every message posted in channels and DMs." },
                    { id: "mentions", title: "Direct messages, mentions & keywords", desc: "Recommended: only when someone mentions you (@channel, @here, groups), DMs you, or uses your keywords." },
                    { id: "nothing", title: "Nothing", desc: "Turn off all notifications." },
                  ].map((option) => (
                    <label
                      key={option.id}
                      className={`flex items-start gap-3 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        pref.level === option.id
                          ? "border-sky-500/40 bg-sky-500/10 text-foreground"
                          : "border-border/40 hover:bg-muted/20 text-muted-foreground"
                      }`}
                    >
                      <input
                        type="radio"
                        name="notificationLevel"
                        value={option.id}
                        checked={pref.level === option.id}
                        onChange={() => save({ level: option.id as any })}
                        className="mt-0.5 text-sky-500 focus:ring-0"
                      />
                      <div className="flex-1">
                        <span className="font-medium text-foreground block text-[13px]">{option.title}</span>
                        <span className="text-[11.5px] text-muted-foreground block mt-0.5">{option.desc}</span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Keywords */}
              <div className="pt-3 border-t border-border/40">
                <div className="flex items-center gap-1.5 mb-1">
                  <Tag className="h-3.5 w-3.5 text-sky-400" />
                  <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    My Keywords
                  </label>
                </div>
                <p className="text-[11.5px] text-muted-foreground mb-2">
                  Be notified whenever someone includes these words or phrases in any channel you belong to.
                </p>
                <div className="flex items-center gap-2 mb-2">
                  <input
                    value={newKeyword}
                    onChange={(e) => setNewKeyword(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addKeyword())}
                    placeholder="e.g. prod, incident, deploy, client"
                    className="flex-1 px-3 py-1.5 rounded-lg border border-border/50 bg-background text-[12.5px] text-foreground outline-none focus:border-sky-500/40"
                  />
                  <button
                    type="button"
                    onClick={addKeyword}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-400 text-[12px] font-medium transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </div>
                {pref.keywords.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {pref.keywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted/40 border border-border/50 text-[11.5px] text-foreground font-mono"
                      >
                        {kw}
                        <button
                          type="button"
                          onClick={() => removeKeyword(kw)}
                          className="text-muted-foreground hover:text-red-400 p-0.5"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-[11px] text-muted-foreground/60 italic">No keywords added yet.</span>
                )}
              </div>

              {/* Sound & Threads */}
              <div className="pt-3 border-t border-border/40 space-y-2.5">
                <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">
                  Sounds & Threads
                </label>
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={pref.soundEnabled !== false}
                      onChange={(e) => save({ soundEnabled: e.target.checked })}
                      className="rounded border-border/60 text-sky-500 focus:ring-0"
                    />
                    <span className="text-foreground">Play sound for incoming notifications</span>
                  </label>
                  <button
                    type="button"
                    onClick={playNotificationChime}
                    className="flex items-center gap-1 px-2.5 py-1 rounded border border-border/40 text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-sky-400" /> Test sound
                  </button>
                </div>

                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pref.notifyThreadReplies !== false}
                    onChange={(e) => save({ notifyThreadReplies: e.target.checked })}
                    className="rounded border-border/60 text-sky-500 focus:ring-0"
                  />
                  <span className="text-foreground">Notify me about replies to threads I'm following</span>
                </label>
              </div>

              {/* Browser Web Push Notifications (R1.1) */}
              <div className="pt-3 border-t border-border/40">
                <div className="flex items-center gap-1.5 mb-1">
                  <Laptop className="h-3.5 w-3.5 text-sky-400" />
                  <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Browser Web Push (Desktop & Mobile)
                  </label>
                </div>
                <p className="text-[11.5px] text-muted-foreground mb-2">
                  Receive OS-native alerts for incoming mentions and direct messages even when STAROX is in the background.
                </p>
                {pushPerm === "unsupported" ? (
                  <div className="p-2.5 rounded-lg border border-border/40 bg-muted/20 text-muted-foreground text-[12px]">
                    Web Push notifications are not supported by this browser.
                  </div>
                ) : pushPerm === "granted" ? (
                  <div className="flex items-center justify-between p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                    <div className="flex items-center gap-2">
                      <Check className="h-4 w-4 text-emerald-400" />
                      <span className="text-[12px] font-medium">Desktop push alerts are enabled on this device</span>
                    </div>
                    <button
                      type="button"
                      disabled={pushLoading}
                      onClick={handleDisablePush}
                      className="px-2.5 py-1 rounded text-[11px] border border-border/50 text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors"
                    >
                      {pushLoading ? "Updating…" : "Disable"}
                    </button>
                  </div>
                ) : pushPerm === "denied" ? (
                  <div className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300 text-[12px]">
                    Notifications are blocked in your browser settings. Please click the site settings lock icon in your address bar to allow notifications.
                  </div>
                ) : (
                  <div className="flex items-center justify-between p-2.5 rounded-lg border border-border/40 bg-muted/20">
                    <span className="text-[12px] text-muted-foreground">Notifications are currently off for this device.</span>
                    <button
                      type="button"
                      disabled={pushLoading}
                      onClick={handleEnablePush}
                      className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-400 text-[12px] font-medium transition-colors"
                    >
                      {pushLoading ? "Enabling…" : "Enable Push Alerts"}
                    </button>
                  </div>
                )}
              </div>

              {/* Email Notifications & Batching (R1.2) */}
              <div className="pt-3 border-t border-border/40">
                <div className="flex items-center gap-1.5 mb-1">
                  <Mail className="h-3.5 w-3.5 text-sky-400" />
                  <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Email Notifications
                  </label>
                </div>
                <p className="text-[11.5px] text-muted-foreground mb-2">
                  When you are away, STAROX batches unread mentions and DMs into an email digest.
                </p>
                <select
                  value={pref.emailDelay || "15m"}
                  onChange={(e) => save({ emailDelay: e.target.value as any })}
                  className="w-full px-3 py-1.5 rounded-lg border border-border/50 bg-background text-[12.5px] text-foreground outline-none focus:border-sky-500/40"
                >
                  <option value="15m">Send email after 15 minutes of inactivity (Recommended)</option>
                  <option value="1h">Send email after 1 hour</option>
                  <option value="daily">Send once a day as daily digest</option>
                  <option value="off">Off (Never send notification emails)</option>
                </select>
              </div>

              {/* Per-Channel Override if in a channel */}
              {activeConv && activeConv.type === "channel" && (
                <div className="pt-3 border-t border-border/40">
                  <div className="flex items-center gap-1.5 mb-1">
                    <Hash className="h-3.5 w-3.5 text-sky-400" />
                    <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                      Current Channel Override (#{activeConv.name})
                    </label>
                  </div>
                  <p className="text-[11.5px] text-muted-foreground mb-2">
                    Customize notification level specifically for #{activeConv.name}:
                  </p>
                  <select
                    value={currentChannelOverride || "default"}
                    onChange={(e) => {
                      const val = e.target.value;
                      const next = (pref.channelOverrides || []).filter((o) => o.conversationId !== activeConv._id);
                      if (val !== "default") {
                        next.push({ conversationId: activeConv._id, level: val as any });
                      }
                      save({ channelOverrides: next });
                    }}
                    className="w-full px-3 py-1.5 rounded-lg border border-border/50 bg-background text-[12.5px] text-foreground outline-none focus:border-sky-500/40"
                  >
                    <option value="default">Use default ({pref.level})</option>
                    <option value="all">All new messages</option>
                    <option value="mentions">Mentions & keywords only</option>
                    <option value="nothing">Nothing (Mute channel)</option>
                  </select>
                </div>
              )}
            </>
          ) : (
            <div className="py-12 text-center text-muted-foreground">Unable to load notification settings.</div>
          )}
        </div>

        <div className="border-t border-border/50 px-4 py-2.5 flex items-center justify-between shrink-0 bg-muted/10">
          <span className="text-[11px] text-muted-foreground">
            {saving ? "Saving changes…" : "Preferences saved automatically."}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[12px] font-medium transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
