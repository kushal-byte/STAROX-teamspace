import { describe, it, expect, beforeEach } from "vitest";
import { usePmxStore } from "@/lib/pmxStore";
import { toInternalPath, toDisplayPath, resolveWorkspaceSlug, slugify } from "@/lib/pmxUrl";

const A = "11111111-aaaa-4bbb-8ccc-000000000001";
const B = "22222222-aaaa-4bbb-8ccc-000000000002";
const C = "33333333-aaaa-4bbb-8ccc-000000000003";

beforeEach(() => {
  usePmxStore.setState({
    projectId: A,
    workspaces: [
      { projectId: A, name: "acme" },
      { projectId: B, name: "Ops" }, // collides with a reserved segment
      { projectId: C, name: "acme" }, // duplicate name
    ] as any,
  });
});

describe("pmxUrl", () => {
  it("slugifies names", () => {
    expect(slugify("  My Todo! 2026 ")).toBe("my-todo-2026");
    expect(slugify("Café Déjà")).toBe("cafe-deja");
  });

  it("suffixes colliding and reserved slugs", () => {
    expect(toDisplayPath("/pmx/ops/today")).toBe("/pmx/acme-111111/ops/today");
    usePmxStore.setState({ projectId: B });
    expect(toDisplayPath("/pmx/ops/board")).toBe("/pmx/ops-222222/ops/board");
  });

  it("round-trips workspace pages", () => {
    usePmxStore.setState({ workspaces: [{ projectId: A, name: "acme" }] as any });
    const shown = toDisplayPath("/pmx/ops/board");
    expect(shown).toBe("/pmx/acme/ops/board");
    expect(toInternalPath(shown)).toEqual({ pathname: "/pmx/ops/board", slug: "acme" });
  });

  it("leaves internal and global paths unchanged on the way in", () => {
    expect(toInternalPath("/pmx/ops/board").pathname).toBe("/pmx/ops/board");
    expect(toInternalPath("/pmx/products").pathname).toBe("/pmx/products");
    expect(toDisplayPath("/pmx/products")).toBe("/pmx/products");
    expect(toDisplayPath("/pmx/join/abc")).toBe("/pmx/join/abc");
    expect(toDisplayPath("/dashboard")).toBe("/dashboard");
  });

  it("resolves slugs from teammates' links", () => {
    const list = usePmxStore.getState().workspaces;
    expect(resolveWorkspaceSlug("acme-333333", list)?.projectId).toBe(C);
    expect(resolveWorkspaceSlug("ops-222222", list)?.projectId).toBe(B);
    expect(resolveWorkspaceSlug(A, list)?.projectId).toBe(A);
    expect(resolveWorkspaceSlug("nope", list)).toBeNull();
  });
});
