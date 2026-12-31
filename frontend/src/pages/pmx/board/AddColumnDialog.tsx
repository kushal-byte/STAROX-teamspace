import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PmxBoardColumnColor } from "@/lib/pmxStore";
import { COLUMN_COLOR_STYLES } from "./utils";

const COLORS: PmxBoardColumnColor[] = ["neutral", "blue", "purple", "green"];

interface AddColumnDialogProps {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: { name: string; category: "todo" | "in_progress" | "review" | "done"; color: PmxBoardColumnColor }) => Promise<boolean>;
}

export default function AddColumnDialog({ open, onClose, onCreate }: AddColumnDialogProps) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<PmxBoardColumnColor>("neutral");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    // New custom columns default to the "in_progress" legacy bucket — the
    // safe default for anything that isn't explicitly a terminal/done state;
    // a user who wants a literal "Blocked" or "QA" stage still gets it
    // grouped correctly everywhere that only knows the 4 legacy statuses.
    const ok = await onCreate({ name: name.trim(), category: "in_progress", color });
    setSubmitting(false);
    if (ok) {
      setName("");
      setColor("neutral");
      onClose();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Add workflow stage</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Name</label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              placeholder="e.g. QA"
              className="mt-1 w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none"
            />
          </div>
          <div>
            <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Color</label>
            <div className="mt-1.5 flex items-center gap-2">
              {COLORS.map((c) => {
                const style = COLUMN_COLOR_STYLES[c];
                return (
                  <button
                    key={c}
                    onClick={() => setColor(c)}
                    className={cn("h-7 w-7 rounded-full border-2 flex items-center justify-center transition-colors", color === c ? "border-sky-500" : "border-transparent")}
                  >
                    <span className={cn("h-3.5 w-3.5 rounded-full", style.dot)} />
                  </button>
                );
              })}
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
            Add stage
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
