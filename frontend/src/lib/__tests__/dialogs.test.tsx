import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import DialogHost from "@/components/DialogHost";
import { confirmDialog, promptDialog } from "@/lib/dialogs";

describe("dialogs", () => {
  it("confirm: splits title/description, red verb button, resolves true/false", async () => {
    render(<DialogHost />);
    let p!: Promise<boolean>;
    act(() => { p = confirmDialog('Delete "my todo"? Sub-pages inside it will be deleted too.'); });
    expect(await screen.findByText('Delete "my todo"?')).toBeTruthy();
    expect(screen.getByText("Sub-pages inside it will be deleted too.")).toBeTruthy();
    const btn = screen.getByRole("button", { name: "Delete" });
    expect(btn.className).toContain("bg-red-500");
    fireEvent.click(btn);
    await expect(p).resolves.toBe(true);
    await waitFor(() => expect(screen.queryByText('Delete "my todo"?')).toBeNull());

    act(() => { p = confirmDialog("Leave #general?"); });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await expect(p).resolves.toBe(false);

    act(() => { p = confirmDialog('Cancel "Standup"?'); });
    expect(await screen.findByRole("button", { name: "Keep it" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement || document.body, { key: "Escape" });
    await expect(p).resolves.toBe(false);
  });

  it("prompt returns typed value, null on cancel; queues requests", async () => {
    render(<DialogHost />);
    let a!: Promise<string | null>, b!: Promise<string | null>;
    act(() => { a = promptDialog({ title: "Add link", defaultValue: "https://x.io" }); b = promptDialog("Second"); });
    const input = await screen.findByDisplayValue("https://x.io");
    fireEvent.change(input, { target: { value: "https://example.com" } });
    fireEvent.submit(input.closest("form")!);
    await expect(a).resolves.toBe("https://example.com");
    expect((await screen.findAllByText("Second")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(b).resolves.toBeNull();
  });
});
