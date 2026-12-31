import { Component, type ErrorInfo, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { isChunkLoadError, reloadForNewBuild } from "@/components/AppErrorBoundary";

// Without a boundary, one throwing component unmounts the whole app and
// leaves a blank screen with the cause only in the console. This keeps the
// surrounding shell (sidebar, tabs) alive and shows what broke. `resetKey`
// (the route) clears the error when the user navigates elsewhere.
export default class PmxErrorBoundary extends Component<
  { children: ReactNode; resetKey?: string },
  { error: Error | null; reloading?: boolean }
> {
  state: { error: Error | null; reloading?: boolean } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // A stale chunk after a deploy: loading the new build is the fix.
    if (isChunkLoadError(error) && reloadForNewBuild()) {
      this.setState({ reloading: true });
      return;
    }
    console.error("[PMX] Screen crashed:", error, info.componentStack);
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.state.reloading) {
      return <div className="flex h-full items-center justify-center p-8"><RefreshCw className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
    }
    if (isChunkLoadError(this.state.error)) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-sm">
          <p className="font-semibold text-foreground">STAROX was updated.</p>
          <p className="text-muted-foreground">Reload to get the latest version.</p>
          <button onClick={() => window.location.reload()} className="mt-1 rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-primary-foreground">Reload</button>
        </div>
      );
    }
    return (
      <div className="p-8 max-w-xl space-y-3 text-sm">
        <p className="font-semibold text-foreground">This screen hit an error.</p>
        <pre className="whitespace-pre-wrap break-words rounded-md border border-red-500/30 bg-red-500/5 p-3 text-[12px] text-red-300">
          {this.state.error.message}
        </pre>
        <div className="flex gap-3">
          <button onClick={() => this.setState({ error: null })} className="text-sky-400 hover:underline">Try again</button>
          <button onClick={() => window.location.reload()} className="text-muted-foreground hover:text-foreground">Reload</button>
        </div>
      </div>
    );
  }
}
