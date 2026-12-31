import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/lib/authStore";
import { useFocusMode } from "@/lib/focusMode";
import { usePmxStore } from "@/lib/pmxStore";
import { tourDone, useTourStore } from "@/lib/tourStore";
import QuickTour from "./QuickTour";

const Where = () => <output data-testid="where">{useLocation().pathname}</output>;
function show(path = "/pmx/ops/today", role = "owner") {
  usePmxStore.setState({ role, workspaces: [{ projectId: "acme" }], loading: {} } as any);
  const view = render(<MemoryRouter initialEntries={[path]}><Where /><input data-testid="quick-bar" /><QuickTour /></MemoryRouter>);
  act(() => { vi.advanceTimersByTime(800); });
  return view;
}
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as any;
  vi.useFakeTimers();
  localStorage.clear();
  useTourStore.setState({ open: false });
  useFocusMode.setState({ focus: false });
  useAuthStore.setState({ user: { uid: "me", displayName: "Asha Rao" } } as any);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("First-time guide", () => {
  it("greets a new person once, and Skip is remembered", () => {
    show();
    expect(screen.getByText("Welcome, Asha")).toBeTruthy();
    click("Skip");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(tourDone("me")).toBe(true);
    cleanup();
    show();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("walks through every stop, back and forth, and ends ready to type", () => {
    show();
    click("Show me around");
    expect(screen.getByText("Add a task by typing it")).toBeTruthy();
    expect(screen.getByText("1 of 4")).toBeTruthy();
    click("Next"); click("Back"); click("Next"); click("Next"); click("Next");
    expect(screen.getByText("Talk about it in Wire")).toBeTruthy();
    click("Start working");
    act(() => { vi.advanceTimersByTime(50); });
    expect(document.activeElement).toBe(screen.getByTestId("quick-bar"));
    expect(tourDone("me")).toBe(true);
  });
  it("closes with Escape", () => {
    show();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(tourDone("me")).toBe(true);
  });
  it("doesn't interrupt someone who followed a link elsewhere, but can be replayed there", () => {
    show("/pmx/wire/channel/1");
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => useTourStore.getState().startTour());
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/pmx/ops/today");
  });
  it("leaves out adding tasks for viewers", () => {
    show("/pmx/ops/today", "viewer");
    click("Show me around");
    expect(screen.getByText("Start with the top one")).toBeTruthy();
    expect(screen.getByText("1 of 3")).toBeTruthy();
  });
});
