import { useEffect, useRef, useState } from "react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { AlertTriangle, HelpCircle, PencilLine } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDialogStore } from "@/lib/dialogs";

// Renders confirmDialog()/promptDialog() requests (lib/dialogs.ts), one at a time.
/** Mount once near the app root. */
export default function DialogHost() {
  const current = useDialogStore((s) => s.queue[0]);
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (current?.kind === "prompt") setValue(current.opts.defaultValue || "");
  }, [current]);

  const finish = (ok: boolean) => {
    if (!current) return;
    useDialogStore.setState((s) => ({ queue: s.queue.slice(1) }));
    if (current.kind === "confirm") current.resolve(ok);
    else current.resolve(ok ? value : null);
  };

  const danger = current?.kind === "confirm" && current.opts.danger;
  const Icon = current?.kind === "prompt" ? PencilLine : danger ? AlertTriangle : HelpCircle;

  return (
    <AlertDialog.Root open={!!current} onOpenChange={(open) => { if (!open) finish(false); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <AlertDialog.Content
          onOpenAutoFocus={(e) => {
            if (current?.kind === "prompt") { e.preventDefault(); setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 0); }
          }}
          className="fixed left-1/2 top-1/2 z-[101] w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border/70 bg-popover p-5 shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          {current && (
            <form
              onSubmit={(e) => { e.preventDefault(); finish(true); }}
              className="space-y-4"
            >
              <div className="flex gap-3">
                <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", danger ? "bg-red-500/10 text-red-400" : "bg-sky-500/10 text-sky-400")}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 space-y-1">
                  <AlertDialog.Title className="text-[14px] font-semibold text-foreground break-words">{current.opts.title}</AlertDialog.Title>
                  {current.opts.description ? (
                    <AlertDialog.Description className="text-[12.5px] leading-relaxed text-muted-foreground break-words">{current.opts.description}</AlertDialog.Description>
                  ) : (
                    <AlertDialog.Description className="sr-only">{current.opts.title}</AlertDialog.Description>
                  )}
                </div>
              </div>

              {current.kind === "prompt" && (
                <label className="block space-y-1">
                  {current.opts.label && <span className="text-[12px] text-muted-foreground">{current.opts.label}</span>}
                  <input
                    ref={inputRef}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder={current.opts.placeholder}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-[13px] outline-none focus:border-sky-500/60"
                  />
                </label>
              )}

              <div className="flex justify-end gap-2">
                <AlertDialog.Cancel asChild>
                  <button type="button" className="rounded-md px-3 py-1.5 text-[12.5px] text-muted-foreground hover:bg-muted/40 hover:text-foreground">
                    {(current.kind === "confirm" && current.opts.cancelLabel) || "Cancel"}
                  </button>
                </AlertDialog.Cancel>
                <button
                  type="submit"
                  autoFocus={current.kind === "confirm"}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-[12.5px] font-medium text-white focus-visible:outline-none focus-visible:ring-2",
                    danger ? "bg-red-500 hover:bg-red-400 focus-visible:ring-red-400/50" : "bg-sky-500 hover:bg-sky-400 focus-visible:ring-sky-400/50"
                  )}
                >
                  {current.opts.confirmLabel || (current.kind === "prompt" ? "Save" : "Confirm")}
                </button>
              </div>
            </form>
          )}
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
