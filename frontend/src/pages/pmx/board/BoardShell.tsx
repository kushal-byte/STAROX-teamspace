import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { useNavigate } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import { Award, Plus, MoreHorizontal, FileDown, ListPlus, LayoutTemplate } from "lucide-react";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { usePmxStore } from "@/lib/pmxStore";
import type { PmxExecutionTask, PmxBoardColumn as PmxBoardColumnType, PmxBoardColumnColor, PmxBoard } from "@/lib/pmxStore";
import { canLeadWork, canManageWorkspace, canMoveTask } from "@/lib/pmxPermissions";
import { useToast } from "@/components/ui/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { generateTasksPdfBlob } from "@/lib/pdf/PmxTasksPdf";
import IssueDetailDrawer from "../backlog/IssueDetailDrawer";
import BoardColumn from "./BoardColumn";
import BoardCard from "./BoardCard";
import BoardToolbar from "./BoardToolbar";
import BoardSwitcher from "./BoardSwitcher";
import AddColumnDialog from "./AddColumnDialog";
import ArchiveColumnDialog from "./ArchiveColumnDialog";
import BulkActionBar from "./BulkActionBar";
import SprintHealthPopover from "./SprintHealthPopover";
import EmptyBoardState from "./EmptyBoardState";
import BoardSwimlaneRow from "./BoardSwimlaneRow";
import WorkspaceTemplatesModal from "./WorkspaceTemplatesModal";
import { BoardViewTabs, applyBoardView, type BoardView } from "./BoardViewTabs";
import { BoardPlanBar } from "./BoardPlanBar";
import { TeamCapacityPanel } from "./TeamCapacityPanel";
import { tasksForColumn, groupTasks, type GroupBy } from "./utils";

import { confirmDialog } from "@/lib/dialogs";
const BOARD_VIEW_STORAGE_KEY = "pmx_board_view";
interface BoardViewPrefs { view: BoardView; groupBy: GroupBy }
function loadBoardViewPrefs(): BoardViewPrefs {
  try {
    const saved = localStorage.getItem(BOARD_VIEW_STORAGE_KEY);
    if (saved) return JSON.parse(saved);
  } catch { /* fall through to default */ }
  return { view: "all", groupBy: "none" };
}

const BOARD_TITLE = "Board";

export default function BoardShell() {
  const {
    tasks, fetchTasks, members, fetchMembers, sprints, fetchSprints, loading, projectId, role, teams, fetchTeams,
    boardColumns, fetchBoardColumns, createBoardColumn, updateBoardColumn, reorderBoardColumns, archiveBoardColumn,
    createTask, updateTask, updateTaskOptimistic, deleteTask, addComment, deleteComment, bulkUpdateTasks, runOpsSearch,
    savedFilters, fetchSavedFilters,
  } = usePmxStore();
  const { toast } = useToast();
  const navigate = useNavigate();
  const selfId: string | undefined = (window as any).Clerk?.user?.id;

  useEffect(() => {
    fetchBoardColumns();
    fetchMembers();
    fetchSprints();
    fetchTeams();
    fetchSavedFilters();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const columns = useMemo(() => [...boardColumns].sort((a, b) => a.order - b.order), [boardColumns]);

  // ── Filters / search / group-by / view — persisted per-browser, same
  // localStorage("pmx_<page>_view") convention Development already set. ────
  const initialPrefs = useMemo(loadBoardViewPrefs, []);
  const [search, setSearch] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [groupBy, setGroupBy] = useState<GroupBy>(initialPrefs.groupBy);
  const [view, setView] = useState<BoardView>(initialPrefs.view);
  const [workspaceTemplatesOpen, setWorkspaceTemplatesOpen] = useState(false);
  const [activeBoard, setActiveBoard] = useState<PmxBoard | null>(null);
  const [boardFilteredTasks, setBoardFilteredTasks] = useState<PmxExecutionTask[] | null>(null);

  useEffect(() => {
    if (!activeBoard) {
      setBoardFilteredTasks(null);
      return;
    }
    const swimlane = activeBoard.swimlaneType || (activeBoard as any).swimlaneGroupBy;
    if (swimlane && swimlane !== "none") {
      setGroupBy(swimlane as GroupBy);
    }
    const activeQuery = activeBoard.query || (activeBoard.filterId ? savedFilters.find((f) => f._id === activeBoard.filterId)?.query : null);
    if (activeQuery) {
      runOpsSearch(activeQuery).then((res) => setBoardFilteredTasks(res)).catch(() => setBoardFilteredTasks(null));
    } else {
      setBoardFilteredTasks(null);
    }
  }, [activeBoard, runOpsSearch, savedFilters]);

  useEffect(() => {
    try { localStorage.setItem(BOARD_VIEW_STORAGE_KEY, JSON.stringify({ view, groupBy })); } catch { /* best-effort */ }
  }, [view, groupBy]);

  const myTeamIds = useMemo(() => new Set(teams.filter((t) => selfId && (t.memberUserIds.includes(selfId) || t.leadUserIds.includes(selfId))).map((t) => t._id)), [teams, selfId]);
  const myLedTeams = useMemo(() => teams.filter((t) => selfId && t.leadUserIds.includes(selfId)), [teams, selfId]);
  const capacityTeams = canManageWorkspace(role) ? teams : myLedTeams;

  // Scope, like a Jira scrum board: the active sprint's work, or everything.
  // Defaults to the sprint when one is running; remembered per browser.
  const activeSprintForScope = sprints.find((s) => s.status === "active");
  const [scope, setScope] = useState<"sprint" | "all">(() => {
    try { return (localStorage.getItem("starox-board-scope") as "sprint" | "all") || "all"; } catch { return "all"; }
  });
  const changeScope = (next: "sprint" | "all") => {
    setScope(next);
    try { localStorage.setItem("starox-board-scope", next); } catch { /* storage blocked */ }
  };
  const allBoardTasks = boardFilteredTasks !== null ? boardFilteredTasks : tasks;
  const sprintScoped = scope === "sprint" && !!activeSprintForScope;
  const baseTasks = useMemo(
    () => (sprintScoped ? allBoardTasks.filter((t) => t.sprintId === activeSprintForScope!._id) : allBoardTasks),
    [sprintScoped, allBoardTasks, activeSprintForScope]
  );
  const searchFilteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return baseTasks.filter((t) => {
      if (q && !t.title.toLowerCase().includes(q)) return false;
      if (assigneeFilter !== "all" && t.assigneeUserId !== assigneeFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      return true;
    });
  }, [baseTasks, search, assigneeFilter, priorityFilter]);

  const filteredTasks = useMemo(
    () => applyBoardView(searchFilteredTasks, view, selfId, myTeamIds),
    [searchFilteredTasks, view, selfId, myTeamIds]
  );

  const viewCounts = useMemo(() => ({
    all: searchFilteredTasks.length,
    myWork: searchFilteredTasks.filter((t) => t.assigneeUserId === selfId).length,
    myTeam: searchFilteredTasks.filter((t) => (t.teamId ? myTeamIds.has(t.teamId) : false)).length,
    unassigned: searchFilteredTasks.filter((t) => !t.assigneeUserId && t.status !== "done").length,
    blocked: searchFilteredTasks.filter((t) => t.isBlocked).length,
  }), [searchFilteredTasks, selfId, myTeamIds]);

  const swimlaneGroups = useMemo(() => {
    if (groupBy === "none") return [];
    return groupTasks(filteredTasks, groupBy, members, tasks);
  }, [groupBy, filteredTasks, members, tasks]);

  // ── Multi-select ─────────────────────────────────────────────────────────
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const toggleSelect = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const clearSelection = () => {
    setSelectedIds(new Set());
    setSelectMode(false);
  };

  // ── Drawer ───────────────────────────────────────────────────────────────
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const selectedTask = openTaskId ? tasks.find((t) => t._id === openTaskId) || null : null;
  const openTask = (t: PmxExecutionTask) => setOpenTaskId(t._id);
  const closeDrawer = () => setOpenTaskId(null);

  // ── Column management ────────────────────────────────────────────────────
  const [addColumnOpen, setAddColumnOpen] = useState(false);
  const [archiving, setArchiving] = useState<{ column: PmxBoardColumnType; taskCount: number } | null>(null);
  // With no board columns yet, the task is created without one and lands by its status.
  const createBlankTask = () =>
    createTask(defaultColumnId
      ? { title: "Untitled task", description: "Untitled task", columnId: defaultColumnId }
      : { title: "Untitled task", description: "Untitled task" }
    ).then((t) => t && openTask(t));

  const handleArchiveRequest = async (column: PmxBoardColumnType) => {
    const result = await archiveBoardColumn(column._id);
    if (result.ok) {
      toast({ title: "Workflow stage archived" });
      return;
    }
    if (result.needsTarget) {
      setArchiving({ column, taskCount: result.taskCount || 0 });
    }
  };
  const confirmArchive = async (targetColumnId: string) => {
    if (!archiving) return;
    const result = await archiveBoardColumn(archiving.column._id, targetColumnId);
    if (result.ok) toast({ title: "Workflow stage archived" });
    setArchiving(null);
  };

  // ── Undo ─────────────────────────────────────────────────────────────────
  const pushUndo = (label: string, revert: () => void) => {
    toast({ title: "Task moved", description: label, action: <ToastAction altText="Undo" onClick={revert}>Undo</ToastAction> });
  };

  const moveTask = async (taskId: string, columnId: string) => {
    const task = tasks.find((t) => t._id === taskId);
    if (!task) return;
    // Permission check — mirrors the backend guard. Do not optimistically
    // move a task when the current user lacks authority to do so.
    if (!canMoveTask(role, selfId, task)) {
      toast({ variant: "destructive", title: "Permission denied", description: "Only the assignee or an admin can move this task." });
      return;
    }
    const column = columns.find((c) => c._id === columnId);
    if (!column) return;
    const prev = { columnId: task.columnId ?? null, boardRank: task.boardRank ?? null };
    const siblings = tasksForColumn(column, tasks).filter((t) => t._id !== taskId);
    const lastRank = siblings.length ? (siblings[siblings.length - 1].boardRank ?? 0) + 1000 : 1000;
    const { ok } = await updateTaskOptimistic(taskId, { columnId, boardRank: lastRank });
    if (!ok) {
      toast({
        variant: "destructive",
        title: "Couldn't update schedule.",
        action: <ToastAction altText="Retry" onClick={() => updateTaskOptimistic(taskId, { columnId, boardRank: lastRank })}>Retry</ToastAction>,
      });
      return;
    }
    pushUndo(`"${task.title}" → ${column.name}`, () => updateTaskOptimistic(taskId, prev));
  };

  // ── Drag and drop ────────────────────────────────────────────────────────
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    // Delay-based (not distance-based like PointerSensor) so a touch drag
    // doesn't hijack the column row's horizontal scroll or a column's
    // vertical scroll — a quick swipe stays a scroll, a held press starts
    // a drag.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } })
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeType, setActiveType] = useState<"column" | "task" | null>(null);
  const [hoveredColumnId, setHoveredColumnId] = useState<string | null>(null);
  const isDraggingAny = activeType === "task";
  const activeTask = activeId ? tasks.find((t) => t._id === activeId) : null;

  const columnForTask = (task: PmxExecutionTask): PmxBoardColumnType | undefined =>
    (task.columnId && columns.find((c) => c._id === task.columnId)) || columns.find((c) => c.category === task.status);

  const handleDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    setActiveId(id);
    setActiveType(columns.some((c) => c._id === id) ? "column" : "task");
  };

  const handleDragOver = (e: DragOverEvent) => {
    if (activeType !== "task" || !e.over) return;
    const overId = String(e.over.id);
    const overColumn = columns.find((c) => c._id === overId);
    if (overColumn) {
      setHoveredColumnId(overColumn._id);
      return;
    }
    const overTask = tasks.find((t) => t._id === overId);
    setHoveredColumnId(overTask ? columnForTask(overTask)?._id || null : null);
  };

  const handleDragEnd = async (e: DragEndEvent) => {
    const { active, over } = e;
    const type = activeType;
    setActiveId(null);
    setActiveType(null);
    setHoveredColumnId(null);
    if (!over) return;

    if (type === "column") {
      const oldIndex = columns.findIndex((c) => c._id === active.id);
      const newIndex = columns.findIndex((c) => c._id === over.id);
      if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;
      const reordered = [...columns];
      const [moved] = reordered.splice(oldIndex, 1);
      reordered.splice(newIndex, 0, moved);
      await reorderBoardColumns(reordered.map((c, i) => ({ id: c._id, order: i })));
      return;
    }

    const task = tasks.find((t) => t._id === active.id);
    if (!task) return;
    // Permission check — same rule as moveTask. The useSortable `disabled`
    // flag on BoardCard should have already prevented this drag from
    // starting, but guard here too so no mutation is sent even if the
    // disabled flag was somehow bypassed.
    if (!canMoveTask(role, selfId, task)) {
      toast({ variant: "destructive", title: "Permission denied", description: "Only the assignee or an admin can move this task." });
      return;
    }
    const overId = String(over.id);
    const overColumn = columns.find((c) => c._id === overId);
    const overTask = !overColumn ? tasks.find((t) => t._id === overId) : null;
    const targetColumn = overColumn || (overTask ? columnForTask(overTask) : undefined);
    if (!targetColumn) return;

    const siblings = tasksForColumn(targetColumn, filteredTasks).filter((t) => t._id !== task._id);
    let insertIndex = siblings.length;
    if (overTask) {
      const idx = siblings.findIndex((t) => t._id === overTask._id);
      if (idx !== -1) insertIndex = idx;
    }
    const before = insertIndex > 0 ? siblings[insertIndex - 1].boardRank ?? 0 : null;
    const after = insertIndex < siblings.length ? siblings[insertIndex].boardRank ?? 0 : null;
    const newBoardRank = before === null && after === null ? 1000 : before === null ? after! / 2 : after === null ? before + 1000 : (before + after) / 2;

    const sameColumn = (task.columnId || columnForTask(task)?._id) === targetColumn._id;
    const prev = { columnId: task.columnId ?? null, boardRank: task.boardRank ?? null };
    const patch: Record<string, any> = { boardRank: newBoardRank };
    if (!sameColumn) patch.columnId = targetColumn._id;

    const { ok } = await updateTaskOptimistic(task._id, patch);
    if (!ok) {
      toast({
        variant: "destructive",
        title: "Couldn't update schedule.",
        action: <ToastAction altText="Retry" onClick={() => updateTaskOptimistic(task._id, patch)}>Retry</ToastAction>,
      });
      return;
    }
    if (!sameColumn) pushUndo(`"${task.title}" → ${targetColumn.name}`, () => updateTaskOptimistic(task._id, prev));
  };

  const handleExportPdf = async () => {
    try {
      const blob = await generateTasksPdfBlob(BOARD_TITLE, tasks, columns);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "sprint-execution-board.pdf";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      toast({ variant: "destructive", title: "PDF export failed" });
    }
  };

  // Header numbers describe what the board is showing.
  const completedCount = baseTasks.filter((t) => t.status === "done").length;
  const blockedCount = baseTasks.filter((t) => t.isBlocked).length;
  const defaultColumnId = columns.find((c) => c.category === "todo")?._id || columns[0]?._id;

  const activeSprint = sprints.find((s) => s.status === "active");
  const sprintProgressPercent = baseTasks.length > 0 ? Math.round((completedCount / baseTasks.length) * 100) : 0;

  return (
    <div className="p-4 max-w-[1500px] mx-auto space-y-3 pb-8 h-full flex flex-col overflow-hidden">
      <div className="shrink-0 pb-3 border-b border-border/50">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
                <Award className="h-4.5 w-4.5 text-primary" /> {activeBoard ? activeBoard.name : BOARD_TITLE}
              </h1>
              <BoardSwitcher activeBoardId={activeBoard?._id || null} onSelectBoard={setActiveBoard} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              {activeSprint && (
                <div className="inline-flex rounded-md border border-border/60 p-0.5" role="group" aria-label="Board scope">
                  <button
                    onClick={() => changeScope("sprint")}
                    className={cn("rounded px-2 py-0.5 transition-colors", sprintScoped ? "bg-sky-500/15 text-sky-400" : "hover:text-foreground")}
                  >
                    {activeSprint.name}
                  </button>
                  <button
                    onClick={() => changeScope("all")}
                    className={cn("rounded px-2 py-0.5 transition-colors", !sprintScoped ? "bg-sky-500/15 text-sky-400" : "hover:text-foreground")}
                  >
                    All work
                  </button>
                </div>
              )}
              <span>{baseTasks.length} {baseTasks.length === 1 ? "task" : "tasks"} · {completedCount} completed · {blockedCount} blocked</span>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={createBlankTask}
              className="flex items-center gap-1.5 rounded-lg bg-primary hover:bg-primary/90 px-3 py-1.5 text-xs font-medium text-primary-foreground transition-all"
            >
              <Plus className="h-3.5 w-3.5" /> Add task
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="h-8 w-8 flex items-center justify-center rounded-lg border border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={() => setWorkspaceTemplatesOpen(true)}>
                  <LayoutTemplate className="h-3.5 w-3.5 mr-2 text-sky-400" /> Workspace templates
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleExportPdf}>
                  <FileDown className="h-3.5 w-3.5 mr-2" /> Export PDF
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setAddColumnOpen(true)}>
                  <ListPlus className="h-3.5 w-3.5 mr-2" /> Add workflow stage
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {tasks.length > 0 && (
          <div className="flex items-center gap-3 mt-2.5">
            <div className="h-1 flex-1 max-w-xs rounded-full bg-muted/40 overflow-hidden">
              <div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${sprintProgressPercent}%` }} />
            </div>
            <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">{sprintProgressPercent}%</span>
            <SprintHealthPopover tasks={tasks} />
          </div>
        )}
      </div>

      {tasks.length > 0 && (
        <BoardToolbar
          search={search}
          onSearchChange={setSearch}
          members={members}
          assigneeFilter={assigneeFilter}
          onAssigneeFilter={setAssigneeFilter}
          priorityFilter={priorityFilter}
          onPriorityFilter={setPriorityFilter}
          groupBy={groupBy}
          onGroupBy={setGroupBy}
          selectMode={selectMode}
          onToggleSelectMode={() => {
            setSelectMode((v) => !v);
            setSelectedIds(new Set());
          }}
          onExportPdf={handleExportPdf}
          viewTabs={<BoardViewTabs view={view} onChange={setView} counts={viewCounts} />}
          planTrigger={canLeadWork(role) ? <BoardPlanBar projectId={projectId} /> : undefined}
          capacityTrigger={capacityTeams.length > 0 ? <TeamCapacityPanel teams={capacityTeams} tasks={tasks} members={members} /> : undefined}
        />
      )}

      {!loading.tasks && tasks.length === 0 ? (
        <EmptyBoardState
          onCreateTask={createBlankTask}
        />
      ) : groupBy !== "none" ? (
        // Swimlanes view (R1.9) — group the board into collapsible rows by assignee,
        // epic, priority, team, label, etc., each with lane counts and progress.
        <div className="flex-1 overflow-y-auto min-h-0 space-y-3 pb-2">
          {swimlaneGroups.length === 0 ? (
            <p className="text-[12.5px] text-muted-foreground text-center py-10">No work matches this view.</p>
          ) : (
            swimlaneGroups.map((g) => (
              <BoardSwimlaneRow
                key={g.key}
                laneId={g.key}
                laneTitle={g.label}
                tasks={g.tasks}
                columns={columns}
                members={members}
                allTasks={tasks}
                onOpenTask={openTask}
              />
            ))
          )}
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd}>
          {/* §16/§22 — desktop/tablet: columns fill the viewport width, no
              forced horizontal scroll; mobile: columns stack into single-
              column sections the page scrolls vertically through. Drag/drop
              needs no layout-specific logic — dnd-kit's collision detection
              works the same regardless of flex direction. */}
          <div className="flex-1 overflow-y-auto md:overflow-x-auto md:overflow-y-hidden min-h-0 pb-2 md:snap-x md:snap-proximity">
            <SortableContext items={columns.map((c) => c._id)} strategy={horizontalListSortingStrategy}>
              <div className="flex flex-col md:flex-row items-stretch gap-3 md:h-full">
                {columns.map((column, i) => (
                  <BoardColumn
                    key={column._id}
                    column={column}
                    tasks={tasksForColumn(column, filteredTasks)}
                    allTasks={tasks}
                    members={members}
                    allColumns={columns}
                    selectMode={selectMode}
                    selectedIds={selectedIds}
                    onToggleSelect={toggleSelect}
                    onOpenTask={openTask}
                    onMoveTask={moveTask}
                    onCreateTask={async (title, columnId) => {
                      await createTask({ title, description: title, columnId });
                    }}
                    onRename={(id, name) => updateBoardColumn(id, { name })}
                    onChangeColor={(id, color: PmxBoardColumnColor) => updateBoardColumn(id, { color })}
                    onMoveLeft={(id) => {
                      const idx = columns.findIndex((c) => c._id === id);
                      if (idx <= 0) return;
                      const reordered = [...columns];
                      [reordered[idx - 1], reordered[idx]] = [reordered[idx], reordered[idx - 1]];
                      reorderBoardColumns(reordered.map((c, j) => ({ id: c._id, order: j })));
                    }}
                    onMoveRight={(id) => {
                      const idx = columns.findIndex((c) => c._id === id);
                      if (idx === -1 || idx >= columns.length - 1) return;
                      const reordered = [...columns];
                      [reordered[idx + 1], reordered[idx]] = [reordered[idx], reordered[idx + 1]];
                      reorderBoardColumns(reordered.map((c, j) => ({ id: c._id, order: j })));
                    }}
                    onArchive={handleArchiveRequest}
                    canMoveLeft={i > 0}
                    canMoveRight={i < columns.length - 1}
                    isDraggingAny={isDraggingAny}
                    isDropTarget={hoveredColumnId === column._id}
                    role={role}
                    selfId={selfId}
                  />
                ))}
                <button
                  onClick={() => setAddColumnOpen(true)}
                  className="shrink-0 flex items-center gap-1.5 h-9 px-3 mt-2 rounded-lg border border-dashed border-border/40 text-[12px] text-muted-foreground hover:text-foreground hover:border-border/70 transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" /> Add status
                </button>
              </div>
            </SortableContext>
          </div>

          <DragOverlay>
            {activeTask && (
              <div className="w-[280px] rotate-1 shadow-2xl">
                <BoardCard task={activeTask} allTasks={tasks} members={members} columns={columns} selectMode={false} selected={false} onToggleSelect={() => {}} onOpen={() => {}} onMove={() => {}} canMove />
              </div>
            )}
          </DragOverlay>
        </DndContext>
      )}

      <BulkActionBar
        count={selectedIds.size}
        columns={columns}
        members={members}
        onMoveTo={async (columnId) => {
          await bulkUpdateTasks(Array.from(selectedIds), { columnId });
          clearSelection();
        }}
        onAssign={async (userId) => {
          await bulkUpdateTasks(Array.from(selectedIds), { assigneeUserId: userId });
          clearSelection();
        }}
        onPriority={async (priority) => {
          await bulkUpdateTasks(Array.from(selectedIds), { priority });
          clearSelection();
        }}
        onClear={clearSelection}
      />

      <IssueDetailDrawer
        task={selectedTask}
        allTasks={tasks}
        members={members}
        sprints={sprints}
        onClose={closeDrawer}
        canMoveStatus={selectedTask ? canMoveTask(role, selfId, selectedTask) : true}
        onUpdate={async (id, patch) => {
          await updateTask(id, patch);
        }}
        onDelete={async (t) => {
          if (!await confirmDialog(`Delete "${t.title}"?`)) return;
          await deleteTask(t._id);
          closeDrawer();
        }}
        onAddComment={(taskId, content) => addComment(taskId, content).then(() => undefined)}
        onDeleteComment={(taskId, commentId) => deleteComment(taskId, commentId).then(() => undefined)}
        onCreateSubtask={async (parentId, title) => {
          await createTask({ title, description: title, issueType: "subtask", priority: "medium", parentId });
        }}
        onOpenIssue={openTask}
      />

      <AddColumnDialog open={addColumnOpen} onClose={() => setAddColumnOpen(false)} onCreate={async (payload) => !!(await createBoardColumn(payload))} />

      <ArchiveColumnDialog
        open={!!archiving}
        column={archiving?.column || null}
        taskCount={archiving?.taskCount || 0}
        otherColumns={columns.filter((c) => c._id !== archiving?.column._id)}
        onClose={() => setArchiving(null)}
        onConfirm={confirmArchive}
      />

      <WorkspaceTemplatesModal
        isOpen={workspaceTemplatesOpen}
        onClose={() => {
          setWorkspaceTemplatesOpen(false);
          fetchBoardColumns();
          fetchTasks();
        }}
      />
    </div>
  );
}
