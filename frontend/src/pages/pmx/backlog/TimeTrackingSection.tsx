import { useState, useEffect } from "react";
import { usePmxStore, type PmxExecutionTask, type PmxWorklog } from "@/lib/pmxStore";
import { Clock, Trash2 } from "lucide-react";

interface TimeTrackingSectionProps {
  task: PmxExecutionTask;
  onUpdate: (id: string, patch: Record<string, any>) => Promise<void>;
}

export default function TimeTrackingSection({ task, onUpdate }: TimeTrackingSectionProps) {
  const { fetchTaskWorklogs, addTaskWorklog, deleteTaskWorklog, members } = usePmxStore();
  const [worklogs, setWorklogs] = useState<PmxWorklog[]>([]);
  const [loading, setLoading] = useState(false);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [editEstimateOpen, setEditEstimateOpen] = useState(false);

  // Form states
  const [timeSpentInput, setTimeSpentInput] = useState("1h");
  const [remainingInput, setRemainingInput] = useState("");
  const [dateInput, setDateInput] = useState(new Date().toISOString().slice(0, 10));
  const [noteInput, setNoteInput] = useState("");
  const [estimateDraft, setEstimateDraft] = useState("");

  const loadWorklogs = async () => {
    setLoading(true);
    const data = await fetchTaskWorklogs(task._id);
    setWorklogs(data);
    setLoading(false);
  };

  useEffect(() => {
    loadWorklogs();
  }, [task._id]);

  const parseTimeToMinutes = (str: string): number => {
    if (!str || !str.trim()) return 0;
    const trimmed = str.trim().toLowerCase();
    if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10); // minutes directly
    let total = 0;
    const hoursMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*h/);
    const minsMatch = trimmed.match(/(\d+)\s*m/);
    const daysMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*d/);
    if (daysMatch) total += parseFloat(daysMatch[1]) * 8 * 60; // 8h working day
    if (hoursMatch) total += parseFloat(hoursMatch[1]) * 60;
    if (minsMatch) total += parseInt(minsMatch[1], 10);
    return Math.round(total);
  };

  const formatMinutes = (mins?: number): string => {
    if (!mins || mins <= 0) return "0m";
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `${h}h ${m}m`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
  };

  const originalMin = task.originalEstimateMin ?? parseTimeToMinutes(task.timeEstimate || "1d");
  const spentMin = task.timeSpentMin ?? worklogs.reduce((sum, w) => sum + w.timeSpentMin, 0);
  const remainingMin = task.remainingMin ?? Math.max(0, originalMin - spentMin);
  const totalTracked = Math.max(originalMin, spentMin + remainingMin);
  const progressPct = totalTracked > 0 ? Math.min(100, Math.round((spentMin / totalTracked) * 100)) : 0;

  const handleLogWork = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = parseTimeToMinutes(timeSpentInput);
    if (mins <= 0) return;

    const remainingMins = remainingInput ? parseTimeToMinutes(remainingInput) : undefined;
    const res = await addTaskWorklog(task._id, {
      timeSpentMin: mins,
      remainingMin: remainingMins,
      date: dateInput,
      note: noteInput.trim() || undefined,
    });

    if (res) {
      setLogModalOpen(false);
      setTimeSpentInput("1h");
      setRemainingInput("");
      setNoteInput("");
      loadWorklogs();
    }
  };

  const handleDeleteWorklog = async (worklogId: string) => {
    const ok = await deleteTaskWorklog(task._id, worklogId);
    if (ok) {
      setWorklogs((prev) => prev.filter((w) => w._id !== worklogId));
    }
  };

  const handleSaveEstimate = async () => {
    const mins = parseTimeToMinutes(estimateDraft);
    await onUpdate(task._id, {
      originalEstimateMin: mins,
      timeEstimate: formatMinutes(mins),
    });
    setEditEstimateOpen(false);
  };

  return (
    <div className="pt-2 border-t border-border/20 space-y-2.5">
      <div className="flex items-center justify-between">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
          Time Tracking
        </p>
        <button
          onClick={() => setLogModalOpen(true)}
          className="flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300 transition-colors font-medium"
        >
          <Clock className="h-3 w-3" />
          <span>Log Work</span>
        </button>
      </div>

      {/* Progress Bar & Summary */}
      <div className="rounded-lg bg-card/30 border border-border/40 p-3 space-y-2">
        <div className="h-1.5 w-full rounded-full bg-muted/40 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              spentMin > originalMin ? "bg-amber-400" : "bg-sky-500"
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-xs">
          <div>
            <span className="text-muted-foreground text-[11px] block">Logged</span>
            <span className="font-semibold text-foreground">{formatMinutes(spentMin)}</span>
          </div>
          <div className="text-center">
            <span className="text-muted-foreground text-[11px] block">Remaining</span>
            <span className="font-medium text-foreground/80">{formatMinutes(remainingMin)}</span>
          </div>
          <div className="text-right">
            <span className="text-muted-foreground text-[11px] block flex items-center justify-end gap-1">
              Estimated
              <button
                onClick={() => {
                  setEstimateDraft(formatMinutes(originalMin));
                  setEditEstimateOpen(true);
                }}
                className="text-sky-400 hover:underline"
              >
                edit
              </button>
            </span>
            <span className="font-medium text-foreground/80">{formatMinutes(originalMin)}</span>
          </div>
        </div>

        {editEstimateOpen && (
          <div className="flex items-center gap-2 pt-2 border-t border-border/30">
            <input
              type="text"
              value={estimateDraft}
              onChange={(e) => setEstimateDraft(e.target.value)}
              placeholder="e.g. 2d 4h, 8h, 120m"
              className="flex-1 h-7 bg-background border border-border/60 rounded px-2 text-xs text-foreground outline-none focus:border-sky-500/50"
            />
            <button
              onClick={handleSaveEstimate}
              className="px-2 py-1 bg-sky-500 text-black font-semibold text-[11px] rounded hover:bg-sky-400"
            >
              Save
            </button>
            <button
              onClick={() => setEditEstimateOpen(false)}
              className="px-2 py-1 text-muted-foreground text-[11px] hover:text-foreground"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {/* Worklogs history toggle / list */}
      {worklogs.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10.5px] text-muted-foreground font-medium">Worklogs ({worklogs.length})</p>
          <div className="divide-y divide-border/20 rounded-lg border border-border/30 bg-background/50 overflow-hidden">
            {worklogs.map((w) => {
              const member = members.find((m) => m.userId === w.userId);
              return (
                <div key={w._id} className="flex items-start justify-between p-2 text-xs hover:bg-card/20">
                  <div className="min-w-0 pr-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sky-400">{formatMinutes(w.timeSpentMin)}</span>
                      <span className="text-[10.5px] text-muted-foreground">by {member?.name || "User"}</span>
                      <span className="text-[10px] text-muted-foreground/60">on {w.date ? String(w.date).slice(0, 10) : ""}</span>
                    </div>
                    {w.note && <p className="text-[11px] text-foreground/80 mt-0.5">{w.note}</p>}
                  </div>
                  <button
                    onClick={() => handleDeleteWorklog(w._id)}
                    className="p-1 text-muted-foreground hover:text-red-400 transition-colors shrink-0"
                    title="Delete worklog"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Log Work Modal */}
      {logModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setLogModalOpen(false)} />
          <div className="relative w-full max-w-md bg-card border border-border rounded-xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border/50 pb-3">
              <h3 className="text-sm font-bold text-foreground">Log Work on {task.key || "Task"}</h3>
              <button onClick={() => setLogModalOpen(false)} className="text-muted-foreground hover:text-foreground">
                ✕
              </button>
            </div>

            <form onSubmit={handleLogWork} className="space-y-3.5">
              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Time Spent * (e.g. 2h 30m, 1d, 45m)
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={timeSpentInput}
                  onChange={(e) => setTimeSpentInput(e.target.value)}
                  placeholder="e.g. 1h 30m"
                  className="w-full h-8 bg-background border border-border/60 focus:border-sky-500/50 rounded-lg px-2.5 text-xs text-foreground outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Date Worked
                </label>
                <input
                  type="date"
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                  className="w-full h-8 bg-background border border-border/60 focus:border-sky-500/50 rounded-lg px-2 text-xs text-foreground outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Remaining Estimate (Optional adjustment)
                </label>
                <input
                  type="text"
                  value={remainingInput}
                  onChange={(e) => setRemainingInput(e.target.value)}
                  placeholder={`Default: automatically reduced from ${formatMinutes(remainingMin)}`}
                  className="w-full h-8 bg-background border border-border/60 focus:border-sky-500/50 rounded-lg px-2.5 text-xs text-foreground outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Work Description / Note (Optional)
                </label>
                <textarea
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  rows={3}
                  placeholder="What did you work on?"
                  className="w-full bg-background border border-border/60 focus:border-sky-500/50 rounded-lg p-2 text-xs text-foreground outline-none resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border/40">
                <button
                  type="button"
                  onClick={() => setLogModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg border border-border/60 text-xs text-muted-foreground hover:bg-muted/40"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-black text-xs font-semibold"
                >
                  Save Log
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
