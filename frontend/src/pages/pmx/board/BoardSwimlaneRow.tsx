import { useState } from "react";
import {
  DndContext, PointerSensor, TouchSensor, closestCorners, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ChevronDown, ChevronRight } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import type { PmxExecutionTask, PmxBoardColumn, PmxWorkspaceMember } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";
import BoardCard from "./BoardCard";
import { tasksForColumn } from "./utils";
import { canMoveTask } from "@/lib/pmxPermissions";

interface BoardSwimlaneRowProps {
  laneId: string;
  laneTitle: string;
  tasks: PmxExecutionTask[];
  columns: PmxBoardColumn[];
  members: PmxWorkspaceMember[];
  allTasks: PmxExecutionTask[];
  onOpenTask: (t: PmxExecutionTask) => void;
}

export default function BoardSwimlaneRow({
  laneId,
  laneTitle,
  tasks,
  columns,
  members,
  allTasks,
  onOpenTask,
}: BoardSwimlaneRowProps) {
  const { updateTaskOptimistic, role } = usePmxStore();
  const selfId: string | undefined = (window as any).Clerk?.user?.id;
  const { toast } = useToast();
  const [collapsed, setCollapsed] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } })
  );

  const doneCount = tasks.filter((t) => t.status === "done").length;
  const progressPercent = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;

  const handleDragEnd = async (e: DragEndEvent) => {
    const { active, over } = e;
    setActiveId(null);
    if (!over) return;
    const task = tasks.find((t) => t._id === active.id);
    if (!task || !canMoveTask(role, selfId, task)) return;
    const overId = String(over.id);
    const overColumn = columns.find((c) => c._id === overId);
    const overTask = !overColumn ? tasks.find((t) => t._id === overId) : null;
    const targetColumn =
      overColumn ||
      (overTask
        ? columns.find((c) =>
            overTask.columnId ? overTask.columnId === c._id : overTask.status === c.category
          )
        : undefined);
    if (!targetColumn) return;

    const siblings = tasksForColumn(targetColumn, tasks).filter((t) => t._id !== task._id);
    let insertIndex = siblings.length;
    if (overTask) {
      const idx = siblings.findIndex((t) => t._id === overTask._id);
      if (idx !== -1) insertIndex = idx;
    }
    const before = insertIndex > 0 ? siblings[insertIndex - 1].boardRank ?? 0 : null;
    const after = insertIndex < siblings.length ? siblings[insertIndex].boardRank ?? 0 : null;
    const newBoardRank =
      before === null && after === null
        ? 1000
        : before === null
        ? after! / 2
        : after === null
        ? before + 1000
        : (before + after) / 2;

    const sameColumn =
      (task.columnId || columns.find((c) => c.category === task.status)?._id) === targetColumn._id;
    const patch: Record<string, any> = { boardRank: newBoardRank };
    if (!sameColumn) patch.columnId = targetColumn._id;

    const { ok } = await updateTaskOptimistic(task._id, patch);
    if (!ok) toast({ variant: "destructive", title: "Couldn't update task position." });
  };

  return (
    <div className="rounded-xl border border-border/30 bg-card/20 overflow-hidden transition-all">
      {/* Swimlane Header */}
      <div
        onClick={() => setCollapsed(!collapsed)}
        className="flex items-center justify-between px-3.5 py-2.5 bg-muted/20 hover:bg-muted/30 cursor-pointer select-none transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button className="text-muted-foreground/70 hover:text-foreground transition-colors p-0.5">
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          <span className="text-[13px] font-semibold text-foreground truncate">{laneTitle}</span>
          <span className="text-[11px] font-mono text-muted-foreground/80 px-2 py-0.5 rounded bg-muted/40 border border-border/30 shrink-0">
            {tasks.length} task{tasks.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden sm:flex items-center gap-2">
            <div className="h-1.5 w-24 rounded-full bg-muted/60 overflow-hidden">
              <div
                className="h-full rounded-full bg-sky-500 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <span className="text-[10.5px] font-mono text-muted-foreground tabular-nums">
              {doneCount}/{tasks.length} ({progressPercent}%)
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground/60">{collapsed ? "Expand" : "Collapse"}</span>
        </div>
      </div>

      {/* Swimlane Columns Content */}
      {!collapsed && (
        <div className="p-3">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCorners}
            onDragStart={(e) => setActiveId(String(e.active.id))}
            onDragEnd={handleDragEnd}
          >
            <div className="flex items-stretch gap-3 overflow-x-auto pb-1">
              {columns.map((column) => {
                const colTasks = tasksForColumn(column, tasks);
                return (
                  <div
                    key={column._id}
                    className="flex flex-col shrink-0 w-[240px] rounded-lg border border-border/30 bg-background/50"
                  >
                    <div className="flex items-center justify-between px-2.5 py-1.5 shrink-0 border-b border-border/20">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/90 truncate">
                        {column.name}
                      </span>
                      <span className="text-[9.5px] font-mono text-muted-foreground/60 shrink-0">
                        {colTasks.length}
                      </span>
                    </div>

                    <div className="flex-1 px-1.5 py-1.5 space-y-1.5 min-h-[60px]">
                      <SortableContext
                        items={colTasks.map((t) => t._id)}
                        strategy={verticalListSortingStrategy}
                      >
                        {colTasks.map((task) => (
                          <BoardCard
                            key={task._id}
                            task={task}
                            allTasks={allTasks}
                            members={members}
                            columns={columns}
                            selectMode={false}
                            selected={false}
                            onToggleSelect={() => {}}
                            onOpen={onOpenTask}
                            onMove={(taskId, columnId) => updateTaskOptimistic(taskId, { columnId })}
                            canMove={canMoveTask(role, selfId, task)}
                          />
                        ))}
                      </SortableContext>
                    </div>
                  </div>
                );
              })}
            </div>
          </DndContext>
        </div>
      )}
    </div>
  );
}
