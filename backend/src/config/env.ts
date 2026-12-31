import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

// One .env at the top of the repo serves both apps. Values already in the
// environment win. Tests never read it, so they can't reach your real accounts.
if (process.env.NODE_ENV !== "test") dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

// An empty value in .env means "not set".
const optional = z.string().optional().transform((v) => v || undefined);

const envSchema = z.object({
  PORT:     z.string().default("8080"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  // Where the web app is served from. Several origins may be listed, separated
  // by commas; anything else is refused by CORS.
  FRONTEND_ORIGIN: z.string().default("http://localhost:5173"),
  // Public address of the web app, used in links inside emails and invites.
  APP_URL: z.string().default("http://localhost:5173").transform((v) => v.replace(/\/$/, "")),
  // Number of reverse proxies in front of this server (0 = none).
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),

  // ── Required ────────────────────────────────────────────────────────────────
  MONGODB_URI:      z.string().min(1, "MONGODB_URI is required"),
  // Verifies every sign-in token. Also the base of the keys that sign file and
  // unsubscribe links, so the server refuses to start without it.
  CLERK_SECRET_KEY: z.string().min(1, "CLERK_SECRET_KEY is required — see README, “Get your keys”"),

  // ── Composio (connectors; optional) ─────────────────────────────────────────
  // One project API key covers every connector except GitHub. Composio owns the
  // OAuth apps, consent screens, token storage and refreshes. COMPOSIO_REDIRECT_URI
  // must point at this API's own /api/pmx/composio/callback.
  COMPOSIO_API_KEY:        optional,
  COMPOSIO_BASE_URL:       z.string().default("https://backend.composio.dev/api/v3"),
  COMPOSIO_REDIRECT_URI:   z.string().default("http://localhost:8080/api/pmx/composio/callback"),
  // Signing secret for /api/pmx/composio/webhook. Without it inbound Jira and
  // Slack events are rejected (fail closed).
  COMPOSIO_WEBHOOK_SECRET: optional,

  // ── GitHub OAuth app (Ops → Development; optional) ──────────────────────────
  GITHUB_CLIENT_ID:     optional,
  GITHUB_CLIENT_SECRET: optional,
  GITHUB_REDIRECT_URI:  optional,

  // ── Email through Resend (invites, assignments, Wire digests; optional) ─────
  // Without a key nothing is sent; invite links can still be copied by hand.
  RESEND_API_KEY:  optional,
  MAIL_FROM_NAME:  z.string().default("STAROX Teamspace"),
  MAIL_FROM_EMAIL: z.string().default("noreply@example.com"),
});

export const env = envSchema.parse(process.env);
export type Env = z.infer<typeof envSchema>;
