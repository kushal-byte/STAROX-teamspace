import type { RefObject } from "react";
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Plus } from "lucide-react";
import type { PmxExecutionTask, PmxMilestone, PmxWorkspaceMember } from "@/lib/pmxStore";
import DateAxisHeader from "./DateAxisHeader";
import TodayMarker from "./TodayMarker";
import MilestoneRow, { LABEL_WIDTH } from "./MilestoneRow";
import { tasksForMilestone } from "./timelineUtils";

interface TimelineCanvasProps {
  milestones: PmxMilestone[];
  tasks: PmxExecutionTask[];
  members: PmxWorkspaceMember[];
  rangeStart: Date;
  rangeEnd: Date;
  containerRef: RefObject<HTMLDivElement>;
  pxPerDay: number;
  trackWidth: number;
  dateToX: (d: Date) => number;
  expandedIds: Set<string>;
  onToggleExpand: (id: string) => void;
  onOpenMilestone: (m: PmxMilestone) => void;
  onOpenTask: (t: PmxExecutionTask) => void;
  onRenameTask: (id: string, title: string) => void;
  onEditTaskDate: (id: string, field: "startDate" | "dueDate", value: string) => void;
  onReorder: (order: Array<{ id: string; order: number }>) => void;
  onAddMilestone: () => void;
  highlightMilestoneId?: string | null;
}

export default function TimelineCanvas({
  milestones,
  tasks,
  members,
  rangeStart,
  rangeEnd,
  containerRef,
  pxPerDay,
  trackWidth,
  dateToX,
  expandedIds,
  onToggleExpand,
  onOpenMilestone,
  onOpenTask,
  onRenameTask,
  onEditTaskDate,
  onReorder,
  onAddMilestone,
  highlightMilestoneId,
}: TimelineCanvasProps) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = milestones.findIndex((m) => m._id === active.id);
    const newIndex = milestones.findIndex((m) => m._id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = [...milestones];
    const [moved] = reordered.splice(oldIndex, 1);
    reordered.splice(newIndex, 0, moved);
    onReorder(reordered.map((m, i) => ({ id: m._id, order: i + 1 })));
  };

  if (milestones.length === 0) {
    return (
      <div className="py-10 text-center">
        <p className="text-[12.5px] text-muted-foreground">No milestones yet.</p>
        <button onClick={onAddMilestone} className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] text-sky-400 hover:text-sky-300 transition-colors">
          <Plus className="h-3 w-3" /> Add milestone
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <div className="flex sticky top-0 z-20 bg-background">
        <div className="shrink-0 sticky left-0 z-30 bg-background" style={{ width: LABEL_WIDTH }} />
        <div ref={containerRef} className="relative flex-1 min-w-[600px]">
          <DateAxisHeader rangeStart={rangeStart} rangeEnd={rangeEnd} pxPerDay={pxPerDay} />
        </div>
      </div>

      <div className="relative">
        <div className="absolute inset-0 pointer-events-none" style={{ left: LABEL_WIDTH }}>
          <TodayMarker x={dateToX(new Date())} />
        </div>

        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
          <SortableContext items={milestones.map((m) => m._id)} strategy={verticalListSortingStrategy}>
            {milestones.map((m) => (
              <MilestoneRow
                key={m._id}
                milestone={m}
                tasks={tasksForMilestone(m, tasks)}
                allTasks={tasks}
                members={members}
                dateToX={dateToX}
                pxPerDay={pxPerDay}
                trackWidth={trackWidth}
                expanded={expandedIds.has(m._id)}
                onToggleExpand={() => onToggleExpand(m._id)}
                onOpenMilestone={onOpenMilestone}
                onOpenTask={onOpenTask}
                onRenameTask={onRenameTask}
                onEditTaskDate={onEditTaskDate}
                highlighted={highlightMilestoneId === m._id}
              />
            ))}
          </SortableContext>
        </DndContext>

        <button onClick={onAddMilestone} className="flex items-center gap-1 py-2 pl-8 text-[11.5px] text-muted-foreground hover:text-sky-400 transition-colors sticky left-0" style={{ width: LABEL_WIDTH }}>
          <Plus className="h-3 w-3" /> Add milestone
        </button>
      </div>
    </div>
  );
}
