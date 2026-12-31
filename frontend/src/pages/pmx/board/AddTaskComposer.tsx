import { useState } from "react";
import { Plus } from "lucide-react";

export default function AddTaskComposer({ onCreate }: { onCreate: (title: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    await onCreate(title.trim());
    setSubmitting(false);
    setTitle("");
    setOpen(false);
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11.5px] text-muted-foreground hover:text-foreground hover:bg-muted/10 transition-colors">
        <Plus className="h-3.5 w-3.5" /> Add task
      </button>
    );
  }

  return (
    <div className="space-y-1.5 px-1">
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") {
            setOpen(false);
            setTitle("");
          }
        }}
        onBlur={() => !title.trim() && setOpen(false)}
        placeholder="Task title…"
        className="w-full bg-background border border-sky-500/40 rounded-lg px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground outline-none"
      />
      <div className="flex items-center gap-2">
        <button onClick={submit} disabled={!title.trim() || submitting} className="rounded-md bg-sky-500 hover:bg-sky-400 disabled:opacity-40 px-2.5 py-1 text-[11px] font-semibold text-black transition-colors">
          Create
        </button>
        <button onClick={() => { setOpen(false); setTitle(""); }} className="text-[11px] text-muted-foreground hover:text-foreground transition-colors">
          Cancel
        </button>
      </div>
    </div>
  );
}
