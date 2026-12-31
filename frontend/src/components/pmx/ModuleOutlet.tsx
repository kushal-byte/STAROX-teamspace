import { Suspense } from "react";
import { Outlet } from "react-router-dom";

// A module's own Suspense boundary. Without it, opening a not-yet-loaded tab
// inside Wire / Ops suspends up to PmxLayout and the whole module
// (sidebar, tab strip) blanks out while the chunk downloads. With it only
// the content pane shows a quiet skeleton.
export function ModuleSkeleton() {
  return (
    <div className="animate-in fade-in duration-300 px-8 py-8 space-y-4" role="status" aria-label="Loading">
      <div className="h-6 w-48 rounded-md bg-muted/50 skeleton-shimmer" />
      <div className="h-4 w-80 max-w-full rounded-md bg-muted/40 skeleton-shimmer" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
        <div className="h-24 rounded-xl bg-muted/30 skeleton-shimmer" />
        <div className="h-24 rounded-xl bg-muted/30 skeleton-shimmer" />
        <div className="h-24 rounded-xl bg-muted/30 skeleton-shimmer" />
      </div>
      <div className="h-40 rounded-xl bg-muted/25 skeleton-shimmer" />
    </div>
  );
}

export default function ModuleOutlet() {
  return (
    <Suspense fallback={<ModuleSkeleton />}>
      <Outlet />
    </Suspense>
  );
}
