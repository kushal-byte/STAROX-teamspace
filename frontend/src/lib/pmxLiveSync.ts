import { useEffect } from "react";
import { usePmxStore, isLeavingWorkspace } from "@/lib/pmxStore";
import { toast } from "@/components/ui/use-toast";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

// Live sync for PMX outside Wire. The backend pings the workspace's socket
// room with { type: "pmx:changed", resource } after any successful mutation
// (backend services/pmxLiveSync.ts) and { type: "pmx:notification" } when a
// notification is created for this user. Here we refetch just the slices
// that resource touches, silently (no skeleton flash), debounced so a burst
// of edits — a bulk move, a sprint completion — costs one round of fetches.
//
// Uses the same /ws/wire endpoint and auth as Wire: one socket server, one
// handshake format. Reconnects with backoff and resyncs on reconnect and on
// tab focus, since any event sent while offline is lost.

type Store = ReturnType<typeof usePmxStore.getState>;
type Refetch = (s: Store) => Promise<unknown>;

const silent = { silent: true } as const;
const tasks: Refetch = (s) => s.fetchTasks(silent);
const sprints: Refetch = (s) => s.fetchSprints(silent);
const milestones: Refetch = (s) => s.fetchMilestones(silent);
const columns: Refetch = (s) => s.fetchBoardColumns(silent);
const members: Refetch = (s) => s.fetchMembers(silent);
const teams: Refetch = (s) => s.fetchTeams(silent);
const notifications: Refetch = (s) => s.fetchNotifications(silent);
const workspaces: Refetch = (s) => s.fetchWorkspaces();
const inputs: Refetch = (s) => s.fetchInputs();

// Resource = first path segment after /pmx (or after /pmx/projects/:id).
const RESOURCE_REFETCH: Record<string, Refetch[]> = {
  tasks: [tasks],
  sprints: [sprints, tasks],
  milestones: [milestones, tasks],
  timeline: [milestones, tasks],
  board: [columns, tasks],
  // Joins and leaves (the invite-accept routes are tagged "members" too).
  // Leaving also unassigns open tasks, clears milestone owners and pulls
  // the person off teams, and every product card shows a member count.
  members: [members, teams, tasks, milestones, workspaces],
  teams: [teams, members],
  forms: [tasks],
  insights: [(s) => (s.insights.length ? s.fetchInsights() : Promise.resolve())],
  features: [(s) => (s.features.length ? s.fetchFeatures() : Promise.resolve())],
  inputs: [inputs],
  understanding: [(s) => s.fetchUnderstanding(), workspaces],
  workspace: [workspaces],
  rename: [workspaces],
  // Per-user or admin-only state with nothing shared on screen to refresh.
  notifications: [],
  invites: [],
  "invite-codes": [],
  invite: [],
  events: [],
};
// Anything unmapped: the cheap core most screens read from.
const FALLBACK: Refetch[] = [tasks, sprints, milestones, columns];
// What a reconnect / tab-refocus resyncs (events may have been missed).
const RESYNC: Refetch[] = [tasks, sprints, milestones, columns, members, notifications];

function socketUrl(projectId: string, token: string) {
  const wsBase = API_URL.replace(/^http/, "ws").replace(/\/api$/, "");
  return `${wsBase}/ws/wire?projectId=${encodeURIComponent(projectId)}&token=${encodeURIComponent(token)}`;
}

export interface PmxLiveEvent {
  type: "pmx:changed" | "pmx:notification" | "pmx:resync" | "pmx:access-revoked";
  resource?: string;
  entityId?: string | null;
  actorId?: string | null;
  projectId?: string;
}

const LIVE_EVENT = "pmx:live";
function emitLive(event: PmxLiveEvent) {
  window.dispatchEvent(new CustomEvent<PmxLiveEvent>(LIVE_EVENT, { detail: event }));
}

export function usePmxLiveSync(projectId: string | null | undefined) {
  useEffect(() => {
    if (!projectId || projectId === "default") return;
    let ws: WebSocket | null = null;
    let stopped = false;
    let attempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let hasConnected = false;
    const pending = new Set<Refetch>();

    const queue = (fns: Refetch[]) => {
      fns.forEach((f) => pending.add(f));
      if (flushTimer) return;
      flushTimer = setTimeout(() => {
        flushTimer = null;
        const state = usePmxStore.getState();
        if (stopped || state.projectId !== projectId) {
          pending.clear();
          return;
        }
        const batch = [...pending];
        pending.clear();
        batch.forEach((f) => f(state).catch(() => {}));
      }, 400);
    };

    const scheduleReconnect = () => {
      if (stopped || reconnectTimer) return;
      const delay = Math.min(30_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 500);
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        open();
      }, delay);
    };

    const open = async () => {
      if (stopped || (ws && ws.readyState <= WebSocket.OPEN)) return;
      let token: string | null | undefined = null;
      try {
        token = await (window as any).Clerk?.session?.getToken();
      } catch {
        token = null;
      }
      if (stopped) return;
      if (!token) return scheduleReconnect();
      const socket = new WebSocket(socketUrl(projectId, token));
      ws = socket;
      socket.onopen = () => {
        attempt = 0;
        // First connect follows PmxLayout's own fetchAll; only a REconnect
        // can have missed events.
        if (hasConnected) {
          queue(RESYNC);
          emitLive({ type: "pmx:resync" });
        }
        hasConnected = true;
      };
      socket.onmessage = (evt) => {
        let event: any;
        try {
          event = JSON.parse(evt.data);
        } catch {
          return;
        }
        if (event?.type === "pmx:changed") {
          // Own edits are already applied locally (often optimistically) —
          // refetching them would only race in-flight updates.
          const me = (window as any).Clerk?.user?.id;
          if (me && event.actorId === me) return;
          queue(RESOURCE_REFETCH[event.resource] || FALLBACK);
          emitLive(event);
        } else if (event?.type === "pmx:notification" && event.projectId === projectId) {
          queue([notifications]);
        } else if (event?.type === "pmx:access-revoked" && typeof event.projectId === "string") {
          // Removed by an admin, or left from another tab. Sent to every
          // socket this user has, so it can name any workspace, not just
          // the one this socket is joined to.
          const state = usePmxStore.getState();
          const ws = state.workspaces.find((w) => w.projectId === event.projectId);
          const known = !!ws || state.openTabIds.includes(event.projectId) || state.projectId === event.projectId;
          if (!known || isLeavingWorkspace(event.projectId)) return;
          const wasActive = state.projectId === event.projectId;
          state.forgetWorkspace(event.projectId);
          if (wasActive) toast({ title: `You no longer have access to ${ws?.name ? `"${ws.name}"` : "this workspace"}` });
        }
      };
      socket.onclose = () => {
        if (ws === socket) ws = null;
        scheduleReconnect();
      };
    };

    const onWake = () => {
      if (document.visibilityState !== "visible") return;
      if (!ws || ws.readyState > WebSocket.OPEN) {
        attempt = 0;
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        open();
      }
      // Throttled background tabs can sit on stale data even while the
      // socket is technically open — refresh on return regardless.
      queue(RESYNC);
      emitLive({ type: "pmx:resync" });
    };

    open();
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("online", onWake);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("online", onWake);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (flushTimer) clearTimeout(flushTimer);
      const socket = ws;
      ws = null;
      socket?.close();
    };
  }, [projectId]);
}
