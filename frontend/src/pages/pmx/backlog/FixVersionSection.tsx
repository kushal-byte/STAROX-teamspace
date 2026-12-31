import { useEffect } from "react";
import { usePmxStore, type PmxExecutionTask } from "@/lib/pmxStore";
import { Tag, Plus, X } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";

interface FixVersionSectionProps {
  task: PmxExecutionTask;
  onUpdate: (id: string, patch: Record<string, any>) => Promise<void>;
}

export default function FixVersionSection({ task, onUpdate }: FixVersionSectionProps) {
  const { releases, fetchReleases } = usePmxStore();

  useEffect(() => {
    fetchReleases();
  }, [fetchReleases]);

  const assignedVersionIds = task.fixVersionIds || [];
  const assignedReleases = releases.filter((r) => assignedVersionIds.includes(r._id));
  const unassignedReleases = releases.filter((r) => !assignedVersionIds.includes(r._id) && r.status !== "archived");

  const handleAddRelease = async (releaseId: string) => {
    if (!releaseId || releaseId === "none") return;
    const next = [...assignedVersionIds, releaseId];
    await onUpdate(task._id, { fixVersionIds: next });
  };

  const handleRemoveRelease = async (releaseId: string) => {
    const next = assignedVersionIds.filter((id) => id !== releaseId);
    await onUpdate(task._id, { fixVersionIds: next });
  };

  return (
    <div className="pt-2 border-t border-border/20 space-y-1.5">
      <div className="flex items-center justify-between">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
          Fix versions / releases
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 min-h-[32px]">
        {assignedReleases.map((rel) => (
          <span
            key={rel._id}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium border ${
              rel.status === "released"
                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                : rel.status === "archived"
                ? "bg-muted/40 text-muted-foreground border-border/50"
                : "bg-sky-500/10 text-sky-400 border-sky-500/30"
            }`}
          >
            <Tag className="h-3 w-3" />
            <span>{rel.name}</span>
            <button
              onClick={() => handleRemoveRelease(rel._id)}
              className="text-muted-foreground hover:text-foreground p-0.5"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        ))}

        {unassignedReleases.length > 0 && (
          <div className="w-36">
            <Select value="none" onValueChange={handleAddRelease}>
              <SelectTrigger className="h-7 text-[11px] bg-background border-dashed border-border/60">
                <span className="flex items-center gap-1 whitespace-nowrap text-muted-foreground">
                  <Plus className="h-2.5 w-2.5 shrink-0" /> Add version
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none" disabled className="text-xs">
                  Select release...
                </SelectItem>
                {unassignedReleases.map((r) => (
                  <SelectItem key={r._id} value={r._id} className="text-xs">
                    {r.name} ({r.status})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {assignedReleases.length === 0 && unassignedReleases.length === 0 && (
          <span className="text-[11px] text-muted-foreground italic">No releases defined.</span>
        )}
      </div>
    </div>
  );
}
