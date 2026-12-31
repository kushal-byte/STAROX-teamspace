import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import type { PmxSprint } from "@/lib/pmxStore";

interface CreateSprintModalProps {
  open: boolean;
  onClose: () => void;
  editingSprint?: PmxSprint | null;
  onSave: (payload: { name: string; goal?: string; startDate?: string; endDate?: string; capacityPoints?: number }) => Promise<boolean>;
}

export default function CreateSprintModal({ open, onClose, editingSprint, onSave }: CreateSprintModalProps) {
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [capacityPoints, setCapacityPoints] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(editingSprint?.name || "");
    setGoal(editingSprint?.goal || "");
    setStartDate(editingSprint?.startDate ? editingSprint.startDate.slice(0, 10) : "");
    setEndDate(editingSprint?.endDate ? editingSprint.endDate.slice(0, 10) : "");
    setCapacityPoints(editingSprint?.capacityPoints ? String(editingSprint.capacityPoints) : "");
  }, [open, editingSprint]);

  const submit = async () => {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    const ok = await onSave({
      name: name.trim(),
      goal: goal.trim() || undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      capacityPoints: capacityPoints ? Number(capacityPoints) : undefined,
    });
    setSubmitting(false);
    if (ok) onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{editingSprint ? "Edit sprint" : "Create sprint"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Sprint name"
            className="w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none"
          />
          <input
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Sprint goal (optional)"
            className="w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none"
          />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Start date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full h-9 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-xs text-foreground outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">End date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 w-full h-9 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-xs text-foreground outline-none"
              />
            </div>
          </div>
          <div>
            <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Capacity (points, optional)</label>
            <input
              type="number"
              min={0}
              value={capacityPoints}
              onChange={(e) => setCapacityPoints(e.target.value)}
              placeholder="e.g. 30"
              className="mt-1 w-full h-9 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-xs text-foreground placeholder:text-muted-foreground outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button onClick={onClose} className="px-3.5 py-2 rounded-lg border border-border/50 hover:bg-muted/30 text-xs font-medium text-foreground transition-colors">
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={!name.trim() || submitting}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-xs font-semibold text-black transition-colors"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {editingSprint ? "Save" : "Create sprint"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
