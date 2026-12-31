import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePmxStore } from "@/lib/pmxStore";
import { ShareStaroxItemPicker } from "./ShareStaroxItemPicker";
import { fetchShareable } from "./api";

vi.mock("./api", () => ({ fetchShareable: vi.fn() }));
const load = vi.mocked(fetchShareable);
const item = (group: string, kind: string, title: string) => ({ group, kind, refId: title, title, url: "/pmx/ops/board" });
const items = [
  ...["A", "B", "C", "D", "E"].map((t) => item("Ops", "task", `Task ${t}`)),
  item("Ops", "sprint", "Sprint one"), item("Ops", "release", "Launch plan"),
];
const onShare = vi.fn();
const onClose = vi.fn();

beforeEach(() => {
  usePmxStore.setState({ projectId: "p1" } as any);
  load.mockResolvedValue({ success: true, data: { items } });
  render(<ShareStaroxItemPicker onClose={onClose} onShare={onShare} />);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Share from Ops", () => {
  it("shows a few of each kind, and the rest one tap away", async () => {
    await screen.findByText("Task D");
    expect(screen.queryByText("Task E")).toBeNull();
    fireEvent.click(screen.getByText("See all 5"));
    expect(screen.getByText("Task E")).toBeTruthy();
  });
  it("shares the item without the picker's own grouping", async () => {
    fireEvent.click(await screen.findByText("Sprint one"));
    expect(onShare).toHaveBeenCalledWith({ kind: "sprint", refId: "Sprint one", title: "Sprint one", url: "/pmx/ops/board" });
  });
  it("searches on the server", async () => {
    await screen.findByText("Launch plan");
    load.mockResolvedValue({ success: true, data: { items: [] } });
    fireEvent.change(screen.getByLabelText("Search everything"), { target: { value: "zebra" } });
    expect(await screen.findByText('Nothing matches "zebra".')).toBeTruthy();
    expect(load).toHaveBeenLastCalledWith("p1", "zebra");
  });
  it("says so when loading fails, and retries", async () => {
    await screen.findByText("Launch plan");
    load.mockResolvedValueOnce({ success: false });
    fireEvent.change(screen.getByLabelText("Search everything"), { target: { value: "x" } });
    fireEvent.click(await screen.findByText("Try again"));
    await waitFor(() => expect(screen.getByText("Launch plan")).toBeTruthy());
  });
});
