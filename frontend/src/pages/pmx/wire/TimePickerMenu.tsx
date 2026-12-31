import { useState } from "react";
import { timePresets, toLocalInput } from "./wireExtras";

/** A short list of times plus "Custom…", for reminders and scheduled send. */
export function TimePickerMenu({
  title,
  onPick,
  extra,
  className = "",
}: {
  title: string;
  onPick: (at: Date) => void;
  extra?: React.ReactNode;
  className?: string;
}) {
  const [custom, setCustom] = useState(false);
  const [value, setValue] = useState(() => toLocalInput(new Date(Date.now() + 60 * 60_000)));
  const valid = !Number.isNaN(new Date(value).getTime()) && new Date(value).getTime() > Date.now() + 30_000;

  return (
    <div role="menu" className={`w-56 rounded-lg border border-border bg-popover shadow-xl py-1 z-30 ${className}`}>
      <p className="px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/80">{title}</p>
      {timePresets().map((p) => (
        <button
          key={p.label}
          role="menuitem"
          onClick={() => onPick(p.at)}
          className="flex w-full items-center justify-between px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors"
        >
          {p.label}
          <span className="text-[10.5px] text-muted-foreground">{p.at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
        </button>
      ))}
      {!custom ? (
        <button role="menuitem" onClick={() => setCustom(true)} className="flex w-full px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors">
          Custom time…
        </button>
      ) : (
        <div className="px-3 py-1.5 space-y-1.5">
          <input
            type="datetime-local"
            value={value}
            min={toLocalInput(new Date())}
            onChange={(e) => setValue(e.target.value)}
            className="w-full rounded-md border border-border bg-background px-2 py-1 text-[12px] text-foreground"
          />
          <button
            disabled={!valid}
            onClick={() => onPick(new Date(value))}
            className="w-full rounded-md bg-sky-500 px-2 py-1 text-[12px] font-medium text-white disabled:opacity-40"
          >
            Set
          </button>
        </div>
      )}
      {extra}
    </div>
  );
}
