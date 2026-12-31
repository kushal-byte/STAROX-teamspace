import webpush from "web-push";

/**
 * Env floor for the test run.
 *
 * backend/src/config/env.ts parses process.env through a zod schema at
 * *import* time and throws on a missing required key. Any test that imports
 * a service (which imports env, transitively) therefore needs these set
 * before the import happens — hence setupFiles rather than a beforeAll.
 *
 * These are deliberately obvious fakes. Nothing here reaches a real service:
 * unit/ is pure functions, and db/ talks only to the mongod named by
 * TEST_MONGODB_URI (and skips itself when that is unset).
 */
const vapid = webpush.generateVAPIDKeys();

const defaults: Record<string, string> = {
  NODE_ENV: "test",
  MONGODB_URI: process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27017/teamspace_test",
  CLERK_SECRET_KEY: "sk_test_placeholder",
  // Fixed so the HMAC vectors in unit/composioWebhook.test.ts are reproducible.
  COMPOSIO_WEBHOOK_SECRET: "whsec_test_composio_secret",
  COMPOSIO_API_KEY: "comp_test_key",
  // A throwaway pair, made fresh for each run.
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
};

for (const [key, value] of Object.entries(defaults)) {
  if (!process.env[key]) process.env[key] = value;
}
