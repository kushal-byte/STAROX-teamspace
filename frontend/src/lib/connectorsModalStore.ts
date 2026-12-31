import { create } from "zustand";

// Connectors is a pop-up, not a page: wherever a user hits "connect a tool"
// (Ops imports, the calendar, the profile menu) it opens over what they were doing instead of
// navigating away. The modal itself is mounted once in App.tsx.
export type ConnectorsTab = "yours" | "discover";

interface ConnectorsModalStore {
  open: boolean;
  tab: ConnectorsTab;
  /** Search the pop-up opens with — e.g. "Slack" from a logo tile. */
  query: string;
  openConnectors: (tab?: ConnectorsTab, query?: string) => void;
  closeConnectors: () => void;
  setTab: (tab: ConnectorsTab) => void;
}

export const useConnectorsModal = create<ConnectorsModalStore>((set) => ({
  open: false,
  tab: "discover",
  query: "",
  openConnectors: (tab = "discover", query = "") => set({ open: true, tab, query }),
  closeConnectors: () => set({ open: false }),
  setTab: (tab) => set({ tab }),
}));

// For call sites outside React render (event handlers, keyboard shortcuts).
export const openConnectors = (tab?: ConnectorsTab, query?: string) =>
  useConnectorsModal.getState().openConnectors(tab, query);
