import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const backendModules = (pkg: string) =>
  fileURLToPath(new URL(`../backend/node_modules/${pkg}`, import.meta.url));

// Absolute, forward-slashed: coverage globs are not resolved against "..".
const backendSrc = fileURLToPath(new URL("../backend/src", import.meta.url)).split("\\").join("/");

export default defineConfig({
  resolve: {
    // Test files live outside backend/, so Node's upward node_modules walk
    // from test/ never reaches backend/node_modules. Backend source files
    // resolve their own imports fine (the walk starts at their own
    // directory); only packages imported *by a test file* need aliasing.
    // Listed one by one rather than aliased wholesale so an accidental
    // dependency on something the backend does not ship fails loudly.
    alias: {
      mongoose: backendModules("mongoose"),
    },
  },
  test: {
    // setup.ts fills the env vars config/env.ts requires. It must run before
    // any backend module is imported, or `envSchema.parse` throws at import
    // time and every file in the run fails with the same unrelated error.
    setupFiles: ["./setup.ts"],
    include: ["**/*.test.ts"],
    // db/ talks to a real mongod and is serial by necessity; unit/ is pure.
    fileParallelism: false,
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "html", "lcov", "json-summary"],
      reportsDirectory: "./coverage",
      // Measure the backend source the tests exercise, not the tests.
      allowExternal: true,
      include: [`${backendSrc}/**/*.ts`],
      exclude: [`${backendSrc}/**/*.d.ts`],
    },
    testTimeout: 20000,
    hookTimeout: 30000,
  },
});
