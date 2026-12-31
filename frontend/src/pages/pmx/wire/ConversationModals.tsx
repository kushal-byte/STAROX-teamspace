import { useState } from "react";
import { usePmxStore } from "@/lib/pmxStore";
import { useWireStore } from "./wireStore";
import { X, Hash, Lock, Search, Check, BellOff } from "lucide-react";
import Avatar from "@/components/pmx/Avatar";
import { createChannel, getOrCreateDm, createGroup } from "./api";

function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-sm bg-card border border-border rounded-xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
          <h2 className="text-[13px] font-semibold text-foreground">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 space-y-3">{children}</div>
      </div>
    </div>
  );
}

export function CreateChannelModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const projectId = usePmxStore((s) => s.projectId);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!name.trim() || !projectId) return;
    setSaving(true);
    const json = await createChannel(projectId, { name: name.trim(), description: description.trim(), visibility });
    setSaving(false);
    if (json.success) onCreated(json.data._id);
  };

  return (
    <ModalShell title="Create a channel" onClose={onClose}>
      <div>
        <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Name</label>
        <div className="relative mt-1">
          <Hash className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/50" />
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="product" className="w-full pl-8 pr-3 py-2 rounded-lg border border-border/50 bg-background text-[12.5px] text-foreground outline-none focus:border-sky-500/40" />
        </div>
      </div>
      <div>
        <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Description</label>
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What's this channel about?"
          className="w-full mt-1 px-3 py-2 rounded-lg border border-border/50 bg-background text-[12.5px] text-foreground outline-none focus:border-sky-500/40" />
      </div>
      <div className="flex items-center gap-2">
        {(["public", "private"] as const).map((v) => (
          <button key={v} onClick={() => setVisibility(v)}
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[11.5px] font-medium transition-colors ${visibility === v ? "border-sky-500/40 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:text-foreground"}`}>
            {v === "public" ? <Hash className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
            {v === "public" ? "Public" : "Private"}
          </button>
        ))}
      </div>
      <button onClick={submit} disabled={!name.trim() || saving}
        className="w-full rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-50 px-3.5 py-2 text-[12.5px] font-medium text-primary-foreground transition-all">
        {saving ? "Creating…" : "Create channel"}
      </button>
    </ModalShell>
  );
}

export function MemberPicker({ selected, onToggle, multiple, excludeIds }: { selected: string[]; onToggle: (userId: string) => void; multiple: boolean; excludeIds?: string[] }) {
  const members = usePmxStore((s) => s.members);
  const [search, setSearch] = useState("");
  const selfId = (window as any).Clerk?.user?.id;
  const excluded = new Set([selfId, ...(excludeIds || [])]);
  const filtered = members.filter((m) => !excluded.has(m.userId) && m.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div>
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/50" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people..."
          className="w-full pl-8 pr-3 py-2 rounded-lg border border-border/50 bg-background text-[12.5px] text-foreground outline-none focus:border-sky-500/40" />
      </div>
      <div className="mt-2 max-h-52 overflow-y-auto space-y-0.5">
        {filtered.length === 0 && <p className="text-[12px] text-muted-foreground py-3 text-center">No members found.</p>}
        {filtered.map((m) => {
          const isSelected = selected.includes(m.userId);
          return (
            <button key={m.userId} onClick={() => onToggle(m.userId)}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] transition-colors ${isSelected ? "bg-sky-500/10 text-sky-400" : "text-foreground/80 hover:bg-muted/20"}`}>
              <Avatar size="md" member={m} />
              <span className="flex-1 text-left truncate">{m.name}</span>
              {multiple && isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function NewDmModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const projectId = usePmxStore((s) => s.projectId);
  const start = async (userId: string) => {
    if (!projectId) return;
    const json = await getOrCreateDm(projectId, userId);
    if (json.success) {
      onClose();
      onCreated(json.data._id);
    }
  };
  return (
    <ModalShell title="New message" onClose={onClose}>
      <MemberPicker selected={[]} onToggle={start} multiple={false} />
    </ModalShell>
  );
}

export function NewGroupModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const projectId = usePmxStore((s) => s.projectId);
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const toggle = (userId: string) => setSelected((prev) => (prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]));

  const submit = async () => {
    if (!projectId || selected.length < 2) return;
    setSaving(true);
    const json = await createGroup(projectId, { name: name.trim() || undefined, memberIds: selected });
    setSaving(false);
    if (json.success) onCreated(json.data._id);
  };

  return (
    <ModalShell title="New group" onClose={onClose}>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Group name (optional)"
        className="w-full px-3 py-2 rounded-lg border border-border/50 bg-background text-[12.5px] text-foreground outline-none focus:border-sky-500/40" />
      <MemberPicker selected={selected} onToggle={toggle} multiple />
      <button onClick={submit} disabled={selected.length < 2 || saving}
        className="w-full rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-50 px-3.5 py-2 text-[12.5px] font-medium text-primary-foreground transition-all">
        {saving ? "Creating…" : `Create group${selected.length ? ` (${selected.length})` : ""}`}
      </button>
    </ModalShell>
  );
}

const PRESET_STATUSES = [
  { emoji: "💬", text: "In a meeting", expiry: "1h" },
  { emoji: "🍔", text: "Out to lunch", expiry: "1h" },
  { emoji: "🤒", text: "Out sick", expiry: "today" },
  { emoji: "🌴", text: "Vacationing", expiry: "never" },
  { emoji: "🏠", text: "Working remotely", expiry: "today" },
  { emoji: "🎯", text: "Focusing", expiry: "4h" },
];

export function SetStatusModal({ onClose }: { onClose: () => void }) {
  const selfId = (window as any).Clerk?.user?.id;
  const presence = useWireStore((s) => (selfId ? s.presenceByUserId[selfId] : undefined));
  const updateMyStatus = useWireStore((s) => s.updateMyStatus);
  const clearMyStatus = useWireStore((s) => s.clearMyStatus);
  const setDnd = useWireStore((s) => s.setDnd);

  const [emoji, setEmoji] = useState(presence?.customStatus?.emoji || "💬");
  const [text, setText] = useState(presence?.customStatus?.text || "");
  const [expiry, setExpiry] = useState<"never" | "30m" | "1h" | "4h" | "today" | "week">("1h");
  const [isAway, setIsAway] = useState(Boolean(presence?.isManualAway));
  const [scheduleActive, setScheduleActive] = useState(Boolean(presence?.dndSchedule?.enabled));
  const [saving, setSaving] = useState(false);

  const calculateMinutes = (): number | undefined => {
    if (expiry === "never") return undefined;
    if (expiry === "30m") return 30;
    if (expiry === "1h") return 60;
    if (expiry === "4h") return 240;
    const now = new Date();
    if (expiry === "today") {
      const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
      return Math.max(5, Math.round((endOfDay.getTime() - now.getTime()) / 60000));
    }
    if (expiry === "week") {
      const day = now.getDay();
      const diff = 7 - (day === 0 ? 7 : day);
      const endOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff, 23, 59, 59);
      return Math.max(5, Math.round((endOfWeek.getTime() - now.getTime()) / 60000));
    }
    return undefined;
  };

  const handleSave = async () => {
    setSaving(true);
    const durationMinutes = calculateMinutes();
    await updateMyStatus({
      statusText: text.trim(),
      statusEmoji: text.trim() ? emoji : "",
      durationMinutes,
      isManualAway: isAway,
    });
    setSaving(false);
    onClose();
  };

  const handleClear = async () => {
    setSaving(true);
    await clearMyStatus();
    await updateMyStatus({ isManualAway: isAway });
    setSaving(false);
    onClose();
  };

  return (
    <ModalShell title="Set a status" onClose={onClose}>
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <input
            value={emoji}
            onChange={(e) => setEmoji(e.target.value.slice(-2))}
            className="w-10 text-center py-2 rounded-lg border border-border/50 bg-background text-base outline-none focus:border-sky-500/40"
            title="Status emoji"
          />
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 100))}
            onKeyDown={(e) => e.key === "Enter" && handleSave()}
            placeholder="What's your status?"
            className="flex-1 px-3 py-2 rounded-lg border border-border/50 bg-background text-[12.5px] text-foreground outline-none focus:border-sky-500/40"
          />
        </div>

        <div>
          <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Clear after</label>
          <div className="grid grid-cols-3 gap-1.5 mt-1">
            {[
              { id: "30m", label: "30 mins" },
              { id: "1h", label: "1 hour" },
              { id: "4h", label: "4 hours" },
              { id: "today", label: "Today" },
              { id: "week", label: "This week" },
              { id: "never", label: "Don't clear" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setExpiry(opt.id as any)}
                className={`py-1.5 px-2 rounded-md border text-[11px] font-medium transition-colors text-center ${
                  expiry === opt.id
                    ? "border-sky-500/40 bg-sky-500/10 text-sky-400"
                    : "border-border/40 text-muted-foreground hover:text-foreground hover:bg-muted/30"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Presets</label>
          <div className="space-y-1 mt-1 max-h-36 overflow-y-auto">
            {PRESET_STATUSES.map((p, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setEmoji(p.emoji);
                  setText(p.text);
                  setExpiry(p.expiry as any);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-muted/30 text-left text-[12px] text-foreground/80 hover:text-foreground transition-colors"
              >
                <span className="text-sm">{p.emoji}</span>
                <span className="flex-1 truncate">{p.text}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Pause Notifications (DND) */}
        <div className="pt-2 border-t border-border/40 space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1.5">
              <BellOff className="h-3 w-3 text-muted-foreground/70" />
              Pause notifications (DND)
            </label>
            {presence?.isDnd && (
              <span className="text-[10.5px] text-amber-400 font-medium">Paused</span>
            )}
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {[
              { mins: 30, label: "30m" },
              { mins: 60, label: "1h" },
              { mins: 120, label: "2h" },
              { mins: -1, label: "Tomorrow" },
            ].map((d) => (
              <button
                key={d.label}
                type="button"
                onClick={async () => {
                  await setDnd({ durationMinutes: d.mins });
                }}
                className="py-1 px-1.5 rounded-md border border-border/40 text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors text-center"
              >
                {d.label}
              </button>
            ))}
          </div>

          {presence?.isDnd && (
            <button
              type="button"
              onClick={async () => {
                await setDnd({ clearDnd: true, dndSchedule: { enabled: false } });
              }}
              className="w-full py-1 text-[11px] font-medium text-sky-400 hover:text-sky-300 hover:bg-sky-500/10 rounded border border-sky-500/20 transition-colors"
            >
              Resume notifications
            </button>
          )}

          <label className="text-[11.5px] text-muted-foreground flex items-center gap-2 cursor-pointer pt-0.5">
            <input
              type="checkbox"
              checked={scheduleActive}
              onChange={async (e) => {
                const checked = e.target.checked;
                setScheduleActive(checked);
                await setDnd({
                  dndSchedule: { enabled: checked, start: "22:00", end: "08:00" },
                });
              }}
              className="rounded border-border/60 text-sky-500 focus:ring-0"
            />
            Auto-pause nightly (10 PM – 8 AM)
          </label>
        </div>

        <div className="pt-2 border-t border-border/40 flex items-center justify-between">
          <label className="text-[12px] text-muted-foreground flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isAway}
              onChange={(e) => setIsAway(e.target.checked)}
              className="rounded border-border/60 text-sky-500 focus:ring-0"
            />
            Set yourself as away
          </label>

          <div className="flex items-center gap-2">
            {(presence?.customStatus || presence?.isManualAway) && (
              <button
                type="button"
                onClick={handleClear}
                disabled={saving}
                className="px-2.5 py-1.5 rounded-lg border border-border/40 text-[11.5px] text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[12px] font-medium transition-colors"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
