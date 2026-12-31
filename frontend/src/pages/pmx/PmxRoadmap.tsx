import { useState, useEffect, useMemo } from "react";
import { Compass, Plus, Share2, DollarSign, Sliders, Edit2, Trash2, Grid, Calendar, ListOrdered, Rocket } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore, type PmxFeature, type PmxRoadmapColumn, type PmxFeatureStatus } from "@/lib/pmxStore";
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

export default function PmxRoadmap() {
  const {
    projectId,
    features,
    objectives,
    releases,
    tasks,
    portal,
    fetchFeatures,
    createFeature,
    updateFeature,
    deleteFeature,
    fetchObjectives,
    fetchReleases,
    fetchTasks,
    fetchPortalConfig,
  } = usePmxStore();

  const [activeTab, setActiveTab] = useState<"columns" | "quarters" | "releases" | "matrix" | "rice">("columns");
  const [filterQuarter, setFilterQuarter] = useState<string>("all");
  const [filterObjective, setFilterObjective] = useState<string>("all");

  // Create / Edit Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<"product" | "component" | "feature" | "sub_feature">("feature");
  const [status, setStatus] = useState<PmxFeatureStatus>("planned");
  const [roadmapCol, setRoadmapCol] = useState<PmxRoadmapColumn | "none">("now");
  const [targetQuarter, setTargetQuarter] = useState("2026-Q4");
  const [targetReleaseId, setTargetReleaseId] = useState("");
  const [reach, setReach] = useState(100);
  const [impact, setImpact] = useState(2);
  const [confidence, setConfidence] = useState(80);
  const [effort, setEffort] = useState(3);
  const [valueScore, setValueScore] = useState(8);
  const [effortScore, setEffortScore] = useState(4);
  const [selectedObjectiveId, setSelectedObjectiveId] = useState("");
  const [isPublicOnPortal, setIsPublicOnPortal] = useState(true);

  // Share Dialog
  const [shareOpen, setShareOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (projectId) {
      fetchFeatures();
      fetchObjectives();
      fetchReleases();
      fetchTasks();
      fetchPortalConfig();
    }
  }, [projectId, fetchFeatures, fetchObjectives, fetchReleases, fetchTasks, fetchPortalConfig]);

  // Filtered features
  const filteredFeatures = useMemo(() => {
    return features.filter((f) => {
      if (filterQuarter !== "all" && f.targetQuarter !== filterQuarter) return false;
      if (filterObjective !== "all" && !f.objectiveIds.includes(filterObjective)) return false;
      return true;
    });
  }, [features, filterQuarter, filterObjective]);

  // Open Create Modal
  const handleOpenCreate = (colDefault?: PmxRoadmapColumn) => {
    setEditingId(null);
    setTitle("");
    setDescription("");
    setKind("feature");
    setStatus("planned");
    setRoadmapCol(colDefault || "now");
    setTargetQuarter("2026-Q4");
    setTargetReleaseId("");
    setReach(250);
    setImpact(2);
    setConfidence(80);
    setEffort(4);
    setValueScore(8);
    setEffortScore(4);
    setSelectedObjectiveId(objectives[0]?._id || "");
    setIsPublicOnPortal(true);
    setModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (feat: PmxFeature) => {
    setEditingId(feat._id);
    setTitle(feat.title);
    setDescription(feat.description || "");
    setKind(feat.kind);
    setStatus(feat.status);
    setRoadmapCol(feat.roadmapColumn || "none");
    setTargetQuarter(feat.targetQuarter || "2026-Q4");
    setTargetReleaseId(feat.targetReleaseId || "");
    setReach(feat.scores?.reach ?? 100);
    setImpact(feat.scores?.impact ?? 2);
    setConfidence(feat.scores?.confidence ?? 80);
    setEffort(feat.scores?.effort ?? 3);
    setValueScore(feat.scores?.value ?? 7);
    setEffortScore(feat.scores?.effortScore ?? 4);
    setSelectedObjectiveId(feat.objectiveIds?.[0] || "");
    setIsPublicOnPortal(!!feat.isPublicOnPortal);
    setModalOpen(true);
  };

  // Save Feature
  const handleSaveFeature = async () => {
    if (!title.trim()) return;

    const scoresPayload = {
      reach: Number(reach) || 100,
      impact: Number(impact) || 1,
      confidence: Number(confidence) || 100,
      effort: Number(effort) || 1,
      value: Number(valueScore) || 5,
      effortScore: Number(effortScore) || 5,
    };

    if (editingId) {
      await updateFeature(editingId, {
        title: title.trim(),
        description: description.trim(),
        kind,
        status,
        roadmapColumn: roadmapCol === "none" ? null : roadmapCol,
        targetQuarter,
        targetReleaseId: targetReleaseId || undefined,
        objectiveIds: selectedObjectiveId ? [selectedObjectiveId] : [],
        scores: scoresPayload,
        isPublicOnPortal,
      });
    } else {
      await createFeature({
        title: title.trim(),
        description: description.trim(),
        kind,
        status,
        roadmapColumn: roadmapCol === "none" ? null : roadmapCol,
        targetQuarter,
        targetReleaseId: targetReleaseId || undefined,
        objectiveIds: selectedObjectiveId ? [selectedObjectiveId] : [],
        scores: scoresPayload,
        isPublicOnPortal,
      });
    }
    setModalOpen(false);
  };

  // Move Column Shortcut
  const handleMoveColumn = async (featId: string, col: PmxRoadmapColumn) => {
    await updateFeature(featId, { roadmapColumn: col });
  };

  const publicUrl = portal?.publicToken
    ? `${window.location.origin}/public/roadmap/${portal.publicToken}`
    : "";

  const handleCopyLink = () => {
    if (!publicUrl) return;
    navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 space-y-6 max-w-[1300px] mx-auto text-foreground">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/50 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
              <Compass className="h-5 w-5" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">Roadmap</h1>
          </div>
          <p className="text-xs text-muted-foreground mt-1 max-w-xl">
            What you're building now, next and later.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShareOpen(true)}
            className="text-xs h-8 gap-1.5 border-border/70 hover:bg-muted"
          >
            <Share2 className="h-3.5 w-3.5" /> Share Roadmap
          </Button>
          <Button
            size="sm"
            onClick={() => handleOpenCreate()}
            className="text-xs h-8 gap-1.5 bg-sky-500 hover:bg-sky-600 text-white font-medium"
          >
            <Plus className="h-3.5 w-3.5" /> Add Initiative
          </Button>
        </div>
      </div>

      {/* View Switcher & Filters */}
      <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-3">
        {/* Tabs */}
        <div className="flex max-w-full items-center overflow-x-auto scrollbar-none p-1 rounded-lg bg-muted/40 border border-border/60 text-xs">
          <button
            onClick={() => setActiveTab("columns")}
            className={cn("shrink-0 whitespace-nowrap px-3 py-1 rounded-md transition-all font-medium flex items-center gap-1.5", activeTab === "columns" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            <Grid className="h-3.5 w-3.5" /> Now / Next / Later
          </button>
          <button
            onClick={() => setActiveTab("quarters")}
            className={cn("shrink-0 whitespace-nowrap px-3 py-1 rounded-md transition-all font-medium flex items-center gap-1.5", activeTab === "quarters" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            <Calendar className="h-3.5 w-3.5" /> Quarterly Timeline
          </button>
          <button
            onClick={() => setActiveTab("releases")}
            className={cn("shrink-0 whitespace-nowrap px-3 py-1 rounded-md transition-all font-medium flex items-center gap-1.5", activeTab === "releases" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            <Rocket className="h-3.5 w-3.5" /> Release Plan
          </button>
          <button
            onClick={() => setActiveTab("matrix")}
            className={cn("shrink-0 whitespace-nowrap px-3 py-1 rounded-md transition-all font-medium flex items-center gap-1.5", activeTab === "matrix" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            <Sliders className="h-3.5 w-3.5" /> 2x2 Matrix
          </button>
          <button
            onClick={() => setActiveTab("rice")}
            className={cn("shrink-0 whitespace-nowrap px-3 py-1 rounded-md transition-all font-medium flex items-center gap-1.5", activeTab === "rice" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            <ListOrdered className="h-3.5 w-3.5" /> RICE Scoring
          </button>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-2 text-xs">
          <select
            value={filterQuarter}
            onChange={(e) => setFilterQuarter(e.target.value)}
            className="bg-card/50 border border-border/60 rounded-md px-2 py-1 text-xs"
          >
            <option value="all">All Quarters</option>
            <option value="2026-Q1">2026 Q1</option>
            <option value="2026-Q2">2026 Q2</option>
            <option value="2026-Q3">2026 Q3</option>
            <option value="2026-Q4">2026 Q4</option>
            <option value="2027-Q1">2027 Q1</option>
          </select>

          <select
            value={filterObjective}
            onChange={(e) => setFilterObjective(e.target.value)}
            className="bg-card/50 border border-border/60 rounded-md px-2 py-1 text-xs"
          >
            <option value="all">All Objectives</option>
            {objectives.map((o) => (
              <option key={o._id} value={o._id}>{o.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* View 1: NOW / NEXT / LATER COLUMNS (R4.6) */}
      {activeTab === "columns" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(["now", "next", "later"] as PmxRoadmapColumn[]).map((col) => {
            const colFeatures = filteredFeatures.filter((f) => f.roadmapColumn === col);
            return (
              <div
                key={col}
                className="flex flex-col rounded-xl border border-border/60 bg-card/25 p-4 min-h-[500px]"
              >
                <div className="flex items-center justify-between pb-3 border-b border-border/50 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="capitalize font-bold text-sm text-foreground">
                      {col === "now" ? "🔥 Now (In Flight)" : col === "next" ? "⏳ Next (Upcoming)" : "💡 Later (Candidate)"}
                    </span>
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-mono">
                      {colFeatures.length}
                    </Badge>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleOpenCreate(col)}
                    className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="space-y-3 flex-1 overflow-y-auto">
                  {colFeatures.length === 0 ? (
                    <div className="py-12 text-center text-xs text-muted-foreground/60 italic">
                      No initiatives in {col}
                    </div>
                  ) : (
                    colFeatures.map((feat) => (
                      <div
                        key={feat._id}
                        className="p-3.5 rounded-lg border border-border/60 bg-background/70 hover:border-sky-500/40 transition-all space-y-2 group"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-xs font-semibold text-foreground group-hover:text-sky-400 transition-colors">
                            {feat.title}
                          </h4>
                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              onClick={() => handleOpenEdit(feat)}
                              className="text-muted-foreground hover:text-foreground p-0.5"
                            >
                              <Edit2 className="h-3 w-3" />
                            </button>
                            <button
                              onClick={() => deleteFeature(feat._id)}
                              className="text-muted-foreground hover:text-rose-400 p-0.5"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        {feat.description && (
                          <p className="text-[11px] text-muted-foreground line-clamp-2">
                            {feat.description}
                          </p>
                        )}

                        {/* Progress Bar (R4.1) */}
                        {feat.deliveryProgress && feat.deliveryProgress.totalTasks > 0 && (
                          <div className="space-y-1 pt-1">
                            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                              <span>Delivery Progress</span>
                              <span className="font-mono text-foreground">
                                {feat.deliveryProgress.doneTasks}/{feat.deliveryProgress.totalTasks} ({feat.deliveryProgress.percent}%)
                              </span>
                            </div>
                            <div className="w-full bg-muted/70 h-1.5 rounded-full overflow-hidden">
                              <div
                                className={cn(
                                  "h-full transition-all",
                                  feat.deliveryProgress.percent === 100
                                    ? "bg-emerald-400"
                                    : "bg-sky-400"
                                )}
                                style={{ width: `${feat.deliveryProgress.percent}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {/* Badges / Metrics */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px]">
                          {feat.scores?.rice && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-300 border border-purple-500/20 font-mono">
                              RICE: {feat.scores.rice}
                            </span>
                          )}
                          {feat.userImpactScore > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 flex items-center gap-0.5 font-medium">
                              <DollarSign className="h-2.5 w-2.5" />
                              Impact: {feat.userImpactScore} pts
                            </span>
                          )}
                          {feat.targetQuarter && (
                            <span className="px-1.5 py-0.5 rounded bg-muted/60 text-muted-foreground border border-border/40 font-mono">
                              {feat.targetQuarter}
                            </span>
                          )}
                        </div>

                        {/* Quick Shift buttons */}
                        <div className="flex items-center justify-end gap-1 pt-1 border-t border-border/30 text-[10px]">
                          {col !== "now" && (
                            <button
                              onClick={() => handleMoveColumn(feat._id, "now")}
                              className="text-muted-foreground hover:text-sky-400 px-1.5 py-0.5 rounded hover:bg-muted"
                            >
                              ← Now
                            </button>
                          )}
                          {col !== "next" && (
                            <button
                              onClick={() => handleMoveColumn(feat._id, "next")}
                              className="text-muted-foreground hover:text-sky-400 px-1.5 py-0.5 rounded hover:bg-muted"
                            >
                              {col === "now" ? "Next →" : "← Next"}
                            </button>
                          )}
                          {col !== "later" && (
                            <button
                              onClick={() => handleMoveColumn(feat._id, "later")}
                              className="text-muted-foreground hover:text-sky-400 px-1.5 py-0.5 rounded hover:bg-muted"
                            >
                              Later →
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* View 2: QUARTERLY TIMELINE (R4.6) */}
      {activeTab === "quarters" && (
        <div className="space-y-4">
          {["2026-Q3", "2026-Q4", "2027-Q1", "2027-Q2"].map((q) => {
            const qFeatures = filteredFeatures.filter((f) => f.targetQuarter === q);
            return (
              <div key={q} className="rounded-xl border border-border/60 bg-card/30 p-4 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-border/50">
                  <div className="flex items-center gap-2 font-bold text-sm text-foreground">
                    <Calendar className="h-4 w-4 text-sky-400" />
                    <span>{q} Horizon</span>
                    <Badge variant="outline" className="text-[10px] font-mono">{qFeatures.length} initiatives</Badge>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {qFeatures.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic py-3">No initiatives scheduled for {q}.</p>
                  ) : (
                    qFeatures.map((feat) => (
                      <div
                        key={feat._id}
                        onClick={() => handleOpenEdit(feat)}
                        className="p-3 rounded-lg border border-border/60 bg-background/50 hover:border-sky-500/40 cursor-pointer transition-all space-y-1.5"
                      >
                        <h4 className="text-xs font-semibold text-foreground">{feat.title}</h4>
                        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                          <span className="capitalize">{feat.status}</span>
                          <span className="font-mono">
                            {feat.deliveryProgress?.percent || 0}% delivered
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* View 3: RELEASE PLAN (R4.6) */}
      {activeTab === "releases" && (
        <div className="space-y-4">
          {releases.map((rel) => {
            const relFeatures = filteredFeatures.filter((f) => f.targetReleaseId === rel._id);
            return (
              <div key={rel._id} className="rounded-xl border border-border/60 bg-card/30 p-4 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-border/50">
                  <div className="flex items-center gap-2">
                    <Rocket className="h-4 w-4 text-emerald-400" />
                    <span className="font-bold text-sm text-foreground">{rel.name}</span>
                    <Badge variant="outline" className="text-[10px] uppercase">{rel.status}</Badge>
                    {rel.releaseDate && (
                      <span className="text-xs text-muted-foreground font-mono">
                        Target: {new Date(rel.releaseDate).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {relFeatures.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic py-2">No features mapped to this release.</p>
                  ) : (
                    relFeatures.map((feat) => (
                      <div
                        key={feat._id}
                        onClick={() => handleOpenEdit(feat)}
                        className="p-3 rounded-lg border border-border/60 bg-background/50 cursor-pointer space-y-1"
                      >
                        <h4 className="text-xs font-semibold text-foreground">{feat.title}</h4>
                        <p className="text-[10px] text-muted-foreground line-clamp-1">{feat.description}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* View 4: 2x2 VALUE VS EFFORT MATRIX (R4.4) */}
      {activeTab === "matrix" && (
        <div className="p-6 rounded-2xl border border-border/60 bg-card/25 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-foreground">Value vs. Effort Matrix</h3>
              <p className="text-xs text-muted-foreground">Prioritize features visually across 4 strategic quadrants.</p>
            </div>
            <div className="text-xs text-muted-foreground flex items-center gap-3">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-400 inline-block" /> Quick Wins</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-sky-400 inline-block" /> Major Bets</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-400 inline-block" /> Fill-ins</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-400 inline-block" /> Re-evaluate</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 min-h-[440px]">
            {/* Top-Left: Quick Wins (High Value, Low Effort) */}
            <div className="p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.03] space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-emerald-400 pb-2 border-b border-emerald-500/20">
                <span>⚡ Quick Wins (High Value · Low Effort)</span>
                <span className="font-mono text-[11px]">PRIORITY 1</span>
              </div>
              <div className="space-y-2">
                {filteredFeatures
                  .filter((f) => (f.scores?.value || 5) >= 6 && (f.scores?.effortScore || 5) <= 5)
                  .map((f) => (
                    <div
                      key={f._id}
                      onClick={() => handleOpenEdit(f)}
                      className="p-2.5 rounded-lg border border-emerald-500/30 bg-background/80 hover:border-emerald-400 cursor-pointer text-xs space-y-1"
                    >
                      <span className="font-semibold text-foreground">{f.title}</span>
                      <div className="text-[10px] text-muted-foreground flex items-center justify-between font-mono">
                        <span>Val: {f.scores?.value || 7}/10</span>
                        <span>Eff: {f.scores?.effortScore || 3}/10</span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            {/* Top-Right: Major Bets (High Value, High Effort) */}
            <div className="p-4 rounded-xl border border-sky-500/20 bg-sky-500/[0.03] space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-sky-400 pb-2 border-b border-sky-500/20">
                <span>🚀 Major Bets (High Value · High Effort)</span>
                <span className="font-mono text-[11px]">STRATEGIC</span>
              </div>
              <div className="space-y-2">
                {filteredFeatures
                  .filter((f) => (f.scores?.value || 5) >= 6 && (f.scores?.effortScore || 5) > 5)
                  .map((f) => (
                    <div
                      key={f._id}
                      onClick={() => handleOpenEdit(f)}
                      className="p-2.5 rounded-lg border border-sky-500/30 bg-background/80 hover:border-sky-400 cursor-pointer text-xs space-y-1"
                    >
                      <span className="font-semibold text-foreground">{f.title}</span>
                      <div className="text-[10px] text-muted-foreground flex items-center justify-between font-mono">
                        <span>Val: {f.scores?.value || 8}/10</span>
                        <span>Eff: {f.scores?.effortScore || 7}/10</span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            {/* Bottom-Left: Fill-ins (Low Value, Low Effort) */}
            <div className="p-4 rounded-xl border border-amber-500/20 bg-amber-500/[0.03] space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-amber-400 pb-2 border-b border-amber-500/20">
                <span>⏳ Fill-ins (Low Value · Low Effort)</span>
                <span className="font-mono text-[11px]">NICE-TO-HAVE</span>
              </div>
              <div className="space-y-2">
                {filteredFeatures
                  .filter((f) => (f.scores?.value || 5) < 6 && (f.scores?.effortScore || 5) <= 5)
                  .map((f) => (
                    <div
                      key={f._id}
                      onClick={() => handleOpenEdit(f)}
                      className="p-2.5 rounded-lg border border-amber-500/30 bg-background/80 hover:border-amber-400 cursor-pointer text-xs space-y-1"
                    >
                      <span className="font-semibold text-foreground">{f.title}</span>
                      <div className="text-[10px] text-muted-foreground flex items-center justify-between font-mono">
                        <span>Val: {f.scores?.value || 4}/10</span>
                        <span>Eff: {f.scores?.effortScore || 3}/10</span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            {/* Bottom-Right: Re-evaluate (Low Value, High Effort) */}
            <div className="p-4 rounded-xl border border-rose-500/20 bg-rose-500/[0.03] space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-rose-400 pb-2 border-b border-rose-500/20">
                <span>⚠️ Time Sinks (Low Value · High Effort)</span>
                <span className="font-mono text-[11px]">DE-PRIORITIZE</span>
              </div>
              <div className="space-y-2">
                {filteredFeatures
                  .filter((f) => (f.scores?.value || 5) < 6 && (f.scores?.effortScore || 5) > 5)
                  .map((f) => (
                    <div
                      key={f._id}
                      onClick={() => handleOpenEdit(f)}
                      className="p-2.5 rounded-lg border border-rose-500/30 bg-background/80 hover:border-rose-400 cursor-pointer text-xs space-y-1"
                    >
                      <span className="font-semibold text-foreground">{f.title}</span>
                      <div className="text-[10px] text-muted-foreground flex items-center justify-between font-mono">
                        <span>Val: {f.scores?.value || 3}/10</span>
                        <span>Eff: {f.scores?.effortScore || 8}/10</span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* View 5: RICE SCORING TABLE (R4.4) */}
      {activeTab === "rice" && (
        <div className="rounded-xl border border-border/60 bg-card/30 overflow-hidden">
          <div className="p-3 border-b border-border/50 text-xs font-semibold text-muted-foreground">
            Ranked by RICE Score: (Reach × Impact × Confidence) ÷ Effort
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/40 text-muted-foreground uppercase text-[10px] border-b border-border/50">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Initiative</th>
                <th className="py-2.5 px-3 font-semibold">Reach</th>
                <th className="py-2.5 px-3 font-semibold">Impact</th>
                <th className="py-2.5 px-3 font-semibold">Confidence</th>
                <th className="py-2.5 px-3 font-semibold">Effort</th>
                <th className="py-2.5 px-3 font-semibold text-right">RICE Score</th>
                <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {filteredFeatures
                .slice()
                .sort((a, b) => (b.scores?.rice || 0) - (a.scores?.rice || 0))
                .map((f, i) => (
                  <tr key={f._id} className="hover:bg-muted/30 transition-colors">
                    <td className="py-2.5 px-4 font-semibold text-foreground flex items-center gap-2">
                      <span className="text-[10px] text-muted-foreground font-mono">#{i + 1}</span>
                      <span>{f.title}</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono">{f.scores?.reach || 100}</td>
                    <td className="py-2.5 px-3 font-mono">{f.scores?.impact || 2}x</td>
                    <td className="py-2.5 px-3 font-mono">{f.scores?.confidence || 80}%</td>
                    <td className="py-2.5 px-3 font-mono">{f.scores?.effort || 3} wks</td>
                    <td className="py-2.5 px-3 font-mono text-right font-bold text-purple-400">
                      {f.scores?.rice || 0}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleOpenEdit(f)}
                        className="h-6 text-[10px]"
                      >
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Feature Creation / Edit Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Compass className="h-4 w-4 text-sky-400" />
              {editingId ? "Edit Roadmap Initiative" : "Add Roadmap Initiative"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Define product scope, delivery targets, and prioritization drivers.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase">Initiative Title</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Real-Time Multi-Region Cloud Sync"
                className="mt-1 text-xs"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase">Description</label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Customer problem, hypothesis, and expected business outcome"
                className="mt-1 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-muted-foreground">Hierarchy Kind</label>
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as any)}
                  className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none"
                >
                  <option value="product">Product</option>
                  <option value="component">Component</option>
                  <option value="feature">Feature</option>
                  <option value="sub_feature">Sub-Feature</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] text-muted-foreground">Roadmap Column</label>
                <select
                  value={roadmapCol}
                  onChange={(e) => setRoadmapCol(e.target.value as any)}
                  className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none"
                >
                  <option value="now">Now (In Flight)</option>
                  <option value="next">Next (Upcoming)</option>
                  <option value="later">Later (Candidate)</option>
                  <option value="none">Unscheduled</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] text-muted-foreground">Target Quarter</label>
                <select
                  value={targetQuarter}
                  onChange={(e) => setTargetQuarter(e.target.value)}
                  className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none"
                >
                  <option value="2026-Q3">2026 Q3</option>
                  <option value="2026-Q4">2026 Q4</option>
                  <option value="2027-Q1">2027 Q1</option>
                  <option value="2027-Q2">2027 Q2</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] text-muted-foreground">Strategic Objective</label>
                <select
                  value={selectedObjectiveId}
                  onChange={(e) => setSelectedObjectiveId(e.target.value)}
                  className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none"
                >
                  <option value="">None</option>
                  {objectives.map((o) => (
                    <option key={o._id} value={o._id}>{o.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* RICE Matrix Inputs */}
            <div className="p-3.5 rounded-xl border border-purple-500/20 bg-purple-500/[0.02] space-y-2">
              <span className="text-xs font-bold text-purple-400">RICE Prioritization Drivers</span>
              <div className="grid grid-cols-4 gap-2 text-xs">
                <div>
                  <label className="text-[10px] text-muted-foreground">Reach (Users)</label>
                  <Input
                    type="number"
                    value={reach}
                    onChange={(e) => setReach(Number(e.target.value))}
                    className="h-7 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground">Impact (1-3x)</label>
                  <Input
                    type="number"
                    step="0.5"
                    value={impact}
                    onChange={(e) => setImpact(Number(e.target.value))}
                    className="h-7 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground">Confidence %</label>
                  <Input
                    type="number"
                    value={confidence}
                    onChange={(e) => setConfidence(Number(e.target.value))}
                    className="h-7 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-muted-foreground">Effort (Weeks)</label>
                  <Input
                    type="number"
                    step="0.5"
                    value={effort}
                    onChange={(e) => setEffort(Number(e.target.value))}
                    className="h-7 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Value vs Effort 2x2 Scores */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-[11px] text-muted-foreground">Business Value (1 - 10)</label>
                <Input
                  type="number"
                  min="1"
                  max="10"
                  value={valueScore}
                  onChange={(e) => setValueScore(Number(e.target.value))}
                  className="h-7 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">Implementation Effort (1 - 10)</label>
                <Input
                  type="number"
                  min="1"
                  max="10"
                  value={effortScore}
                  onChange={(e) => setEffortScore(Number(e.target.value))}
                  className="h-7 text-xs mt-1"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="portalCheck"
                checked={isPublicOnPortal}
                onChange={(e) => setIsPublicOnPortal(e.target.checked)}
                className="rounded border-border text-sky-500"
              />
              <label htmlFor="portalCheck" className="text-xs text-muted-foreground cursor-pointer">
                Publish on customer portal for public voting & suggestions
              </label>
            </div>
          </div>

          <DialogFooter className="flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={() => setModalOpen(false)} className="text-xs h-8">
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSaveFeature}
              disabled={!title.trim()}
              className="text-xs h-8 bg-sky-500 hover:bg-sky-600 text-white font-medium"
            >
              {editingId ? "Update Initiative" : "Save Initiative"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Share Dialog (R4.6) */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Share2 className="h-4 w-4 text-sky-400" />
              Public Roadmap Sharing
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Share a read-only live roadmap with customers, investors, and external partners.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <p className="text-muted-foreground">
              Visitors can view Now / Next / Later initiatives and quarterly milestones without internal tasks or comments.
            </p>

            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={publicUrl}
                className="text-xs font-mono h-8 bg-muted/40"
              />
              <Button
                size="sm"
                onClick={handleCopyLink}
                className="text-xs h-8 bg-sky-500 hover:bg-sky-600 text-white shrink-0"
              >
                {copied ? "Copied!" : "Copy Link"}
              </Button>
            </div>
          </div>

          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setShareOpen(false)} className="text-xs h-8">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

