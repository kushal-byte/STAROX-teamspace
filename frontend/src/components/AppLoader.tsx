import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

// The one loading screen for app-level waits (signing in, checking access,
// redirects). Replaces the bare pulsing "Checking credentials..." text.
// Fades in after a short delay so a fast check never flashes on screen.
export default function AppLoader({ label, fullScreen = true }: { label?: string; fullScreen?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), 150);
    // A wait this long means the network or the server is stuck. Say so and
    // offer a retry instead of spinning forever.
    const s = setTimeout(() => setSlow(true), 12000);
    return () => { clearTimeout(t); clearTimeout(s); };
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label || "Loading"}
      className={cn(
        "flex items-center justify-center bg-background text-foreground transition-opacity duration-300",
        fullScreen ? "h-screen w-screen" : "h-full w-full py-20",
        visible ? "opacity-100" : "opacity-0"
      )}
    >
      <div className="flex flex-col items-center gap-5">
        <div className="relative h-14 w-14">
          <span className="absolute inset-0 rounded-full bg-sky-400/20 blur-xl starox-loader-glow" />
          <img src="/assets/images/strx.png" alt="" className="relative h-14 w-14 object-contain drop-shadow-[0_0_10px_rgba(102,214,255,0.45)]" />
        </div>
        <div className="h-[3px] w-36 overflow-hidden rounded-full bg-muted/60">
          <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-sky-500/0 via-sky-400 to-sky-500/0 starox-loader-bar" />
        </div>
        {label && <p className="text-[12px] text-muted-foreground">{label}</p>}
        {slow && (
          <div className="flex flex-col items-center gap-2 text-center animate-in fade-in duration-300">
            <p className="text-[12px] text-muted-foreground">Taking longer than usual. Check your connection.</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md border border-border px-3 py-1 text-[12px] text-foreground hover:bg-muted/50 transition-colors"
            >
              Retry
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
