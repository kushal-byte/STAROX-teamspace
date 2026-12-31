import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal, Check } from "lucide-react";
import { RELATED_WORK_TABS, type RelatedWorkTabId } from "./RelatedWorkTabs";

// §22 — show/hide with a fixed, sensible order (scope-down from drag-to-
// reorder, see plan: no such interaction exists elsewhere in Ops today).
export default function CustomizeViewMenu({ visible, onChange }: { visible: RelatedWorkTabId[]; onChange: (next: RelatedWorkTabId[]) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const toggle = (id: RelatedWorkTabId) => {
    onChange(visible.includes(id) ? visible.filter((v) => v !== id) : [...visible, id]);
  };

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-border/40 text-[11.5px] text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" /> Customize view
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 w-56 rounded-lg border border-border bg-popover shadow-xl py-1.5 z-30 max-h-80 overflow-y-auto">
          {RELATED_WORK_TABS.map((t) => {
            const on = visible.includes(t.id);
            return (
              <button
                key={t.id}
                onClick={() => toggle(t.id)}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left"
              >
                <span className={`h-3.5 w-3.5 rounded border flex items-center justify-center shrink-0 ${on ? "bg-primary border-primary" : "border-border"}`}>
                  {on && <Check className="h-2.5 w-2.5 text-primary-foreground" />}
                </span>
                <t.icon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                {t.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
