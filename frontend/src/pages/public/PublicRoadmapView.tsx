import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { Compass } from "lucide-react";
import { Badge } from "@/components/ui/badge";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

export default function PublicRoadmapView() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("Public Roadmap");
  const [features, setFeatures] = useState<any[]>([]);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    fetch(`${API_URL}/public/roadmap/${encodeURIComponent(token)}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          setTitle(data.title || "Public Product Roadmap");
          setFeatures(data.features || []);
        } else {
          setError(data.error || "Unable to load public roadmap.");
        }
      })
      .catch(() => setError("Network error loading public roadmap."))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center text-xs text-muted-foreground">
        Loading roadmap...
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center text-center p-6 space-y-2">
        <Compass className="h-10 w-10 text-muted-foreground/60 mb-1" />
        <h2 className="text-sm font-bold text-foreground">Roadmap Unavailable</h2>
        <p className="text-xs text-muted-foreground max-w-sm">{error}</p>
      </div>
    );
  }

  const nowFeatures = features.filter((f) => f.roadmapColumn === "now");
  const nextFeatures = features.filter((f) => f.roadmapColumn === "next");
  const laterFeatures = features.filter((f) => f.roadmapColumn === "later");

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Brand Topbar */}
      <header className="border-b border-border/50 bg-card/20 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
            <Compass className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-foreground leading-tight">{title}</h1>
            <span className="text-[10px] text-muted-foreground">Live Public Roadmap · Powered by STAROX Ops</span>
          </div>
        </div>
      </header>

      {/* Main Roadmap Board */}
      <main className="flex-1 max-w-[1200px] w-full mx-auto p-6 md:p-8 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* NOW */}
          <div className="rounded-xl border border-border/60 bg-card/25 p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-border/50">
              <span className="font-bold text-xs uppercase tracking-wider text-sky-400">
                🔥 Now (In Flight)
              </span>
              <Badge variant="outline" className="text-[10px] font-mono">{nowFeatures.length}</Badge>
            </div>
            <div className="space-y-2.5">
              {nowFeatures.length === 0 ? (
                <p className="text-xs text-muted-foreground italic py-6 text-center">No initiatives in progress</p>
              ) : (
                nowFeatures.map((f) => (
                  <div key={f._id} className="p-3 rounded-lg border border-border/60 bg-background/60 space-y-1">
                    <span className="font-semibold text-xs text-foreground">{f.title}</span>
                    {f.description && <p className="text-[11px] text-muted-foreground line-clamp-2">{f.description}</p>}
                    {f.targetQuarter && (
                      <span className="inline-block mt-1 text-[10px] font-mono text-muted-foreground px-1.5 py-0.2 rounded bg-muted/60">
                        {f.targetQuarter}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* NEXT */}
          <div className="rounded-xl border border-border/60 bg-card/25 p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-border/50">
              <span className="font-bold text-xs uppercase tracking-wider text-purple-400">
                ⏳ Next (Upcoming)
              </span>
              <Badge variant="outline" className="text-[10px] font-mono">{nextFeatures.length}</Badge>
            </div>
            <div className="space-y-2.5">
              {nextFeatures.length === 0 ? (
                <p className="text-xs text-muted-foreground italic py-6 text-center">No upcoming initiatives scheduled</p>
              ) : (
                nextFeatures.map((f) => (
                  <div key={f._id} className="p-3 rounded-lg border border-border/60 bg-background/60 space-y-1">
                    <span className="font-semibold text-xs text-foreground">{f.title}</span>
                    {f.description && <p className="text-[11px] text-muted-foreground line-clamp-2">{f.description}</p>}
                    {f.targetQuarter && (
                      <span className="inline-block mt-1 text-[10px] font-mono text-muted-foreground px-1.5 py-0.2 rounded bg-muted/60">
                        {f.targetQuarter}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* LATER */}
          <div className="rounded-xl border border-border/60 bg-card/25 p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-border/50">
              <span className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                💡 Later (Future Horizons)
              </span>
              <Badge variant="outline" className="text-[10px] font-mono">{laterFeatures.length}</Badge>
            </div>
            <div className="space-y-2.5">
              {laterFeatures.length === 0 ? (
                <p className="text-xs text-muted-foreground italic py-6 text-center">No initiatives in research</p>
              ) : (
                laterFeatures.map((f) => (
                  <div key={f._id} className="p-3 rounded-lg border border-border/60 bg-background/60 space-y-1">
                    <span className="font-semibold text-xs text-foreground">{f.title}</span>
                    {f.description && <p className="text-[11px] text-muted-foreground line-clamp-2">{f.description}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

