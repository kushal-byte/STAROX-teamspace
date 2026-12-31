import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePmxStore } from "@/lib/pmxStore";
import { useOpsProgress } from "@/lib/opsProgress";
import { useAuthStore } from "@/lib/authStore";
import OpsLayout from "@/components/pmx/OpsLayout";
import OpsToday from "./OpsToday";

vi.mock("../backlog/IssueDetailDrawer", () => ({ default: ({ task }: any) => (task ? <div data-testid="drawer">{task.title}</div> : null) }));
vi.mock("@/components/pmx/imports/OpsImportDialog", () => ({ default: () => null }));

const progress = {
  points: 40, level: 1, levelStart: 0, nextLevelAt: 100, streak: 2, dailyGoal: 3, doneToday: 1, doneTotal: 4,
  week: Array.from({ length: 7 }, (_, i) => ({ day: `2026-12-2${i}`, count: i % 2 })), teamDoneThisWeek: 5,
  badges: [{ id: "first", name: "First win", hint: "", have: 1, need: 1, earned: true }, { id: "ten", name: "Ten down", hint: "", have: 4, need: 10, earned: false }],
};
const task = (over: any) => ({ _id: over.key, title: "Task", description: "x", status: "todo", priority: "medium", issueType: "task", department: "Engineering", assigneeUserId: "me", labels: [], ...over });

const createTask = vi.fn(async (p: any) => ({ _id: "new", key: "ACME-99", ...p }));
const updateTask = vi.fn(async (id: string, p: any) => ({ _id: id, ...p }));
const Where = () => <output data-testid="where">{useLocation().pathname}</output>;

function show(state: any = {}, path = "/pmx/ops/today") {
  usePmxStore.setState({
    projectId: "acme", role: "owner", teams: [{ _id: "t", name: "Engineering", memberUserIds: [], leadUserIds: [] }], workspaces: [], sprints: [], loading: {} as any,
    members: [{ userId: "me", name: "Asha Rao" }, { userId: "u2", name: "Ben Li" }],
    tasks: [task({ key: "ACME-1", title: "Write docs" }), task({ key: "ACME-2", title: "Fix login", priority: "highest" }), task({ key: "ACME-3", title: "Free one", assigneeUserId: undefined })],
    fetchTasks: vi.fn(), fetchSprints: vi.fn(), fetchMembers: vi.fn(), fetchTeams: vi.fn(), createTask, updateTask, ...state,
  } as any);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes><Route path="/pmx/ops" element={<OpsLayout />}><Route path="today" element={<OpsToday />} /><Route path="*" element={<p>other tool</p>} /></Route><Route path="*" element={<p>elsewhere</p>} /></Routes>
    </MemoryRouter>,
  );
}
const bar = () => screen.getByTestId("quick-bar") as HTMLInputElement;
const type = (text: string) => fireEvent.change(bar(), { target: { value: text } });
const enter = async () => { await act(async () => { fireEvent.keyDown(bar(), { key: "Enter" }); }); };

beforeEach(() => {
  localStorage.clear();
  (window as any).Clerk = { user: { id: "me" } };
  useAuthStore.setState({ user: { uid: "me" } } as any);
  useOpsProgress.setState({ projectId: "acme", data: progress, failed: false, refresh: vi.fn(async () => ({ ...progress, points: 55, doneToday: 2 })) } as any);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Ops Today", () => {
  it("leads with the most important task and finishes it in one tap", async () => {
    show();
    const next = screen.getByRole("region", { name: "Up next" });
    expect(within(next).getByText("Fix login")).toBeTruthy();
    await act(async () => { fireEvent.click(within(next).getByRole("button", { name: "Done" })); });
    expect(updateTask).toHaveBeenCalledWith("ACME-2", { status: "done" });
  });
  it("shows points, streak and goal", () => {
    show();
    expect(screen.getByText("2 more to hit today's goal")).toBeTruthy();
    expect(screen.getByText("2-day streak")).toBeTruthy();
    expect(screen.getByText("60 points to level 2")).toBeTruthy();
  });
  it("lets an owner take free work, but not a member", async () => {
    show();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "I'll take it" })); });
    expect(updateTask).toHaveBeenCalledWith("ACME-3", { assigneeUserId: "me" });
    cleanup();
    show({ role: "member" });
    expect(screen.queryByText("Up for grabs")).toBeNull();
  });
  it("gives a viewer nothing to change", () => {
    show({ role: "viewer" });
    expect(screen.queryByTestId("quick-bar")).toBeNull();
    expect(screen.queryByRole("button", { name: /Done|Start|Finish/ })).toBeNull();
  });
  it("teaches with examples when there is no work", () => {
    show({ tasks: [] });
    expect(screen.getByText("Add your first task")).toBeTruthy();
    fireEvent.click(screen.getByText("Write the launch email friday"));
    expect(bar().value).toBe("Write the launch email friday");
    expect(screen.getByText("Add task")).toBeTruthy();
  });
  it("never shows another workspace's points", () => {
    useOpsProgress.setState({ projectId: "other" } as any);
    show();
    expect(screen.queryByText("2-day streak")).toBeNull();
  });
  it("still works when points fail to load", () => {
    useOpsProgress.setState({ data: null, failed: true } as any);
    show();
    expect(screen.getByText(/points couldn't load/)).toBeTruthy();
    expect(screen.getByText("Fix login")).toBeTruthy();
  });
});

describe("quick bar", () => {
  it("adds a task for the person typing", async () => {
    show();
    type("Call Priya !high #sales");
    await enter();
    expect(createTask).toHaveBeenCalledWith({ title: "Call Priya", description: "Call Priya", issueType: "task", priority: "high", labels: ["sales"], assigneeUserId: "me" });
    expect(bar().value).toBe("");
  });
  it.each([
    ["/done 1", "ACME-1", { status: "done" }],
    ["/start 1", "ACME-1", { status: "in_progress" }],
    ["/assign 1 @ben", "ACME-1", { assigneeUserId: "u2" }],
    ["/due 1 2027-02-03", "ACME-1", { dueDate: "2027-02-03" }],
    ["/unblock 1", "ACME-1", { isBlocked: false, blockedReason: "" }],
  ])("%s", async (text, id, patch) => {
    show();
    type(text);
    await enter();
    expect(updateTask).toHaveBeenCalledWith(id, patch);
  });
  it("/block keeps the reason", async () => {
    show();
    type("/block 1 waiting for access");
    await enter();
    expect(updateTask).toHaveBeenCalledWith("ACME-1", expect.objectContaining({ isBlocked: true, blockedReason: "waiting for access" }));
  });
  it("/go opens a tool", async () => {
    show();
    type("/go roadmap");
    await enter();
    expect(screen.getByTestId("where").textContent).toBe("/pmx/ops/roadmap");
  });
  it("picks a command with the keyboard", () => {
    show();
    type("/d");
    fireEvent.keyDown(bar(), { key: "ArrowDown" });
    fireEvent.keyDown(bar(), { key: "Enter" });
    expect(bar().value).toBe("/due ");
  });
  it("keeps the text when saving fails, and does nothing when unsure", async () => {
    updateTask.mockResolvedValueOnce(null as any);
    show();
    type("/start 1");
    await enter();
    expect(bar().value).toBe("/start 1");
    updateTask.mockClear();
    type("/done 404");
    await enter();
    expect(updateTask).not.toHaveBeenCalled();
  });
});

describe("Ops navigation", () => {
  it("shows four tabs and keeps every other tool under More", async () => {
    show();
    const tabs = within(screen.getByRole("navigation", { name: "Ops" })).getAllByRole("link");
    expect(tabs.map((t) => t.textContent)).toEqual(["Today", "Board", "Plan", "Roadmap"]);
    fireEvent.click(screen.getByTestId("ops-more"));
    await waitFor(() => expect(screen.getByText("Plan ahead")).toBeTruthy());
    for (const name of ["Calendar", "Development", "Goals", "Timeline", "Features", "Releases", "Feedback", "Forms", "Health", "Sprints", "Reports", "Dashboards", "All Work", "Team", "Automations"]) {
      expect(screen.getByText(name, { selector: "span" }), name).toBeTruthy();
    }
  });
  it("highlights the right tab on a workspace URL", () => {
    show({}, "/pmx/ops/reports");
    expect(screen.getByRole("link", { name: "Reports" }).getAttribute("aria-current")).toBe("page");
  });
  it("Q opens Add from any tool", async () => {
    show({}, "/pmx/ops/board");
    fireEvent.keyDown(window, { key: "q" });
    await waitFor(() => expect(screen.getByTestId("quick-bar")).toBeTruthy());
  });
});
