import { useNavigate } from "react-router-dom";
import { ArrowUpRight, Video } from "lucide-react";
import { cn } from "@/lib/utils";
import { sharedKind } from "./sharedKinds";
import type { WireMessage } from "./wireStore";

/** Status and priority words get a colour; everything else stays quiet. */
function chipTone(text: string) {
  if (/^(done|completed?|shipped|released|resolved)$/i.test(text)) return "bg-emerald-500/10 text-emerald-600";
  if (/^(in progress|in review|active)$/i.test(text)) return "bg-sky-500/10 text-sky-600";
  if (/^(high|highest|critical|urgent)( priority)?$/i.test(text)) return "bg-amber-500/10 text-amber-600";
  return "bg-muted/70 text-muted-foreground";
}
const chipText = (text: string) => (/^todo$/i.test(text) ? "To do" : text[0].toUpperCase() + text.slice(1));

/** A task, page, report or anything else from STAROX, shown inside a chat. */
export function SharedCard({ item }: { item: NonNullable<WireMessage["sharedRef"]> }) {
  const navigate = useNavigate();
  const { icon: Icon, label, tile } = sharedKind(item.kind);
  const chips = (item.subtitle || "").split(" · ").filter(Boolean);

  const body = (
    <>
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", tile)}><Icon className="h-[18px] w-[18px]" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] text-muted-foreground">{label}</span>
        <span className="mt-px line-clamp-2 text-[14px] font-medium leading-snug text-foreground">{item.title}</span>
        {chips.length > 0 && (
          <span className="mt-2 flex flex-wrap gap-1.5">
            {chips.map((c, i) => <span key={i} className={cn("rounded-md px-1.5 py-0.5 text-[11.5px] font-medium", chipTone(c))}>{chipText(c)}</span>)}
          </span>
        )}
      </span>
    </>
  );
  const frame = "mt-1.5 flex w-full max-w-md items-start gap-3 rounded-xl border border-border bg-card p-3 text-left";

  // A meeting's join link is the point, so it gets the main button.
  if (item.kind === "meeting") {
    return (
      <div className={frame}>
        {body}
        <span className="flex shrink-0 flex-col items-stretch gap-1 text-center">
          {item.externalUrl && (
            <a href={item.externalUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[12.5px] font-semibold text-primary-foreground hover:bg-primary/90">
              <Video className="h-3.5 w-3.5" /> Join
            </a>
          )}
          <button type="button" onClick={() => navigate(item.url)} className="rounded-lg px-3 py-1 text-[12px] text-muted-foreground hover:text-foreground">Details</button>
        </span>
      </div>
    );
  }
  return (
    <button type="button" onClick={() => navigate(item.url)} aria-label={`Open ${label}: ${item.title}`}
      className={cn(frame, "group/card transition-colors hover:border-primary/50 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50")}>
      {body}
      <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover/card:text-primary" />
    </button>
  );
}
