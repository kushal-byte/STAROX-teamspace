import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import type { PmxMilestone, PmxWorkspaceMember } from "@/lib/pmxStore";

interface MilestoneEditDialogProps {
  open: boolean;
  onClose: () => void;
  editingMilestone?: PmxMilestone | null;
  members: PmxWorkspaceMember[];
  onSave: (payload: { name: string; description?: string; ownerUserId?: string; startDate?: string; targetDate?: string }) => Promise<boolean>;
}

export default function MilestoneEditDialog({ open, onClose, editingMilestone, members, onSave }: MilestoneEditDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [ownerUserId, setOwnerUserId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(editingMilestone?.name || "");
    setDescription(editingMilestone?.description || "");
    setOwnerUserId(editingMilestone?.ownerUserId || "");
    setStartDate(editingMilestone?.startDate ? editingMilestone.startDate.slice(0, 10) : "");
    setTargetDate(editingMilestone?.targetDate ? editingMilestone.targetDate.slice(0, 10) : "");
  }, [open, editingMilestone]);

  const submit = async () => {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    const ok = await onSave({
      name: name.trim(),
      description: description.trim() || undefined,
      ownerUserId: ownerUserId || undefined,
      startDate: startDate || undefined,
      targetDate: targetDate || undefined,
    });
    setSubmitting(false);
    if (ok) onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{editingMilestone ? "Edit milestone" : "Add milestone"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Milestone name"
            className="w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            rows={2}
            className="w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none resize-none"
          />
          <div>
            <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Owner</label>
            <Select value={ownerUserId || "unassigned"} onValueChange={(v) => setOwnerUserId(v === "unassigned" ? "" : v)}>
              <SelectTrigger className="mt-1 h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unassigned" className="text-xs">Unassigned</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.userId} value={m.userId} className="text-xs">{m.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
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
              <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Target date</label>
              <input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="mt-1 w-full h-9 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-xs text-foreground outline-none"
              />
            </div>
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
            {editingMilestone ? "Save" : "Add milestone"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
