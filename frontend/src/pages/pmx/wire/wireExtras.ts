import { create } from "zustand";
import { getPmxHeaders } from "@/lib/pmxStore";
import { useWireStore, type WireMessage } from "./wireStore";

// Pins, saved-for-later with reminders, and scheduled sends. Kept apart from
// wireStore (conversations/messages/socket) because these are per-person
// lists with their own lifecycle.

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";
async function call(path: string, opts: RequestInit = {}) {
  const headers = await getPmxHeaders();
  const res = await fetch(`${API_URL}${path}`, { ...opts, headers: { ...headers, ...(opts.headers as Record<string, string> | undefined) } });
  return res.json();
}

export interface SavedItem {
  _id: string;
  messageId: string;
  conversationId: string;
  remindAt?: string | null;
  remindedAt?: string | null;
  done: boolean;
  createdAt: string;
  message: WireMessage;
  conversation: { _id: string; type: "channel" | "dm" | "group"; name?: string } | null;
}

export interface ScheduledItem {
  _id: string;
  conversationId: string;
  body: string;
  sendAt: string;
  parentMessageId?: string;
}

export const fetchPins = (conversationId: string) => call(`/pmx/wire/conversations/${conversationId}/pins`);
export const fetchSaved = (projectId: string, done = false) => call(`/pmx/wire/projects/${projectId}/saved${done ? "?done=1" : ""}`);
export const patchSaved = (itemId: string, patch: { done?: boolean; remindAt?: null }) =>
  call(`/pmx/wire/saved/${itemId}`, { method: "PATCH", body: JSON.stringify(patch) });
export const fetchScheduled = (conversationId: string) => call(`/pmx/wire/conversations/${conversationId}/scheduled`);
export const scheduleMessage = (conversationId: string, payload: { body: string; sendAt: string; mentions?: string[]; parentMessageId?: string }) =>
  call(`/pmx/wire/conversations/${conversationId}/scheduled`, { method: "POST", body: JSON.stringify(payload) });
export const cancelScheduled = (itemId: string) => call(`/pmx/wire/scheduled/${itemId}`, { method: "DELETE" });

interface WireExtrasState {
  projectId: string | null;
  /** messageId -> reminder time (null = saved without a reminder). */
  saved: Record<string, string | null>;
  loadSaved: (projectId: string) => Promise<void>;
  save: (message: WireMessage, remindAt?: Date | null) => Promise<boolean>;
  unsave: (messageId: string) => Promise<void>;
  pin: (message: WireMessage, pinned: boolean) => Promise<boolean>;
}

export const useWireExtras = create<WireExtrasState>((set, get) => ({
  projectId: null,
  saved: {},
  loadSaved: async (projectId) => {
    if (get().projectId === projectId && Object.keys(get().saved).length) return;
    const json = await call(`/pmx/wire/projects/${projectId}/saved-ids`).catch(() => null);
    if (json?.success) {
      set({ projectId, saved: Object.fromEntries(json.data.map((i: { messageId: string; remindAt: string | null }) => [i.messageId, i.remindAt])) });
    }
  },
  save: async (message, remindAt) => {
    const prev = get().saved;
    set({ saved: { ...prev, [message._id]: remindAt ? remindAt.toISOString() : prev[message._id] ?? null } });
    const json = await call(`/pmx/wire/messages/${message._id}/save`, {
      method: "POST",
      body: JSON.stringify(remindAt ? { remindAt: remindAt.toISOString() } : {}),
    }).catch(() => null);
    if (!json?.success) { set({ saved: prev }); return false; }
    return true;
  },
  unsave: async (messageId) => {
    const prev = get().saved;
    const { [messageId]: _drop, ...rest } = prev;
    set({ saved: rest });
    const json = await call(`/pmx/wire/messages/${messageId}/save`, { method: "DELETE" }).catch(() => null);
    if (!json?.success) set({ saved: prev });
  },
  pin: async (message, pinned) => {
    const json = await call(`/pmx/wire/messages/${message._id}/pin`, { method: "POST", body: JSON.stringify({ pinned }) }).catch(() => null);
    if (!json?.success) return false;
    // The socket echoes message:updated too; apply now so the UI is instant.
    useWireStore.setState((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [message.conversationId]: (s.messagesByConversation[message.conversationId] || []).map((m) => (m._id === message._id ? { ...m, ...json.data } : m)),
      },
    }));
    return true;
  },
}));

// ── Time presets shared by reminders and scheduled send ───────────────
function at(day: Date, hour: number) {
  const d = new Date(day);
  d.setHours(hour, 0, 0, 0);
  return d;
}

export function timePresets(now = new Date()): Array<{ label: string; at: Date }> {
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const monday = new Date(now);
  monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7));
  return [
    { label: "In 20 minutes", at: new Date(now.getTime() + 20 * 60_000) },
    { label: "In 1 hour", at: new Date(now.getTime() + 60 * 60_000) },
    { label: "In 3 hours", at: new Date(now.getTime() + 3 * 60 * 60_000) },
    { label: "Tomorrow, 9:00 AM", at: at(tomorrow, 9) },
    { label: "Monday, 9:00 AM", at: at(monday, 9) },
  ];
}

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `today ${time}`;
  if (d.toDateString() === tomorrow.toDateString()) return `tomorrow ${time}`;
  return `${d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} ${time}`;
}

/** A datetime-local input value for a Date, in local time. */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
