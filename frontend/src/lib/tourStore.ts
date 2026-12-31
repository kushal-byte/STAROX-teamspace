import { create } from "zustand";

// The first-time guide (components/pmx/QuickTour). Shown once per person in
// this browser, whether they finish it or skip it; the account menu replays it.
const key = (userId: string) => `starox-tour-done:${userId}`;

export function tourDone(userId: string): boolean {
  // Storage blocked: better to never show it than to show it on every visit.
  try { return localStorage.getItem(key(userId)) === "1"; } catch { return true; }
}
export function markTourDone(userId: string) {
  try { localStorage.setItem(key(userId), "1"); } catch { /* storage blocked */ }
}

interface TourStore {
  open: boolean;
  startTour: () => void;
  endTour: () => void;
}

export const useTourStore = create<TourStore>((set) => ({
  open: false,
  startTour: () => set({ open: true }),
  endTour: () => set({ open: false }),
}));
