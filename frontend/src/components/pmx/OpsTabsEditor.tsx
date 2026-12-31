import { ArrowDown, ArrowUp, Check, Eye, EyeOff, RotateCcw, SlidersHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  OPS_TAB_PRESETS,
  applyOpsTabLayout,
  layoutFromPreset,
  matchingPreset,
  type OpsTabLayout,
} from "@/lib/opsTabs";

type Tab = { name: string; icon: LucideIcon; path: string };

/**
 * "Edit" at the end of the Ops tab strip: pick a preset or choose exactly
 * which tools show and in what order. Changes apply live.
 */
export default function OpsTabsEditor({
  tabs,
  layout,
  activePath,
  onChange,
  defaultLabel,
  usingDefault,
}: {
  tabs: Tab[];
  layout: OpsTabLayout | null;
  activePath: string;
  /** Saving null goes back to this person's team default. */
  onChange: (layout: OpsTabLayout | null) => void;
  defaultLabel?: string;
  usingDefault?: boolean;
}) {
  const allPaths = tabs.map((t) => t.path);
  const { ordered, visible } = applyOpsTabLayout(tabs, layout);
  const hidden = new Set(ordered.filter((t) => !visible.includes(t)).map((t) => t.path));
  const preset = matchingPreset(allPaths, layout);

  const commit = (order: string[], hiddenPaths: Set<string>) => {
    // Never allow hiding everything.
    if (hiddenPaths.size >= order.length) return;
    onChange({ order, hidden: [...hiddenPaths] });
  };

  const toggle = (path: string) => {
    const next = new Set(hidden);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    commit(ordered.map((t) => t.path), next);
  };

  const move = (index: number, dir: -1 | 1) => {
    const order = ordered.map((t) => t.path);
    const j = index + dir;
    if (j < 0 || j >= order.length) return;
    [order[index], order[j]] = [order[j], order[index]];
    commit(order, hidden);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Choose which Ops tools show here"
          aria-label="Edit tabs"
          data-testid="ops-edit-tabs"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[11.5px] font-medium text-muted-foreground hover:bg-muted/50 hover:text-foreground transition-colors"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b border-border/60 px-3 py-2.5">
          <p className="text-[12.5px] font-semibold text-foreground">Ops tabs</p>
          <p className="text-[11px] text-muted-foreground">Show only the tools you need. Add or hide any tool; saved for you in this workspace.</p>
          {defaultLabel && (
            <p className="mt-1.5 rounded-md bg-muted/40 px-2 py-1 text-[10.5px] text-muted-foreground">
              Default for you: <span className="text-foreground">{defaultLabel}</span>
              {usingDefault ? " · in use" : ""}
            </p>
          )}
        </div>

        <div className="px-3 pt-2.5">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/80">Presets</p>
          <div className="grid grid-cols-2 gap-1.5">
            {OPS_TAB_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onChange(layoutFromPreset(allPaths, p))}
                className={cn(
                  "rounded-lg border px-2 py-1.5 text-left transition-colors",
                  preset === p.id ? "border-sky-500/50 bg-sky-500/10" : "border-border/60 hover:bg-muted/40"
                )}
              >
                <span className="flex items-center justify-between text-[11.5px] font-medium text-foreground">
                  {p.name}
                  {preset === p.id && <Check className="h-3 w-3 text-sky-400" />}
                </span>
                <span className="block text-[10px] text-muted-foreground">{p.description}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onChange({ order: allPaths, hidden: [] })}
            className={cn(
              "mt-1.5 w-full rounded-lg border px-2 py-1.5 text-left text-[11.5px] font-medium transition-colors",
              preset === "all" ? "border-sky-500/50 bg-sky-500/10 text-foreground" : "border-border/60 text-foreground hover:bg-muted/40"
            )}
          >
            Everything ({tabs.length} tools)
          </button>
        </div>

        <div className="px-3 pb-1 pt-3">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/80">Custom</p>
        </div>
        <ul className="px-1.5 pb-2" aria-label="Ops tabs">
          {ordered.map((t, i) => {
            const isHidden = hidden.has(t.path);
            const lastVisible = !isHidden && visible.length === 1;
            return (
              <li key={t.path} className="group flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-muted/40">
                <button
                  type="button"
                  onClick={() => toggle(t.path)}
                  disabled={lastVisible}
                  aria-pressed={!isHidden}
                  title={lastVisible ? "Keep at least one tab" : isHidden ? `Show ${t.name}` : `Hide ${t.name}`}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-not-allowed"
                >
                  {isHidden ? <EyeOff className="h-3.5 w-3.5 text-muted-foreground/50" /> : <Eye className="h-3.5 w-3.5 text-sky-400" />}
                  <t.icon className={cn("h-3.5 w-3.5", isHidden ? "text-muted-foreground/40" : "text-muted-foreground")} />
                  <span className={cn("truncate text-[12px]", isHidden ? "text-muted-foreground/60 line-through" : "text-foreground")}>{t.name}</span>
                  {t.path === activePath && <span className="text-[9.5px] text-sky-400">open</span>}
                </button>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${t.name} up`} className="rounded p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-muted disabled:opacity-0 touch-reveal">
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === ordered.length - 1} aria-label={`Move ${t.name} down`} className="rounded p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-muted disabled:opacity-0 touch-reveal">
                  <ArrowDown className="h-3 w-3" />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="sticky bottom-0 flex items-center justify-between border-t border-border/60 bg-popover px-3 py-2">
          <span className="text-[10.5px] text-muted-foreground">{visible.length} of {tabs.length} shown</span>
          <button type="button" onClick={() => onChange(null)} className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
            <RotateCcw className="h-3 w-3" /> Reset to default
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
