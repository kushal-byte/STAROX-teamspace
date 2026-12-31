import { create } from "zustand";
import {
  fetchConversations, fetchMessages, sendMessage, editMessage as apiEditMessage, deleteMessage as apiDeleteMessage,
  toggleReaction as apiToggleReaction, markConversationRead, fetchUnreadSummary, wireSocketUrl, WireAttachmentRef,
  toggleStarConversation, toggleMuteConversation, archiveConversation,
  fetchWorkspacePresence, updateMyStatus as apiUpdateMyStatus, clearMyStatus as apiClearMyStatus,
  setDnd as apiSetDnd, notifyAnyway as apiNotifyAnyway,
} from "./api";
import { mark, measure } from "./perf";
import { playNotificationChime } from "./audioNotification";

// Remembers the last conversation actually opened, per workspace — purely a
// local convenience (never synced), so Wire can open straight into it
// instead of a dashboard. A per-viewer preference, not real app state, so
// localStorage is the right tool here rather than a backend field.
const LAST_CONVERSATION_KEY_PREFIX = "starox-wire-last-conversation:";
export function getLastConversationId(projectId: string): string | null {
  try { return localStorage.getItem(LAST_CONVERSATION_KEY_PREFIX + projectId); } catch { return null; }
}
export function setLastConversationId(projectId: string, conversationId: string) {
  try { localStorage.setItem(LAST_CONVERSATION_KEY_PREFIX + projectId, conversationId); } catch { /* storage unavailable — non-critical */ }
}

export interface WireAttachment { id: string; filename: string; url: string; publicId: string; fileType: string; size: number }
export interface WireLink { id: string; url: string; title?: string; description?: string; domain?: string; image?: string; isInternal?: boolean }
export interface WireReaction { emoji: string; userIds: string[] }
export interface WireSharedRef { kind: string; refId: string; title: string; subtitle?: string; url: string; externalUrl?: string }

export interface WireMessage {
  _id: string;
  conversationId: string;
  senderId: string;
  body: string;
  mentions: string[];
  attachments: WireAttachment[];
  links: WireLink[];
  reactions: WireReaction[];
  parentMessageId?: string;
  replyCount: number;
  sharedRef?: WireSharedRef;
  /** "slack" for a message mirrored in from a linked Slack channel — its
   *  `senderId` is a Slack id, not a Clerk one, so the member lookup that
   *  resolves an author's name will never match it. */
  origin?: "wire" | "slack";
  externalAuthor?: { name: string; avatar?: string; externalId?: string };
  isUrgentOverride?: boolean;
  pinnedAt?: string | null;
  pinnedBy?: string | null;
  isEdited: boolean;
  createdAt: string;
  updatedAt: string;
  // Client-only optimistic-send state — never sent to/from the server.
  _tempId?: string;
  _pending?: boolean;
  _failed?: boolean;
}

export interface WireConversation {
  _id: string;
  type: "channel" | "dm" | "group";
  name?: string;
  description?: string;
  visibility?: "public" | "private";
  memberIds: string[];
  createdBy: string;
  unreadCount: number;
  hasMention: boolean;
  lastMessage: { body: string; senderId: string; createdAt: string; hasAttachment: boolean } | null;
  updatedAt: string;
  lastReadAt: string;
  isArchived: boolean;
  isStarred: boolean;
  isMuted: boolean;
  restrictChannelMentionsToAdmins?: boolean;
}

interface PendingSend {
  conversationId: string;
  body: string;
  mentions?: string[];
  parentMessageId?: string;
  sharedRef?: any;
  attachment?: WireAttachmentRef;
}

interface WireState {
  projectId: string | null;
  connected: boolean;
  conversations: WireConversation[];
  // True once the conversations list has resolved at least once for the
  // current projectId (success or failure) — lets WireHome tell "haven't
  // checked yet" apart from "checked, genuinely no conversations."
  conversationsLoaded: boolean;
  activeConversationId: string | null;
  messagesByConversation: Record<string, WireMessage[]>;
  hasMoreByConversation: Record<string, boolean>;
  presenceByUserId: Record<
    string,
    {
      status: "online" | "offline" | "away";
      lastActiveAt: string | null;
      customStatus?: { text: string; emoji: string; expiresAt?: string | null } | null;
      isManualAway?: boolean;
      dndUntil?: string | null;
      isDnd?: boolean;
      dndSchedule?: { enabled?: boolean; start?: string; end?: string; tz?: string; weekendsOff?: boolean };
    }
  >;
  unreadSummary: { unreadConversations: number; mentions: number };
  typingUsersByConversation: Record<string, Record<string, number>>;
  pendingSends: Record<string, PendingSend>;
  socket: WebSocket | null;
  contextPanel: { tab: "thread" | "files" | "links" | "members" | "details" | null; threadMessageId?: string };
  // The compact-mode conversation-list drawer's open state — lives here
  // (not local state in WireLayout) so ConversationView's "back" button
  // can open it too, the same way PmxLayout's search modal state moved
  // into useSidebarStore for Sidebar's drawer trigger.
  sidebarOpen: boolean;

  openContextPanel: (tab: "thread" | "files" | "links" | "members" | "details", threadMessageId?: string) => void;
  closeContextPanel: () => void;
  openSidebar: () => void;
  closeSidebar: () => void;
  connect: (projectId: string) => Promise<void>;
  disconnect: () => void;
  loadWorkspacePresence: (projectId: string) => Promise<void>;
  updateMyStatus: (data: {
    statusText?: string;
    statusEmoji?: string;
    durationMinutes?: number;
    expiresAt?: string | null;
    isManualAway?: boolean;
  }) => Promise<void>;
  clearMyStatus: () => Promise<void>;
  setDnd: (payload: { durationMinutes?: number | null; dndUntil?: string | null; clearDnd?: boolean; dndSchedule?: any }) => Promise<void>;
  notifyAnyway: (conversationId: string, messageId: string) => Promise<void>;
  sendTyping: (conversationId: string, isTyping: boolean) => void;
  refreshConversations: () => Promise<void>;
  refreshUnreadSummary: () => Promise<void>;
  setActiveConversation: (id: string | null) => void;
  loadMessages: (conversationId: string, olderThan?: string) => Promise<void>;
  send: (payload: PendingSend) => Promise<void>;
  retrySend: (tempId: string) => Promise<void>;
  markRead: (conversationId: string) => Promise<void>;
  editMessage: (id: string, body: string) => Promise<void>;
  deleteMessage: (id: string) => Promise<void>;
  react: (id: string, emoji: string) => Promise<void>;
  upsertConversation: (conv: WireConversation) => void;
  patchConversation: (id: string, patch: Partial<WireConversation>) => void;
  toggleStar: (id: string) => Promise<void>;
  toggleMute: (id: string) => Promise<void>;
  archiveChannel: (id: string) => Promise<void>;
}

function sortConversations(list: WireConversation[]): WireConversation[] {
  return [...list].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export const useWireStore = create<WireState>((set, get) => ({
  projectId: null,
  connected: false,
  conversations: [],
  conversationsLoaded: false,
  activeConversationId: null,
  messagesByConversation: {},
  hasMoreByConversation: {},
  presenceByUserId: {},
  typingUsersByConversation: {},
  unreadSummary: { unreadConversations: 0, mentions: 0 },
  pendingSends: {},
  socket: null,
  contextPanel: { tab: null },
  sidebarOpen: false,

  openContextPanel: (tab, threadMessageId) => set({ contextPanel: { tab, threadMessageId } }),
  closeContextPanel: () => set({ contextPanel: { tab: null } }),
  openSidebar: () => set({ sidebarOpen: true }),
  closeSidebar: () => set({ sidebarOpen: false }),

  connect: async (projectId) => {
    const existing = get();
    // A closed/closing socket for the same workspace is not "connected" —
    // returning early here used to leave Wire dead until a full reload.
    if (existing.socket && existing.projectId === projectId && existing.socket.readyState <= WebSocket.OPEN) return;
    clearReconnect();
    const previous = existing.socket;
    set({ socket: null });
    previous?.close();
    set({ projectId, conversations: [], conversationsLoaded: false, messagesByConversation: {}, connected: false });
    mark("connect");

    // Independent requests — REST fetch and the WS handshake now run
    // concurrently instead of serially, and neither blocks the other.
    const conversationsPromise = get().refreshConversations();
    const unreadPromise = get().refreshUnreadSummary();
    const presencePromise = get().loadWorkspacePresence(projectId);

    await Promise.all([conversationsPromise, unreadPromise, presencePromise, openSocket(projectId, set, get, false)]);
  },

  loadWorkspacePresence: async (projectId: string) => {
    try {
      const json = await fetchWorkspacePresence(projectId);
      if (json.success && json.data) {
        set((state) => ({ presenceByUserId: { ...state.presenceByUserId, ...json.data } }));
      }
    } catch {
      /* non-critical presence pre-load error */
    }
  },

  updateMyStatus: async (payload) => {
    try {
      const json = await apiUpdateMyStatus(payload);
      if (json.success && json.data) {
        const selfId = (window as any).Clerk?.user?.id;
        if (selfId) {
          set((state) => ({
            presenceByUserId: {
              ...state.presenceByUserId,
              [selfId]: {
                status: json.data.isManualAway ? "away" : "online",
                lastActiveAt: new Date().toISOString(),
                customStatus: json.data.statusText || json.data.statusEmoji ? {
                  text: json.data.statusText,
                  emoji: json.data.statusEmoji,
                  expiresAt: json.data.statusExpiresAt,
                } : null,
                isManualAway: json.data.isManualAway,
              },
            },
          }));
        }
      }
    } catch {
      /* non-critical status update error */
    }
  },

  clearMyStatus: async () => {
    try {
      const json = await apiClearMyStatus();
      if (json.success) {
        const selfId = (window as any).Clerk?.user?.id;
        if (selfId) {
          set((state) => ({
            presenceByUserId: {
              ...state.presenceByUserId,
              [selfId]: {
                ...(state.presenceByUserId[selfId] || { status: "online", lastActiveAt: new Date().toISOString() }),
                customStatus: null,
              },
            },
          }));
        }
      }
    } catch {
      /* non-critical status clear error */
    }
  },

  setDnd: async (payload) => {
    try {
      const json = await apiSetDnd(payload);
      if (json.success && json.data) {
        const selfId = (window as any).Clerk?.user?.id;
        if (selfId) {
          set((state) => ({
            presenceByUserId: {
              ...state.presenceByUserId,
              [selfId]: {
                ...(state.presenceByUserId[selfId] || { status: "online", lastActiveAt: new Date().toISOString() }),
                dndUntil: json.data.dndUntil,
                isDnd: json.data.isDnd,
                dndSchedule: json.data.dndSchedule,
              },
            },
          }));
        }
      }
    } catch {
      /* non-critical dnd error */
    }
  },

  notifyAnyway: async (conversationId, messageId) => {
    try {
      const json = await apiNotifyAnyway(conversationId, messageId);
      if (json.success) {
        set((state) => ({
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: (state.messagesByConversation[conversationId] || []).map((m) =>
              m._id === messageId ? { ...m, isUrgentOverride: true } : m
            ),
          },
        }));
      }
    } catch {
      /* non-critical notify anyway error */
    }
  },

  sendTyping: (conversationId, isTyping) => {
    const ws = get().socket;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: isTyping ? "typing:start" : "typing:stop", conversationId }));
    }
  },

  disconnect: () => {
    clearReconnect();
    const ws = get().socket;
    // Null the socket first so its onclose sees it's no longer current and
    // doesn't schedule a reconnect for a workspace the user has left.
    set({ socket: null, connected: false, projectId: null });
    ws?.close();
  },

  refreshConversations: async () => {
    const { projectId } = get();
    if (!projectId) return;
    const json = await fetchConversations(projectId);
    // Workspace switched mid-request — don't paint the old list into the new one.
    if (get().projectId !== projectId) return;
    if (json.success) set({ conversations: sortConversations(json.data) });
    // Set regardless of success — WireHome uses this to decide whether it's
    // safe to render "no last conversation, show the picker" instead of
    // flashing that picker before the real list has even arrived.
    set({ conversationsLoaded: true });
  },

  refreshUnreadSummary: async () => {
    const { projectId } = get();
    if (!projectId) return;
    const json = await fetchUnreadSummary(projectId);
    if (json.success) set({ unreadSummary: json.data });
  },

  setActiveConversation: (id) => {
    set({ activeConversationId: id });
    if (id && get().socket?.readyState === WebSocket.OPEN) {
      get().socket!.send(JSON.stringify({ type: "subscribe", conversationIds: [id] }));
    }
    if (id) get().markRead(id);
  },

  loadMessages: async (conversationId, olderThan) => {
    const label = `loadMessages-${conversationId}`;
    mark(label);
    const json = await fetchMessages(conversationId, olderThan);
    measure(label, olderThan ? "Wire load older messages" : "Wire load conversation");
    if (!json.success) return;
    set((state) => {
      const existing = state.messagesByConversation[conversationId] || [];
      const merged = olderThan ? [...json.data, ...existing] : json.data;
      return {
        messagesByConversation: { ...state.messagesByConversation, [conversationId]: merged },
        hasMoreByConversation: { ...state.hasMoreByConversation, [conversationId]: !!json.hasMore },
      };
    });
  },

  send: async (payload) => {
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    mark(`send-${tempId}`);
    const optimistic: WireMessage = {
      _id: tempId,
      conversationId: payload.conversationId,
      senderId: (window as any).Clerk?.user?.id || "",
      body: payload.body,
      mentions: payload.mentions || [],
      attachments: payload.attachment ? [payload.attachment] : [],
      links: [],
      reactions: [],
      parentMessageId: payload.parentMessageId,
      replyCount: 0,
      sharedRef: payload.sharedRef,
      isEdited: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      _tempId: tempId,
      _pending: true,
    };
    // Optimistic UI first — the message renders before any network request
    // is even issued. Server sync happens in the background below.
    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [payload.conversationId]: [...(state.messagesByConversation[payload.conversationId] || []), optimistic],
      },
      pendingSends: { ...state.pendingSends, [tempId]: payload },
    }));
    measure(`send-${tempId}`, "Wire send (optimistic render)");

    try {
      const json = await sendMessage(payload.conversationId, payload);
      set((state) => {
        const message = json.success ? json.data : { ...optimistic, _pending: false, _failed: true };
        // The socket's "message:new" can arrive before this response; drop
        // that copy too so the message is never listed twice.
        const list = (state.messagesByConversation[payload.conversationId] || []).filter(
          (m) => m._tempId !== tempId && !(json.success && m._id === message._id)
        );
        const { [tempId]: _drop, ...restPending } = state.pendingSends;
        return {
          messagesByConversation: { ...state.messagesByConversation, [payload.conversationId]: [...list, message] },
          pendingSends: json.success ? restPending : state.pendingSends,
          // Patch just this one conversation's preview locally instead of
          // refetching the whole list (was: a full N-query refetch on every
          // send) — everything needed is already in the response.
          conversations: json.success
            ? sortConversations(
                state.conversations.map((c) =>
                  c._id === payload.conversationId
                    ? { ...c, updatedAt: message.createdAt, lastMessage: { body: message.body, senderId: message.senderId, createdAt: message.createdAt, hasAttachment: message.attachments.length > 0 } }
                    : c
                )
              )
            : state.conversations,
        };
      });
    } catch {
      set((state) => ({
        messagesByConversation: {
          ...state.messagesByConversation,
          [payload.conversationId]: (state.messagesByConversation[payload.conversationId] || []).map((m) => (m._tempId === tempId ? { ...m, _pending: false, _failed: true } : m)),
        },
      }));
    }
  },

  retrySend: async (tempId) => {
    const payload = get().pendingSends[tempId];
    if (!payload) return;
    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [payload.conversationId]: (state.messagesByConversation[payload.conversationId] || []).filter((m) => m._tempId !== tempId),
      },
    }));
    await get().send(payload);
  },

  markRead: (conversationId) => {
    // Optimistic + fire-and-forget — navigation must never wait on this.
    // unreadSummary itself is already kept fresh incrementally by the WS
    // mention/activity handlers below, so no refetch is needed here (this
    // used to hit the same N-query endpoint on every single read).
    mark("markRead");
    set((state) => ({
      conversations: state.conversations.map((c) => (c._id === conversationId ? { ...c, unreadCount: 0, hasMention: false } : c)),
    }));
    measure("markRead", "Wire mark read (optimistic, non-blocking)");
    markConversationRead(conversationId).catch(() => {});
    return Promise.resolve();
  },

  editMessage: async (id, body) => {
    const json = await apiEditMessage(id, body);
    if (!json.success) return;
    set((state) => ({
      messagesByConversation: Object.fromEntries(
        Object.entries(state.messagesByConversation).map(([cid, msgs]) => [cid, msgs.map((m) => (m._id === id ? json.data : m))])
      ),
    }));
  },

  deleteMessage: async (id) => {
    const json = await apiDeleteMessage(id);
    if (!json.success) return;
    set((state) => ({
      messagesByConversation: Object.fromEntries(
        Object.entries(state.messagesByConversation).map(([cid, msgs]) => [cid, msgs.filter((m) => m._id !== id)])
      ),
    }));
  },

  react: async (id, emoji) => {
    const json = await apiToggleReaction(id, emoji);
    if (!json.success) return;
    set((state) => ({
      messagesByConversation: Object.fromEntries(
        Object.entries(state.messagesByConversation).map(([cid, msgs]) => [cid, msgs.map((m) => (m._id === id ? { ...m, reactions: json.data } : m))])
      ),
    }));
  },

  upsertConversation: (conv) => {
    set((state) => {
      const exists = state.conversations.some((c) => c._id === conv._id);
      const next = exists ? state.conversations.map((c) => (c._id === conv._id ? { ...c, ...conv } : c)) : [...state.conversations, conv];
      return { conversations: sortConversations(next) };
    });
  },

  // Local patch, no refetch — used after member add/remove/rename, which
  // used to trigger a full conversations-list refresh (the same N-query
  // endpoint the send/read paths were also hitting unnecessarily).
  patchConversation: (id, patch) => {
    set((state) => ({ conversations: state.conversations.map((c) => (c._id === id ? { ...c, ...patch } : c)) }));
  },

  // Optimistic — flips the flag immediately, syncs to the server in the
  // background, and rolls back only if that call actually fails.
  toggleStar: async (id) => {
    const before = get().conversations.find((c) => c._id === id)?.isStarred;
    get().patchConversation(id, { isStarred: !before });
    const json = await toggleStarConversation(id);
    if (!json.success) get().patchConversation(id, { isStarred: before });
  },

  toggleMute: async (id) => {
    const before = get().conversations.find((c) => c._id === id)?.isMuted;
    get().patchConversation(id, { isMuted: !before });
    const json = await toggleMuteConversation(id);
    if (!json.success) get().patchConversation(id, { isMuted: before });
  },

  // Not optimistic — archiving removes the conversation from view entirely,
  // so it waits for server confirmation rather than risking a channel
  // vanishing and then snapping back on failure.
  archiveChannel: async (id) => {
    const json = await archiveConversation(id);
    if (json.success && json.data.isArchived) {
      set((state) => ({ conversations: state.conversations.filter((c) => c._id !== id) }));
    }
  },
}));

// ── Socket lifecycle ────────────────────────────────────────────────────
// Reconnects with capped exponential backoff whenever the socket drops
// (deploy, proxy idle timeout, network blip, laptop sleep). Before this, a
// single drop left Wire silently offline until the page was reloaded. On
// every reconnect the store resyncs over REST, since any events broadcast
// while disconnected are gone.
type SetFn = (partial: Partial<WireState> | ((s: WireState) => Partial<WireState>)) => void;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let listenersBound = false;

function clearReconnect() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
}

function scheduleReconnect(projectId: string, set: SetFn, get: () => WireState) {
  clearReconnect();
  const delay = Math.min(30_000, 1000 * 2 ** reconnectAttempt) + Math.floor(Math.random() * 500);
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (get().projectId !== projectId) return;
    openSocket(projectId, set, get, true);
  }, delay);
}

async function resync(get: () => WireState) {
  const state = get();
  await Promise.all([state.refreshConversations(), state.refreshUnreadSummary()]);
  const active = get().activeConversationId;
  if (active) await get().loadMessages(active);
}

function bindGlobalListeners(get: () => WireState, set: SetFn) {
  if (listenersBound || typeof window === "undefined") return;
  listenersBound = true;
  const kick = () => {
    const { projectId, socket } = get();
    if (!projectId) return;
    if (!socket || socket.readyState > WebSocket.OPEN) {
      reconnectAttempt = 0;
      openSocket(projectId, set, get, true);
    }
  };
  window.addEventListener("online", kick);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") kick();
  });
}

async function openSocket(projectId: string, set: SetFn, get: () => WireState, isReconnect: boolean) {
  bindGlobalListeners(get, set);
  const current = get().socket;
  if (current && current.readyState <= WebSocket.OPEN) return;
  // Fresh token every attempt — Clerk session tokens are short-lived, so
  // reusing the first one would fail every reconnect after ~a minute.
  let token: string | null | undefined = null;
  try {
    token = await (window as any).Clerk?.session?.getToken();
  } catch {
    token = null;
  }
  if (get().projectId !== projectId) return;
  if (!token) {
    scheduleReconnect(projectId, set, get);
    return;
  }
  const ws = new WebSocket(wireSocketUrl(projectId, token));
  ws.onopen = async () => {
    if (get().socket !== ws) return;
    reconnectAttempt = 0;
    set({ connected: true });
    if (isReconnect) {
      await resync(get).catch(() => {});
    } else {
      // Initial connect: conversations were requested concurrently in connect().
      let waited = 0;
      while (!get().conversationsLoaded && waited < 10_000) {
        await new Promise((r) => setTimeout(r, 100));
        waited += 100;
      }
    }
    if (get().socket !== ws || ws.readyState !== WebSocket.OPEN) return;
    const ids = get().conversations.map((c) => c._id);
    if (ids.length) ws.send(JSON.stringify({ type: "subscribe", conversationIds: ids }));
    measure("connect", "Wire connect (shell interactive)");
  };
  ws.onclose = () => {
    // Ignore closes from sockets we've already replaced or deliberately torn down.
    if (get().socket !== ws) return;
    set({ connected: false });
    if (get().projectId === projectId) scheduleReconnect(projectId, set, get);
  };
  ws.onerror = () => {
    // onclose always follows onerror; reconnect is handled there.
  };
  ws.onmessage = (evt) => {
    try {
      handleSocketEvent(JSON.parse(evt.data), set, get);
    } catch {
      // malformed event — ignore rather than crash the socket handler
    }
  };
  set({ socket: ws });
}

function handleSocketEvent(event: any, set: (fn: (s: WireState) => Partial<WireState>) => void, get: () => WireState) {
  switch (event.type) {
    case "message:new": {
      const { conversationId, message } = event;
      set((state) => {
        const list = state.messagesByConversation[conversationId];
        const alreadyHave = list?.some((m) => m._id === message._id);
        const isSelf = message.senderId === (window as any).Clerk?.user?.id;
        // Our own message echoed back before the send request returned:
        // swap it in for the optimistic copy instead of adding a second row.
        let nextList = list;
        if (list && !alreadyHave) {
          const pendingIdx = isSelf
            ? list.findIndex((m) => m._pending && m.body === message.body && (m.parentMessageId || null) === (message.parentMessageId || null))
            : -1;
          nextList = pendingIdx >= 0
            ? list.map((m, i) => (i === pendingIdx ? message : m))
            : [...list, message];
        }
        return {
          messagesByConversation: nextList && nextList !== list ? { ...state.messagesByConversation, [conversationId]: nextList } : state.messagesByConversation,
          conversations: state.conversations.map((c) =>
            c._id === conversationId
              ? {
                  ...c,
                  updatedAt: message.createdAt,
                  lastMessage: { body: message.body, senderId: message.senderId, createdAt: message.createdAt, hasAttachment: message.attachments.length > 0 },
                  // unreadCount is bumped by "conversation:activity", which
                  // every member also receives — counting here too doubled it.
                  hasMention: c.hasMention || (!isSelf && message.mentions?.includes((window as any).Clerk?.user?.id)),
                }
              : c
          ),
        };
      });
      break;
    }
    case "message:updated": {
      set((state) => ({
        messagesByConversation: Object.fromEntries(
          Object.entries(state.messagesByConversation).map(([cid, msgs]) => [cid, msgs.map((m) => (m._id === event.message._id ? event.message : m))])
        ),
      }));
      break;
    }
    case "message:deleted": {
      set((state) => ({
        messagesByConversation: Object.fromEntries(
          Object.entries(state.messagesByConversation).map(([cid, msgs]) => [cid, msgs.filter((m) => m._id !== event.messageId)])
        ),
      }));
      break;
    }
    case "reaction:updated": {
      set((state) => ({
        messagesByConversation: Object.fromEntries(
          Object.entries(state.messagesByConversation).map(([cid, msgs]) => [cid, msgs.map((m) => (m._id === event.messageId ? { ...m, reactions: event.reactions } : m))])
        ),
      }));
      break;
    }
    case "conversation:new": {
      // Join the new conversation's room, or its messages never arrive live
      // (rooms are only joined on connect / open).
      const ws = get().socket;
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "subscribe", conversationIds: [event.conversation._id] }));
      get().upsertConversation({
        ...event.conversation,
        _id: event.conversation._id,
        unreadCount: 0,
        hasMention: false,
        lastMessage: null,
        lastReadAt: new Date(0).toISOString(),
        isArchived: false,
        isStarred: false,
        isMuted: false,
        memberIds: (event.conversation.members || []).map((m: any) => m.userId),
      });
      break;
    }
    case "conversation:updated": {
      set((state) => {
        // Archiving is broadcast the same way a rename is — once it lands,
        // the channel drops out of everyone else's list immediately rather
        // than waiting for their next full refetch.
        if (event.conversation.isArchived) {
          return { conversations: state.conversations.filter((c) => c._id !== event.conversation._id) };
        }
        return {
          conversations: state.conversations.map((c) =>
            c._id === event.conversation._id
              ? { ...c, name: event.conversation.name, description: event.conversation.description, visibility: event.conversation.visibility, memberIds: (event.conversation.members || []).map((m: any) => m.userId) }
              : c
          ),
        };
      });
      break;
    }
    case "conversation:activity": {
      const { conversationId } = event;
      set((state) => ({
        conversations: state.conversations.map((c) => (c._id === conversationId && c._id !== state.activeConversationId ? { ...c, unreadCount: c.unreadCount + 1 } : c)),
      }));
      break;
    }
    case "mention:new": {
      set((state) => ({
        conversations: state.conversations.map((c) => (c._id === event.conversationId ? { ...c, hasMention: true } : c)),
        unreadSummary: { ...state.unreadSummary, mentions: state.unreadSummary.mentions + 1 },
      }));
      if (!event.silent) {
        playNotificationChime();
      }
      break;
    }
    case "keyword:alert": {
      set((state) => ({
        conversations: state.conversations.map((c) => (c._id === event.conversationId ? { ...c, hasMention: true } : c)),
        unreadSummary: { ...state.unreadSummary, mentions: state.unreadSummary.mentions + 1 },
      }));
      if (!event.silent) {
        playNotificationChime();
      }
      break;
    }
    case "presence:updated": {
      set((state) => ({
        presenceByUserId: {
          ...state.presenceByUserId,
          [event.userId]: {
            status: event.status || "offline",
            lastActiveAt: new Date().toISOString(),
            customStatus: event.customStatus !== undefined ? event.customStatus : state.presenceByUserId[event.userId]?.customStatus,
            isManualAway: event.isManualAway !== undefined ? event.isManualAway : state.presenceByUserId[event.userId]?.isManualAway,
            dndUntil: event.dndUntil !== undefined ? event.dndUntil : state.presenceByUserId[event.userId]?.dndUntil,
            isDnd: event.isDnd !== undefined ? event.isDnd : state.presenceByUserId[event.userId]?.isDnd,
            dndSchedule: event.dndSchedule !== undefined ? event.dndSchedule : state.presenceByUserId[event.userId]?.dndSchedule,
          },
        },
      }));
      break;
    }
    case "message:urgent": {
      const selfId = (window as any).Clerk?.user?.id;
      if (event.message?.senderId !== selfId && typeof Notification !== "undefined" && Notification.permission === "granted") {
        try {
          new Notification("Urgent notification on Wire", {
            body: event.message?.body || "Sent an urgent message",
            icon: "/assets/icons/favicon-cropped.png",
          });
        } catch { /* some browsers only allow this from a service worker */ }
      }
      break;
    }
    case "typing:user": {
      const { conversationId, userId, isTyping } = event;
      const selfId = (window as any).Clerk?.user?.id;
      if (userId === selfId) break;
      const now = Date.now();
      set((state) => {
        const current = { ...(state.typingUsersByConversation[conversationId] || {}) };
        if (isTyping) {
          current[userId] = now + 4000;
        } else {
          delete current[userId];
        }
        return {
          typingUsersByConversation: {
            ...state.typingUsersByConversation,
            [conversationId]: current,
          },
        };
      });
      break;
    }
    default:
      break;
  }
}
