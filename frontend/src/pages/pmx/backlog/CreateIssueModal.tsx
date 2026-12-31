import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import type { PmxSprint, PmxWorkspaceMember } from "@/lib/pmxStore";
import { ISSUE_TYPE_META, PRIORITY_META, PRIORITY_ORDER } from "./utils";
import { AssigneePicker } from "@/components/pmx/AssigneePicker";

const STORY_POINTS = [1, 2, 3, 5, 8, 13];

interface CreateIssueModalProps {
  open: boolean;
  onClose: () => void;
  members: PmxWorkspaceMember[];
  sprints: PmxSprint[];
  defaultSprintId?: string | null;
  onCreate: (payload: Record<string, any>) => Promise<boolean>;
}

export default function CreateIssueModal({ open, onClose, members, sprints, defaultSprintId, onCreate }: CreateIssueModalProps) {
  const [issueType, setIssueType] = useState("task");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("medium");
  const [assigneeUserId, setAssigneeUserId] = useState<string>("");
  const [sprintId, setSprintId] = useState<string>(defaultSprintId || "");
  const [storyPoints, setStoryPoints] = useState<number | undefined>(undefined);
  const [labelsInput, setLabelsInput] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setIssueType("task");
    setTitle("");
    setDescription("");
    setPriority("medium");
    setAssigneeUserId("");
    setSprintId(defaultSprintId || "");
    setStoryPoints(undefined);
    setLabelsInput("");
    setDueDate("");
  };

  const submit = async () => {
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    const ok = await onCreate({
      issueType,
      title: title.trim(),
      // Description is optional from the user's perspective (the field says
      // so) but the backend model requires a real, non-empty string — fall
      // back to the title rather than ever sending "".
      description: description.trim() || title.trim(),
      priority,
      assigneeUserId: assigneeUserId || undefined,
      sprintId: sprintId || undefined,
      storyPoints,
      labels: labelsInput
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean),
      dueDate: dueDate || undefined,
    });
    setSubmitting(false);
    if (ok) {
      reset();
      onClose();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add task</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex items-center gap-2">
            {(Object.keys(ISSUE_TYPE_META) as string[])
              .filter((t) => t !== "subtask")
              .map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setIssueType(t)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11.5px] font-medium transition-colors ${
                    issueType === t ? "border-sky-500/40 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {ISSUE_TYPE_META[t].label}
                </button>
              ))}
          </div>

          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Issue title"
            className="w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            rows={3}
            className="w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none resize-none"
          />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Priority</label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger className="mt-1 h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITY_ORDER.map((p) => (
                    <SelectItem key={p} value={p} className="text-xs">
                      {PRIORITY_META[p].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Assignee</label>
              <div className="mt-1">
                <AssigneePicker value={assigneeUserId || undefined} onChange={(userId) => setAssigneeUserId(userId || "")} />
              </div>
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Sprint</label>
              <Select value={sprintId || "backlog"} onValueChange={(v) => setSprintId(v === "backlog" ? "" : v)}>
                <SelectTrigger className="mt-1 h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="backlog" className="text-xs">
                    Backlog
                  </SelectItem>
                  {sprints
                    .filter((s) => s.status !== "completed")
                    .map((s) => (
                      <SelectItem key={s._id} value={s._id} className="text-xs">
                        {s.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Due date</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="mt-1 w-full h-9 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 text-xs text-foreground outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Story points</label>
            <div className="flex items-center gap-1.5 mt-1">
              {STORY_POINTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setStoryPoints(storyPoints === p ? undefined : p)}
                  className={`h-7 w-7 rounded-md border text-[11px] font-mono transition-colors ${
                    storyPoints === p ? "border-sky-500/40 bg-sky-500/10 text-sky-400" : "border-border/40 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Labels</label>
            <input
              value={labelsInput}
              onChange={(e) => setLabelsInput(e.target.value)}
              placeholder="frontend, urgent (comma-separated)"
              className="mt-1 w-full bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg border border-border/50 hover:bg-muted/30 text-xs font-medium text-foreground transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={!title.trim() || submitting}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-xs font-semibold text-black transition-colors"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Add task
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
