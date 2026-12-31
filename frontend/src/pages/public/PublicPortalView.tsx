import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { Sparkles, ThumbsUp, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

export default function PublicPortalView() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [portal, setPortal] = useState<any>(null);
  const [features, setFeatures] = useState<any[]>([]);

  // Vote Modal State
  const [voteDialogOpen, setVoteDialogOpen] = useState(false);
  const [targetFeature, setTargetFeature] = useState<any>(null);
  const [voterEmail, setVoterEmail] = useState(() => localStorage.getItem("starox_portal_email") || "");
  const [voterName, setVoterName] = useState("");
  const [comment, setComment] = useState("");
  const [submittingVote, setSubmittingVote] = useState(false);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    fetch(`${API_URL}/public/portal/${encodeURIComponent(token)}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          setPortal(data.portal);
          setFeatures(data.features || []);
        } else {
          setError(data.error || "Unable to load portal.");
        }
      })
      .catch(() => setError("Network error loading customer portal."))
      .finally(() => setLoading(false));
  }, [token]);

  const handleOpenVote = (feat: any) => {
    setTargetFeature(feat);
    setVoteDialogOpen(true);
  };

  const handleSubmitVote = async () => {
    if (!voterEmail.trim() || !targetFeature || !token) return;
    setSubmittingVote(true);
    try {
      localStorage.setItem("starox_portal_email", voterEmail.trim());
      const res = await fetch(`${API_URL}/public/portal/${encodeURIComponent(token)}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          featureId: targetFeature._id,
          email: voterEmail.trim(),
          name: voterName.trim() || undefined,
          comment: comment.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setFeatures((prev) =>
          prev.map((f) =>
            f._id === targetFeature._id ? { ...f, portalVoteCount: data.voteCount } : f
          )
        );
        setVoteDialogOpen(false);
        setComment("");
      }
    } finally {
      setSubmittingVote(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center text-xs text-muted-foreground">
        Loading feedback portal...
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center text-center p-6 space-y-2">
        <Sparkles className="h-10 w-10 text-muted-foreground/60 mb-1" />
        <h2 className="text-sm font-bold text-foreground">Portal Unavailable</h2>
        <p className="text-xs text-muted-foreground max-w-sm">{error}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Brand Header */}
      <header className="border-b border-border/50 bg-card/20 px-6 py-5">
        <div className="max-w-[1000px] mx-auto space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono text-purple-400">
            <Sparkles className="h-4 w-4" />
            <span>Community Feedback & Idea Portal</span>
          </div>
          <h1 className="text-lg font-bold text-foreground">{portal?.name || "Product Portal"}</h1>
          {portal?.headerText && (
            <p className="text-xs text-muted-foreground max-w-2xl">{portal.headerText}</p>
          )}
        </div>
      </header>

      {/* Main List */}
      <main className="flex-1 max-w-[1000px] w-full mx-auto p-6 space-y-3">
        {features.length === 0 ? (
          <div className="py-16 text-center text-xs text-muted-foreground">
            No features are currently open for public voting.
          </div>
        ) : (
          features.map((feat) => (
            <div
              key={feat._id}
              className="p-4 rounded-xl border border-border/60 bg-card/30 hover:border-purple-500/40 transition-all flex items-start justify-between gap-4"
            >
              <div className="space-y-1.5 flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground">{feat.title}</h3>
                  <Badge
                    variant="outline"
                    className="text-[10px] uppercase font-mono px-1.5 py-0"
                  >
                    {feat.status}
                  </Badge>
                </div>
                {feat.description && (
                  <p className="text-xs text-muted-foreground leading-relaxed">{feat.description}</p>
                )}
              </div>

              {/* Vote Button */}
              <button
                onClick={() => handleOpenVote(feat)}
                className="shrink-0 flex flex-col items-center justify-center p-2 rounded-xl border border-border/70 bg-background/80 hover:bg-purple-500 hover:text-white hover:border-purple-500 transition-all w-14"
              >
                <ChevronUp className="h-4 w-4" />
                <span className="text-xs font-bold font-mono">{feat.portalVoteCount || 0}</span>
                <span className="text-[9px] uppercase font-semibold">Vote</span>
              </button>
            </div>
          ))
        )}
      </main>

      {/* Vote Dialog */}
      <Dialog open={voteDialogOpen} onOpenChange={setVoteDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <ThumbsUp className="h-4 w-4 text-purple-400" />
              Vote for "{targetFeature?.title}"
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Sign in with your email to cast your vote and get notified when this ships.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div>
              <label className="text-[11px] text-muted-foreground font-semibold">Your Email</label>
              <Input
                type="email"
                value={voterEmail}
                onChange={(e) => setVoterEmail(e.target.value)}
                placeholder="you@company.com"
                className="text-xs mt-1"
              />
            </div>

            <div>
              <label className="text-[11px] text-muted-foreground font-semibold">Your Name (optional)</label>
              <Input
                value={voterName}
                onChange={(e) => setVoterName(e.target.value)}
                placeholder="Alex"
                className="text-xs mt-1"
              />
            </div>

            <div>
              <label className="text-[11px] text-muted-foreground font-semibold">
                Why is this important for you? (optional comment)
              </label>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={3}
                placeholder="Tell our product team how this will help your daily workflow..."
                className="w-full mt-1 p-2 bg-background border border-border/70 rounded-md text-xs text-foreground focus:outline-none"
              />
            </div>
          </div>

          <DialogFooter className="flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={() => setVoteDialogOpen(false)} className="text-xs h-8">
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSubmitVote}
              disabled={submittingVote || !voterEmail.trim()}
              className="text-xs h-8 bg-purple-500 hover:bg-purple-600 text-white font-medium"
            >
              {submittingVote ? "Voting..." : "Submit Vote"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

