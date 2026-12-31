import dns from "dns";
import { env } from "./config/env.js";
import { app } from "./app.js";
import { closeDB, connectDB } from "./config/database.js";
import { attachWsDispatcher } from "./services/wsDispatcher.js";
import { startEmailBatchWorker } from "./services/wireEmailBatch.js";
import { startWireScheduler } from "./services/wireScheduler.js";

// Some hosts have no outbound IPv6 route, but their DNS returns the AAAA record
// first. Prefer IPv4 process-wide so outbound calls don't hang.
dns.setDefaultResultOrder("ipv4first");

// A stray rejected promise (a background job, a fire-and-forget call) must
// not take the whole server down. Log it and keep serving; Node's default
// on an unhandled rejection is to exit the process.
process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason);
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  await closeDB();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// Initialize Mongoose connection before starting the listening loop
connectDB().then(() => {
  const server = app.listen(Number(env.PORT), () => {
    // eslint-disable-next-line no-console
    console.log(`STAROX backend listening on :${env.PORT}`);
  });
  attachWsDispatcher(server);
  startEmailBatchWorker();
  // Scheduled Wire messages, saved-message reminders, Ops due-date automations.
  startWireScheduler();
}).catch((err) => {
  console.error("Failed to start server due to connection error:", err);
  process.exit(1);
});
