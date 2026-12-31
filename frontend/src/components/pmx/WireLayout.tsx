import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import ModuleOutlet from "@/components/pmx/ModuleOutlet";
import { usePmxStore } from "@/lib/pmxStore";
import { useWireStore, type WireConversation } from "@/pages/pmx/wire/wireStore";
import { useWireExtras } from "@/pages/pmx/wire/wireExtras";
import {
  Hash, Lock, Plus, Search, MessageCircle, Circle, ChevronDown, ChevronRight, Star,
  MoreHorizontal, Bell, BellOff, Info, UserPlus,
  Archive, LogOut, Menu, X, DownloadCloud, Video, Bookmark, AtSign, MessagesSquare, Paperclip,
} from "lucide-react";
import { CreateChannelModal, NewDmModal, NewGroupModal, SetStatusModal } from "@/pages/pmx/wire/ConversationModals";
import { NotificationSettingsModal } from "@/pages/pmx/wire/NotificationSettingsModal";
import { SearchPanel } from "@/pages/pmx/wire/SearchPanel";
import { ContextPanel } from "@/pages/pmx/wire/ContextPanel";
import { archiveConversation, removeConversationMember, fetchSlackLinks, type SlackLinkSummary } from "@/pages/pmx/wire/api";
import BringInModal from "@/pages/pmx/wire/BringInModal";
import Avatar from "@/components/pmx/Avatar";
import { SlackIcon } from "@/components/pmx/connectorIcons";
import { useIsCompact } from "@/hooks/use-mobile";
import { calculateWireUnreadBadge, formatInTabTitle, updateFaviconDot, resetInTabBadges } from "@/pages/pmx/wire/wireBadgeUtils";

import { confirmDialog } from "@/lib/dialogs";
const NAV = [
  { path: "activity", label: "Activity", icon: AtSign },
  { path: "threads", label: "Threads", icon: MessagesSquare },
  { path: "files", label: "Files", icon: Paperclip },
  { path: "meetings", label: "Meetings", icon: Video },
  { path: "saved", label: "Saved", icon: Bookmark },
];

export default function WireLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  // Individual selectors, not whole-store destructuring — usePmxStore is
  // the app's largest store; a broad subscription here would re-render
  // Wire's entire shell (and everything inside it) on any unrelated write
  // anywhere else in STAROX.
  const projectId = usePmxStore((s) => s.projectId);
  const workspaces = usePmxStore((s) => s.workspaces);
  const setProjectId = usePmxStore((s) => s.setProjectId);
  const members = usePmxStore((s) => s.members);
  const fetchMembers = usePmxStore((s) => s.fetchMembers);
  const conversations = useWireStore((s) => s.conversations);
  const unreadSummary = useWireStore((s) => s.unreadSummary);
  const connected = useWireStore((s) => s.connected);
  const contextPanel = useWireStore((s) => s.contextPanel);
  const presenceByUserId = useWireStore((s) => s.presenceByUserId);
  const connect = useWireStore((s) => s.connect);
  const disconnect = useWireStore((s) => s.disconnect);
  const sidebarOpen = useWireStore((s) => s.sidebarOpen);
  // Saved-for-later ids power the bookmark state on every message.
  const savedCount = useWireExtras((s) => Object.keys(s.saved).length);
  const wsId = usePmxStore((s) => s.projectId);
  useEffect(() => { if (wsId) void useWireExtras.getState().loadSaved(wsId); }, [wsId]);
  const closeSidebar = useWireStore((s) => s.closeSidebar);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [modal, setModal] = useState<"channel" | "dm" | "group" | "bringIn" | "status" | "notifications" | null>(null);
  // Slack links for the sidebar badge/health dot, keyed by conversation.
  const [slackLinks, setSlackLinks] = useState<Record<string, SlackLinkSummary>>({});
  const loadSlackLinks = async () => {
    if (!projectId) return;
    const json = await fetchSlackLinks(projectId).catch(() => null);
    if (json?.success) setSlackLinks(Object.fromEntries((json.data || []).map((l: SlackLinkSummary) => [l.conversationId, l])));
  };
  const [searchOpen, setSearchOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const workspaceMenuRef = useRef<HTMLDivElement>(null);
  const isCompact = useIsCompact();

  const activeWorkspace = workspaces.find((w) => w.projectId === projectId);

  useEffect(() => {
    if (!projectId) return;
    connect(projectId);
    fetchMembers();
    return () => disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => { setSlackLinks({}); loadSlackLinks(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [projectId]);

  useEffect(() => {
    const { unreadCount, hasMention } = calculateWireUnreadBadge(conversations, unreadSummary);
    document.title = formatInTabTitle(document.title || "Starox Wire", unreadCount, hasMention);
    updateFaviconDot(unreadCount > 0, hasMention);

    return () => {
      resetInTabBadges();
    };
  }, [conversations, unreadSummary, location.pathname]);

  useEffect(() => {
    if (!newMenuOpen) return;
    const onClick = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setNewMenuOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [newMenuOpen]);

  useEffect(() => {
    if (!workspaceMenuOpen) return;
    const onClick = (e: MouseEvent) => { if (workspaceMenuRef.current && !workspaceMenuRef.current.contains(e.target as Node)) setWorkspaceMenuOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [workspaceMenuOpen]);

  useEffect(() => {
    if (!openRowMenuId) return;
    const onClick = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.("[data-wire-row-menu]")) setOpenRowMenuId(null); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [openRowMenuId]);

  // Route changes close the mobile drawer automatically — opening a
  // conversation should always return focus to the conversation itself.
  useEffect(() => { closeSidebar(); }, [location.pathname, closeSidebar]);

  const starred = conversations.filter((c) => c.isStarred);
  const channels = conversations.filter((c) => c.type === "channel");
  const dms = conversations.filter((c) => c.type === "dm" || c.type === "group");

  const dmLabel = (conv: WireConversation) => {
    if (conv.type === "group") return conv.name || conv.memberIds.map((id) => members.find((m) => m.userId === id)?.name || "Someone").join(", ");
    const otherId = conv.memberIds.find((id) => id !== (window as any).Clerk?.user?.id);
    return members.find((m) => m.userId === otherId)?.name || "Direct message";
  };
  const convLabel = (conv: WireConversation) => (conv.type === "channel" ? conv.name || "" : dmLabel(conv));
  const convPath = (conv: WireConversation) => `/pmx/wire/${conv.type}/${conv._id}`;

  const isActivePath = (path: string) => location.pathname === path;
  const toggleSection = (key: string) => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  const selfId = (window as any).Clerk?.user?.id;
  const myName = members.find((m) => m.userId === selfId)?.name || (window as any).Clerk?.user?.fullName || "You";
  const myPresence = selfId ? presenceByUserId[selfId] : undefined;

  const leaveChannel = async (conv: WireConversation) => {
    if (!await confirmDialog(`Leave #${conv.name}?`)) return;
    const json = await removeConversationMember(conv._id, selfId);
    if (json.success) {
      if (isActivePath(convPath(conv))) navigate("/pmx/wire");
      useWireStore.setState((s) => ({ conversations: s.conversations.filter((c) => c._id !== conv._id) }));
    }
    setOpenRowMenuId(null);
  };

  const archiveChannel = async (conv: WireConversation) => {
    if (!await confirmDialog(`Archive #${conv.name}? It can be restored later, but will leave everyone's sidebar.`)) return;
    const json = await archiveConversation(conv._id);
    if (json.success && json.data.isArchived) {
      if (isActivePath(convPath(conv))) navigate("/pmx/wire");
      useWireStore.setState((s) => ({ conversations: s.conversations.filter((c) => c._id !== conv._id) }));
    }
    setOpenRowMenuId(null);
  };

  const sidebar = (
    <aside className="w-64 shrink-0 flex flex-col border-r border-border/60 bg-card/40 overflow-hidden h-full">
      {/* Workspace switcher */}
      <div className="shrink-0 relative border-b border-border/40" ref={workspaceMenuRef}>
        <button
          onClick={() => setWorkspaceMenuOpen((o) => !o)}
          className="w-full flex items-center justify-between gap-2 px-4 py-3.5 hover:bg-muted/30 transition-colors text-left"
        >
          <span className="text-[15px] font-semibold text-foreground truncate">{activeWorkspace?.name || "Wire"}</span>
          <ChevronDown className={`h-3.5 w-3.5 text-muted-foreground/60 shrink-0 transition-transform duration-150 ${workspaceMenuOpen ? "rotate-180" : ""}`} />
        </button>
        {workspaceMenuOpen && (
          <div className="absolute left-2 right-2 top-full mt-1 rounded-lg border border-border bg-popover shadow-xl py-1 z-30 max-h-72 overflow-y-auto">
            <p className="px-3 py-1 text-[10.5px] text-muted-foreground/60">Workspaces</p>
            {workspaces.map((w) => (
              <button
                key={w.projectId}
                onClick={() => { setProjectId(w.projectId); setWorkspaceMenuOpen(false); navigate("/pmx/wire"); }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-[12.5px] transition-colors text-left ${w.projectId === projectId ? "text-sky-400 bg-sky-500/10" : "text-popover-foreground hover:bg-muted/40"}`}
              >
                <span className="h-5 w-5 rounded bg-muted/40 flex items-center justify-center text-[9.5px] font-semibold shrink-0">{w.name[0]?.toUpperCase()}</span>
                <span className="flex-1 truncate">{w.name}</span>
              </button>
            ))}
            <div className="h-px bg-border/40 my-1" />
            <button onClick={() => { setWorkspaceMenuOpen(false); setModal("notifications"); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-muted-foreground hover:bg-muted/40 hover:text-foreground transition-colors text-left">
              <Bell className="h-3.5 w-3.5 text-sky-400" /> Notification preferences
            </button>
            <button onClick={() => { setWorkspaceMenuOpen(false); navigate("/pmx/settings"); }} className="flex w-full items-center px-3 py-1.5 text-[12px] text-muted-foreground hover:bg-muted/40 hover:text-foreground transition-colors text-left">
              Workspace settings
            </button>
          </div>
        )}
      </div>

      {/* Search + compose */}
      <div className="shrink-0 flex items-center gap-1 px-3 pt-3">
        <button
          onClick={() => setSearchOpen(true)}
          className="flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:border-primary/40 text-muted-foreground text-left transition-colors"
        >
          <Search className="h-3.5 w-3.5 shrink-0" />
          <span className="text-[13px] flex-1 truncate">Search</span>
        </button>
        <div className="relative" ref={menuRef}>
          <button onClick={() => setNewMenuOpen((o) => !o)} aria-label="New" aria-haspopup="menu" aria-expanded={newMenuOpen}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50">
            <Plus className="h-4 w-4" />
          </button>
          {newMenuOpen && (
            <div role="menu" className="absolute right-0 top-full mt-1 w-40 rounded-lg border border-border bg-popover shadow-xl py-1 z-30">
              {[{ id: "channel", label: "Create channel" }, { id: "dm", label: "New message" }, { id: "group", label: "New group" }, { id: "bringIn", label: "Bring in from Slack…" }].map((o) => (
                <button key={o.id} role="menuitem" onClick={() => { setModal(o.id as any); setNewMenuOpen(false); }}
                  className="flex w-full items-center px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left">
                  {o.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {!connected && (
        <p className="shrink-0 px-3 py-1 text-[10.5px] text-amber-400/80 border-b border-border/30 flex items-center gap-1.5">
          <Circle className="h-1.5 w-1.5 fill-amber-400 text-amber-400 animate-pulse" /> Reconnecting…
        </p>
      )}

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        <div className="space-y-0.5">
          {NAV.map(({ path, label, icon: Icon }) => {
            const active = location.pathname.startsWith(`/pmx/wire/${path}`);
            return (
              <button
                key={path}
                onClick={() => navigate(`/pmx/wire/${path}`)}
                aria-current={active ? "page" : undefined}
                className={`w-full flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13.5px] transition-colors ${active ? "bg-primary/10 font-medium text-primary" : "text-foreground/80 hover:bg-muted/50 hover:text-foreground"}`}
              >
                <Icon className="h-4 w-4 opacity-80" /> {label}
                {path === "saved" && savedCount > 0 && <span className="ml-auto text-[12px] text-muted-foreground tabular-nums">{savedCount}</span>}
              </button>
            );
          })}
          <button
            onClick={() => setModal("bringIn")}
            className="w-full flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13.5px] text-foreground/80 hover:bg-muted/50 hover:text-foreground transition-colors"
          >
            <DownloadCloud className="h-4 w-4 opacity-80" />
            <span className="flex-1 text-left">Bring in chats</span>
            <span className="[&>svg]:h-3.5 [&>svg]:w-3.5"><SlackIcon /></span>
          </button>
        </div>

        {starred.length > 0 && (
          <SidebarSection
            title="Starred"
            collapsed={!!collapsed.starred}
            onToggle={() => toggleSection("starred")}
          >
            {starred.map((c) => (
              <ConversationRow key={c._id} conv={c} label={convLabel(c)} active={isActivePath(convPath(c))} onNavigate={() => navigate(convPath(c))}
                openMenuId={openRowMenuId} setOpenMenuId={setOpenRowMenuId} presenceByUserId={presenceByUserId} selfId={selfId}
                onLeave={() => leaveChannel(c)} onArchive={() => archiveChannel(c)} onDetails={() => { navigate(convPath(c)); useWireStore.getState().openContextPanel("details"); }} />
            ))}
          </SidebarSection>
        )}

        <SidebarSection title="Channels" collapsed={!!collapsed.channels} onToggle={() => toggleSection("channels")} onAdd={() => setModal("channel")} addLabel="Create channel">
          {channels.length === 0 && <p className="px-2 py-1 text-[12.5px] text-muted-foreground">No channels yet</p>}
          {channels.map((c) => (
            <ConversationRow key={c._id} conv={c} label={c.name || ""} slackLink={slackLinks[c._id]} active={isActivePath(convPath(c))} onNavigate={() => navigate(convPath(c))}
              openMenuId={openRowMenuId} setOpenMenuId={setOpenRowMenuId} presenceByUserId={presenceByUserId} selfId={selfId}
              onLeave={() => leaveChannel(c)} onArchive={() => archiveChannel(c)} onDetails={() => { navigate(convPath(c)); useWireStore.getState().openContextPanel("details"); }} />
          ))}
        </SidebarSection>

        <SidebarSection title="Direct messages" collapsed={!!collapsed.dms} onToggle={() => toggleSection("dms")} onAdd={() => setModal("dm")} addLabel="New direct message">
          {dms.length === 0 && <p className="px-2 py-1 text-[12.5px] text-muted-foreground">No conversations yet</p>}
          {dms.map((c) => (
            <ConversationRow key={c._id} conv={c} label={dmLabel(c)} active={isActivePath(convPath(c))} onNavigate={() => navigate(convPath(c))}
              openMenuId={openRowMenuId} setOpenMenuId={setOpenRowMenuId} presenceByUserId={presenceByUserId} selfId={selfId}
              onLeave={() => leaveChannel(c)} onArchive={() => archiveChannel(c)} onDetails={() => { navigate(convPath(c)); useWireStore.getState().openContextPanel("members"); }} />
          ))}
        </SidebarSection>
      </nav>

      {/* User Status / Profile Card */}
      <div className="shrink-0 border-t border-border/40 p-2 bg-card/20 flex items-center gap-1">
        <button
          onClick={() => setModal("status")}
          className="flex-1 flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-muted/30 transition-colors text-left group min-w-0"
          title="Update custom status & presence"
        >
          <div className="relative shrink-0">
            <Avatar size="lg" member={members.find((m) => m.userId === selfId) ?? { name: myName, userId: selfId }} />
            <span
              className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-1 ring-background ${
                myPresence?.status === "away"
                  ? "bg-amber-400"
                  : myPresence?.status === "online"
                    ? "bg-emerald-400"
                    : "bg-muted-foreground/40"
              }`}
            />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1 leading-tight">
              <span className="text-[13.5px] font-medium text-foreground truncate">
                {myName}
              </span>
              {myPresence?.customStatus?.emoji && (
                <span className="text-[11px] shrink-0" title={myPresence.customStatus.text || undefined}>
                  {myPresence.customStatus.emoji}
                </span>
              )}
            </div>
            <p className="text-[12px] text-muted-foreground truncate">
              {myPresence?.customStatus?.text || (myPresence?.status === "away" ? "Away" : "Active")}
            </p>
          </div>
        </button>
        <button
          onClick={() => setModal("notifications")}
          className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors shrink-0"
          title="Notification preferences"
        >
          <Bell className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );

  return (
    <div className="h-full flex overflow-hidden bg-background relative">
      {isCompact ? (
        <>
          {sidebarOpen && (
            <div className="absolute inset-0 z-40 flex" onClick={() => closeSidebar()}>
              <div className="absolute inset-0 bg-black/50" />
              <div className="relative z-10 h-full bg-background animate-in slide-in-from-left duration-150" onClick={(e) => e.stopPropagation()}>{sidebar}</div>
            </div>
          )}
        </>
      ) : (
        sidebar
      )}

      {/* MIDDLE */}
      <div className="flex-1 min-w-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 overflow-hidden flex flex-col">
          {isCompact && (
            <div className="shrink-0 flex items-center gap-2 border-b border-border/50 px-3 py-2">
              <button onClick={() => useWireStore.getState().openSidebar()} aria-label="Open menu" className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors">
                <Menu className="h-4 w-4" />
              </button>
              <span className="text-[12.5px] font-semibold text-foreground truncate">{activeWorkspace?.name || "Wire"}</span>
            </div>
          )}
          <div className="flex-1 min-h-0 overflow-hidden">
            <ModuleOutlet />
          </div>
        </div>
        {contextPanel.tab && (
          isCompact ? (
            <div className="absolute inset-0 z-40 bg-background flex flex-col">
              <div className="shrink-0 flex items-center justify-end px-2 py-1.5 border-b border-border/50">
                <button onClick={() => useWireStore.getState().closeContextPanel()} aria-label="Close panel" className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0"><ContextPanel /></div>
            </div>
          ) : (
            <div className="w-80 shrink-0 border-l border-border/50 bg-card/10 overflow-hidden animate-in slide-in-from-right-4 fade-in duration-150">
              <ContextPanel />
            </div>
          )
        )}
      </div>

      {modal === "channel" && <CreateChannelModal onClose={() => setModal(null)} onCreated={(id) => navigate(`/pmx/wire/channel/${id}`)} />}
      {modal === "dm" && <NewDmModal onClose={() => setModal(null)} onCreated={(id) => navigate(`/pmx/wire/dm/${id}`)} />}
      {modal === "bringIn" && <BringInModal onClose={() => { setModal(null); loadSlackLinks(); }} />}
      {modal === "group" && <NewGroupModal onClose={() => setModal(null)} onCreated={(id) => navigate(`/pmx/wire/group/${id}`)} />}
      {modal === "status" && <SetStatusModal onClose={() => setModal(null)} />}
      {modal === "notifications" && <NotificationSettingsModal onClose={() => setModal(null)} />}
      {searchOpen && <SearchPanel onClose={() => setSearchOpen(false)} />}
    </div>
  );
}

function SidebarSection({
  title, collapsed, onToggle, onAdd, addLabel, children,
}: {
  title: string; collapsed: boolean; onToggle: () => void; onAdd?: () => void; addLabel?: string; children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between px-1 mb-1 group/section">
        <button onClick={onToggle} className="flex items-center gap-1 text-[12.5px] font-medium text-muted-foreground hover:text-foreground transition-colors">
          <ChevronRight className={`h-2.5 w-2.5 transition-transform duration-150 ${collapsed ? "" : "rotate-90"}`} />
          {title}
        </button>
        {onAdd && (
          <button onClick={onAdd} aria-label={addLabel} title={addLabel}
            className="p-0.5 text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50 rounded">
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {!collapsed && <div className="space-y-0.5">{children}</div>}
    </div>
  );
}

function ConversationRow({
  conv, label, slackLink, active, onNavigate, openMenuId, setOpenMenuId, presenceByUserId, selfId, onLeave, onArchive, onDetails,
}: {
  conv: WireConversation; label: string; slackLink?: SlackLinkSummary; active: boolean; onNavigate: () => void;
  openMenuId: string | null; setOpenMenuId: (id: string | null) => void;
  presenceByUserId: Record<string, { status: "online" | "offline" | "away"; lastActiveAt: string | null; customStatus?: { text?: string; emoji?: string; expiresAt?: string | null }; isManualAway?: boolean; dndUntil?: string | null }>;
  selfId: string; onLeave: () => void; onArchive: () => void; onDetails: () => void;
}) {
  const otherId = conv.type === "dm" ? conv.memberIds.find((id) => id !== selfId) : undefined;
  const otherPresence = otherId ? presenceByUserId[otherId] : undefined;
  const isOnline = otherPresence?.status === "online";
  const isAway = otherPresence?.status === "away";
  const menuOpen = openMenuId === conv._id;
  const canArchive = conv.type === "channel" && conv.createdBy === selfId;
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);

  const openMenu = () => {
    if (menuOpen) {
      setOpenMenuId(null);
      return;
    }
    const rect = menuBtnRef.current?.getBoundingClientRect();
    if (rect) setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
    setOpenMenuId(conv._id);
  };

  return (
    <div className={`group relative flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13.5px] transition-colors ${active ? "bg-primary/10 font-medium text-primary" : conv.unreadCount > 0 ? "font-semibold text-foreground hover:bg-muted/50" : "text-foreground/80 hover:bg-muted/50 hover:text-foreground"}`}>
      <button onClick={onNavigate} className="flex flex-1 min-w-0 items-center gap-2.5 text-left">
        {conv.type === "channel" ? (
          conv.visibility === "private" ? <Lock className="h-4 w-4 shrink-0 opacity-70" /> : <Hash className="h-4 w-4 shrink-0 opacity-70" />
        ) : conv.type === "group" ? (
          <MessageCircle className="h-4 w-4 shrink-0 opacity-70" />
        ) : (
          <Circle className={`h-2 w-2 shrink-0 ${isOnline ? "fill-emerald-400 text-emerald-400" : isAway ? "fill-amber-400 text-amber-400" : "fill-muted-foreground/30 text-muted-foreground/30"}`} />
        )}
        <span className="flex-1 min-w-0 truncate">{label}</span>
        {conv.type === "dm" && otherPresence?.customStatus?.emoji && (
          <span className="shrink-0 text-[11px] leading-none" title={otherPresence.customStatus.text || undefined}>
            {otherPresence.customStatus.emoji}
          </span>
        )}
        {slackLink && (
          <span
            className="relative shrink-0 [&>svg]:h-3 [&>svg]:w-3"
            title={
              slackLink.lastSyncError
                ? `Slack #${slackLink.slackChannelName}: ${slackLink.lastSyncError}`
                : slackLink.inboundActive
                  ? `Mirrored with Slack #${slackLink.slackChannelName} (live)`
                  : `Mirrored with Slack #${slackLink.slackChannelName} (push only — use Sync now for inbound)`
            }
          >
            <SlackIcon />
            <span
              className={`absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full ring-1 ring-background ${
                // Amber: push works but Slack→Wire events aren't subscribed.
                // Red: subscribed, but the last sync recorded a failure.
                !slackLink.inboundActive ? "bg-amber-400" : slackLink.lastSyncError ? "bg-red-400" : "bg-emerald-400"
              }`}
            />
          </span>
        )}
      </button>
      {conv.isStarred && <Star className="h-2.5 w-2.5 shrink-0 fill-amber-400 text-amber-400" />}
      {conv.unreadCount > 0 && (
        <span className={`shrink-0 text-[10px] font-semibold rounded-full px-1.5 py-0.5 ${conv.hasMention ? "bg-amber-500/20 text-amber-400" : "bg-sky-500/20 text-sky-400"}`}>
          {conv.unreadCount}
        </span>
      )}
      <div className="relative shrink-0" data-wire-row-menu>
        <button
          ref={menuBtnRef}
          onClick={openMenu}
          className={`p-0.5 rounded text-muted-foreground/60 hover:text-foreground hover:bg-muted/30 transition-colors ${menuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 touch-reveal"}`}
          aria-label="Conversation actions"
        >
          <MoreHorizontal className="h-3.5 w-3.5" />
        </button>
        {/* Portaled to <body> — this row sits inside the sidebar's scrolling
            list, and an absolutely-positioned dropdown there gets clipped by
            that ancestor's overflow instead of floating above it. */}
        {menuOpen && menuPos && createPortal(
          <div
            role="menu"
            data-wire-row-menu
            // Low in the list the menu would run off the bottom: slide it up.
            ref={(el) => { if (el) el.style.top = `${Math.max(8, Math.min(menuPos.top, window.innerHeight - el.offsetHeight - 8))}px`; }}
            style={{ position: "fixed", top: menuPos.top, right: menuPos.right }}
            className="max-h-[calc(100dvh-1rem)] overflow-y-auto w-44 rounded-lg border border-border bg-popover shadow-xl py-1 z-[60]">
            <button onClick={async () => { await useWireStore.getState().markRead(conv._id); setOpenMenuId(null); }} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left">
              Mark as read
            </button>
            <button onClick={async () => { await useWireStore.getState().toggleStar(conv._id); setOpenMenuId(null); }} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left">
              <Star className="h-3 w-3" /> {conv.isStarred ? "Unstar" : "Star"}
            </button>
            <button onClick={async () => { await useWireStore.getState().toggleMute(conv._id); setOpenMenuId(null); }} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left">
              {conv.isMuted ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />} {conv.isMuted ? "Unmute" : "Mute"}
            </button>
            {conv.type !== "dm" && (
              <button onClick={() => { setOpenMenuId(null); onDetails(); }} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left">
                <Info className="h-3 w-3" /> {conv.type === "channel" ? "Channel details" : "Members"}
              </button>
            )}
            {conv.type === "channel" && (
              <button onClick={() => { setOpenMenuId(null); onDetails(); }} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left">
                <UserPlus className="h-3 w-3" /> Invite people
              </button>
            )}
            {canArchive && (
              <button onClick={onArchive} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 transition-colors text-left">
                <Archive className="h-3 w-3" /> Archive channel
              </button>
            )}
            {conv.type !== "dm" && (
              <button onClick={onLeave} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12px] text-red-400 hover:bg-muted/40 transition-colors text-left">
                <LogOut className="h-3 w-3" /> Leave {conv.type === "channel" ? "channel" : "group"}
              </button>
            )}
          </div>,
          document.body
        )}
      </div>
    </div>
  );
}
