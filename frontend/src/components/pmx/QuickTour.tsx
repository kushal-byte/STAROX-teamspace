import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuthStore } from "@/lib/authStore";
import { useFocusMode } from "@/lib/focusMode";
import { usePmxStore } from "@/lib/pmxStore";
import { markTourDone, tourDone, useTourStore } from "@/lib/tourStore";
import { cn } from "@/lib/utils";

interface Step {
  /** data-tour value of the thing to light up. None = centred card. */
  target?: string;
  title: string;
  body: string;
  example?: string;
}

const ADD: Step = {
  target: "add",
  title: "Add a task by typing it",
  body: "Write it the way you'd say it. The day and priority are picked up for you.",
  example: "Send the invoice Friday !high",
};
const STEPS: Step[] = [
  {
    target: "next",
    title: "Start with the top one",
    body: "Today puts your most important task first. Press Done when it's finished. You earn points and keep your streak going.",
  },
  {
    target: "tabs",
    title: "Same tasks, different views",
    body: "Board is for dragging work along. Plan is for deciding what comes next. Everything else is under More.",
  },
  {
    target: "wire",
    title: "Talk about it in Wire",
    body: "Channels, direct messages and meetings for your team. You can share any task straight into a chat.",
  },
];

type Box = { top: number; left: number; width: number; height: number };
const GAP = 12;
const EDGE = 12;
const PAD = 6;

/** The first visible match, trimmed to the part that is on screen. */
function findTarget(name: string): { el: HTMLElement; box: Box } | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const top = Math.max(r.top - PAD, 4);
    const left = Math.max(r.left - PAD, 4);
    return { el, box: { top, left, width: Math.min(r.right + PAD, window.innerWidth - 4) - left, height: Math.min(r.bottom + PAD, window.innerHeight - 4) - top } };
  }
  return null;
}

/** Below, right, above or left of the target: the first side with room. */
function placeCard(box: Box | null, card: { width: number; height: number }) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clamp = (v: number, size: number, max: number) => Math.max(EDGE, Math.min(v, max - size - EDGE));
  if (!box) return { left: clamp((vw - card.width) / 2, card.width, vw), top: clamp((vh - card.height) / 2, card.height, vh) };
  const right = box.left + box.width;
  const bottom = box.top + box.height;
  if (bottom + GAP + card.height + EDGE <= vh) return { left: clamp(box.left, card.width, vw), top: bottom + GAP };
  if (right + GAP + card.width + EDGE <= vw) return { left: right + GAP, top: clamp(box.top, card.height, vh) };
  if (box.top - GAP - card.height >= EDGE) return { left: clamp(box.left, card.width, vw), top: box.top - GAP - card.height };
  if (box.left - GAP - card.width >= EDGE) return { left: box.left - GAP - card.width, top: clamp(box.top, card.height, vh) };
  return { left: clamp(box.left, card.width, vw), top: vh - card.height - EDGE };
}

/**
 * One-minute guide for someone new: a welcome, then a few stops that light up
 * the real thing on screen. It can be skipped at any point.
 */
export default function QuickTour() {
  const { open, startTour, endTour } = useTourStore();
  const userId = useAuthStore((s) => s.user?.uid);
  const name = useAuthStore((s) => s.user?.displayName)?.split(" ")[0];
  const role = usePmxStore((s) => s.role);
  const ready = usePmxStore((s) => s.workspaces.length > 0 && !s.loading.tasks);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const focus = useFocusMode((s) => s.focus);

  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  // Viewers can't add tasks, so they don't get that stop.
  const stops = role === "viewer" ? STEPS : [ADD, ...STEPS];
  const step: Step = index === 0
    ? { title: name ? `Welcome, ${name}` : "Welcome", body: "Want a one-minute look around? You can skip it now and find it later in your account menu." }
    : stops[index - 1];
  const isMobile = useIsMobile();
  const last = index === stops.length;
  const onToday = /\/ops(\/today)?\/?$/.test(pathname);

  // Only greets people who land on Today. Someone who followed a link to a
  // message or a task came to do something else.
  useEffect(() => {
    if (open || focus || !userId || !ready || !onToday || tourDone(userId)) return;
    const t = window.setTimeout(() => { if (!document.querySelector('[role="dialog"]')) startTour(); }, 700);
    return () => window.clearTimeout(t);
  }, [open, focus, userId, ready, onToday, startTour]);

  // Every stop is on Today, with the sidebar showing.
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement as HTMLElement | null;
    setIndex(0);
    if (useFocusMode.getState().focus) useFocusMode.getState().setFocus(false);
    if (!onToday) navigate("/pmx/ops/today");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Follow the target through scrolling, resizing and late-loading content.
  const target = step.target;
  useLayoutEffect(() => {
    if (!open) return;
    let frame = 0;
    let shown: HTMLElement | null = null;
    let before = "";
    const follow = () => {
      const found = target ? findTarget(target) : null;
      if (found && found.el !== shown) {
        shown = found.el;
        found.el.scrollIntoView?.({ block: "nearest", behavior: "auto" });
      }
      const size = { width: card.current?.offsetWidth ?? 0, height: card.current?.offsetHeight ?? 0 };
      const place = placeCard(found?.box ?? null, size);
      const now = JSON.stringify([found?.box, place]);
      if (now !== before && size.width) {
        before = now;
        setBox(found?.box ?? null);
        setPos(place);
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [open, target]);

  useEffect(() => { if (open) primary.current?.focus(); }, [open, index]);

  const finish = (tryIt = false) => {
    if (userId) markTourDone(userId);
    if (tryIt) opener.current = document.querySelector<HTMLElement>('[data-testid="quick-bar"]');
    endTour();
  };
  const next = () => (last ? finish(true) : setIndex(index + 1));

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => { if (!o) finish(); }}>
      <DialogPrimitive.Portal>
        {/* Dims the page; with a target, its shadow does the dimming instead. */}
        <div
          aria-hidden
          data-testid="tour-spotlight"
          className={cn(
            "pointer-events-none fixed z-[90]",
            box ? "rounded-2xl outline outline-2 outline-primary transition-all duration-300 motion-reduce:transition-none" : "inset-0 bg-black/60"
          )}
          style={box ? { ...box, boxShadow: "0 0 0 200vmax rgb(0 0 0 / 0.6)" } : undefined}
        />
        <DialogPrimitive.Content
          ref={card}
          onOpenAutoFocus={(e) => { e.preventDefault(); primary.current?.focus(); }}
          onCloseAutoFocus={(e) => { e.preventDefault(); opener.current?.focus?.(); }}
          onInteractOutside={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" && index > 0 && !last) next();
            if (e.key === "ArrowLeft" && index > 0) setIndex(index - 1);
          }}
          className={cn(
            "fixed z-[91] max-h-[calc(100dvh-1.5rem)] w-[min(340px,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl outline-none",
            pos ? "transition-[top,left] duration-300 motion-reduce:transition-none" : "opacity-0"
          )}
          style={pos ?? { left: 0, top: 0 }}
        >
          <DialogPrimitive.Title className="text-[17px] font-semibold tracking-tight text-foreground">{step.title}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{step.target === "wire" && isMobile ? `Open this menu for Wire. ${step.body}` : step.body}</DialogPrimitive.Description>
          {step.example && <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-[13.5px] text-foreground">{step.example}</p>}

          <div className="mt-5 flex items-center gap-2">
            {index === 0 ? (
              <button type="button" onClick={() => finish()} className="h-9 rounded-lg px-3 text-[13.5px] text-muted-foreground hover:bg-muted/60 hover:text-foreground">Skip</button>
            ) : (
              <>
                <span className="text-[12.5px] tabular-nums text-muted-foreground">{index} of {stops.length}</span>
                {!last && <button type="button" onClick={() => finish()} className="h-9 rounded-lg px-2 text-[13px] text-muted-foreground hover:text-foreground">Skip</button>}
              </>
            )}
            <div className="ml-auto flex gap-2">
              {index > 0 && (
                <button type="button" onClick={() => setIndex(index - 1)} className="h-9 rounded-lg border border-border px-3 text-[13.5px] text-foreground hover:bg-muted/60">Back</button>
              )}
              <button ref={primary} type="button" onClick={next} className="h-9 rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-primary/90">
                {index === 0 ? "Show me around" : last ? "Start working" : "Next"}
              </button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
