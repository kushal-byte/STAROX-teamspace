import { useState, useEffect } from "react";
import { Target, Plus, Trash2, Edit2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore, type PmxObjective } from "@/lib/pmxStore";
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

export default function PmxObjectives() {
  const {
    projectId,
    objectives,
    fetchObjectives,
    createObjective,
    updateObjective,
    deleteObjective,
  } = usePmxStore();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [timeframe, setTimeframe] = useState("2026-Q4");
  const [status, setStatus] = useState<"on_track" | "at_risk" | "behind" | "achieved">("on_track");
  const [keyResults, setKeyResults] = useState<Array<{ id: string; description: string; currentVal: number; targetVal: number; unit: string }>>([
    { id: "kr1", description: "Increase conversion rate to 4.5%", currentVal: 2.1, targetVal: 4.5, unit: "%" },
  ]);

  useEffect(() => {
    if (projectId) {
      fetchObjectives();
    }
  }, [projectId, fetchObjectives]);

  // Open Create
  const handleOpenCreate = () => {
    setEditingId(null);
    setName("");
    setDescription("");
    setTimeframe("2026-Q4");
    setStatus("on_track");
    setKeyResults([
      { id: "kr1", description: "Increase net MRR expansion", currentVal: 10, targetVal: 50, unit: "k" },
    ]);
    setModalOpen(true);
  };

  // Open Edit
  const handleOpenEdit = (obj: PmxObjective) => {
    setEditingId(obj._id);
    setName(obj.name);
    setDescription(obj.description || "");
    setTimeframe(obj.timeframe || "2026-Q4");
    setStatus(obj.status);
    setKeyResults(
      obj.keyResults.map((kr) => ({
        id: kr.id,
        description: kr.description,
        currentVal: kr.currentVal,
        targetVal: kr.targetVal,
        unit: kr.unit || "%",
      }))
    );
    setModalOpen(true);
  };

  // Save Objective
  const handleSaveObjective = async () => {
    if (!name.trim()) return;

    if (editingId) {
      await updateObjective(editingId, {
        name: name.trim(),
        description: description.trim(),
        timeframe,
        status,
        keyResults,
      });
    } else {
      await createObjective({
        name: name.trim(),
        description: description.trim(),
        timeframe,
        status,
        keyResults,
      });
    }
    setModalOpen(false);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 space-y-6 max-w-[1300px] mx-auto text-foreground">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/50 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
              <Target className="h-5 w-5" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">Goals</h1>
          </div>
          <p className="text-xs text-muted-foreground mt-1 max-w-xl">
            What you're aiming for, with numbers to show how close you are.
          </p>
        </div>

        <Button
          size="sm"
          onClick={handleOpenCreate}
          className="text-xs h-8 gap-1.5 bg-sky-500 hover:bg-sky-600 text-white font-medium shadow-sm"
        >
          <Plus className="h-3.5 w-3.5" /> New goal
        </Button>
      </div>

      {/* Objectives Cards */}
      {objectives.length === 0 ? (
        <div className="p-12 text-center border border-dashed border-border/60 rounded-2xl bg-card/20 space-y-3">
          <div className="h-10 w-10 mx-auto rounded-full bg-muted/60 flex items-center justify-center text-muted-foreground">
            <Target className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">No objectives created yet</h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            Define high-level OKRs to guide quarterly roadmap prioritization and measure team delivery.
          </p>
          <Button size="sm" onClick={handleOpenCreate} className="text-xs bg-sky-500 hover:bg-sky-600 text-white">
            <Plus className="h-3.5 w-3.5 mr-1" /> Create Objective
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {objectives.map((obj) => (
            <div
              key={obj._id}
              className="p-5 rounded-2xl border border-border/60 bg-card/30 space-y-4 hover:border-sky-500/30 transition-all"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-sm font-bold text-foreground">{obj.name}</h3>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px] px-2 py-0 capitalize",
                        obj.status === "on_track" && "text-emerald-400 border-emerald-400/30",
                        obj.status === "at_risk" && "text-amber-400 border-amber-400/30",
                        obj.status === "behind" && "text-rose-400 border-rose-400/30",
                        obj.status === "achieved" && "text-sky-400 border-sky-400/30"
                      )}
                    >
                      {obj.status.replace("_", " ")}
                    </Badge>
                    {obj.timeframe && (
                      <span className="text-[11px] font-mono text-muted-foreground bg-muted/60 px-2 py-0.5 rounded">
                        {obj.timeframe}
                      </span>
                    )}
                  </div>
                  {obj.description && (
                    <p className="text-xs text-muted-foreground">{obj.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <span className="text-xs font-mono font-bold text-foreground">{obj.progress}%</span>
                    <span className="text-[10px] text-muted-foreground block">Overall Progress</span>
                  </div>
                  <div className="w-24 bg-muted/70 h-2 rounded-full overflow-hidden">
                    <div
                      className={cn(
                        "h-full transition-all",
                        obj.progress >= 80 ? "bg-emerald-400" : obj.progress >= 40 ? "bg-sky-400" : "bg-amber-400"
                      )}
                      style={{ width: `${obj.progress}%` }}
                    />
                  </div>
                  <div className="flex items-center gap-1 border-l border-border/40 pl-2">
                    <button
                      onClick={() => handleOpenEdit(obj)}
                      className="p-1 text-muted-foreground hover:text-foreground rounded"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => deleteObjective(obj._id)}
                      className="p-1 text-muted-foreground hover:text-rose-400 rounded"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Key Results list */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-border/40">
                {obj.keyResults.map((kr) => {
                  const krPercent = Math.min(
                    100,
                    Math.round((kr.currentVal / (kr.targetVal || 1)) * 100)
                  );
                  return (
                    <div
                      key={kr.id}
                      className="p-3 rounded-xl border border-border/50 bg-background/50 space-y-2 text-xs"
                    >
                      <span className="font-medium text-foreground line-clamp-1">{kr.description}</span>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
                          <span>
                            {kr.currentVal} / {kr.targetVal} {kr.unit}
                          </span>
                          <span>{krPercent}%</span>
                        </div>
                        <div className="w-full bg-muted/60 h-1.5 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-sky-400 transition-all"
                            style={{ width: `${krPercent}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Target className="h-4 w-4 text-sky-400" />
              {editingId ? "Edit goal" : "New goal"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Define target goals and measurable key results.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase">Objective Name</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Expand Enterprise Pipeline & Retention"
                className="mt-1 text-xs"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase">Description</label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Why this matters for the business"
                className="mt-1 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-muted-foreground">Timeframe Horizon</label>
                <select
                  value={timeframe}
                  onChange={(e) => setTimeframe(e.target.value)}
                  className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none"
                >
                  <option value="2026-Q3">2026 Q3</option>
                  <option value="2026-Q4">2026 Q4</option>
                  <option value="2027-Q1">2027 Q1</option>
                  <option value="Annual 2027">Annual 2027</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] text-muted-foreground">Pacing Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as any)}
                  className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none"
                >
                  <option value="on_track">On Track</option>
                  <option value="at_risk">At Risk</option>
                  <option value="behind">Behind</option>
                  <option value="achieved">Achieved</option>
                </select>
              </div>
            </div>

            {/* Key Results Rows */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase">Key Results</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setKeyResults([
                      ...keyResults,
                      { id: "kr_" + Date.now(), description: "", currentVal: 0, targetVal: 100, unit: "%" },
                    ])
                  }
                  className="h-6 text-[10px] text-sky-400 hover:text-sky-300"
                >
                  <Plus className="h-3 w-3 mr-0.5" /> Add Key Result
                </Button>
              </div>

              <div className="space-y-2">
                {keyResults.map((kr, idx) => (
                  <div key={kr.id} className="p-2.5 rounded-lg border border-border/60 bg-muted/20 space-y-2">
                    <div className="flex items-center gap-2">
                      <Input
                        value={kr.description}
                        onChange={(e) => {
                          const updated = [...keyResults];
                          updated[idx].description = e.target.value;
                          setKeyResults(updated);
                        }}
                        placeholder="Key result outcome description..."
                        className="text-xs h-7 flex-1"
                      />
                      <button
                        onClick={() => setKeyResults(keyResults.filter((_, i) => i !== idx))}
                        className="text-muted-foreground hover:text-rose-400 p-1"
                        disabled={keyResults.length === 1}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-[10px] text-muted-foreground">Current</label>
                        <Input
                          type="number"
                          value={kr.currentVal}
                          onChange={(e) => {
                            const updated = [...keyResults];
                            updated[idx].currentVal = Number(e.target.value);
                            setKeyResults(updated);
                          }}
                          className="h-6 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-muted-foreground">Target</label>
                        <Input
                          type="number"
                          value={kr.targetVal}
                          onChange={(e) => {
                            const updated = [...keyResults];
                            updated[idx].targetVal = Number(e.target.value);
                            setKeyResults(updated);
                          }}
                          className="h-6 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-muted-foreground">Unit</label>
                        <Input
                          value={kr.unit}
                          onChange={(e) => {
                            const updated = [...keyResults];
                            updated[idx].unit = e.target.value;
                            setKeyResults(updated);
                          }}
                          placeholder="%, $, users"
                          className="h-6 text-xs"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={() => setModalOpen(false)} className="text-xs h-8">
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSaveObjective}
              disabled={!name.trim()}
              className="text-xs h-8 bg-sky-500 hover:bg-sky-600 text-white font-medium"
            >
              {editingId ? "Update Objective" : "Save Objective"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

