/**
 * Catches a render error so one broken page never blanks the whole app.
 *
 * The common case is a stale chunk: after a deploy, a tab still running the
 * previous build asks for a lazy page file that no longer exists, and the
 * import throws. That is fixed by loading the new build, so it reloads once
 * on its own (guarded, so a real outage can't loop). Anything else shows a
 * short message with Try again / Reload instead of an empty screen.
 */
import { Component, type ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

const RELOAD_KEY = "starox.chunkReloadAt";

export function isChunkLoadError(error: unknown): boolean {
  const msg = String((error as any)?.message ?? error ?? "");
  return (
    (error as any)?.name === "ChunkLoadError" ||
    /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\w-]+ failed|Unable to preload CSS/i.test(msg)
  );
}

/** Reloads for a stale chunk at most once a minute; true if it reloaded. */
export function reloadForNewBuild(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

interface Props {
  children: ReactNode;
  /** Changes when the user navigates, clearing a previous error. */
  resetKey?: string;
  /** Inside a layout: fill the content area, not the whole screen. */
  inline?: boolean;
}

interface State {
  error: Error | null;
  reloading: boolean;
}

export default class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null, reloading: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error) {
    if (isChunkLoadError(error) && reloadForNewBuild()) {
      this.setState({ reloading: true });
      return;
    }
    console.error("[AppErrorBoundary]", error);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;
    const chunk = isChunkLoadError(error);
    return (
      <div className={this.props.inline ? "flex h-full min-h-[50vh] items-center justify-center p-6" : "flex min-h-dvh items-center justify-center bg-background p-6"}>
        <div className="max-w-sm text-center">
          {reloading ? (
            <RefreshCw className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
          ) : (
            <>
              <AlertTriangle className="mx-auto h-6 w-6 text-amber-400" />
              <p className="mt-3 text-[14px] font-semibold text-foreground">
                {chunk ? "STAROX was updated" : "This part of STAROX didn't load"}
              </p>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                {chunk ? "Reload to get the latest version." : "Try again. If it keeps happening, reload the page."}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                {!chunk && (
                  <button type="button" onClick={() => this.setState({ error: null })} className="rounded-lg border border-border/60 px-3 py-1.5 text-[12px] font-medium text-foreground hover:bg-muted/50">
                    Try again
                  </button>
                )}
                <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-primary-foreground hover:bg-primary/90">
                  Reload
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }
}
