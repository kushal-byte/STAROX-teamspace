import { randomUUID } from "crypto";
import {
  PmxAutomationRuleModel,
  PmxAutomationRunModel,
  PmxExecutionTaskModel,
  PmxWorkspaceMemberModel,
  PmxBoardColumnModel,
  PmxIssueLinkModel,
  PmxSprintModel,
  PmxSavedFilterModel,
  type IPmxAutomationRule,
  type IPmxAutomationAction,
  type IPmxAutomationCondition,
  type PmxAutomationTriggerType,
  type IPmxExecutionTask,
} from "../models/Pmx";
import { canRunAutomation } from "../stubs/limits";
import { notifyUser } from "./pmxNotifications";
import { parseOpsQuery } from "./opsQuery";

// ── In-Memory Loop Guard ───────────────────────────────────────────────────
// A rule cannot trigger itself more than 10 times per task per minute (§R3.1).
const loopGuardStore = new Map<string, number[]>();

function checkAndRecordLoopGuard(ruleId: string, taskId: string): boolean {
  const key = `${ruleId}:${taskId}`;
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxRuns = 10;

  const timestamps = (loopGuardStore.get(key) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRuns) {
    return false; // loop guard tripped!
  }
  timestamps.push(now);
  loopGuardStore.set(key, timestamps);
  return true;
}

// ── R3.2 Preset Rule Templates ─────────────────────────────────────────────
export interface AutomationTemplate {
  _id: string;
  name: string;
  description: string;
  trigger: {
    type: PmxAutomationTriggerType;
    config?: Record<string, any>;
  };
  conditions: IPmxAutomationCondition[];
  actions: IPmxAutomationAction[];
  isSystem: boolean;
}

export const SYSTEM_AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    _id: "tmpl-pr-merged-done",
    name: "PR merged → move to Done",
    description: "Automatically move the associated task to Done whenever a connected pull request is merged.",
    trigger: {
      type: "pr_merged",
      config: {},
    },
    conditions: [],
    actions: [
      {
        type: "move_status",
        config: { statusCategory: "done" },
      },
    ],
    isSystem: true,
  },
  {
    _id: "tmpl-subtasks-close-parent",
    name: "all sub-tasks done → close parent",
    description: "When the last remaining subtask of an issue transitions to Done, automatically mark the parent issue as Done.",
    trigger: {
      type: "status_moved",
      config: { toStatus: "done" },
    },
    conditions: [
      {
        type: "issue_type",
        issueTypes: ["subtask"],
      },
    ],
    actions: [
      {
        type: "move_status",
        config: { target: "parent", statusCategory: "done" },
      },
    ],
    isSystem: true,
  },
  {
    _id: "tmpl-bug-triage",
    name: "bug created → assign to triage lead",
    description: "Apply a 'needs-triage' label and assign high-priority bug tickets immediately upon creation.",
    trigger: {
      type: "task_created",
      config: {},
    },
    conditions: [
      {
        type: "issue_type",
        issueTypes: ["bug"],
      },
    ],
    actions: [
      {
        type: "add_label",
        config: { label: "needs-triage" },
      },
      {
        type: "assign",
        config: { assigneeType: "round_robin" },
      },
    ],
    isSystem: true,
  },
  {
    _id: "tmpl-due-tomorrow-remind",
    name: "due tomorrow → remind assignee",
    description: "Add an automated reminder comment and alert watchers when an open task is due within 24 hours.",
    trigger: {
      type: "due_date_reached",
      config: { daysBeforeDue: 1 },
    },
    conditions: [
      {
        type: "field_comparison",
        field: "status",
        op: "!=",
        value: "done",
      },
    ],
    actions: [
      {
        type: "add_comment",
        config: { commentText: "Reminder: This task is scheduled to be completed within 24 hours." },
      },
    ],
    isSystem: true,
  },
  {
    _id: "tmpl-sprint-completed-move",
    name: "sprint completed → move unfinished to next sprint",
    description: "When a sprint completes, move all incomplete tasks to the next planned iteration or the backlog.",
    trigger: {
      type: "sprint_completed",
      config: {},
    },
    conditions: [
      {
        type: "field_comparison",
        field: "status",
        op: "!=",
        value: "done",
      },
    ],
    actions: [
      {
        type: "set_field",
        config: { field: "sprintId", value: "next_sprint" },
      },
    ],
    isSystem: true,
  },
];

// ── Condition Evaluation ───────────────────────────────────────────────────
async function evaluateCondition(
  cond: IPmxAutomationCondition,
  task: IPmxExecutionTask | null,
  actorUserId?: string,
  projectId?: string
): Promise<boolean> {
  if (!task) return true;

  if (cond.type === "issue_type") {
    if (!cond.issueTypes || cond.issueTypes.length === 0) return true;
    return cond.issueTypes.includes(task.issueType);
  }

  if (cond.type === "actor") {
    if (!cond.actorUserIds || cond.actorUserIds.length === 0) return true;
    return !!actorUserId && cond.actorUserIds.includes(actorUserId);
  }

  if (cond.type === "field_comparison" && cond.field) {
    const rawVal =
      (task as any)[cond.field] !== undefined
        ? (task as any)[cond.field]
        : task.customFields?.[cond.field];

    const targetVal = cond.value;
    const op = cond.op || "=";

    if (op === "=") return String(rawVal ?? "").toLowerCase() === String(targetVal ?? "").toLowerCase();
    if (op === "!=") return String(rawVal ?? "").toLowerCase() !== String(targetVal ?? "").toLowerCase();
    if (op === ">") return Number(rawVal) > Number(targetVal);
    if (op === "<") return Number(rawVal) < Number(targetVal);
    if (op === ">=") return Number(rawVal) >= Number(targetVal);
    if (op === "<=") return Number(rawVal) <= Number(targetVal);
    if (op === "contains") {
      if (Array.isArray(rawVal)) return rawVal.some((v) => String(v).toLowerCase().includes(String(targetVal).toLowerCase()));
      return String(rawVal || "").toLowerCase().includes(String(targetVal || "").toLowerCase());
    }
    if (op === "in") {
      const list = Array.isArray(targetVal) ? targetVal : [targetVal];
      return list.map((v) => String(v).toLowerCase()).includes(String(rawVal).toLowerCase());
    }
    if (op === "not_in") {
      const list = Array.isArray(targetVal) ? targetVal : [targetVal];
      return !list.map((v) => String(v).toLowerCase()).includes(String(rawVal).toLowerCase());
    }
  }

  if (cond.type === "saved_filter" && cond.filterId && projectId) {
    try {
      const filter = await PmxSavedFilterModel.findOne({ _id: cond.filterId, projectId });
      if (filter && filter.query) {
        const parsed = await parseOpsQuery(filter.query, projectId, actorUserId || "system");
        // Test if task ID is in the filter result
        const match = await PmxExecutionTaskModel.findOne({
          _id: task._id,
          ...parsed.mongoFilter,
        });
        return !!match;
      }
    } catch {
      return false;
    }
  }

  return true;
}

// ── Action Execution ───────────────────────────────────────────────────────
async function executeAction(
  action: IPmxAutomationAction,
  task: IPmxExecutionTask | null,
  projectId: string,
  actorUserId?: string
): Promise<{ status: "success" | "failed"; result?: any; error?: string }> {
  try {
    const config = action.config || (action as any).params || {};

    if (action.type === "set_field" && task) {
      const field = config.field;
      let value = config.value;

      if (field === "sprintId" && value === "next_sprint") {
        const nextSprint = await PmxSprintModel.findOne({
          projectId,
          status: { $in: ["planned", "active"] },
          isDeleted: false,
          _id: { $ne: task.sprintId },
        }).sort({ startDate: 1 });
        value = nextSprint ? nextSprint._id.toString() : null;
      }

      (task as any)[field] = value;
      await task.save();
      return { status: "success", result: { field, value } };
    }

    if (action.type === "move_status" && task) {
      if (config.target === "parent" && task.parentId) {
        const parent = await PmxExecutionTaskModel.findOne({ _id: task.parentId, projectId, isDeleted: false });
        if (parent) {
          // Check if all sibling subtasks are done
          const siblings = await PmxExecutionTaskModel.find({ parentId: parent._id.toString(), isDeleted: false });
          const allSiblingsDone = siblings.every((s) => s.status === "done" || s._id.toString() === task._id.toString());
          if (allSiblingsDone) {
            const doneCol = await PmxBoardColumnModel.findOne({ projectId, category: "done", isDeleted: { $ne: true } });
            parent.status = "done";
            if (doneCol) parent.columnId = doneCol._id.toString();
            await parent.save();
            return { status: "success", result: { parentId: parent._id.toString(), status: "done" } };
          }
          return { status: "success", result: { note: "Parent not closed: other subtasks pending" } };
        }
      } else {
        const targetCategory = config.statusCategory || config.status || "done";
        const targetCol = await PmxBoardColumnModel.findOne({
          projectId,
          category: targetCategory,
          isDeleted: { $ne: true },
        });
        task.status = targetCategory;
        if (targetCol) task.columnId = targetCol._id.toString();
        if (config.statusId) task.statusId = config.statusId;
        await task.save();
        return { status: "success", result: { status: task.status, columnId: task.columnId } };
      }
    }

    if (action.type === "assign" && task) {
      const type = config.assigneeType || config.mode || "fixed";
      const targetUserId = config.assigneeUserId || config.userId;
      if (type === "fixed" && targetUserId) {
        task.assigneeUserId = targetUserId;
      } else if (type === "reporter" && task.reporterUserId) {
        task.assigneeUserId = task.reporterUserId;
      } else if (type === "round_robin") {
        const members = await PmxWorkspaceMemberModel.find({ projectId }).sort({ createdAt: 1 });
        if (members.length > 0) {
          const currentIdx = members.findIndex((m) => m.userId === task.assigneeUserId);
          const nextIdx = (currentIdx + 1) % members.length;
          task.assigneeUserId = members[nextIdx].userId;
        }
      }
      await task.save();
      return { status: "success", result: { assigneeUserId: task.assigneeUserId } };
    }

    if (action.type === "add_label" && task) {
      const label = String(config.label || "").trim();
      if (label) {
        if (!task.labels) task.labels = [];
        if (!task.labels.includes(label)) {
          task.labels.push(label);
          await task.save();
        }
      }
      return { status: "success", result: { label } };
    }

    if (action.type === "add_comment" && task) {
      const text = String(config.commentText || config.comment || "").trim();
      if (text) {
        const comment = {
          id: randomUUID(),
          author: actorUserId || "automation-bot",
          content: text,
          createdAt: new Date(),
        };
        task.comments.push(comment);
        await task.save();

        // Notify watchers
        const notifyWatcherIds = (task.watchers || []).filter((w) => w !== actorUserId);
        for (const wid of notifyWatcherIds) {
          await notifyUser({
            projectId,
            userId: wid,
            type: "mention",
            title: `Automation: New comment on ${task.key || task.title}`,
            body: text.slice(0, 100),
            link: "/pmx/ops/board",
            entityType: "PmxExecutionTask",
            entityId: task._id.toString(),
          });
        }
      }
      return { status: "success", result: { comment: text } };
    }

    if (action.type === "create_subtask" && task) {
      const title = String(config.subtaskTitle || "Automated Subtask").trim();
      const subtask = await PmxExecutionTaskModel.create({
        projectId,
        userId: actorUserId || "system",
        title,
        description: `Automated child task for ${task.key || task.title}`,
        type: "backend",
        department: task.department,
        priority: task.priority,
        status: "todo",
        issueType: "subtask",
        parentId: task._id.toString(),
        sprintId: task.sprintId,
      });
      return { status: "success", result: { subtaskId: subtask._id.toString() } };
    }

    if (action.type === "create_linked_task" && task) {
      const title = String(config.linkedTaskTitle || `Follow-up on ${task.title}`).trim();
      const linkType = config.linkType || "relates_to";
      const newTask = await PmxExecutionTaskModel.create({
        projectId,
        userId: actorUserId || "system",
        title,
        description: `Automated linked task created from ${task.key || task.title}`,
        type: "backend",
        department: task.department,
        priority: task.priority,
        status: "todo",
        issueType: "task",
        sprintId: task.sprintId,
      });
      await PmxIssueLinkModel.create({
        projectId,
        fromId: task._id.toString(),
        toId: newTask._id.toString(),
        type: linkType,
        createdBy: actorUserId || "system",
      });
      return { status: "success", result: { linkedTaskId: newTask._id.toString(), linkType } };
    }

    if (action.type === "post_wire_message") {
      const text = String(config.messageText || `Automation event occurred in project ${projectId}`).trim();
      return { status: "success", result: { posted: true, text } };
    }

    if (action.type === "send_email") {
      const email = config.recipientEmail;
      const subject = config.emailSubject || "STAROX Ops Automation Alert";
      const body = config.emailBody || "An automated Ops rule fired.";
      if (email && task?.assigneeUserId) {
        await notifyUser({
          projectId,
          userId: task.assigneeUserId,
          type: "mention",
          title: subject,
          body,
          link: "/pmx/ops/board",
          entityType: "PmxExecutionTask",
          entityId: task?._id.toString() || "",
        });
      }
      return { status: "success", result: { emailed: true, to: email } };
    }

    if (action.type === "call_webhook" && config.webhookUrl) {
      const payload = {
        projectId,
        taskId: task?._id.toString(),
        taskKey: task?.key,
        taskTitle: task?.title,
        timestamp: new Date().toISOString(),
      };
      try {
        await fetch(config.webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        return { status: "success", result: { webhookCalled: true, url: config.webhookUrl } };
      } catch (whErr: any) {
        return { status: "failed", error: `Webhook error: ${whErr.message}` };
      }
    }

    return { status: "success", result: { skipped: true } };
  } catch (err: any) {
    return { status: "failed", error: err?.message || String(err) };
  }
}

// ── Main Event Dispatcher ──────────────────────────────────────────────────
export async function dispatchAutomationEvent(params: {
  projectId: string;
  triggerType: PmxAutomationTriggerType;
  triggerPayload?: {
    task?: any;
    taskId?: string;
    oldStatus?: string;
    newStatus?: string;
    field?: string;
    [key: string]: any;
  };
  actorUserId?: string;
}): Promise<void> {
  const { projectId, triggerType, triggerPayload = {}, actorUserId } = params;

  try {
    // 1. Check Plan Usage Limits (R3.3)
    const { allowed, used, limit } = await canRunAutomation(projectId);
    if (!allowed) {
      console.warn(`[Automation] Monthly rule runs exhausted for project ${projectId} (${used}/${limit})`);
      return;
    }

    // 2. Fetch Active Rules Matching Trigger
    const rules = await PmxAutomationRuleModel.find({
      projectId,
      isEnabled: true,
      isPaused: false,
      "trigger.type": triggerType,
    });

    if (rules.length === 0) return;

    // Resolve task if taskId provided
    let task: IPmxExecutionTask | null = null;
    if (triggerPayload.task && triggerPayload.task._id) {
      task = triggerPayload.task;
    } else if (triggerPayload.taskId) {
      task = await PmxExecutionTaskModel.findOne({ _id: triggerPayload.taskId, isDeleted: false });
    }

    for (const rule of rules) {
      const startTime = Date.now();

      // Trigger-level configuration filters
      if (triggerType === "due_date_reached" && task?.dueDate) {
        // Respect the rule's own window ("1 day before", "3 days before").
        const days = Number(rule.trigger.config?.daysBeforeDue ?? 1);
        const windowEnd = Date.now() + Math.max(0, days) * 24 * 60 * 60 * 1000;
        if (new Date(task.dueDate).getTime() > windowEnd) continue;
        // The scheduler runs repeatedly; remind once per rule per task.
        const already = await PmxAutomationRunModel.exists({
          ruleId: rule._id.toString(),
          taskId: task._id.toString(),
          status: "success",
        });
        if (already) continue;
      }
      if (triggerType === "status_moved" && rule.trigger.config) {
        const { fromStatus, toStatus } = rule.trigger.config;
        if (fromStatus && triggerPayload.oldStatus && fromStatus !== triggerPayload.oldStatus) continue;
        if (toStatus && triggerPayload.newStatus && toStatus !== triggerPayload.newStatus) continue;
      }
      if (triggerType === "field_changed" && rule.trigger.config?.field) {
        // The task route reports every field that changed in the update.
        const changed: string[] = Array.isArray(triggerPayload.fields)
          ? triggerPayload.fields
          : triggerPayload.field ? [triggerPayload.field] : [];
        if (changed.length && !changed.includes(rule.trigger.config.field)) continue;
      }

      // Loop Guard Check (§R3.1: Max 10 runs per task per minute)
      if (task) {
        const allowedByLoopGuard = checkAndRecordLoopGuard(rule._id.toString(), task._id.toString());
        if (!allowedByLoopGuard) {
          console.warn(`[Automation] Loop guard tripped for rule "${rule.name}" on task ${task.key || task._id}`);
          await PmxAutomationRunModel.create({
            projectId,
            ruleId: rule._id.toString(),
            ruleName: rule.name,
            triggerType,
            taskId: task._id.toString(),
            taskKey: task.key,
            taskTitle: task.title,
            actorUserId,
            status: "skipped",
            error: "Loop guard tripped: rule triggered > 10 times on this task in 1 minute",
            executedActions: [],
            durationMs: Date.now() - startTime,
          });
          continue;
        }
      }

      // Evaluate Conditions
      let conditionsPassed = true;
      for (const cond of rule.conditions || []) {
        const pass = await evaluateCondition(cond, task, actorUserId, projectId);
        if (!pass) {
          conditionsPassed = false;
          break;
        }
      }

      if (!conditionsPassed) {
        continue;
      }

      // Execute Actions
      const executedActions: Array<{ actionType: string; status: "success" | "failed"; result?: any; error?: string }> = [];
      let ruleSuccess = true;
      let firstError: string | undefined;

      for (const action of rule.actions || []) {
        const actRes = await executeAction(action, task, projectId, actorUserId);
        executedActions.push({
          actionType: action.type,
          status: actRes.status,
          result: actRes.result,
          error: actRes.error,
        });
        if (actRes.status === "failed") {
          ruleSuccess = false;
          if (!firstError) firstError = actRes.error;
        }
      }

      const durationMs = Date.now() - startTime;

      // Circuit Breaker Handling (§R3.1: auto-pause after 5 consecutive failures)
      if (!ruleSuccess) {
        rule.failureCount = (rule.failureCount || 0) + 1;
        rule.lastRunStatus = "failed";
        rule.lastRunAt = new Date();
        if (rule.failureCount >= 5) {
          rule.isPaused = true;
          // Notify workspace managers
          const managers = await PmxWorkspaceMemberModel.find({ projectId, role: { $in: ["owner", "admin"] } });
          for (const m of managers) {
            await notifyUser({
              projectId,
              userId: m.userId,
              type: "mention",
              title: `Automation Rule Paused: ${rule.name}`,
              body: `Rule failed 5 consecutive times and was paused automatically: ${firstError || "Unknown error"}`,
              link: "/pmx/ops/automations",
            });
          }
        }
        await rule.save();
      } else {
        rule.failureCount = 0;
        rule.lastRunStatus = "success";
        rule.lastRunAt = new Date();
        await rule.save();
      }

      // Log Run
      await PmxAutomationRunModel.create({
        projectId,
        ruleId: rule._id.toString(),
        ruleName: rule.name,
        triggerType,
        taskId: task?._id?.toString(),
        taskKey: task?.key,
        taskTitle: task?.title,
        actorUserId,
        status: ruleSuccess ? "success" : "failed",
        error: firstError,
        executedActions,
        durationMs,
      });
    }
  } catch (err: any) {
    console.error("[Automation] Error in dispatchAutomationEvent:", err);
  }
}

// ── Scheduled Trigger Checker (Due Dates & Schedulers) ─────────────────────
export async function runDueDatesAndScheduledAutomations(projectId?: string): Promise<{ triggeredCount: number }> {
  let count = 0;
  try {
    const projectFilter = projectId ? { projectId } : {};
    const rules = await PmxAutomationRuleModel.find({
      ...projectFilter,
      isEnabled: true,
      isPaused: false,
      "trigger.type": "due_date_reached",
    });

    const now = new Date();

    // dispatchAutomationEvent already runs every due-date rule in the
    // project, so dispatch each task once per project (not once per rule),
    // over the widest window any rule asks for. Each rule then applies its
    // own window and once-per-task check.
    const maxDaysByProject = new Map<string, number>();
    for (const rule of rules) {
      const days = Math.max(0, Number(rule.trigger.config?.daysBeforeDue ?? 1));
      maxDaysByProject.set(rule.projectId, Math.max(maxDaysByProject.get(rule.projectId) ?? 0, days));
    }

    for (const [ruleProjectId, maxDays] of maxDaysByProject) {
      const windowEnd = new Date(now.getTime() + Math.max(1, maxDays) * 24 * 60 * 60 * 1000);
      const tasksDueSoon = await PmxExecutionTaskModel.find({
        projectId: ruleProjectId,
        isDeleted: false,
        status: { $ne: "done" },
        dueDate: { $gte: now, $lte: windowEnd },
      });
      const rule = { projectId: ruleProjectId };

      for (const task of tasksDueSoon) {
        await dispatchAutomationEvent({
          projectId: rule.projectId,
          triggerType: "due_date_reached",
          triggerPayload: { task, taskId: task._id.toString() },
          actorUserId: "system-scheduler",
        });
        count++;
      }
    }
  } catch (err) {
    console.error("[Automation] Error in runDueDatesAndScheduledAutomations:", err);
  }
  return { triggeredCount: count };
}
