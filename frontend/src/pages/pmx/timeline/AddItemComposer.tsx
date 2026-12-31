import { useState } from "react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";

interface AddItemComposerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: React.ReactNode;
  onCreate: (payload: { title: string; startDate?: string; dueDate?: string }) => Promise<void>;
}

// A tiny inline composer (not the full CreateIssueModal dialog) — task name
// + optional start/end dates, placed directly on the timeline (or into the
// unscheduled tray if no dates given) on create.
export default function AddItemComposer({ open, onOpenChange, trigger, onCreate }: AddItemComposerProps) {
  const [title, setTitle] = useState("");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setTitle("");
    setStartDate("");
    setDueDate("");
  };

  const submit = async () => {
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    await onCreate({ title: title.trim(), startDate: startDate || undefined, dueDate: dueDate || undefined });
    setSubmitting(false);
    reset();
    onOpenChange(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        if (!v) reset();
        onOpenChange(v);
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-3 space-y-2">
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="Task name…"
          className="w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 py-1.5 text-[12.5px] text-foreground placeholder:text-muted-foreground outline-none"
        />
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[9.5px] text-muted-foreground uppercase tracking-wider font-semibold">Start date</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="mt-0.5 w-full h-7 bg-background border border-border/50 focus:border-sky-500/40 rounded-md px-1.5 text-[11px] text-foreground outline-none" />
          </div>
          <div>
            <label className="text-[9.5px] text-muted-foreground uppercase tracking-wider font-semibold">End date</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="mt-0.5 w-full h-7 bg-background border border-border/50 focus:border-sky-500/40 rounded-md px-1.5 text-[11px] text-foreground outline-none" />
          </div>
        </div>
        <button
          onClick={submit}
          disabled={!title.trim() || submitting}
          className="w-full rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 px-3 py-1.5 text-[12px] font-semibold text-black transition-colors"
        >
          Create
        </button>
      </PopoverContent>
    </Popover>
  );
}
