import { create } from "zustand";
import { getPmxHeaders, pmxFetch } from "./pmxStore";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

export interface OpsBadge { id: string; name: string; hint: string; have: number; need: number; earned: boolean }
export interface OpsProgress {
  points: number;
  level: number;
  levelStart: number;
  nextLevelAt: number;
  streak: number;
  dailyGoal: number;
  doneToday: number;
  doneTotal: number;
  week: Array<{ day: string; count: number }>;
  teamDoneThisWeek: number;
  badges: OpsBadge[];
  /** Customer work. Its points are already in the total above. */
  crm?: {
    dailyGoal: number;
    talkedToday: number;
    week: Array<{ day: string; count: number }>;
    teamTalksThisWeek: number;
    teamWinsThisMonth: number;
    badges: OpsBadge[];
  };
}

interface ProgressState {
  projectId: string | null;
  data: OpsProgress | null;
  failed: boolean;
  refresh: (projectId: string) => Promise<OpsProgress | null>;
}

/** Worked out by the server from finished work; see services/opsProgress.ts. */
export const useOpsProgress = create<ProgressState>((set, get) => ({
  projectId: null,
  data: null,
  failed: false,
  refresh: async (projectId) => {
    // Never show one workspace's points while another's are loading.
    if (get().projectId !== projectId) set({ projectId, data: null, failed: false });
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const json = await pmxFetch(`${API_URL}/pmx/projects/${projectId}/ops-progress?tz=${encodeURIComponent(tz)}`, { headers: await getPmxHeaders() });
      if (get().projectId !== projectId) return null;
      if (!json.success) { set({ failed: true }); return null; }
      set({ data: json.data, failed: false });
      return json.data;
    } catch {
      if (get().projectId === projectId) set({ failed: true });
      return null;
    }
  },
}));
