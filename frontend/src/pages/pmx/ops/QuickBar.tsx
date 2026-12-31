import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUp, CalendarDays, Flag, Loader2, Tag, User } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";
import { describeIntent, dueLabel, localDay, parseQuick, suggestCommands } from "@/lib/quickBar";
import { OPS_TOOLS } from "@/lib/opsTools";
import { cn } from "@/lib/utils";
import { useTaskMoves } from "./useTaskMoves";

const PRIORITY_NAME: Record<string, string> = { highest: "Urgent", high: "High", medium: "Medium", low: "Low" };

/**
 * One box for all of Ops: type a task in plain words, or "/" for commands.
 * New tasks go to the person typing unless they name someone else.
 */
export default function QuickBar({ autoFocus, onRan, draft }: {
  autoFocus?: boolean;
  onRan?: () => void;
  /** Text to put in the box, e.g. from an example. A new object refills it. */
  draft?: { text: string };
}) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { tasks, members, createTask, updateTask } = usePmxStore();
  const { finish, start } = useTaskMoves();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const selfId: string | undefined = (window as any).Clerk?.user?.id;

  useEffect(() => { if (autoFocus) inputRef.current?.focus(); }, [autoFocus]);
  useEffect(() => {
    if (!draft) return;
    setText(draft.text);
    inputRef.current?.focus();
  }, [draft]);

  const intent = useMemo(() => parseQuick(text, { tasks, members, selfId, pages: OPS_TOOLS }), [text, tasks, members, selfId]);
  const suggestions = suggestCommands(text);
  useEffect(() => setPicked(0), [text]);

  const choose = (id: string) => {
    setText(`/${id} `);
    inputRef.current?.focus();
  };

  const run = async () => {
    if (busy || intent.kind === "empty" || intent.kind === "incomplete") return;
    setBusy(true);
    let ok = true;
    try {
      switch (intent.kind) {
        case "create": {
          const { assigneeName: _name, ...task } = intent.task;
          const made = await createTask({ ...task, description: task.title, assigneeUserId: task.assigneeUserId ?? selfId });
          ok = !!made;
          if (made) toast({ title: `Added ${made.key ?? "task"}`, description: made.title });
          break;
        }
        case "done": ok = await finish(intent.task._id); break;
        case "start": ok = await start(intent.task._id); break;
        case "block": ok = !!(await updateTask(intent.task._id, { isBlocked: true, blockedReason: intent.reason, blockedAt: new Date().toISOString() })); break;
        case "unblock": ok = !!(await updateTask(intent.task._id, { isBlocked: false, blockedReason: "" })); break;
        case "assign": ok = !!(await updateTask(intent.task._id, { assigneeUserId: intent.userId })); break;
        case "due": ok = !!(await updateTask(intent.task._id, { dueDate: intent.dueDate })); break;
        case "go": navigate(`/pmx/ops/${intent.path}`); break;
      }
    } finally {
      setBusy(false);
    }
    // On failure the text stays, so nothing has to be typed twice.
    if (!ok) return;
    if (intent.kind === "block" || intent.kind === "unblock" || intent.kind === "assign" || intent.kind === "due") toast({ title: "Updated", description: describeIntent(intent) });
    setText("");
    onRan?.();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (suggestions.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setPicked((i) => (i + (e.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        choose(suggestions[picked].id);
        return;
      }
    }
    if (e.key === "Escape" && text) {
      e.stopPropagation();
      setText("");
    } else if (e.key === "Enter") {
      e.preventDefault();
      void run();
    }
  };

  const ready = intent.kind !== "empty" && intent.kind !== "incomplete";
  const created = intent.kind === "create" ? intent.task : null;
  const today = localDay(new Date());

  return (
    <div className="relative">
      <div data-tour="add" className="flex items-center gap-2 rounded-2xl border border-border/70 bg-card px-4 py-2 transition-shadow focus-within:border-sky-500/60 focus-within:shadow-[0_0_0_4px_rgba(56,189,248,0.12)]">
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="What needs doing? Type / for commands"
          aria-label="Add a task or type a command"
          aria-describedby="quick-bar-preview"
          data-testid="quick-bar"
          className="h-9 min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground/70"
        />
        <button
          type="button"
          onClick={() => void run()}
          disabled={!ready || busy}
          aria-label={ready ? describeIntent(intent) : "Add"}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-opacity disabled:opacity-35"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
        </button>
      </div>

      {suggestions.length > 0 ? (
        <ul role="listbox" aria-label="Commands" className="absolute inset-x-0 top-full z-30 mt-2 max-h-80 overflow-y-auto rounded-xl border border-border/70 bg-popover p-1.5 shadow-xl">
          {suggestions.map((c, i) => (
            <li key={c.id}>
              <button
                type="button"
                role="option"
                aria-selected={i === picked}
                onMouseDown={(e) => { e.preventDefault(); choose(c.id); }}
                onMouseEnter={() => setPicked(i)}
                className={cn("flex w-full items-baseline gap-3 rounded-lg px-3 py-2 text-left", i === picked && "bg-muted")}
              >
                <span className="w-20 shrink-0 text-[13px] font-semibold text-foreground">/{c.id}</span>
                <span className="min-w-0 flex-1 text-[13px] text-foreground/85">{c.description}</span>
                <span className="hidden truncate text-[12px] text-muted-foreground sm:block">{c.usage}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div id="quick-bar-preview" aria-live="polite" className="mt-2 flex min-h-[22px] flex-wrap items-center gap-x-3 gap-y-1 px-4 text-[12.5px] text-muted-foreground">
          {intent.kind !== "empty" && <span className={ready ? "text-foreground/85" : undefined}>{describeIntent(intent)}</span>}
          {created && (
            <>
              <span className="inline-flex items-center gap-1"><User className="h-3 w-3" /> {created.assigneeName ?? "You"}</span>
              {created.dueDate && <span className="inline-flex items-center gap-1"><CalendarDays className="h-3 w-3" /> {dueLabel(created.dueDate, today)?.text}</span>}
              {created.priority && <span className="inline-flex items-center gap-1"><Flag className="h-3 w-3" /> {PRIORITY_NAME[created.priority]}</span>}
              {created.labels.map((l) => <span key={l} className="inline-flex items-center gap-1"><Tag className="h-3 w-3" /> {l}</span>)}
            </>
          )}
        </div>
      )}
    </div>
  );
}
