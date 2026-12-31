import { Maximize2, Minimize2, Expand } from "lucide-react";
import { useFocusMode } from "@/lib/focusMode";

/** Top-bar buttons: focus mode (hide chrome) and browser full screen. */
export function FocusModeButtons() {
  const { focus, toggleFocus, toggleFullScreen } = useFocusMode();
  return (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        onClick={toggleFocus}
        title={focus ? "Exit focus mode (Ctrl+Shift+F)" : "Focus mode: hide sidebar and top bar (Ctrl+Shift+F)"}
        aria-label="Toggle focus mode"
        aria-pressed={focus}
        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/50 hover:text-foreground transition-colors"
      >
        {focus ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
      </button>
      <button
        type="button"
        onClick={toggleFullScreen}
        title="Full screen (Ctrl+Shift+Enter)"
        aria-label="Toggle full screen"
        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/50 hover:text-foreground transition-colors"
      >
        <Expand className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/** Floating pill shown while focus mode is on, to get the chrome back. */
export function FocusModeExitPill() {
  const { focus, setFocus } = useFocusMode();
  if (!focus) return null;
  return (
    <button
      type="button"
      onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
        setFocus(false);
      }}
      title="Exit focus mode (Ctrl+Shift+F)"
      className="fixed top-1.5 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-1.5 rounded-full border border-border bg-background/80 px-2.5 py-1 text-[11px] text-muted-foreground opacity-40 hover:opacity-100 backdrop-blur-md shadow-sm transition-opacity"
    >
      <Minimize2 className="h-3 w-3" />
      Exit focus
    </button>
  );
}
