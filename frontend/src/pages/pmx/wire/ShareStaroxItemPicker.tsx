import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { usePmxStore } from "@/lib/pmxStore";
import { fetchShareable } from "./api";
import { sharedKind } from "./sharedKinds";
import type { WireSharedRef } from "./wireStore";

type Item = WireSharedRef & { group: "Ops" };

/** Search everything in Ops and drop one item into the chat as a card. */
export function ShareStaroxItemPicker({ onClose, onShare }: { onClose: () => void; onShare: (ref: WireSharedRef) => void }) {
  const projectId = usePmxStore((s) => s.projectId);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!projectId) return;
    let current = true;
    const timer = setTimeout(async () => {
      const json = await fetchShareable(projectId, search.trim()).catch(() => null);
      if (!current) return;
      setFailed(!json?.success);
      if (json?.success) setItems(json.data.items);
    }, search ? 200 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [projectId, search, attempt]);

  const shown = items || [];
  // A few of each kind, so one busy part doesn't bury the others.
  const limit = (kind: string) => (search.trim() || open.has(kind) ? Infinity : 4);
  const kinds = [...new Set(shown.map((i) => i.kind))];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[min(600px,85vh)] max-w-lg flex-col gap-0 overflow-hidden p-0">
        <div className="shrink-0 px-5 pb-3 pt-5">
          <DialogTitle className="text-[15px]">Share from Ops</DialogTitle>
          <DialogDescription className="mt-1 text-[12.5px]">Anything from Ops. It posts to this chat as a card.</DialogDescription>
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search everything" aria-label="Search everything"
              className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-[13.5px] text-foreground outline-none focus:border-primary" />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-border/60 px-3 py-3">
          {failed ? (
            <div className="px-2 py-10 text-center text-[13px] text-muted-foreground">
              Couldn't load your items. <button type="button" className="text-primary hover:underline" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
            </div>
          ) : items === null ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading</div>
          ) : shown.length === 0 ? (
            <div className="px-2 py-10 text-center text-[13px] text-muted-foreground">
              {search.trim() ? `Nothing matches "${search.trim()}".` : "Nothing here yet."}
            </div>
          ) : kinds.map((kind) => {
            const { icon: Icon, plural: name, tile } = sharedKind(kind);
            const all = shown.filter((i) => i.kind === kind);
            return (
              <section key={kind} aria-label={name} className="mb-3">
                <h3 className="px-2 pb-1 text-[12px] font-semibold text-muted-foreground">{name}</h3>
                {all.slice(0, limit(kind)).map(({ group: _group, ...ref }) => (
                  <button key={ref.refId} type="button" onClick={() => onShare(ref)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted/60">
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tile}`}><Icon className="h-4 w-4" /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium text-foreground">{ref.title}</span>
                      {ref.subtitle && <span className="block truncate text-[12px] text-muted-foreground">{ref.subtitle}</span>}
                    </span>
                  </button>
                ))}
                {all.length > limit(kind) && (
                  <button type="button" onClick={() => setOpen((s) => new Set(s).add(kind))} className="px-2 py-1 text-[12px] text-primary hover:underline">See all {all.length}</button>
                )}
              </section>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
