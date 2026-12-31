import { Router } from "express";
import {
  PmxPortalModel,
  PmxFeatureModel,
  PmxVoteModel,
  PmxBoardModel,
  PmxExecutionTaskModel,
} from "../models/Pmx";
import { captureIncomingFeedback } from "../services/opsFeedback";
import rateLimit from "express-rate-limit";

export const publicRouter = Router();

// The widget is open to the internet: cap submissions per visitor so a
// script can't flood a workspace's Insights inbox.
const widgetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, error: "Too many submissions. Try again later." },
});

// ==========================================
// R4.7 PUBLIC CUSTOMER PORTAL
// ==========================================

// Get public portal data (no auth required)
publicRouter.get("/public/portal/:token", async (req, res, next) => {
  try {
    const token = req.params.token as string;
    const portal = await PmxPortalModel.findOne({ publicToken: token, isPublished: true });
    if (!portal) return res.status(404).json({ success: false, error: "Portal not found or unpublished." });

    // Filter features designated for public portal
    const features = await PmxFeatureModel.find({
      projectId: portal.projectId,
      isPublicOnPortal: true,
      status: { $ne: "archived" },
    }).select("title description status roadmapColumn targetQuarter portalVoteCount createdAt");

    res.json({
      success: true,
      portal: {
        name: portal.name,
        headerText: portal.headerText,
        publicToken: portal.publicToken,
      },
      features,
    });
  } catch (err) {
    next(err);
  }
});

// Submit a vote on the public portal
publicRouter.post("/public/portal/:token/vote", async (req, res, next) => {
  try {
    const token = req.params.token as string;
    const { featureId, email, name, comment } = req.body;

    if (!email || !String(email).trim() || !featureId) {
      return res.status(400).json({ success: false, error: "Valid email and featureId are required to vote." });
    }

    const portal = await PmxPortalModel.findOne({ publicToken: token, isPublished: true });
    if (!portal) return res.status(404).json({ success: false, error: "Portal not found." });

    const feature = await PmxFeatureModel.findOne({
      _id: featureId,
      projectId: portal.projectId,
      isPublicOnPortal: true,
    });
    if (!feature) return res.status(404).json({ success: false, error: "Feature not found." });

    const voterEmail = String(email).toLowerCase().trim();

    // Check existing vote
    let vote = await PmxVoteModel.findOne({
      portalId: portal._id.toString(),
      featureId: feature._id.toString(),
      voterEmail,
    });

    if (vote) {
      // Toggle off / unvote
      await PmxVoteModel.deleteOne({ _id: vote._id });
      feature.portalVoteCount = Math.max(0, (feature.portalVoteCount || 1) - 1);
      await feature.save();
      return res.json({ success: true, voted: false, voteCount: feature.portalVoteCount });
    }

    // Cast new vote
    await PmxVoteModel.create({
      portalId: portal._id.toString(),
      featureId: feature._id.toString(),
      voterEmail,
      voterName: name,
      comment,
    });

    feature.portalVoteCount = (feature.portalVoteCount || 0) + 1;
    await feature.save();

    // If comment was provided, record it as a customer insight
    if (comment && String(comment).trim()) {
      void captureIncomingFeedback({
        projectId: portal.projectId,
        source: "widget",
        text: String(comment).trim(),
        title: `Portal feedback on ${feature.title}`,
        customerEmail: voterEmail,
        customerName: name,
      });
    }

    res.json({ success: true, voted: true, voteCount: feature.portalVoteCount });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// R4.6 PUBLIC ROADMAP
// ==========================================

// Get public roadmap by token
publicRouter.get("/public/roadmap/:token", async (req, res, next) => {
  try {
    const token = req.params.token as string;
    const portal = await PmxPortalModel.findOne({ publicToken: token });
    if (!portal) return res.status(404).json({ success: false, error: "Public roadmap not found." });

    const features = await PmxFeatureModel.find({
      projectId: portal.projectId,
      status: { $nin: ["archived", "idea"] },
    }).select("title description status roadmapColumn targetQuarter rank portalVoteCount createdAt");

    res.json({
      success: true,
      title: `${portal.name} — Public Roadmap`,
      features,
    });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// R4.9 PUBLIC BOARD (Trello-style)
// ==========================================

// Get public board by token
publicRouter.get("/public/board/:token", async (req, res, next) => {
  try {
    const token = req.params.token as string;
    const board = await PmxBoardModel.findOne({ publicToken: token, isPublic: true });
    if (!board) return res.status(404).json({ success: false, error: "Board is not public or not found." });

    // Fetch tasks belonging to this board's project
    const tasks = await PmxExecutionTaskModel.find({
      projectId: board.projectId,
      isDeleted: { $ne: true },
    }).select(
      board.publicConfig?.hideAssignees
        ? "title description status priority labels key columnId rank"
        : "title description status priority labels key columnId rank assigneeUserId"
    );

    res.json({
      success: true,
      board: {
        name: board.name,
        description: board.description,
        columns: board.columns,
      },
      tasks,
    });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// R4.8 EMBEDDABLE WIDGET CAPTURE
// ==========================================

// Submit feedback from website widget
// What the widget shows before submitting: is the token live, and for which workspace label.
publicRouter.get("/public/widget/:token", async (req, res, next) => {
  try {
    const token = req.params.token as string;
    const portal = await PmxPortalModel.findOne({ $or: [{ widgetToken: token }, { publicToken: token }] }).select("title name").lean();
    if (!portal) return res.status(404).json({ success: false, error: "Invalid widget token." });
    res.json({ success: true, data: { title: (portal as any).title || (portal as any).name || "Feedback" } });
  } catch (err) {
    next(err);
  }
});

publicRouter.post("/public/widget/:token/submit", widgetLimiter, async (req, res, next) => {
  try {
    const token = req.params.token as string;
    const { title, email, name, company } = req.body || {};
    const text = String(req.body?.text || "").slice(0, 5000);
    // Only small, flat metadata (page URL, browser) is kept.
    const rawMeta = req.body?.metadata && typeof req.body.metadata === "object" ? req.body.metadata : {};
    const metadata: Record<string, string> = {};
    for (const k of Object.keys(rawMeta).slice(0, 10)) metadata[k.slice(0, 40)] = String(rawMeta[k]).slice(0, 300);

    if (!text.trim()) {
      return res.status(400).json({ success: false, error: "Feedback text is required." });
    }

    const portal = await PmxPortalModel.findOne({
      $or: [{ widgetToken: token }, { publicToken: token }],
    });
    if (!portal) return res.status(404).json({ success: false, error: "Invalid widget token." });

    const insight = await captureIncomingFeedback({
      projectId: portal.projectId,
      source: "widget",
      text: text.trim(),
      title: title ? String(title).slice(0, 200) : undefined,
      customerEmail: email ? String(email).slice(0, 200) : undefined,
      customerName: name ? String(name).slice(0, 120) : undefined,
      companyName: company ? String(company).slice(0, 120) : undefined,
      metadata,
    });

    res.json({ success: true, insightId: insight._id });
  } catch (err) {
    next(err);
  }
});

