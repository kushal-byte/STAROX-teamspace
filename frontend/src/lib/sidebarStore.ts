import { create } from "zustand";

interface SidebarStore {
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  toggle: () => void;
  // Nav item paths to hide from the shared Sidebar's nav list. Empty by
  // default everywhere; nothing sets it today,
  // so other routes/entries never see a behavior change.
  hiddenNavPaths: string[];
  setHiddenNavPaths: (paths: string[]) => void;
  // The command-search modal's open state lives here (not local state in
  // PmxLayout) so Sidebar's mobile drawer can trigger it too — the modal
  // itself still renders and fetches from PmxLayout, only the boolean moved.
  searchOpen: boolean;
  openSearch: () => void;
  closeSearch: () => void;
  toggleSearch: () => void;
}

export const useSidebarStore = create<SidebarStore>((set) => ({
  collapsed: false,
  setCollapsed: (v) => set({ collapsed: v }),
  toggle: () => set((s) => ({ collapsed: !s.collapsed })),
  hiddenNavPaths: [],
  setHiddenNavPaths: (paths) => set({ hiddenNavPaths: paths }),
  searchOpen: false,
  openSearch: () => set({ searchOpen: true }),
  closeSearch: () => set({ searchOpen: false }),
  toggleSearch: () => set((s) => ({ searchOpen: !s.searchOpen })),
}));
