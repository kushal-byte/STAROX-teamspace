import {
  PmxTaskEventModel,
  PmxExecutionTaskModel,
  PmxSprintModel,
  PmxReleaseModel,
  PmxAuditLogModel,
} from "../models/Pmx";

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}
const reportCache = new Map<string, CacheEntry<any>>();

function getFromCache<T>(key: string): T | null {
  const entry = reportCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    reportCache.delete(key);
    return null;
  }
  return entry.data;
}

function setToCache<T>(key: string, data: T, ttlMs = 5 * 60 * 1000) {
  reportCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

/**
 * Record a change event on a task's status, assignee, sprint, or points.
 */
export async function recordTaskEvent(params: {
  projectId: string;
  taskId: string;
  field: "status" | "assignee" | "sprint" | "storyPoints" | "priority";
  from: any;
  to: any;
  by: string;
}) {
  try {
    if (params.from === params.to) return;
    await PmxTaskEventModel.create({
      projectId: params.projectId,
      taskId: params.taskId,
      field: params.field,
      from: params.from,
      to: params.to,
      by: params.by,
      at: new Date(),
    });
  } catch (err) {
    console.error("Failed to record task event:", err);
  }
}

/**
 * Sprint Burndown: Remaining points per day vs ideal line, plus scope added mid-sprint.
 */
export async function getSprintBurndown(projectId: string, sprintId: string) {
  const cacheKey = `burndown:${projectId}:${sprintId}`;
  const cached = getFromCache(cacheKey);
  if (cached) return cached;

  const sprint = await PmxSprintModel.findOne({ _id: sprintId, projectId, isDeleted: false });
  if (!sprint) throw new Error("Sprint not found");

  const startDate = sprint.startDate ? new Date(sprint.startDate) : new Date(sprint.createdAt);
  const endDate = sprint.endDate ? new Date(sprint.endDate) : new Date(startDate.getTime() + 14 * 86400000);
  const now = new Date();
  const effectiveEnd = sprint.status === "completed" && sprint.completedAt ? new Date(sprint.completedAt) : now < endDate ? now : endDate;

  // Find all current tasks in sprint
  const currentTasks = await PmxExecutionTaskModel.find({
    projectId,
    sprintId,
    isDeleted: false,
  }).lean();

  const taskIds = currentTasks.map((t) => t._id.toString());
  // An unstarted sprint stores an empty list — treat its current tasks as the baseline.
  const initialTaskIds = new Set(sprint.initialTaskIds?.length ? sprint.initialTaskIds : taskIds);

  // Initial total story points
  const totalPoints = currentTasks.reduce((acc, t) => acc + (t.storyPoints || 1), 0);
  const initialScope = sprint.initialScopePoints ?? totalPoints;

  // Generate days array
  const dayMs = 86400000;
  const startDayTime = new Date(startDate).setHours(0, 0, 0, 0);
  const endDayTime = new Date(endDate).setHours(23, 59, 59, 999);
  const totalDays = Math.max(1, Math.ceil((endDayTime - startDayTime) / dayMs));

  // Fetch status & sprint events
  const events = await PmxTaskEventModel.find({
    projectId,
    taskId: { $in: taskIds },
    at: { $gte: new Date(startDayTime) },
  }).sort({ at: 1 }).lean();

  const dates: string[] = [];
  const remainingPoints: number[] = [];
  const idealPoints: number[] = [];
  const scopeAddedPoints: number[] = [];

  for (let d = 0; d <= totalDays; d++) {
    const curTime = new Date(startDayTime + d * dayMs);
    const dateLabel = curTime.toISOString().slice(0, 10);
    dates.push(dateLabel);

    // Ideal linear burndown
    const progressFrac = d / totalDays;
    const idealVal = Math.max(0, Math.round(initialScope * (1 - progressFrac) * 10) / 10);
    idealPoints.push(idealVal);

    if (curTime > effectiveEnd) {
      // Future dates for remaining
      continue;
    }

    // Mid-sprint scope added up to this date
    let scopeAdded = 0;
    currentTasks.forEach((t) => {
      if (!initialTaskIds.has(t._id.toString()) && new Date(t.createdAt) <= curTime) {
        scopeAdded += t.storyPoints || 1;
      }
    });
    scopeAddedPoints.push(scopeAdded);

    // Calculate done points at curTime
    let remaining = 0;
    currentTasks.forEach((t) => {
      const pts = t.storyPoints || 1;
      // check status events for this task
      const taskEvents = events.filter((e) => e.taskId === t._id.toString() && new Date(e.at) <= curTime);
      let statusAtTime = "todo";
      if (taskEvents.length > 0) {
        const lastStatusEvent = taskEvents.filter((e) => e.field === "status").pop();
        if (lastStatusEvent) statusAtTime = String(lastStatusEvent.to);
      } else {
        statusAtTime = t.status;
      }
      if (statusAtTime !== "done") {
        remaining += pts;
      }
    });

    remainingPoints.push(remaining);
  }

  const result = {
    sprint: {
      id: sprint._id,
      name: sprint.name,
      status: sprint.status,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      capacityPoints: sprint.capacityPoints || initialScope,
    },
    dates,
    remainingPoints,
    idealPoints,
    scopeAddedPoints,
    initialScope,
    currentScope: totalPoints,
  };

  setToCache(cacheKey, result);
  return result;
}

/**
 * Burnup Report: Completed vs Total scope across a release or epic over time.
 */
export async function getBurnupReport(
  projectId: string,
  entityType: "release" | "epic",
  entityId: string
) {
  const cacheKey = `burnup:${projectId}:${entityType}:${entityId}`;
  const cached = getFromCache(cacheKey);
  if (cached) return cached;

  let taskFilter: Record<string, any> = { projectId, isDeleted: false };
  let entityName = "Target";

  if (entityType === "release") {
    const release = await PmxReleaseModel.findOne({ _id: entityId, projectId, isDeleted: false });
    if (!release) throw new Error("Release not found");
    entityName = release.name;
    taskFilter = { ...taskFilter, fixVersionIds: entityId };
  } else {
    const epic = await PmxExecutionTaskModel.findOne({ _id: entityId, projectId, isDeleted: false });
    if (!epic) throw new Error("Epic not found");
    entityName = epic.title;
    taskFilter = { ...taskFilter, parentId: entityId };
  }

  const tasks = await PmxExecutionTaskModel.find(taskFilter).lean();
  const taskIds = tasks.map((t) => t._id.toString());

  const events = await PmxTaskEventModel.find({
    projectId,
    taskId: { $in: taskIds },
    field: "status",
  }).sort({ at: 1 }).lean();

  const dates: string[] = [];
  const totalScopePoints: number[] = [];
  const completedPoints: number[] = [];

  const now = new Date();
  const dayMs = 86400000;
  // Last 30 days
  for (let i = 29; i >= 0; i--) {
    const targetDate = new Date(now.getTime() - i * dayMs);
    const dateLabel = targetDate.toISOString().slice(0, 10);
    dates.push(dateLabel);

    let total = 0;
    let completed = 0;

    tasks.forEach((t) => {
      const createdAt = new Date(t.createdAt);
      if (createdAt <= targetDate) {
        const pts = t.storyPoints || 1;
        total += pts;

        const taskEvts = events.filter((e) => e.taskId === t._id.toString() && new Date(e.at) <= targetDate);
        let status = "todo";
        if (taskEvts.length > 0) {
          status = String(taskEvts[taskEvts.length - 1].to);
        } else {
          status = t.status;
        }

        if (status === "done") {
          completed += pts;
        }
      }
    });

    totalScopePoints.push(total);
    completedPoints.push(completed);
  }

  const result = {
    entityType,
    entityId,
    entityName,
    dates,
    totalScopePoints,
    completedPoints,
    totalTasks: tasks.length,
    completedTasks: tasks.filter((t) => t.status === "done").length,
  };

  setToCache(cacheKey, result);
  return result;
}

/**
 * Velocity: Committed vs Completed points for the last 7 sprints.
 */
export async function getVelocityReport(projectId: string, limit = 7) {
  const cacheKey = `velocity:${projectId}:${limit}`;
  const cached = getFromCache(cacheKey);
  if (cached) return cached;

  const sprints = await PmxSprintModel.find({
    projectId,
    isDeleted: false,
  })
    .sort({ order: -1, createdAt: -1 })
    .limit(limit)
    .lean();

  sprints.reverse();

  const sprintResults = await Promise.all(
    sprints.map(async (s) => {
      const tasks = await PmxExecutionTaskModel.find({
        projectId,
        sprintId: s._id.toString(),
        isDeleted: false,
      }).select("status storyPoints initialScopePoints");

      const committed = s.initialScopePoints ?? s.capacityPoints ?? tasks.reduce((sum, t) => sum + (t.storyPoints || 1), 0);
      const completed = tasks
        .filter((t) => t.status === "done")
        .reduce((sum, t) => sum + (t.storyPoints || 1), 0);

      return {
        sprintId: s._id.toString(),
        name: s.name,
        status: s.status,
        committedPoints: committed,
        completedPoints: completed,
      };
    })
  );

  const avgVelocity =
    sprintResults.length > 0
      ? Math.round(
          sprintResults.reduce((sum, s) => sum + s.completedPoints, 0) / sprintResults.length
        )
      : 0;

  const result = {
    sprints: sprintResults,
    averageVelocity: avgVelocity,
  };

  setToCache(cacheKey, result);
  return result;
}

/**
 * Cumulative Flow Diagram (CFD): Tasks per status over time.
 */
export async function getCFDReport(projectId: string, days = 30) {
  const cacheKey = `cfd:${projectId}:${days}`;
  const cached = getFromCache(cacheKey);
  if (cached) return cached;

  const now = new Date();
  const dayMs = 86400000;
  const startDay = new Date(now.getTime() - days * dayMs);

  const tasks = await PmxExecutionTaskModel.find({
    projectId,
    isDeleted: false,
  }).lean();

  const events = await PmxTaskEventModel.find({
    projectId,
    field: "status",
    at: { $gte: startDay },
  }).sort({ at: 1 }).lean();

  const dates: string[] = [];
  const todoCounts: number[] = [];
  const inProgressCounts: number[] = [];
  const reviewCounts: number[] = [];
  const doneCounts: number[] = [];

  for (let i = days; i >= 0; i--) {
    const targetDate = new Date(now.getTime() - i * dayMs);
    const dateLabel = targetDate.toISOString().slice(0, 10);
    dates.push(dateLabel);

    let todo = 0;
    let inProgress = 0;
    let review = 0;
    let done = 0;

    tasks.forEach((t) => {
      const createdAt = new Date(t.createdAt);
      if (createdAt <= targetDate) {
        const taskEvts = events.filter((e) => e.taskId === t._id.toString() && new Date(e.at) <= targetDate);
        let status: string = t.status;
        if (taskEvts.length > 0) {
          status = String(taskEvts[taskEvts.length - 1].to);
        }

        if (status === "done") done++;
        else if (status === "review" || status === "in_review") review++;
        else if (status === "in_progress") inProgress++;
        else todo++;
      }
    });

    todoCounts.push(todo);
    inProgressCounts.push(inProgress);
    reviewCounts.push(review);
    doneCounts.push(done);
  }

  const result = {
    dates,
    series: {
      todo: todoCounts,
      inProgress: inProgressCounts,
      review: reviewCounts,
      done: doneCounts,
    },
    totalActive: tasks.length,
  };

  setToCache(cacheKey, result);
  return result;
}

/**
 * Cycle and Lead Time: Distribution and 85th percentile per issue type.
 */
export async function getCycleLeadTimeReport(projectId: string) {
  const cacheKey = `cycle_lead:${projectId}`;
  const cached = getFromCache(cacheKey);
  if (cached) return cached;

  const doneTasks = await PmxExecutionTaskModel.find({
    projectId,
    status: "done",
    isDeleted: false,
  }).lean();

  const taskIds = doneTasks.map((t) => t._id.toString());
  const events = await PmxTaskEventModel.find({
    projectId,
    taskId: { $in: taskIds },
    field: "status",
  }).sort({ at: 1 }).lean();

  const dayMs = 86400000;
  const leadTimes: number[] = [];
  const cycleTimes: number[] = [];
  const perType: Record<string, { leadTimes: number[]; cycleTimes: number[] }> = {};

  doneTasks.forEach((t) => {
    const tid = t._id.toString();
    const type = t.issueType || "task";
    if (!perType[type]) perType[type] = { leadTimes: [], cycleTimes: [] };

    const createdAt = new Date(t.createdAt).getTime();
    const taskEvts = events.filter((e) => e.taskId === tid);

    // Done timestamp: either last event to done or task updatedAt
    const doneEvt = taskEvts.filter((e) => e.to === "done").pop();
    const doneAt = doneEvt ? new Date(doneEvt.at).getTime() : new Date(t.updatedAt).getTime();

    // Lead time in days
    const leadDays = Math.max(0.1, Math.round(((doneAt - createdAt) / dayMs) * 10) / 10);
    leadTimes.push(leadDays);
    perType[type].leadTimes.push(leadDays);

    // In-progress timestamp: first transition to in_progress
    const inProgEvt = taskEvts.filter((e) => e.to === "in_progress").shift();
    const inProgAt = inProgEvt ? new Date(inProgEvt.at).getTime() : createdAt;
    const cycleDays = Math.max(0.1, Math.round(((doneAt - inProgAt) / dayMs) * 10) / 10);
    cycleTimes.push(cycleDays);
    perType[type].cycleTimes.push(cycleDays);
  });

  const calcStats = (arr: number[]) => {
    if (arr.length === 0) return { avg: 0, median: 0, p85: 0, count: 0 };
    const sorted = [...arr].sort((a, b) => a - b);
    const sum = sorted.reduce((a, b) => a + b, 0);
    const avg = Math.round((sum / sorted.length) * 10) / 10;
    const median = sorted[Math.floor(sorted.length / 2)];
    const p85Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.85));
    const p85 = sorted[p85Index];
    return { avg, median, p85, count: sorted.length };
  };

  const perTypeStats: Record<string, any> = {};
  for (const [typ, data] of Object.entries(perType)) {
    perTypeStats[typ] = {
      leadTime: calcStats(data.leadTimes),
      cycleTime: calcStats(data.cycleTimes),
    };
  }

  const result = {
    overall: {
      leadTime: calcStats(leadTimes),
      cycleTime: calcStats(cycleTimes),
    },
    byIssueType: perTypeStats,
    sampleSize: doneTasks.length,
  };

  setToCache(cacheKey, result);
  return result;
}

/**
 * Backfill status history events from PmxAuditLog (Phase 2 - R2.6).
 */
export async function backfillTaskEventsFromAudit(projectId: string): Promise<{ backfilledCount: number }> {
  try {
    const auditLogs = await PmxAuditLogModel.find({
      projectId,
      entityType: "PmxExecutionTask",
      action: { $in: ["task_status_changed", "task_created", "task_moved"] },
    }).sort({ createdAt: 1 }).lean();

    let backfilledCount = 0;

    for (const log of auditLogs) {
      if (!log.entityId) continue;
      const taskId = log.entityId;

      if (log.action === "task_status_changed") {
        const match = log.details.match(/->\s*([a-z_]+)/i);
        const toStatus = match ? match[1].toLowerCase() : null;
        if (!toStatus) continue;

        const existing = await PmxTaskEventModel.findOne({
          projectId,
          taskId,
          field: "status",
          to: toStatus,
          at: log.createdAt,
        });

        if (!existing) {
          await PmxTaskEventModel.create({
            projectId,
            taskId,
            field: "status",
            from: "unknown",
            to: toStatus,
            by: log.userId,
            at: log.createdAt,
          });
          backfilledCount++;
        }
      } else if (log.action === "task_created") {
        const existing = await PmxTaskEventModel.findOne({
          projectId,
          taskId,
          field: "status",
          to: "todo",
        });

        if (!existing) {
          await PmxTaskEventModel.create({
            projectId,
            taskId,
            field: "status",
            from: null,
            to: "todo",
            by: log.userId,
            at: log.createdAt,
          });
          backfilledCount++;
        }
      }
    }

    return { backfilledCount };
  } catch (err) {
    console.error("Error backfilling task events:", err);
    return { backfilledCount: 0 };
  }
}
