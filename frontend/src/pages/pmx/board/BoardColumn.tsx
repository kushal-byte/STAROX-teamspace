import { useEffect, useRef, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, ChevronDown, ChevronRight, MousePointerClick } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PmxBoardColumn as PmxBoardColumnType, PmxExecutionTask, PmxWorkspaceMember } from "@/lib/pmxStore";
import { canMoveTask } from "@/lib/pmxPermissions";
import type { PmxWorkspaceRole } from "@/lib/pmxStore";
import BoardCard from "./BoardCard";
import AddTaskComposer from "./AddTaskComposer";
import ColumnHeaderMenu from "./ColumnHeaderMenu";
import { COLUMN_COLOR_STYLES, isOverWipLimit } from "./utils";
import type { PmxBoardColumnColor } from "@/lib/pmxStore";

interface BoardColumnProps {
  column: PmxBoardColumnType;
  tasks: PmxExecutionTask[];
  allTasks: PmxExecutionTask[];
  members: PmxWorkspaceMember[];
  allColumns: PmxBoardColumnType[];
  selectMode: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onOpenTask: (t: PmxExecutionTask) => void;
  onMoveTask: (taskId: string, columnId: string) => void;
  onCreateTask: (title: string, columnId: string) => Promise<void>;
  onRename: (id: string, name: string) => void;
  onChangeColor: (id: string, color: PmxBoardColumnColor) => void;
  onMoveLeft: (id: string) => void;
  onMoveRight: (id: string) => void;
  onArchive: (column: PmxBoardColumnType) => void;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  isDraggingAny: boolean;
  isDropTarget: boolean;
  /** The current user's workspace role — used to compute per-card move permission. */
  role: PmxWorkspaceRole | null;
  /** The current user's Clerk ID — used to compute per-card move permission. */
  selfId: string | undefined;
}

export default function BoardColumn({
  column,
  tasks,
  allTasks,
  members,
  allColumns,
  selectMode,
  selectedIds,
  onToggleSelect,
  onOpenTask,
  onMoveTask,
  onCreateTask,
  onRename,
  onChangeColor,
  onMoveLeft,
  onMoveRight,
  onArchive,
  canMoveLeft,
  canMoveRight,
  isDraggingAny,
  isDropTarget,
  role,
  selfId,
}: BoardColumnProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: column._id, data: { type: "column" } });
  const style = { transform: CSS.Transform.toString(transform), transition };

  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(column.name);
  const [collapsed, setCollapsed] = useState(column.isCollapsed);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (renaming) inputRef.current?.focus();
  }, [renaming]);

  const colorStyle = COLUMN_COLOR_STYLES[column.color] || COLUMN_COLOR_STYLES.neutral;
  const overWip = isOverWipLimit(column, tasks.length);
  const commitRename = () => {
    setRenaming(false);
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== column.name) onRename(column._id, trimmed);
    else setNameDraft(column.name);
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        // §16/§22 — full-width stacked section on mobile; a fixed-but-
        // flexible column on tablet/desktop that fills available width
        // across up to ~5 columns instead of forcing horizontal scroll.
        "flex flex-col w-full md:w-[260px] md:shrink md:grow md:basis-[260px] md:max-w-[340px] rounded-xl border bg-card/10 transition-colors md:snap-start",
        isDropTarget ? "border-sky-500/50 bg-sky-500/[0.03]" : "border-border/40",
        isDragging && "opacity-40"
      )}
    >
      <div className="group/col-header flex items-center gap-1.5 px-2.5 py-2.5 shrink-0">
        <button {...attributes} {...listeners} className="p-0.5 text-muted-foreground/0 group-hover/col-header:text-muted-foreground/50 hover:!text-muted-foreground/80 cursor-grab active:cursor-grabbing transition-colors shrink-0">
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <button onClick={() => setCollapsed((v) => !v)} className="p-0.5 text-muted-foreground/50 hover:text-foreground shrink-0">
          {collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
        <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", colorStyle.dot)} />
        {renaming ? (
          <input
            ref={inputRef}
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") {
                setRenaming(false);
                setNameDraft(column.name);
              }
            }}
            className="min-w-0 flex-1 bg-background border border-sky-500/40 rounded px-1 text-[11px] font-bold uppercase tracking-wider text-foreground outline-none"
          />
        ) : (
          <span className="text-[11px] font-bold uppercase tracking-wider text-foreground/85 truncate flex-1 min-w-0">{column.name}</span>
        )}
        <span className={cn("text-[10px] font-mono shrink-0", overWip ? "text-amber-400 font-semibold" : "text-muted-foreground")}>
          {column.wipLimit ? `${tasks.length}/${column.wipLimit}` : tasks.length}
        </span>
        <ColumnHeaderMenu
          onRename={() => setRenaming(true)}
          onChangeColor={(color) => onChangeColor(column._id, color)}
          onMoveLeft={() => onMoveLeft(column._id)}
          onMoveRight={() => onMoveRight(column._id)}
          onArchive={() => onArchive(column)}
          canMoveLeft={canMoveLeft}
          canMoveRight={canMoveRight}
        />
      </div>

      {!collapsed && (
        <>
          <div className="flex-1 overflow-y-auto scrollbar-thin px-2 space-y-1.5 min-h-[60px]">
            <SortableContext items={tasks.map((t) => t._id)} strategy={verticalListSortingStrategy}>
              {tasks.map((task) => (
                <BoardCard
                  key={task._id}
                  task={task}
                  allTasks={allTasks}
                  members={members}
                  columns={allColumns}
                  selectMode={selectMode}
                  selected={selectedIds.has(task._id)}
                  onToggleSelect={onToggleSelect}
                  onOpen={onOpenTask}
                  onMove={onMoveTask}
                  canMove={canMoveTask(role, selfId, task)}
                />
              ))}
            </SortableContext>
            {tasks.length === 0 && isDraggingAny && (
              <div className="flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-sky-500/30 rounded-lg py-8 text-sky-400/70">
                <MousePointerClick className="h-4 w-4" />
                <span className="text-[11px] font-medium">Drop task here</span>
                <span className="text-[10px] text-muted-foreground">to start working</span>
              </div>
            )}
            {tasks.length === 0 && !isDraggingAny && <div className="py-6" />}
          </div>
          <div className="px-1.5 py-1.5 shrink-0">
            <AddTaskComposer onCreate={(title) => onCreateTask(title, column._id)} />
          </div>
        </>
      )}
    </div>
  );
}
