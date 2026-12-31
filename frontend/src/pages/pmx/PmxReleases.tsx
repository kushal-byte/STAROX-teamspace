import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import { computeMilestoneHealth } from "@/lib/pmxTimelineHealth";
import { Rocket, Plus, Calendar, CheckCircle2, FileText, Copy, Check, Archive } from "lucide-react";
import { cn } from "@/lib/utils";

export default function PmxReleases() {
  const {
    milestones,
    tasks,
    releases,
    fetchMilestones,
    fetchReleases,
    createRelease,
    updateRelease,
    generateReleaseNotes,
    projectId,
  } = usePmxStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<"all" | "unreleased" | "released" | "archived">("unreleased");
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [releaseNotesModal, setReleaseNotesModal] = useState<{ open: boolean; releaseName: string; notes: string } | null>(null);
  const [notesCopied, setNotesCopied] = useState(false);

  // New release form
  const [newRelName, setNewRelName] = useState("");
  const [newRelDesc, setNewRelDesc] = useState("");
  const [newRelStartDate, setNewRelStartDate] = useState("");
  const [newRelTargetDate, setNewRelTargetDate] = useState("");

  useEffect(() => {
    fetchMilestones();
    fetchReleases();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Combined release records: real PmxRelease items or milestone projections
  const combinedReleases = useMemo(() => {
    // If real PmxRelease records exist, use them
    if (releases.length > 0) {
      return releases.map((rel) => {
        const relTasks = tasks.filter(
          (t) => (t.fixVersionIds || []).includes(rel._id) || t.milestoneId === rel._id
        );
        const doneTasks = relTasks.filter((t) => t.status === "done");
        const progressPct = relTasks.length > 0 ? Math.round((doneTasks.length / relTasks.length) * 100) : 0;
        return {
          id: rel._id,
          name: rel.name,
          description: rel.description,
          status: rel.status || "unreleased",
          startDate: rel.startDate,
          releaseDate: rel.releaseDate,
          tasks: relTasks,
          doneCount: doneTasks.length,
          totalCount: relTasks.length,
          progressPct,
          isRecord: true,
        };
      });
    }

    // Fallback: milestone projections
    return milestones.map((m) => {
      const mTasks = tasks.filter(
        (t) => t.milestoneId === m._id || (!t.milestoneId && t.milestone === (m.legacyName || m.name))
      );
      const health = computeMilestoneHealth(m, mTasks, tasks);
      return {
        id: m._id,
        name: m.name,
        description: m.description,
        status: health.status === "Complete" ? "released" : "unreleased",
        startDate: m.startDate,
        releaseDate: m.targetDate,
        tasks: mTasks,
        doneCount: health.doneCount,
        totalCount: mTasks.length,
        progressPct: health.progressPct,
        isRecord: false,
      };
    });
  }, [releases, milestones, tasks]);

  const filteredReleases = useMemo(() => {
    if (activeTab === "all") return combinedReleases;
    return combinedReleases.filter((r) => r.status === activeTab);
  }, [combinedReleases, activeTab]);

  const handleCreateRelease = async () => {
    if (!newRelName.trim()) return;
    await createRelease({
      name: newRelName.trim(),
      description: newRelDesc.trim() || undefined,
      startDate: newRelStartDate || undefined,
      releaseDate: newRelTargetDate || undefined,
      status: "unreleased",
    });
    setNewRelName("");
    setNewRelDesc("");
    setNewRelStartDate("");
    setNewRelTargetDate("");
    setCreateModalOpen(false);
  };

  const handleOpenReleaseNotes = async (relId: string, relName: string) => {
    const notes = await generateReleaseNotes(relId);
    setReleaseNotesModal({ open: true, releaseName: relName, notes });
  };

  const handleCopyNotes = () => {
    if (releaseNotesModal?.notes) {
      navigator.clipboard.writeText(releaseNotesModal.notes);
      setNotesCopied(true);
      setTimeout(() => setNotesCopied(false), 2000);
    }
  };

  return (
    <div className="flex flex-col min-h-full bg-background">
      <div className="w-full max-w-[1160px] mx-auto px-5 sm:px-8 pt-8 pb-16">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/40">
          <div>
            <div className="flex items-center gap-2">
              <div className="h-6 w-6 rounded-md bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
                <Rocket className="h-3.5 w-3.5 text-sky-400" />
              </div>
              <h1 className="text-xl font-bold tracking-tight text-foreground">Releases</h1>
            </div>
            <p className="text-xs text-muted-foreground mt-1 max-w-xl">
              What ships together, how close it is, and the notes to go with it.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setCreateModalOpen(true)}
              className="h-8 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-black font-semibold text-xs flex items-center gap-1.5 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Release</span>
            </button>
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex items-center gap-1 mt-6 overflow-x-auto scrollbar-none border-b border-border/30 pb-2">
          {(["unreleased", "released", "archived", "all"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={cn(
                "shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors",
                activeTab === tab
                  ? "bg-sky-500/10 border border-sky-500/30 text-sky-400"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/20"
              )}
            >
              {tab} (
              {tab === "all"
                ? combinedReleases.length
                : combinedReleases.filter((r) => r.status === tab).length}
              )
            </button>
          ))}
        </div>

        {/* Releases List */}
        {filteredReleases.length === 0 ? (
          <div className="py-16 text-center border-y border-border/30 mt-6">
            <Rocket className="h-8 w-8 text-muted-foreground/40 mx-auto mb-2" />
            <p className="text-[13px] text-muted-foreground">No {activeTab} releases found.</p>
            <button
              onClick={() => setCreateModalOpen(true)}
              className="text-xs font-semibold text-sky-400 hover:text-sky-300 transition-colors mt-2"
            >
              + Create a new release record
            </button>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {filteredReleases.map((rel) => (
              <div
                key={rel.id}
                className="rounded-xl border border-border/40 bg-card/40 hover:border-sky-500/30 transition-all p-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={cn(
                        "h-7 w-7 rounded-lg flex items-center justify-center shrink-0",
                        rel.status === "released"
                          ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          : rel.status === "archived"
                          ? "bg-muted text-muted-foreground"
                          : "bg-sky-500/10 text-sky-400 border border-sky-500/20"
                      )}
                    >
                      {rel.status === "released" ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : rel.status === "archived" ? (
                        <Archive className="h-4 w-4" />
                      ) : (
                        <Rocket className="h-4 w-4" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-foreground">{rel.name}</h3>
                        <span
                          className={cn(
                            "text-[10px] uppercase font-mono px-1.5 py-0.5 rounded-full border",
                            rel.status === "released"
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                              : rel.status === "archived"
                              ? "bg-muted text-muted-foreground border-border/40"
                              : "bg-sky-500/10 text-sky-400 border-sky-500/30"
                          )}
                        >
                          {rel.status}
                        </span>
                      </div>
                      {rel.description && (
                        <p className="text-xs text-muted-foreground/80 mt-0.5">{rel.description}</p>
                      )}
                    </div>
                  </div>

                  {/* Actions & Dates */}
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    {rel.releaseDate && (
                      <div className="flex items-center gap-1 text-[11px] text-muted-foreground font-mono mr-2">
                        <Calendar className="h-3.5 w-3.5" />
                        <span>Target: {rel.releaseDate.slice(0, 10)}</span>
                      </div>
                    )}

                    <button
                      onClick={() => handleOpenReleaseNotes(rel.id, rel.name)}
                      className="h-7 px-2.5 rounded-lg border border-border/50 bg-muted/20 hover:bg-muted/50 text-[11px] font-medium text-foreground flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      title="Generate Release Notes"
                    >
                      <FileText className="h-3 w-3 text-sky-400" />
                      <span>Release Notes</span>
                    </button>

                    {rel.isRecord && rel.status === "unreleased" && (
                      <button
                        onClick={() => updateRelease(rel.id, { status: "released" })}
                        className="h-7 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 text-[11px] font-medium transition-colors"
                      >
                        Release
                      </button>
                    )}

                    {rel.isRecord && rel.status !== "archived" && (
                      <button
                        onClick={() => updateRelease(rel.id, { status: "archived" })}
                        className="h-7 px-2 rounded-lg text-muted-foreground/60 hover:text-muted-foreground hover:bg-muted/30 text-[11px] transition-colors"
                        title="Archive"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                <div className="flex items-center gap-3 mt-3 pt-3 border-t border-border/20">
                  <div className="h-1.5 flex-1 max-w-sm rounded-full bg-muted/40 overflow-hidden">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all",
                        rel.progressPct === 100 ? "bg-emerald-400" : "bg-sky-500"
                      )}
                      style={{ width: `${rel.progressPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                    {rel.doneCount}/{rel.totalCount} issues completed ({rel.progressPct}%)
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* New Release Modal */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-xl border border-border/70 bg-card p-4 shadow-2xl">
            <h3 className="text-[13px] font-semibold text-foreground mb-1">Create Release Version</h3>
            <p className="text-[11px] text-muted-foreground mb-4">
              Add a release record to track fix versions and generate release notes.
            </p>

            <div className="space-y-3 mb-5">
              <div>
                <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Version Name</label>
                <input
                  type="text"
                  placeholder="e.g. 1.0.0, 2026.10 Sprint Cut"
                  value={newRelName}
                  onChange={(e) => setNewRelName(e.target.value)}
                  className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2.5 text-xs text-foreground outline-none focus:border-sky-500/50"
                />
              </div>

              <div>
                <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Description</label>
                <input
                  type="text"
                  placeholder="e.g. October milestone release with Jira parity"
                  value={newRelDesc}
                  onChange={(e) => setNewRelDesc(e.target.value)}
                  className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2.5 text-xs text-foreground outline-none focus:border-sky-500/50"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Start Date</label>
                  <input
                    type="date"
                    value={newRelStartDate}
                    onChange={(e) => setNewRelStartDate(e.target.value)}
                    className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2 text-xs text-foreground outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Release Date</label>
                  <input
                    type="date"
                    value={newRelTargetDate}
                    onChange={(e) => setNewRelTargetDate(e.target.value)}
                    className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2 text-xs text-foreground outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setCreateModalOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-border/50 text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateRelease}
                disabled={!newRelName.trim()}
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-black font-semibold text-xs"
              >
                Create Version
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Release Notes Modal */}
      {releaseNotesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-xl border border-border/70 bg-card p-4 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-2 mb-3 border-b border-border/30">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-foreground">
                  Release Notes — {releaseNotesModal.releaseName}
                </h3>
              </div>
              <button
                onClick={handleCopyNotes}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border/50 text-xs text-foreground hover:bg-muted/40 transition-colors"
              >
                {notesCopied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span>{notesCopied ? "Copied" : "Copy Markdown"}</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto bg-muted/20 rounded-lg p-3 font-mono text-xs text-foreground/90 whitespace-pre-wrap leading-relaxed border border-border/20">
              {releaseNotesModal.notes || "No completed tasks linked to this release version yet."}
            </div>

            <div className="flex justify-end mt-3">
              <button
                onClick={() => setReleaseNotesModal(null)}
                className="px-3 py-1.5 rounded-lg border border-border/50 text-xs text-muted-foreground hover:text-foreground"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
