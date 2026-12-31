import { useState, useEffect, useMemo } from "react";
import { Layers, Plus, ChevronRight, ChevronDown, Box, Component, Sparkles, DollarSign, Edit2, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  usePmxStore,
  type PmxFeature,
  type PmxFeatureKind,
  type PmxFeatureStatus,
} from "@/lib/pmxStore";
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

export default function PmxFeatures() {
  const {
    projectId,
    features,
    tasks,
    objectives,
    fetchFeatures,
    createFeature,
    updateFeature,
    deleteFeature,
    fetchTasks,
    fetchObjectives,
  } = usePmxStore();

  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedNodes, setCollapsedNodes] = useState<Record<string, boolean>>({});

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [parentId, setParentId] = useState<string | null>(null);
  const [kind, setKind] = useState<PmxFeatureKind>("feature");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<PmxFeatureStatus>("planned");
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [selectedObjectiveId, setSelectedObjectiveId] = useState<string>("");

  useEffect(() => {
    if (projectId) {
      fetchFeatures();
      fetchTasks();
      fetchObjectives();
    }
  }, [projectId, fetchFeatures, fetchTasks, fetchObjectives]);

  // Toggle Collapse
  const toggleCollapse = (id: string) => {
    setCollapsedNodes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Open Create
  const handleOpenCreate = (parent?: PmxFeature) => {
    setEditingId(null);
    setParentId(parent ? parent._id : null);
    if (parent) {
      if (parent.kind === "product") setKind("component");
      else if (parent.kind === "component") setKind("feature");
      else setKind("sub_feature");
    } else {
      setKind("product");
    }
    setTitle("");
    setDescription("");
    setStatus("planned");
    setSelectedTaskIds([]);
    setSelectedObjectiveId(objectives[0]?._id || "");
    setModalOpen(true);
  };

  // Open Edit
  const handleOpenEdit = (feat: PmxFeature) => {
    setEditingId(feat._id);
    setParentId(feat.parentId || null);
    setKind(feat.kind);
    setTitle(feat.title);
    setDescription(feat.description || "");
    setStatus(feat.status);
    setSelectedTaskIds(feat.linkedTaskIds || []);
    setSelectedObjectiveId(feat.objectiveIds?.[0] || "");
    setModalOpen(true);
  };

  // Save Feature
  const handleSaveFeature = async () => {
    if (!title.trim()) return;

    if (editingId) {
      await updateFeature(editingId, {
        parentId,
        kind,
        title: title.trim(),
        description: description.trim(),
        status,
        linkedTaskIds: selectedTaskIds,
        objectiveIds: selectedObjectiveId ? [selectedObjectiveId] : [],
      });
    } else {
      await createFeature({
        parentId,
        kind,
        title: title.trim(),
        description: description.trim(),
        status,
        linkedTaskIds: selectedTaskIds,
        objectiveIds: selectedObjectiveId ? [selectedObjectiveId] : [],
      });
    }
    setModalOpen(false);
  };

  // Build Hierarchy Tree
  const topLevelFeatures = useMemo(() => {
    return features.filter((f) => !f.parentId);
  }, [features]);

  const renderKindIcon = (k: PmxFeatureKind) => {
    switch (k) {
      case "product":
        return <Box className="h-4 w-4 text-sky-400" />;
      case "component":
        return <Component className="h-4 w-4 text-purple-400" />;
      case "feature":
        return <Layers className="h-4 w-4 text-emerald-400" />;
      case "sub_feature":
        return <Sparkles className="h-4 w-4 text-amber-400" />;
    }
  };

  // Recursive tree node renderer
  const renderTreeNode = (feat: PmxFeature, depth = 0) => {
    const children = features.filter((f) => f.parentId === feat._id);
    const isCollapsed = collapsedNodes[feat._id];
    const progress = feat.deliveryProgress;

    return (
      <div key={feat._id} className="space-y-1.5">
        <div
          className={cn(
            "p-3 rounded-xl border border-border/50 bg-card/30 hover:border-sky-500/30 transition-all flex flex-col md:flex-row md:items-center justify-between gap-3 group",
            depth === 1 && "ml-5 bg-card/20",
            depth === 2 && "ml-10 bg-card/15",
            depth >= 3 && "ml-14 bg-card/10"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {children.length > 0 ? (
              <button
                onClick={() => toggleCollapse(feat._id)}
                className="p-1 rounded text-muted-foreground hover:text-foreground"
              >
                {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            ) : (
              <span className="w-5" />
            )}

            {renderKindIcon(feat.kind)}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground truncate">{feat.title}</span>
                <span className="text-[10px] uppercase font-mono px-1.5 py-0.2 rounded bg-muted/60 text-muted-foreground">
                  {feat.kind.replace("_", " ")}
                </span>
                <Badge
                  variant="outline"
                  className={cn(
                    "text-[10px] px-1.5 py-0 capitalize",
                    feat.status === "released" && "text-emerald-400 border-emerald-400/30",
                    feat.status === "in_progress" && "text-sky-400 border-sky-400/30",
                    feat.status === "planned" && "text-purple-400 border-purple-400/30"
                  )}
                >
                  {feat.status.replace("_", " ")}
                </Badge>
              </div>

              {feat.description && (
                <p className="text-[11px] text-muted-foreground truncate mt-0.5">{feat.description}</p>
              )}
            </div>
          </div>

          {/* Delivery & Impact Metrics */}
          <div className="flex items-center gap-4 text-xs shrink-0 pl-7 md:pl-0">
            {progress && progress.totalTasks > 0 && (
              <div className="flex items-center gap-2 w-32">
                <div className="flex-1 bg-muted/70 h-1.5 rounded-full overflow-hidden">
                  <div
                    className={cn(
                      "h-full",
                      progress.percent === 100 ? "bg-emerald-400" : "bg-sky-400"
                    )}
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono text-muted-foreground">
                  {progress.percent}%
                </span>
              </div>
            )}

            {feat.userImpactScore > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 text-[10px] font-medium flex items-center gap-1">
                <DollarSign className="h-2.5 w-2.5" /> {feat.userImpactScore} pts
              </span>
            )}

            {/* Quick Actions */}
            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              {feat.kind !== "sub_feature" && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleOpenCreate(feat)}
                  className="h-6 text-[10px] text-sky-400 hover:text-sky-300"
                >
                  <Plus className="h-3 w-3 mr-0.5" /> Add Child
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleOpenEdit(feat)}
                className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
              >
                <Edit2 className="h-3 w-3" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => deleteFeature(feat._id)}
                className="h-6 w-6 p-0 text-muted-foreground hover:text-rose-400"
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            </div>
          </div>
        </div>

        {/* Children Render */}
        {!isCollapsed && children.length > 0 && (
          <div className="space-y-1.5">
            {children.map((child) => renderTreeNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 space-y-6 max-w-[1300px] mx-auto text-foreground">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/50 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <Layers className="h-5 w-5" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">Features</h1>
          </div>
          <p className="text-xs text-muted-foreground mt-1 max-w-xl">
            Your product, broken into parts. See how far along each one is and who asked for it.
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => handleOpenCreate()}
          className="text-xs h-8 gap-1.5 bg-emerald-500 hover:bg-emerald-600 text-white font-medium shadow-sm"
        >
          <Plus className="h-3.5 w-3.5" /> Add Top-Level Product
        </Button>
      </div>

      {/* Tree View */}
      {topLevelFeatures.length === 0 ? (
        <div className="p-12 text-center border border-dashed border-border/60 rounded-2xl bg-card/20 space-y-3">
          <div className="h-10 w-10 mx-auto rounded-full bg-muted/60 flex items-center justify-center text-muted-foreground">
            <Layers className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">No features defined yet</h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            Structure your application into products, components, and capabilities to map tasks to strategic customer value.
          </p>
          <Button size="sm" onClick={() => handleOpenCreate()} className="text-xs bg-emerald-500 hover:bg-emerald-600 text-white">
            <Plus className="h-3.5 w-3.5 mr-1" /> Create First Product
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {topLevelFeatures.map((feat) => renderTreeNode(feat, 0))}
        </div>
      )}

      {/* Feature Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Layers className="h-4 w-4 text-emerald-400" />
              {editingId ? "Edit Feature Node" : "Create Feature Node"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Define tree relationship, name, and linked execution issues.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase">Hierarchy Tier</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as any)}
                className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none"
              >
                <option value="product">Product (Top-Level)</option>
                <option value="component">Component</option>
                <option value="feature">Feature</option>
                <option value="sub_feature">Sub-Feature</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase">Title</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Authentication & RBAC Engine"
                className="mt-1 text-xs"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase">Description</label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief technical or product specification"
                className="mt-1 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-muted-foreground">Delivery Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as any)}
                  className="w-full mt-1 bg-background border border-border/70 rounded-md px-2.5 py-1.5 text-xs text-foreground focus:outline-none"
                >
                  <option value="idea">Idea</option>
                  <option value="evaluating">Evaluating</option>
                  <option value="planned">Planned</option>
                  <option value="in_progress">In Progress</option>
                  <option value="released">Released</option>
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

            {/* Linked Execution Tasks */}
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase">
                Linked Execution Tasks ({selectedTaskIds.length} selected)
              </label>
              <p className="text-[10px] text-muted-foreground mt-0.5 mb-1.5">
                Tasks linked here automatically compute the real-time delivery progress bar.
              </p>
              <div className="max-h-36 overflow-y-auto space-y-1 p-2 rounded-lg border border-border/50 bg-muted/20">
                {tasks.slice(0, 30).map((t) => {
                  const isChecked = selectedTaskIds.includes(t._id);
                  return (
                    <label
                      key={t._id}
                      className="flex items-center gap-2 p-1 rounded hover:bg-muted/40 cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          if (isChecked) {
                            setSelectedTaskIds(selectedTaskIds.filter((id) => id !== t._id));
                          } else {
                            setSelectedTaskIds([...selectedTaskIds, t._id]);
                          }
                        }}
                        className="rounded border-border text-sky-500"
                      />
                      <span className="font-mono text-[10px] text-muted-foreground">{t.key || t._id.slice(-5)}</span>
                      <span className="truncate flex-1">{t.title}</span>
                      <span className="text-[10px] text-muted-foreground capitalize">({t.status})</span>
                    </label>
                  );
                })}
              </div>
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
              className="text-xs h-8 bg-emerald-500 hover:bg-emerald-600 text-white font-medium"
            >
              {editingId ? "Update Feature" : "Save Feature"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

