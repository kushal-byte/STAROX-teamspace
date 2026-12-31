// Must come first: routes async-handler rejections to next(err) instead of
// letting them crash the process (see lib/asyncErrors.ts).
import "./lib/asyncErrors";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env";
import { healthRouter } from "./api/routes/health";
import { userRouter } from "./api/routes/users";
import { githubRouter } from "./workspaces/pmx/routes/github";
import { developmentRouter } from "./workspaces/pmx/routes/development";
import { wireRouter } from "./workspaces/pmx/routes/wire";
import { composioRouter } from "./workspaces/pmx/routes/composio";
import { importsRouter } from "./workspaces/pmx/routes/imports";
import { jiraRouter } from "./workspaces/pmx/routes/jira";
import { mirrorsRouter } from "./workspaces/pmx/routes/mirrors";
import { meetingsRouter } from "./workspaces/pmx/routes/meetings";
import { pmxRouter } from "./workspaces/pmx/routes/pmx";
import { pmxInviteRouter } from "./api/routes/pmxInvite";
import { pmxEmailInviteRouter } from "./api/routes/pmxEmailInvite";
import { opsFeedbackRouter } from "./workspaces/pmx/routes/opsFeedbackRoutes";
import { opsConnectRouter } from "./workspaces/pmx/routes/opsConnectRoutes";
import { publicRouter } from "./routes/publicRoutes";
import { errorHandler } from "./middleware/errorHandler";
import { perfLog } from "./middleware/perfLog";

export const app = express();
// How many proxies sit in front of this server. 0 = none (use the real socket
// address). Set it to the exact number behind a load balancer; a value that is
// too high lets clients spoof req.ip and dodge the rate limits.
app.set("trust proxy", env.TRUST_PROXY_HOPS || false);

// FRONTEND_ORIGIN may list several origins, separated by commas.
const allowedOrigins = env.FRONTEND_ORIGIN.split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);

app.use(helmet({
  frameguard: false,
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));
// The embeddable feedback widget (Ops → Insights → Capture Widget) runs on
// customers' own websites, so its public submit route accepts any origin —
// without cookies or credentials. It is token-gated and rate-limited in
// routes/publicRoutes.ts. Everything else keeps the allow-list.
const isWidgetPath = (path: string) => /^\/(api\/)?public\/widget\//.test(path);
app.use(cors((req, cb) => {
  if (isWidgetPath(req.path)) return cb(null, { origin: true, credentials: false });
  cb(null, {
    origin: (origin, done) => {
      if (!origin || allowedOrigins.includes(origin)) return done(null, true);
      done(new Error(`CORS: origin ${origin} not allowed`));
    },
    credentials: true,
  });
}));
// Composio signs the exact raw request body, so this one route must see the
// unparsed bytes — mounted before express.json() (see lib/composioWebhook.ts).
app.use("/api/pmx/composio/webhook", express.raw({ type: "*/*", limit: "2mb" }));
app.use(express.json({ limit: "10mb" }));
app.use(morgan("tiny"));
app.use(perfLog);

app.use("/health", healthRouter);
// Every router scopes its own authMiddleware to its own path prefix, so mount
// order never decides whether a route is protected.
app.use("/api", userRouter);
app.use("/api", wireRouter);
app.use("/api", githubRouter);
app.use("/api", developmentRouter);
app.use("/api", composioRouter);
app.use("/api", importsRouter);
// Jira two-way sync + the Composio trigger webhook receiver.
app.use("/api", jiraRouter);
// Wire <-> Slack link/sync controls.
app.use("/api", mirrorsRouter);
app.use("/api", meetingsRouter);
app.use("/api/pmx", opsFeedbackRouter);
app.use("/api/pmx", opsConnectRouter);
app.use("/api/pmx", pmxRouter);
app.use("/api", publicRouter);
app.use("/", publicRouter);
app.use("/api/pmx-invite", pmxInviteRouter);
app.use("/api/pmx-invite-email", pmxEmailInviteRouter);

app.use("/api", (_req, res) => {
  res.status(404).json({ success: false, error: "API route not found." });
});

app.use(errorHandler);

