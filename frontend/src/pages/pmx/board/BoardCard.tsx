import { useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ShieldAlert, ExternalLink, Move as MoveIcon, ArrowRightLeft, CheckSquare, Paperclip, Repeat, Tag, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore, type PmxBoardColumn, type PmxExecutionTask, type PmxWorkspaceMember } from "@/lib/pmxStore";
import { getPriorityStyle, getIssueIcon, getDiffRing } from "@/lib/pmxTaskDisplay";
import { isEffectivelyBlocked } from "@/lib/pmxTimelineHealth";
import { DEPARTMENT_COLORS } from "@/lib/pmxExecutionHealth";
import Avatar from "@/components/pmx/Avatar";
import MoveMenuPopover from "./MoveMenuPopover";
import { useAttachmentObjectUrl } from "@/lib/pmxAttachments";

const COVER_COLORS: Record<string, string> = {
  slate: "bg-slate-500/40",
  blue: "bg-blue-500/40",
  emerald: "bg-emerald-500/40",
  purple: "bg-purple-500/40",
  amber: "bg-amber-500/40",
  rose: "bg-rose-500/40",
  indigo: "bg-indigo-500/40",
  cyan: "bg-cyan-500/40",
};

interface BoardCardProps {
  task: PmxExecutionTask;
  allTasks: PmxExecutionTask[];
  members: PmxWorkspaceMember[];
  columns: PmxBoardColumn[];
  selectMode: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onOpen: (task: PmxExecutionTask) => void;
  onMove: (taskId: string, columnId: string) => void;
  /** If false, drag-and-drop and the move popover are disabled for this card. */
  canMove: boolean;
}

function ageLabel(dueDate?: string): { text: string; overdue: boolean } | null {
  if (!dueDate) return null;
  const days = Math.round((new Date(dueDate).getTime() - Date.now()) / 86_400_000);
  if (days < 0) return { text: `${Math.abs(days)}d overdue`, overdue: true };
  if (days === 0) return { text: "Due today", overdue: false };
  return { text: `${days}d`, overdue: false };
}

export default function BoardCard({ task, allTasks, members, columns, selectMode, selected, onToggleSelect, onOpen, onMove, canMove }: BoardCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task._id,
    disabled: !canMove,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const [moveOpen, setMoveOpen] = useState(false);
  const { crossTeamDependencies, customFields, releases } = usePmxStore();

  const blocked = isEffectivelyBlocked(task, allTasks);
  const waitingOn = (task.dependencyTaskIds || [])
    .map((id) => crossTeamDependencies.find((d) => d.taskId === id))
    .find((d) => !!d && d.status !== "done");
  const assignee = task.assigneeUserId ? members.find((m) => m.userId === task.assigneeUserId) : null;
  const deptColor = DEPARTMENT_COLORS[task.department] || "text-muted-foreground bg-muted/40 border-border/40";
  const age = ageLabel(task.dueDate);

  // R1.1 Checklists count
  const totalChecklistItems = (task.checklists || []).reduce((acc, cl) => acc + (cl.items?.length || 0), 0);
  const doneChecklistItems = (task.checklists || []).reduce((acc, cl) => acc + (cl.items?.filter((it) => it.done).length || 0), 0);

  // R1.2 Attachment count
  const attachmentCount = task.attachments?.length || 0;

  // R1.3 Card cover
  const coverAtt = task.coverAttachmentId
    ? (task.attachments || []).find((a) => a.id === task.coverAttachmentId || (a.fileId && a.fileId === task.coverAttachmentId))
    : null;
  const coverSrc = useAttachmentObjectUrl(task._id, coverAtt);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onOpen(task);
    } else if (e.key === " ") {
      e.preventDefault();
      onToggleSelect(task._id);
    } else if (e.key === "m" || e.key === "M") {
      e.preventDefault();
      setMoveOpen(true);
    } else if (e.key === "e" || e.key === "E") {
      e.preventDefault();
      onOpen(task);
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onClick={() => onOpen(task)}
      className={cn(
        "group/card relative rounded-lg border border-border/40 bg-card hover:border-sky-500/30 transition-all cursor-pointer outline-none overflow-hidden",
        "focus-visible:ring-1 focus-visible:ring-sky-500/50",
        canMove && "cursor-grab active:cursor-grabbing",
        isDragging && "opacity-40 shadow-lg",
        getDiffRing(task.diffStatus)
      )}
      {...attributes}
      {...listeners}
    >
      {/* R1.3 Card Cover Banner */}
      {coverAtt && coverSrc ? (
        <div className="w-full h-24 bg-muted/20 border-b border-border/30 overflow-hidden">
          <img
            src={coverSrc}
            alt={coverAtt.name}
            className="w-full h-full object-cover"
          />
        </div>
      ) : task.coverColor ? (
        <div className={cn("w-full h-3 border-b border-border/20", COVER_COLORS[task.coverColor] || "bg-sky-500/30")} />
      ) : null}

      <div className="p-2.5">
        <div className="flex items-start justify-between gap-1.5 mb-1.5">
          <div className="flex items-center gap-1 flex-wrap min-w-0">
            {selectMode && (
              <input
                type="checkbox"
                checked={selected}
                onClick={(e) => e.stopPropagation()}
                onChange={() => onToggleSelect(task._id)}
                className="accent-sky-500 shrink-0"
              />
            )}
            <span className={cn("text-[8px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded-full border shrink-0", deptColor)}>
              {task.department}
            </span>
            {task.key && <span className="text-[10px] font-mono text-muted-foreground/70">{task.key}</span>}
          </div>
          <div className="flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover/card:opacity-100 transition-opacity shrink-0">
            {canMove ? (
              <MoveMenuPopover
                open={moveOpen}
                onOpenChange={setMoveOpen}
                columns={columns}
                currentColumnId={task.columnId}
                onMove={(colId) => onMove(task._id, colId)}
                trigger={
                  <button onClick={(e) => e.stopPropagation()} className="p-0.5 rounded text-muted-foreground/50 hover:text-sky-400 transition-colors" title="Move">
                    <MoveIcon className="h-3 w-3" />
                  </button>
                }
              />
            ) : (
              <span className="p-0.5 rounded text-muted-foreground/20 cursor-default" title="Only the assignee or an admin can move this task">
                <MoveIcon className="h-3 w-3" />
              </span>
            )}
            <button onClick={(e) => { e.stopPropagation(); onOpen(task); }} className="p-0.5 rounded text-muted-foreground/50 hover:text-foreground transition-colors" title="Open">
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </div>

        <h4 className="text-[12px] font-semibold text-foreground line-clamp-2 leading-snug">{task.title}</h4>

        {blocked && (
          <div className="mt-1.5 flex items-start gap-1 text-[10px] text-red-400">
            <ShieldAlert className="h-3 w-3 shrink-0 mt-0.5" />
            <span>Blocked{task.blockedReason ? ` · ${task.blockedReason}` : ""}</span>
          </div>
        )}

        {waitingOn && (
          <div className="mt-1.5 flex items-start gap-1 text-[10px] text-amber-400">
            <ArrowRightLeft className="h-3 w-3 shrink-0 mt-0.5" />
            <span>Waiting on {waitingOn.teamName}</span>
          </div>
        )}

        {task.handoffStatus === "ready_for_next" && (
          <div className="mt-1.5 flex items-start gap-1 text-[10px] text-sky-400">
            <ArrowRightLeft className="h-3 w-3 shrink-0 mt-0.5" />
            <span>Ready to hand off</span>
          </div>
        )}

        {/* Phase 1 Indicators: Checklists, Attachments, Recurrence */}
        {(totalChecklistItems > 0 || attachmentCount > 0 || task.recurrence?.rule) && (
          <div className="mt-2 flex items-center gap-2 text-[10px] text-muted-foreground/75 flex-wrap">
            {totalChecklistItems > 0 && (
              <span className={cn(
                "flex items-center gap-0.5 px-1 py-0.5 rounded",
                doneChecklistItems === totalChecklistItems ? "text-emerald-400 bg-emerald-500/10" : "text-muted-foreground bg-muted/20"
              )} title="Checklist progress">
                <CheckSquare className="h-3 w-3" />
                <span>{doneChecklistItems}/{totalChecklistItems}</span>
              </span>
            )}
            {attachmentCount > 0 && (
              <span className="flex items-center gap-0.5" title={`${attachmentCount} attachments`}>
                <Paperclip className="h-3 w-3" />
                <span>{attachmentCount}</span>
              </span>
            )}
            {task.recurrence?.rule && (
              <span className="flex items-center gap-0.5 text-sky-400" title={`Repeats ${task.recurrence.rule}`}>
                <Repeat className="h-3 w-3" />
                <span className="capitalize">{task.recurrence.rule}</span>
              </span>
            )}
          </div>
        )}

        {/* Phase 2 Card custom fields (showOnCard) and fix versions */}
        {(() => {
          const cardFields = (customFields || []).filter((f) => {
            if (!f.showOnCard || !task.customFields) return false;
            const v = task.customFields[f._id] ?? task.customFields[f.name];
            return v !== undefined && v !== "";
          });
          const taskReleases = (task.fixVersionIds || [])
            .map((rid) => (releases || []).find((r) => r._id === rid))
            .filter(Boolean);

          if (cardFields.length === 0 && taskReleases.length === 0 && !task.remainingMin) return null;

          return (
            <div className="mt-2 flex items-center gap-1.5 text-[9.5px] text-muted-foreground flex-wrap">
              {taskReleases.map((rel) => (
                <span
                  key={rel!._id}
                  className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/20 text-sky-400 font-mono text-[9px]"
                  title={`Fix Version: ${rel!.name}`}
                >
                  <Tag className="h-2.5 w-2.5" />
                  <span>{rel!.name}</span>
                </span>
              ))}
              {cardFields.map((cf) => {
                const val = task.customFields![cf._id] ?? task.customFields![cf.name];
                const displayVal = Array.isArray(val) ? val.join(", ") : typeof val === "boolean" ? (val ? "Yes" : "No") : String(val);
                return (
                  <span
                    key={cf._id}
                    className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted/40 border border-border/30 text-foreground/80"
                    title={`${cf.name}: ${displayVal}`}
                  >
                    <span className="text-muted-foreground/60">{cf.name}:</span>
                    <span className="font-medium truncate max-w-[80px]">{displayVal}</span>
                  </span>
                );
              })}
              {task.remainingMin != null && task.remainingMin > 0 && (
                <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-muted/30 text-muted-foreground text-[9px]" title="Remaining estimate">
                  <Clock className="h-2.5 w-2.5" />
                  <span>{Math.round(task.remainingMin / 60 * 10) / 10}h left</span>
                </span>
              )}
            </div>
          );
        })()}

        <div className="flex items-center justify-between mt-2 gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={cn("text-[8px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded-full border shrink-0", getPriorityStyle(task.priority))}>
              {task.priority}
            </span>
            {getIssueIcon(task)}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {age && <span className={cn("text-[9.5px]", age.overdue ? "text-red-400 font-medium" : "text-muted-foreground")}>{age.text}</span>}
            <Avatar member={assignee} size="sm" />
          </div>
        </div>
      </div>
    </div>
  );
}
