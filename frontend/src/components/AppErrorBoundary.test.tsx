import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import AppErrorBoundary, { isChunkLoadError, reloadForNewBuild } from "./AppErrorBoundary";

function Boom({ error }: { error: Error }): JSX.Element {
  throw error;
}

describe("AppErrorBoundary", () => {
  const reload = vi.fn();
  const realLocation = window.location;

  beforeEach(() => {
    sessionStorage.clear();
    reload.mockReset();
    Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, reload } });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: realLocation });
    vi.restoreAllMocks();
  });

  it("recognises a stale-chunk import failure", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: /assets/BasePage-abc.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("x is undefined"))).toBe(false);
  });

  it("reloads once for a stale chunk, then stops", () => {
    expect(reloadForNewBuild()).toBe(true);
    expect(reloadForNewBuild()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads onto the new build instead of going blank", () => {
    render(<AppErrorBoundary><Boom error={new TypeError("Failed to fetch dynamically imported module: /assets/x.js")} /></AppErrorBoundary>);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/didn't load/)).toBeNull();
  });

  it("shows a recoverable message for any other crash", () => {
    let fail = true;
    function Flaky() {
      if (fail) throw new Error("render bug");
      return <p>Recovered</p>;
    }
    render(<AppErrorBoundary><Flaky /></AppErrorBoundary>);
    expect(screen.getByText("This part of STAROX didn't load")).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Recovered")).toBeTruthy();
  });
});
