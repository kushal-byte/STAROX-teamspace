import { randomUUID } from "crypto";
import {
  PmxFeatureModel,
  type IPmxFeature,
  PmxInsightModel,
  type IPmxInsight,
  PmxCustomerModel,
  type IPmxCustomer,
  PmxCompanyModel,
  type IPmxCompany,
  PmxObjectiveModel,
  type IPmxObjective,
  PmxPortalModel,
  type IPmxPortal,
  PmxVoteModel,
  type IPmxVote,
  PmxExecutionTaskModel,
  type IPmxExecutionTask,
} from "../models/Pmx";
import { notifyUser } from "./pmxNotifications";
import { broadcastToProject } from "./wireHub";

// ── Prioritization Formulas (R4.4) ──────────────────────────────────────────

/**
 * RICE Score: (Reach * Impact * Confidence) / Effort
 * Reach: Estimated users/customers over a time period (e.g. 500)
 * Impact: Massive (3), High (2), Medium (1), Low (0.5), Minimal (0.25)
 * Confidence: 0% to 100% (e.g. 80 -> 0.8)
 * Effort: Person-weeks or story points (e.g. 4)
 */
export function calculateRiceScore(scores: {
  reach?: number;
  impact?: number;
  confidence?: number;
  effort?: number;
}): number {
  const reach = Number(scores.reach) || 0;
  const impact = Number(scores.impact) || 1;
  const confidence = (Number(scores.confidence) || 100) / 100;
  const effort = Math.max(0.5, Number(scores.effort) || 1);

  const raw = (reach * impact * confidence) / effort;
  return Math.round(raw * 10) / 10;
}

/**
 * Recalculate feature delivery progress from its linked execution tasks (R4.1)
 */
export async function syncFeatureDeliveryProgress(featureId: string): Promise<{
  totalTasks: number;
  doneTasks: number;
  percent: number;
}> {
  const feature = await PmxFeatureModel.findById(featureId);
  if (!feature || !feature.linkedTaskIds || feature.linkedTaskIds.length === 0) {
    return { totalTasks: 0, doneTasks: 0, percent: 0 };
  }

  const tasks = await PmxExecutionTaskModel.find({
    _id: { $in: feature.linkedTaskIds },
    isDeleted: { $ne: true },
  });

  const totalTasks = tasks.length;
  if (totalTasks === 0) return { totalTasks: 0, doneTasks: 0, percent: 0 };

  const doneTasks = tasks.filter((t) => t.status === "done").length;
  const percent = Math.round((doneTasks / totalTasks) * 100);

  // If all tasks are completed and feature was in progress, suggest released status
  if (percent === 100 && feature.status === "in_progress") {
    feature.status = "released";
    await feature.save();
    // Notify voters
    void notifyVotersFeatureShipped(featureId);
  }

  return { totalTasks, doneTasks, percent };
}

/**
 * Calculate dynamic User Impact score based on linked customer insights & MRR (R4.3 & R4.4)
 */
export async function recalculateFeatureCustomerImpact(featureId: string, projectId: string): Promise<{
  customerCount: number;
  totalMrr: number;
  impactScore: number;
}> {
  const insights = await PmxInsightModel.find({
    projectId,
    "links.featureId": featureId,
    status: { $ne: "archived" },
  });

  const customerIds = Array.from(
    new Set(insights.map((i) => i.customerId).filter(Boolean) as string[])
  );

  if (customerIds.length === 0) {
    await PmxFeatureModel.updateOne({ _id: featureId }, { userImpactScore: 0 });
    return { customerCount: 0, totalMrr: 0, impactScore: 0 };
  }

  const customers = await PmxCustomerModel.find({ _id: { $in: customerIds } });
  const customerMap = new Map(customers.map((c) => [c._id.toString(), c]));

  let totalMrr = 0;
  let impactScore = 0;

  for (const ins of insights) {
    const link = ins.links.find((l) => l.featureId === featureId);
    if (!link || link.status === "rejected") continue;

    const cust = ins.customerId ? customerMap.get(ins.customerId) : null;
    const mrr = cust?.mrr || 0;
    totalMrr += mrr;

    const importanceMultiplier =
      link.importance === "critical" ? 3 : link.importance === "important" ? 2 : 1;

    // Base weight + MRR weighting (each $100 MRR adds 1 point)
    impactScore += importanceMultiplier * (10 + Math.floor(mrr / 100));
  }

  await PmxFeatureModel.updateOne(
    { _id: featureId },
    { userImpactScore: impactScore }
  );

  return {
    customerCount: customerIds.length,
    totalMrr,
    impactScore,
  };
}

/**
 * AI-assisted feature link suggestions for an insight (R4.2)
 * Matches text content with candidate features using keyword overlap & semantic matching
 */
export async function suggestFeatureLinksForInsight(
  insightText: string,
  projectId: string
): Promise<Array<{ featureId: string; featureTitle: string; highlight: string; importance: "nice_to_have" | "important" | "critical"; confidence: number }>> {
  const features = await PmxFeatureModel.find({
    projectId,
    status: { $nin: ["archived", "released"] },
  }).limit(50);

  if (features.length === 0) return [];

  const textLower = insightText.toLowerCase();
  const suggestions: Array<{
    featureId: string;
    featureTitle: string;
    highlight: string;
    importance: "nice_to_have" | "important" | "critical";
    confidence: number;
  }> = [];

  for (const feat of features) {
    const titleWords = feat.title.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    const descWords = (feat.description || "").toLowerCase().split(/\s+/).filter((w) => w.length > 3);

    let matchCount = 0;
    let matchedSentence = "";

    const sentences = insightText.split(/[.!?\n]+/).map((s) => s.trim()).filter(Boolean);

    for (const sentence of sentences) {
      const sLower = sentence.toLowerCase();
      let sMatches = 0;
      for (const tw of titleWords) {
        if (sLower.includes(tw)) sMatches++;
      }
      for (const dw of descWords) {
        if (sLower.includes(dw)) sMatches += 0.5;
      }
      if (sMatches > matchCount) {
        matchCount = sMatches;
        matchedSentence = sentence;
      }
    }

    if (matchCount > 0) {
      const confidence = Math.min(0.95, 0.4 + matchCount * 0.15);
      const isCritical = /urgent|critical|blocker|dealbreaker|asap|broken|crash/i.test(matchedSentence || insightText);
      const isImportant = /important|need|would love|must have|request/i.test(matchedSentence || insightText);

      suggestions.push({
        featureId: feat._id.toString(),
        featureTitle: feat.title,
        highlight: matchedSentence || insightText.slice(0, 150),
        importance: isCritical ? "critical" : isImportant ? "important" : "nice_to_have",
        confidence: Math.round(confidence * 100) / 100,
      });
    }
  }

  // Sort descending by confidence
  return suggestions.sort((a, b) => b.confidence - a.confidence).slice(0, 5);
}

/**
 * Handle feedback capture from external widget or email (R4.8)
 */
export async function captureIncomingFeedback(payload: {
  projectId: string;
  source: "widget" | "email" | "form" | "manual";
  text: string;
  title?: string;
  customerEmail?: string;
  customerName?: string;
  companyName?: string;
  metadata?: Record<string, any>;
}): Promise<IPmxInsight> {
  const { projectId, source, text, title, customerEmail, customerName, companyName, metadata } = payload;

  let customerId: string | undefined;
  let companyId: string | undefined;

  if (companyName) {
    let company = await PmxCompanyModel.findOne({ projectId, name: companyName.trim() });
    if (!company) {
      company = await PmxCompanyModel.create({
        projectId,
        name: companyName.trim(),
        mrr: 0,
        segment: "smb",
      });
    }
    companyId = company._id.toString();
  }

  if (customerEmail) {
    let customer = await PmxCustomerModel.findOne({ projectId, email: customerEmail.toLowerCase().trim() });
    if (!customer) {
      customer = await PmxCustomerModel.create({
        projectId,
        companyId,
        name: customerName || customerEmail.split("@")[0],
        email: customerEmail.toLowerCase().trim(),
        mrr: 0,
        segment: "smb",
      });
    } else if (companyId && !customer.companyId) {
      customer.companyId = companyId;
      await customer.save();
    }
    customerId = customer._id.toString();
  }

  const insight = await PmxInsightModel.create({
    projectId,
    source,
    title: title || text.slice(0, 60),
    rawText: text,
    customerId,
    companyId,
    status: "new",
    sourceMetadata: metadata || {},
    links: [],
  });

  broadcastToProject(projectId, { type: "pmx:changed", resource: "insights", entityId: insight._id.toString(), actorId: null });

  // Automatically suggest candidate links
  void suggestFeatureLinksForInsight(text, projectId).then(async (suggestions) => {
    if (suggestions.length > 0) {
      insight.links = suggestions.map((s) => ({
        featureId: s.featureId,
        highlight: s.highlight,
        importance: s.importance,
        aiSuggested: true,
        status: "accepted",
      }));
      await insight.save();

      // Recalculate impact for top matched feature
      void recalculateFeatureCustomerImpact(suggestions[0].featureId, projectId);
    }
  });

  return insight;
}

/**
 * Notify all customers who voted for a feature when it ships (R4.7)
 */
export async function notifyVotersFeatureShipped(featureId: string): Promise<number> {
  const feature = await PmxFeatureModel.findById(featureId);
  if (!feature) return 0;

  const votes = await PmxVoteModel.find({ featureId });
  if (votes.length === 0) return 0;

  const portal = await PmxPortalModel.findOne({ projectId: feature.projectId });
  const portalName = portal?.name || "Product Portal";

  for (const vote of votes) {
    // Look up registered user or send notification
    try {
      await notifyUser({
        projectId: feature.projectId,
        userId: vote.voterEmail, // notification service matches userId or email
        type: "mention",
        title: `Shipped: ${feature.title}`,
        body: `A feature you voted for on ${portalName} has just been released!`,
        link: portal ? `/public/portal/${portal.publicToken}` : `/pmx/ops/roadmap`,
        entityType: "PmxFeature",
        entityId: feature._id.toString(),
      });
    } catch {
      // Ignore delivery failures for non-registered external emails
    }
  }

  return votes.length;
}
