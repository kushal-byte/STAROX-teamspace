/**
 * Status mapping across the Jira boundary.
 *
 * Jira has no "review" category, so the mapping is lossy in one direction
 * and must be non-destructive in the other. These are pure functions; the
 * stateful half of jiraSync is covered in db/jiraSync.test.ts.
 */
import { describe, it, expect } from "vitest";
import { statusFromJira, jiraStatusNameFor } from "../../backend/src/services/jiraSync";

describe("statusFromJira", () => {
  it("maps the three unambiguous categories", () => {
    expect(statusFromJira("done", "todo")).toBe("done");
    expect(statusFromJira("new", "in_progress")).toBe("todo");
    expect(statusFromJira("undefined", "done")).toBe("todo");
  });

  it("does not drag a task in review backwards to in_progress", () => {
    // The whole point of the branch: Jira cannot express "review", so an
    // indeterminate issue must leave a reviewing task where it is.
    expect(statusFromJira("indeterminate", "review")).toBe("review");
  });

  it("moves every other status to in_progress on indeterminate", () => {
    expect(statusFromJira("indeterminate", "todo")).toBe("in_progress");
    expect(statusFromJira("indeterminate", "done")).toBe("in_progress");
  });

  it("keeps the local status when Jira sends a category it does not know", () => {
    expect(statusFromJira(undefined, "review")).toBe("review");
    expect(statusFromJira("something-new", "todo")).toBe("todo");
  });
});

describe("jiraStatusNameFor", () => {
  it("collapses review onto In Progress going out", () => {
    expect(jiraStatusNameFor("review")).toBe("In Progress");
    expect(jiraStatusNameFor("in_progress")).toBe("In Progress");
  });

  it("maps the rest one to one", () => {
    expect(jiraStatusNameFor("todo")).toBe("To Do");
    expect(jiraStatusNameFor("done")).toBe("Done");
  });
});

describe("round trip", () => {
  const CATEGORY_FOR_NAME: Record<string, string> = {
    "To Do": "new",
    "In Progress": "indeterminate",
    Done: "done",
  };

  for (const status of ["todo", "in_progress", "review", "done"] as const) {
    it(`push-then-pull leaves ${status} unchanged`, () => {
      const category = CATEGORY_FOR_NAME[jiraStatusNameFor(status)];
      // The property that matters: our own push, echoed back, must never
      // move the task. "review" is the case that breaks a naive mapping,
      // and it is why statusFromJira takes `current` at all.
      expect(statusFromJira(category, status)).toBe(status);
    });
  }
});
