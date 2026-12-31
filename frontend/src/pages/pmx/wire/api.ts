import { getPmxHeaders, authedFetch } from "@/lib/pmxStore";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

async function wireFetch(path: string, opts: RequestInit = {}) {
  const res = await authedFetch(`${API_URL}${path}`, opts);
  return res.json();
}

// ── Conversations ────────────────────────────────────────────────────────
export const fetchConversations = (projectId: string) => wireFetch(`/pmx/wire/projects/${projectId}/conversations`);
export const createChannel = (projectId: string, payload: { name: string; description?: string; visibility: "public" | "private" }) =>
  wireFetch(`/pmx/wire/projects/${projectId}/channels`, { method: "POST", body: JSON.stringify(payload) });
export const getOrCreateDm = (projectId: string, targetUserId: string) =>
  wireFetch(`/pmx/wire/projects/${projectId}/dm`, { method: "POST", body: JSON.stringify({ targetUserId }) });
export const createGroup = (projectId: string, payload: { name?: string; memberIds: string[] }) =>
  wireFetch(`/pmx/wire/projects/${projectId}/group`, { method: "POST", body: JSON.stringify(payload) });
export const fetchConversation = (id: string) => wireFetch(`/pmx/wire/conversations/${id}`);
export const updateConversation = (id: string, payload: Record<string, any>) => wireFetch(`/pmx/wire/conversations/${id}`, { method: "PUT", body: JSON.stringify(payload) });
export const addConversationMember = (id: string, userId: string) => wireFetch(`/pmx/wire/conversations/${id}/members`, { method: "POST", body: JSON.stringify({ userId }) });
export const removeConversationMember = (id: string, userId: string) => wireFetch(`/pmx/wire/conversations/${id}/members/${userId}`, { method: "DELETE" });
export const markConversationRead = (id: string) => wireFetch(`/pmx/wire/conversations/${id}/read`, { method: "POST" });
export const markConversationUnreadFrom = (id: string, beforeMessageId: string) =>
  wireFetch(`/pmx/wire/conversations/${id}/unread`, { method: "POST", body: JSON.stringify({ beforeMessageId }) });
export const fetchConversationFiles = (id: string) => wireFetch(`/pmx/wire/conversations/${id}/files`);
export const fetchConversationLinks = (id: string) => wireFetch(`/pmx/wire/conversations/${id}/links`);
export const toggleStarConversation = (id: string) => wireFetch(`/pmx/wire/conversations/${id}/star`, { method: "POST" });
export const toggleMuteConversation = (id: string) => wireFetch(`/pmx/wire/conversations/${id}/mute`, { method: "POST" });
export const archiveConversation = (id: string) => wireFetch(`/pmx/wire/conversations/${id}/archive`, { method: "POST" });

// ── Messages ─────────────────────────────────────────────────────────────
export const fetchMessages = (conversationId: string, before?: string) =>
  wireFetch(`/pmx/wire/conversations/${conversationId}/messages${before ? `?before=${encodeURIComponent(before)}` : ""}`);

// JSON-only — never carries file bytes, so it's never slower than the
// message write itself. Attachments are uploaded separately (below) and
// referenced here by the already-resolved attachment object.
export const sendMessage = (
  conversationId: string,
  payload: { body: string; mentions?: string[]; parentMessageId?: string; sharedRef?: any; attachment?: WireAttachmentRef }
) => wireFetch(`/pmx/wire/conversations/${conversationId}/messages`, { method: "POST", body: JSON.stringify(payload) });

export interface WireAttachmentRef { id: string; filename: string; url: string; publicId: string; fileType: string; size: number }

// Uses XMLHttpRequest instead of fetch specifically because fetch has no
// upload-progress event — the composer needs real "Uploading… NN%", not a
// fake indeterminate spinner. Runs independently of message send, so a
// slow upload never blocks typing or sending other messages.
export async function uploadAttachment(conversationId: string, file: File, onProgress?: (pct: number) => void): Promise<{ success: boolean; data?: WireAttachmentRef; error?: string }> {
  const headers = await getPmxHeaders();
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/pmx/wire/conversations/${conversationId}/attachments`);
    if ((headers as any).Authorization) xhr.setRequestHeader("Authorization", (headers as any).Authorization);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      try { resolve(JSON.parse(xhr.responseText)); } catch { resolve({ success: false, error: "Upload failed." }); }
    };
    xhr.onerror = () => resolve({ success: false, error: "Upload failed." });
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

export const editMessage = (id: string, body: string) => wireFetch(`/pmx/wire/messages/${id}`, { method: "PUT", body: JSON.stringify({ body }) });
export const deleteMessage = (id: string) => wireFetch(`/pmx/wire/messages/${id}`, { method: "DELETE" });
export const fetchThread = (id: string) => wireFetch(`/pmx/wire/messages/${id}/thread`);
export const toggleReaction = (id: string, emoji: string) => wireFetch(`/pmx/wire/messages/${id}/reactions`, { method: "POST", body: JSON.stringify({ emoji }) });

// ── Search / unread / presence / share picker / status (R1.5) ─────────────
export const searchWire = (projectId: string, q: string) => wireFetch(`/pmx/wire/projects/${projectId}/search?q=${encodeURIComponent(q)}`);
export const fetchUnreadSummary = (projectId: string) => wireFetch(`/pmx/wire/projects/${projectId}/unread-summary`);
export const fetchWorkspacePresence = (projectId: string) => wireFetch(`/pmx/wire/projects/${projectId}/presence`);
export const updateMyStatus = (payload: {
  statusText?: string;
  statusEmoji?: string;
  durationMinutes?: number;
  expiresAt?: string | null;
  isManualAway?: boolean;
}) => wireFetch("/pmx/wire/status", { method: "PUT", body: JSON.stringify(payload) });
export const clearMyStatus = () => wireFetch("/pmx/wire/status", { method: "DELETE" });
export const setDnd = (payload: {
  durationMinutes?: number | null;
  dndUntil?: string | null;
  clearDnd?: boolean;
  dndSchedule?: {
    enabled?: boolean;
    start?: string;
    end?: string;
    tz?: string;
    weekendsOff?: boolean;
  };
}) => wireFetch("/pmx/wire/dnd", { method: "PUT", body: JSON.stringify(payload) });
export const notifyAnyway = (conversationId: string, messageId: string) =>
  wireFetch(`/pmx/wire/conversations/${conversationId}/messages/${messageId}/notify-anyway`, { method: "POST" });
export const fetchShareable = (projectId: string, q = "") => wireFetch(`/pmx/wire/projects/${projectId}/shareable${q ? `?q=${encodeURIComponent(q)}` : ""}`);
export const fetchRecentLinks = (projectId: string) => wireFetch(`/pmx/wire/projects/${projectId}/recent-links`);
export const fetchWorkspaceFiles = (projectId: string) => wireFetch(`/pmx/wire/projects/${projectId}/files`);
export const fetchThreadsOverview = (projectId: string) => wireFetch(`/pmx/wire/projects/${projectId}/threads`);
export const fetchActivity = (projectId: string) => wireFetch(`/pmx/wire/projects/${projectId}/activity`);

export function wireSocketUrl(projectId: string, token: string) {
  const wsBase = API_URL.replace(/^http/, "ws").replace(/\/api$/, "");
  return `${wsBase}/ws/wire?projectId=${encodeURIComponent(projectId)}&token=${encodeURIComponent(token)}`;
}

// ── Slack "Bring in" ─────────────────────────────────────────────────────
export interface SlackChannelOption { id: string; name: string; isPrivate: boolean }
export interface SlackLinkSummary {
  conversationId: string;
  slackChannelId: string;
  slackChannelName?: string;
  pushEnabled: boolean;
  inboundActive: boolean;
  lastSyncedAt?: string;
  lastSyncError?: string;
}
export interface SlackImportItem { slackChannelId: string; slackChannelName: string; isPrivate: boolean; target: "new" | string; pushEnabled: boolean }
export const fetchSlackChannels = () => wireFetch(`/pmx/wire/slack/channels`);
export const fetchSlackLinks = (projectId: string) => wireFetch(`/pmx/wire/projects/${projectId}/slack/links`);
export const importSlackChannels = (projectId: string, items: SlackImportItem[]) =>
  wireFetch(`/pmx/wire/projects/${projectId}/slack/import`, { method: "POST", body: JSON.stringify({ items }) });

// ── Meetings ─────────────────────────────────────────────────────────────
export type MeetingProvider = "jitsi" | "google_meet" | "zoom" | "teams" | "other";
export interface WireMeeting {
  _id: string;
  projectId: string;
  title: string;
  description?: string;
  provider: MeetingProvider;
  joinUrl: string;
  startAt: string;
  durationMin: number;
  attendeeIds: string[];
  linkedRef?: { kind: string; refId: string; title: string; url: string };
  sharedToConversationIds: string[];
  createdBy: string;
}
export interface CreateMeetingPayload {
  title: string;
  provider: MeetingProvider;
  startAt: string;
  durationMin: number;
  attendeeIds: string[];
  joinUrl?: string;
  description?: string;
  shareToConversationId?: string;
}
export const fetchMeetings = (projectId: string) => wireFetch(`/pmx/wire/projects/${projectId}/meetings`);
export const createMeeting = (projectId: string, payload: CreateMeetingPayload) =>
  wireFetch(`/pmx/wire/projects/${projectId}/meetings`, { method: "POST", body: JSON.stringify(payload) });
export const deleteMeeting = (id: string) => wireFetch(`/pmx/wire/meetings/${id}`, { method: "DELETE" });
export const shareMeeting = (id: string, conversationId: string) =>
  wireFetch(`/pmx/wire/meetings/${id}/share`, { method: "POST", body: JSON.stringify({ conversationId }) });

// ── User Groups & Settings (R1.7) ─────────────────────────────────────────
export interface WireUserGroup {
  _id: string;
  handle: string;
  name: string;
  description?: string;
  memberIds: string[];
  isOpsTeam?: boolean;
}

export const fetchUserGroups = (projectId: string) => wireFetch(`/pmx/wire/projects/${projectId}/user-groups`);
export const updateConversationSettings = (conversationId: string, settings: { restrictChannelMentionsToAdmins?: boolean }) =>
  wireFetch(`/pmx/wire/conversations/${conversationId}/settings`, { method: "PATCH", body: JSON.stringify(settings) });

// ── Notification Preferences (R1.3) ───────────────────────────────────────
export interface WireNotificationPref {
  _id?: string;
  userId: string;
  projectId: string;
  level: "all" | "mentions" | "nothing";
  keywords: string[];
  notifyThreadReplies: boolean;
  soundEnabled: boolean;
  emailDelay: "15m" | "1h" | "daily" | "off";
  channelOverrides: Array<{
    conversationId: string;
    level: "all" | "mentions" | "nothing";
  }>;
}

export const fetchNotificationPreferences = (projectId: string) =>
  wireFetch(`/pmx/wire/projects/${projectId}/notifications/preferences`);

export const updateNotificationPreferences = (projectId: string, patch: Partial<WireNotificationPref>) =>
  wireFetch(`/pmx/wire/projects/${projectId}/notifications/preferences`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });

