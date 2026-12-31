import { PmxCounterModel, PmxUnderstandingModel, PmxExecutionTaskModel } from "../models/Pmx";

// Human-readable issue key ("STAR-124") for Ops/Backlog. One atomic $inc per
// project via PmxCounterModel — the prefix is computed once (from the
// workspace's display name, which lives on PmxUnderstandingModel; there is no
// separate Project/Workspace model in this codebase) and cached, so a later
// workspace rename never changes already-issued keys.
export async function nextIssueKey(projectId: string): Promise<string> {
  let counter = await PmxCounterModel.findOne({ projectId });
  if (!counter) {
    const understanding = await PmxUnderstandingModel.findOne({ projectId, isDeleted: false });
    const rawName = understanding?.productSummary?.name || "Task";
    const prefix = rawName.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 4) || "TASK";
    counter = await PmxCounterModel.findOneAndUpdate(
      { projectId },
      { $setOnInsert: { projectId, seq: 0, prefix } },
      { upsert: true, new: true }
    );
  }
  const updated = await PmxCounterModel.findOneAndUpdate({ projectId }, { $inc: { seq: 1 } }, { new: true });
  return `${updated!.prefix}-${updated!.seq}`;
}

// Rank for a newly-created issue — appended to the end of its
// {projectId, sprintId} group. Empty group starts at 1000.
export async function nextRankForGroup(projectId: string, sprintId?: string | null): Promise<number> {
  const top = await PmxExecutionTaskModel.findOne({ projectId, sprintId: sprintId || null, isDeleted: false })
    .sort({ rank: -1 })
    .select("rank");
  return (top?.rank ?? 0) + 1000;
}
