import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import type { PmxBoardColumn } from "@/lib/pmxStore";

interface ArchiveColumnDialogProps {
  open: boolean;
  column: PmxBoardColumn | null;
  taskCount: number;
  otherColumns: PmxBoardColumn[];
  onClose: () => void;
  onConfirm: (targetColumnId: string) => Promise<void>;
}

export default function ArchiveColumnDialog({ open, column, taskCount, otherColumns, onClose, onConfirm }: ArchiveColumnDialogProps) {
  const [targetId, setTargetId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!targetId || submitting) return;
    setSubmitting(true);
    await onConfirm(targetId);
    setSubmitting(false);
    setTargetId("");
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Archive "{column?.name}"</DialogTitle>
        </DialogHeader>
        <p className="text-[12.5px] text-muted-foreground">
          {taskCount} task{taskCount === 1 ? "" : "s"} in this stage. Move them somewhere before archiving.
        </p>
        <div>
          <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Move existing tasks to...</label>
          <Select value={targetId} onValueChange={setTargetId}>
            <SelectTrigger className="mt-1 h-9 text-xs">
              <SelectValue placeholder="Choose a stage" />
            </SelectTrigger>
            <SelectContent>
              {otherColumns.map((c) => (
                <SelectItem key={c._id} value={c._id} className="text-xs">
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button onClick={onClose} className="px-3.5 py-2 rounded-lg border border-border/50 hover:bg-muted/30 text-xs font-medium text-foreground transition-colors">
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={!targetId || submitting}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-500 hover:bg-red-400 disabled:opacity-40 text-xs font-semibold text-white transition-colors"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Archive
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
