import { useRef, useState } from "react";
import { Plus, Loader2 } from "lucide-react";

interface InlineCreateRowProps {
  onCreate: (title: string) => Promise<void>;
}

export default function InlineCreateRow({ onCreate }: InlineCreateRowProps) {
  const [active, setActive] = useState(false);
  const [title, setTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // §8 — a synchronous guard, not just the `submitting` state: state updates
  // are async, so a second Enter fired before the first re-render lands
  // would otherwise still see submitting=false and double-submit.
  const submittingRef = useRef(false);

  const submit = async () => {
    const trimmed = title.trim();
    if (!trimmed || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setTitle("");
    await onCreate(trimmed);
    submittingRef.current = false;
    setSubmitting(false);
    // Stay active so multiple issues can be added quickly in a row.
  };

  if (!active) {
    return (
      <button
        onClick={() => setActive(true)}
        className="w-full flex items-center gap-1.5 px-3 py-2 text-[11.5px] text-muted-foreground hover:text-sky-400 transition-colors"
      >
        <Plus className="h-3.5 w-3.5" /> Add task
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2 px-3 py-1.5">
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") {
            setActive(false);
            setTitle("");
          }
        }}
        onBlur={() => {
          if (!title.trim()) setActive(false);
        }}
        placeholder="What needs to be done?"
        className="flex-1 min-w-0 bg-background border border-sky-500/40 rounded-md px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground outline-none"
      />
      {submitting && <Loader2 className="h-3.5 w-3.5 text-muted-foreground animate-spin shrink-0" />}
    </div>
  );
}
