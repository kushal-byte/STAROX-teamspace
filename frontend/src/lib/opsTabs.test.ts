import { OPS_TOOLS } from "./opsTools";
import { describe, it, expect } from "vitest";
import { applyOpsTabLayout, defaultPresetFor, layoutFromPreset, loadOpsTabLayout, matchingPreset, OPS_TAB_PRESETS, simpleLayout } from "./opsTabs";

const ALL = ["today", "summary", "backlog", "board", "sprints", "roadmap", "features", "insights", "objectives", "customers", "reports", "dashboards", "automations", "development", "timeline", "forms", "calendar", "team", "releases"];

describe("ops tab defaults", () => {
  it("picks by team name first", () => {
    expect(defaultPresetFor({ teamNames: ["Growth Marketing"] }).preset?.id).toBe("marketing");
    expect(defaultPresetFor({ teamNames: ["Engineering"] }).preset?.id).toBe("engineering");
    expect(defaultPresetFor({ teamNames: ["Product"] }).preset?.id).toBe("product");
    expect(defaultPresetFor({ teamNames: ["UX Design"] }).preset?.id).toBe("design");
    expect(defaultPresetFor({ teamNames: ["Customer Support"] }).preset?.id).toBe("operations");
  });
  it("does not match keywords inside other words", () => {
    // "pr" must not catch "Product", "ui" must not catch "Builders".
    expect(defaultPresetFor({ teamNames: ["Builders"], purpose: "design" }).preset?.id).toBe("design");
  });
  it("falls back to purpose, then essentials; admins see everything", () => {
    expect(defaultPresetFor({ teamNames: [], purpose: "marketing" }).preset?.id).toBe("marketing");
    expect(defaultPresetFor({ teamNames: ["Squad A"] }).preset?.id).toBe("essentials");
    expect(defaultPresetFor({ teamNames: [], canManage: true }).preset).toBeNull();
  });
  it("applies a preset layout and recognises it", () => {
    const preset = OPS_TAB_PRESETS.find((p) => p.id === "marketing")!;
    const layout = layoutFromPreset(ALL, preset);
    const { visible } = applyOpsTabLayout(ALL.map((path) => ({ path })), layout);
    expect(visible.map((t) => t.path)).toEqual(preset.tabs);
    expect(matchingPreset(ALL, layout)).toBe("marketing");
  });
  it("starts everyone with three tabs and one team tool", () => {
    const shown = (id?: string) => applyOpsTabLayout(ALL.map((path) => ({ path })), simpleLayout(ALL, id)).visible.map((t) => t.path);
    expect(shown()).toEqual(["today", "board", "backlog", "roadmap"]);
    expect(shown("marketing")).toEqual(["today", "board", "backlog", "calendar"]);
    for (const p of OPS_TAB_PRESETS) expect(shown(p.id)).toHaveLength(4);
  });
  it("puts Today first in a layout saved before Today existed", () => {
    const { visible } = applyOpsTabLayout(ALL.map((path) => ({ path })), { order: ["board", "backlog"], hidden: ALL.filter((p) => !["today", "board", "backlog"].includes(p)) });
    expect(visible.map((t) => t.path)).toEqual(["today", "board", "backlog"]);
  });
  it("drops only the old everything layout", () => {
    const save = (l: object) => localStorage.setItem("starox-ops-tabs:p", JSON.stringify(l));
    save({ order: ["summary", "board"], hidden: [] });
    expect(loadOpsTabLayout("p")).toBeNull();
    save({ order: ["summary", "board"], hidden: ["board"] });
    expect(loadOpsTabLayout("p")?.hidden).toEqual(["board"]);
    save({ order: ["today", "summary"], hidden: [] });
    expect(loadOpsTabLayout("p")?.order).toEqual(["today", "summary"]);
    localStorage.clear();
  });
  it("presets only name tools that exist", () => {
    const paths = OPS_TOOLS.map((t) => t.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of OPS_TAB_PRESETS) for (const tab of p.tabs) expect(paths).toContain(tab);
  });
});
