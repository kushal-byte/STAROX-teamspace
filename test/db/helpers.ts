/**
 * Shared setup for the DB-backed layer.
 *
 * These tests need a real mongod, because the logic under test is mostly
 * queries — a mocked model would assert that the mock was called, not that
 * the query matches. They are opt-in: without TEST_MONGODB_URI they skip
 * rather than fail, so `npm test` stays green on a machine with no database.
 *
 * Every document written here carries the TEST_PREFIX in its projectId (or
 * an equivalent scoping field) and is dropped in afterAll, so pointing this
 * at a scratch database on a shared mongod cannot touch real workspaces.
 * Never point TEST_MONGODB_URI at the development database — the cleanup is
 * scoped, but a bug in a test is not.
 */
import mongoose from "mongoose";
import { afterAll, beforeAll } from "vitest";

export const MONGO_URI = process.env.TEST_MONGODB_URI || "";
export const dbAvailable = !!MONGO_URI;

/** Unique per run, so two concurrent runs cannot collide. */
export const TEST_PREFIX = `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

export const scoped = (name: string) => `${TEST_PREFIX}_${name}`;

/**
 * Call at the top of a describe block. Connects once and cleans up after,
 * deleting only documents whose scoping field carries TEST_PREFIX.
 */
export function useDatabase(cleanup: Array<{ model: any; field: string }>) {
  beforeAll(async () => {
    if (!dbAvailable) return;
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
    }
  });

  afterAll(async () => {
    if (!dbAvailable || mongoose.connection.readyState === 0) return;
    for (const { model, field } of cleanup) {
      await model.deleteMany({ [field]: { $regex: `^${TEST_PREFIX}` } });
    }
    await mongoose.disconnect();
  });
}
