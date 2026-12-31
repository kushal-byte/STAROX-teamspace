import { Router } from "express";
import { randomUUID } from "crypto";
import { authMiddleware, AuthenticatedRequest } from "../../../middleware/auth";
import { requireWorkspaceAccess } from "../middleware/workspaceAccess";
import {
  PmxFeatureModel,
  PmxInsightModel,
  PmxCustomerModel,
  PmxCompanyModel,
  PmxObjectiveModel,
  PmxPortalModel,
  PmxBoardModel,
  PmxExecutionTaskModel,
} from "../../../models/Pmx";
import {
  calculateRiceScore,
  syncFeatureDeliveryProgress,
  recalculateFeatureCustomerImpact,
  suggestFeatureLinksForInsight,
  captureIncomingFeedback,
  notifyVotersFeatureShipped,
} from "../../../services/opsFeedback";

import { getOpsProgress } from "../../../services/opsProgress";
import { pmxLiveSync } from "../../../services/pmxLiveSync";

export const opsFeedbackRouter = Router();
// Feedback, customers and features show up on teammates' screens at once.
opsFeedbackRouter.use(["/projects/:projectId/insights", "/projects/:projectId/customers", "/projects/:projectId/features"], pmxLiveSync);

// Points, level, streak and badges for the signed-in person (Ops "Today").
opsFeedbackRouter.get("/projects/:projectId/ops-progress", authMiddleware, requireWorkspaceAccess("viewer"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = await getOpsProgress(req.params.projectId as string, req.userId!, req.query.tz as string | undefined);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// R4.1 & R4.4 FEATURES (Hierarchy & Prioritization)
// ==========================================

// Get all features in project
opsFeedbackRouter.get("/projects/:projectId/features", authMiddleware, requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { kind, roadmapColumn, status } = req.query;

    const filter: Record<string, any> = { projectId };
    if (kind) filter.kind = kind;
    if (roadmapColumn) filter.roadmapColumn = roadmapColumn;
    if (status) filter.status = status;

    const features = await PmxFeatureModel.find(filter).sort({ rank: 1, createdAt: -1 });

    // Attach real-time delivery progress metrics for each feature
    const featuresWithProgress = await Promise.all(
      features.map(async (f) => {
        const obj = f.toObject();
        if (f.linkedTaskIds && f.linkedTaskIds.length > 0) {
          const tasks = await PmxExecutionTaskModel.find({
            _id: { $in: f.linkedTaskIds },
            isDeleted: { $ne: true },
          });
          const totalTasks = tasks.length;
          const doneTasks = tasks.filter((t) => t.status === "done").length;
          const progressPercent = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;
          return { ...obj, deliveryProgress: { totalTasks, doneTasks, percent: progressPercent } };
        }
        return { ...obj, deliveryProgress: { totalTasks: 0, doneTasks: 0, percent: 0 } };
      })
    );

    res.json({ success: true, features: featuresWithProgress });
  } catch (err) {
    next(err);
  }
});

// Create feature
opsFeedbackRouter.post("/projects/:projectId/features", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const {
      parentId,
      kind,
      title,
      description,
      status,
      roadmapColumn,
      targetQuarter,
      targetReleaseId,
      ownerUserId,
      linkedTaskIds,
      objectiveIds,
      scores,
      isPublicOnPortal,
    } = req.body;

    if (!title || !String(title).trim()) {
      return res.status(400).json({ success: false, error: "Feature title is required." });
    }

    const computedScores = scores || {};
    if (computedScores.reach !== undefined || computedScores.effort !== undefined) {
      computedScores.rice = calculateRiceScore(computedScores);
    }

    const feature = await PmxFeatureModel.create({
      projectId,
      parentId: parentId || null,
      kind: kind || "feature",
      title: String(title).trim(),
      description,
      status: status || "idea",
      roadmapColumn: roadmapColumn || null,
      targetQuarter,
      targetReleaseId,
      ownerUserId: ownerUserId || req.userId,
      linkedTaskIds: Array.isArray(linkedTaskIds) ? linkedTaskIds : [],
      objectiveIds: Array.isArray(objectiveIds) ? objectiveIds : [],
      scores: computedScores,
      isPublicOnPortal: Boolean(isPublicOnPortal),
      rank: Date.now(),
    });

    res.json({ success: true, feature });
  } catch (err) {
    next(err);
  }
});

// Update feature
opsFeedbackRouter.put("/projects/:projectId/features/:id", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;

    const feature = await PmxFeatureModel.findOne({ _id: id, projectId });
    if (!feature) return res.status(404).json({ success: false, error: "Feature not found." });

    const patch = req.body;
    const prevStatus = feature.status;

    if (patch.title !== undefined) feature.title = String(patch.title).trim();
    if (patch.description !== undefined) feature.description = patch.description;
    if (patch.kind !== undefined) feature.kind = patch.kind;
    if (patch.parentId !== undefined) feature.parentId = patch.parentId || null;
    if (patch.status !== undefined) feature.status = patch.status;
    if (patch.roadmapColumn !== undefined) feature.roadmapColumn = patch.roadmapColumn;
    if (patch.targetQuarter !== undefined) feature.targetQuarter = patch.targetQuarter;
    if (patch.targetReleaseId !== undefined) feature.targetReleaseId = patch.targetReleaseId;
    if (patch.ownerUserId !== undefined) feature.ownerUserId = patch.ownerUserId;
    if (patch.linkedTaskIds !== undefined) feature.linkedTaskIds = patch.linkedTaskIds;
    if (patch.objectiveIds !== undefined) feature.objectiveIds = patch.objectiveIds;
    if (patch.isPublicOnPortal !== undefined) feature.isPublicOnPortal = Boolean(patch.isPublicOnPortal);
    if (patch.rank !== undefined) feature.rank = patch.rank;

    if (patch.scores !== undefined) {
      feature.scores = { ...feature.scores, ...patch.scores };
      feature.scores.rice = calculateRiceScore(feature.scores);
    }

    await feature.save();

    // If transitioned to released, notify portal voters
    if (prevStatus !== "released" && feature.status === "released") {
      void notifyVotersFeatureShipped(feature._id.toString());
    }

    // Refresh impact and delivery progress
    void recalculateFeatureCustomerImpact(feature._id.toString(), projectId);

    res.json({ success: true, feature });
  } catch (err) {
    next(err);
  }
});

// Delete feature
opsFeedbackRouter.delete("/projects/:projectId/features/:id", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;

    const deleted = await PmxFeatureModel.findOneAndDelete({ _id: id, projectId });
    if (!deleted) return res.status(404).json({ success: false, error: "Feature not found." });

    // Cascade delete or unparent sub-features
    await PmxFeatureModel.updateMany({ parentId: id, projectId }, { parentId: null });

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// R4.2 INSIGHTS INBOX & HIGHLIGHT LINKING
// ==========================================

// Get all insights
opsFeedbackRouter.get("/projects/:projectId/insights", authMiddleware, requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { status, source, customerId } = req.query;

    const filter: Record<string, any> = { projectId };
    if (status) filter.status = status;
    if (source) filter.source = source;
    if (customerId) filter.customerId = customerId;

    const insights = await PmxInsightModel.find(filter).sort({ createdAt: -1 });

    // Populate customer and company names
    const customerIds = insights.map((i) => i.customerId).filter(Boolean) as string[];
    const customers = await PmxCustomerModel.find({ _id: { $in: customerIds } });
    const custMap = new Map(customers.map((c) => [c._id.toString(), c]));

    const populated = insights.map((ins) => {
      const obj = ins.toObject();
      const cust = ins.customerId ? custMap.get(ins.customerId) : null;
      return {
        ...obj,
        customerName: cust?.name,
        customerEmail: cust?.email,
        customerMrr: cust?.mrr || 0,
        customerSegment: cust?.segment || "smb",
      };
    });

    res.json({ success: true, insights: populated });
  } catch (err) {
    next(err);
  }
});

// Create manual insight
opsFeedbackRouter.post("/projects/:projectId/insights", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { rawText, title, source, customerId, companyId, links } = req.body;

    if (!rawText || !String(rawText).trim()) {
      return res.status(400).json({ success: false, error: "Insight text is required." });
    }

    const insight = await PmxInsightModel.create({
      projectId,
      source: source || "manual",
      title: title || rawText.slice(0, 60),
      rawText: String(rawText).trim(),
      customerId: customerId || undefined,
      companyId: companyId || undefined,
      links: Array.isArray(links) ? links : [],
      status: "new",
    });

    res.json({ success: true, insight });
  } catch (err) {
    next(err);
  }
});

// Update insight status / details
opsFeedbackRouter.put("/projects/:projectId/insights/:id", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;

    const insight = await PmxInsightModel.findOne({ _id: id, projectId });
    if (!insight) return res.status(404).json({ success: false, error: "Insight not found." });

    const { status, title, links } = req.body;
    if (status) insight.status = status;
    if (title !== undefined) insight.title = title;
    if (links !== undefined && Array.isArray(links)) insight.links = links;

    await insight.save();
    res.json({ success: true, insight });
  } catch (err) {
    next(err);
  }
});

// AI suggest feature links for an insight
opsFeedbackRouter.post("/projects/:projectId/insights/:id/suggest-links", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;

    const insight = await PmxInsightModel.findOne({ _id: id, projectId });
    if (!insight) return res.status(404).json({ success: false, error: "Insight not found." });

    const suggestions = await suggestFeatureLinksForInsight(insight.rawText, projectId);
    res.json({ success: true, suggestions });
  } catch (err) {
    next(err);
  }
});

// Link highlighted sentence to feature
opsFeedbackRouter.post("/projects/:projectId/insights/:id/link", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;
    const { featureId, highlight, importance } = req.body;

    if (!featureId || !highlight) {
      return res.status(400).json({ success: false, error: "featureId and highlight text are required." });
    }

    const insight = await PmxInsightModel.findOne({ _id: id, projectId });
    if (!insight) return res.status(404).json({ success: false, error: "Insight not found." });

    // Append link
    insight.links.push({
      featureId,
      highlight: String(highlight).trim(),
      importance: importance || "important",
      aiSuggested: false,
      status: "accepted",
    });

    await insight.save();

    // Recalculate customer impact on target feature
    void recalculateFeatureCustomerImpact(featureId, projectId);

    res.json({ success: true, insight });
  } catch (err) {
    next(err);
  }
});

// Delete insight
opsFeedbackRouter.delete("/projects/:projectId/insights/:id", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;

    await PmxInsightModel.findOneAndDelete({ _id: id, projectId });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// R4.3 CUSTOMERS & COMPANIES
// ==========================================

// Get customers
opsFeedbackRouter.get("/projects/:projectId/customers", authMiddleware, requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const customers = await PmxCustomerModel.find({ projectId }).sort({ mrr: -1, name: 1 });
    const companies = await PmxCompanyModel.find({ projectId });
    res.json({ success: true, customers, companies });
  } catch (err) {
    next(err);
  }
});

// Create customer
opsFeedbackRouter.post("/projects/:projectId/customers", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, email, companyId, role, mrr, segment } = req.body;

    if (!email || !String(email).trim()) {
      return res.status(400).json({ success: false, error: "Customer email is required." });
    }

    const address = String(email).toLowerCase().trim();
    const same = await PmxCustomerModel.findOne({ projectId, email: address }).select("name").lean();
    if (same) return res.status(409).json({ success: false, error: `${same.name} already has that email.`, code: "DUPLICATE_EMAIL", existingId: String(same._id) });

    const customer = await PmxCustomerModel.create({
      projectId,
      name: name || address.split("@")[0],
      email: address,
      companyId: companyId || undefined,
      role,
      mrr: Number(mrr) || 0,
      segment: segment || "smb",
    });

    res.json({ success: true, customer });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// R4.5 OBJECTIVES & OKRS
// ==========================================

// Get objectives
opsFeedbackRouter.get("/projects/:projectId/objectives", authMiddleware, requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const objectives = await PmxObjectiveModel.find({ projectId }).sort({ createdAt: -1 });

    // Attach linked feature counts
    const withCounts = await Promise.all(
      objectives.map(async (obj) => {
        const count = await PmxFeatureModel.countDocuments({
          projectId,
          objectiveIds: obj._id.toString(),
        });
        return { ...obj.toObject(), linkedFeatureCount: count };
      })
    );

    res.json({ success: true, objectives: withCounts });
  } catch (err) {
    next(err);
  }
});

// Create objective
opsFeedbackRouter.post("/projects/:projectId/objectives", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const { name, description, timeframe, ownerUserId, keyResults } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, error: "Objective name is required." });
    }

    const objective = await PmxObjectiveModel.create({
      projectId,
      name: String(name).trim(),
      description,
      timeframe,
      ownerUserId: ownerUserId || req.userId,
      progress: 0,
      status: "on_track",
      keyResults: Array.isArray(keyResults)
        ? keyResults.map((kr) => ({
            id: randomUUID(),
            description: kr.description,
            currentVal: Number(kr.currentVal) || 0,
            targetVal: Number(kr.targetVal) || 100,
            unit: kr.unit || "%",
          }))
        : [],
    });

    res.json({ success: true, objective });
  } catch (err) {
    next(err);
  }
});

// Update objective
opsFeedbackRouter.put("/projects/:projectId/objectives/:id", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;

    const objective = await PmxObjectiveModel.findOne({ _id: id, projectId });
    if (!objective) return res.status(404).json({ success: false, error: "Objective not found." });

    const { name, description, timeframe, ownerUserId, progress, status, keyResults } = req.body;

    if (name !== undefined) objective.name = String(name).trim();
    if (description !== undefined) objective.description = description;
    if (timeframe !== undefined) objective.timeframe = timeframe;
    if (ownerUserId !== undefined) objective.ownerUserId = ownerUserId;
    if (status !== undefined) objective.status = status;
    if (keyResults !== undefined && Array.isArray(keyResults)) {
      objective.keyResults = keyResults;
      // Auto-compute progress average across key results if available
      if (keyResults.length > 0) {
        const totalP = keyResults.reduce((acc, kr) => {
          const ratio = (kr.currentVal / (kr.targetVal || 1)) * 100;
          return acc + Math.min(100, Math.max(0, ratio));
        }, 0);
        objective.progress = Math.round(totalP / keyResults.length);
      }
    } else if (progress !== undefined) {
      objective.progress = Math.min(100, Math.max(0, Number(progress)));
    }

    await objective.save();
    res.json({ success: true, objective });
  } catch (err) {
    next(err);
  }
});

// Delete objective
opsFeedbackRouter.delete("/projects/:projectId/objectives/:id", authMiddleware, requireWorkspaceAccess("member"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;

    await PmxObjectiveModel.findOneAndDelete({ _id: id, projectId });
    await PmxFeatureModel.updateMany({ projectId, objectiveIds: id }, { $pull: { objectiveIds: id } });

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// R4.7 CUSTOMER PORTAL CONFIG & BOARD SHARING
// ==========================================

// Get portal config
opsFeedbackRouter.get("/projects/:projectId/portal", authMiddleware, requireWorkspaceAccess(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    let portal = await PmxPortalModel.findOne({ projectId });
    if (!portal) {
      portal = await PmxPortalModel.create({
        projectId,
        publicToken: randomUUID().replace(/-/g, "").slice(0, 16),
        name: "Product Feedback & Ideas Portal",
        headerText: "Vote on upcoming roadmap features and suggest feedback directly to our product team.",
        isPublished: true,
        allowedFeatureIds: [],
        widgetToken: randomUUID().replace(/-/g, "").slice(0, 12),
      });
    }
    res.json({ success: true, portal });
  } catch (err) {
    next(err);
  }
});

// Update portal config
opsFeedbackRouter.put("/projects/:projectId/portal", authMiddleware, requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    let portal = await PmxPortalModel.findOne({ projectId });
    if (!portal) {
      portal = await PmxPortalModel.create({
        projectId,
        publicToken: randomUUID().replace(/-/g, "").slice(0, 16),
        name: req.body.name || "Product Portal",
        isPublished: req.body.isPublished !== undefined ? Boolean(req.body.isPublished) : true,
      });
    } else {
      const { name, headerText, isPublished, allowedFeatureIds, captureEmail } = req.body;
      if (name !== undefined) portal.name = name;
      if (headerText !== undefined) portal.headerText = headerText;
      if (isPublished !== undefined) portal.isPublished = Boolean(isPublished);
      if (allowedFeatureIds !== undefined) portal.allowedFeatureIds = allowedFeatureIds;
      if (captureEmail !== undefined) portal.captureEmail = captureEmail;
      await portal.save();
    }
    res.json({ success: true, portal });
  } catch (err) {
    next(err);
  }
});

// Toggle Public Board Link (R4.9)
opsFeedbackRouter.post("/projects/:projectId/boards/:id/public", authMiddleware, requireWorkspaceAccess("admin"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId as string;
    const id = req.params.id as string;
    const { isPublic, hideComments, hideAssignees } = req.body;

    const board = await PmxBoardModel.findOne({ _id: id, projectId });
    if (!board) return res.status(404).json({ success: false, error: "Board not found." });

    if (!board.publicToken) {
      board.publicToken = randomUUID().replace(/-/g, "").slice(0, 16);
    }
    if (isPublic !== undefined) board.isPublic = Boolean(isPublic);
    board.publicConfig = {
      hideComments: hideComments !== undefined ? Boolean(hideComments) : true,
      hideAssignees: hideAssignees !== undefined ? Boolean(hideAssignees) : false,
    };

    await board.save();
    res.json({ success: true, board });
  } catch (err) {
    next(err);
  }
});

