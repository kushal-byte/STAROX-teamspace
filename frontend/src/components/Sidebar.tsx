import { useState, useEffect, useRef } from "react";
import { useIsMobile, useMediaQuery } from "@/hooks/use-mobile";
import { Link, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Settings, User, Bell, LogOut, LogIn, ChevronDown, PanelLeftClose, PanelLeftOpen, Menu, X, Plug,
  Layers, Zap, MessageCircle, Search, Compass, Code2,
} from "lucide-react";
import { useAuthStore } from "@/lib/authStore";
import { useClerk } from "@clerk/clerk-react";
import AuthModal from "./AuthModal";
import { useSidebarStore } from "@/lib/sidebarStore";
import { usePmxStore } from "@/lib/pmxStore";
import { fetchUnreadSummary } from "@/pages/pmx/wire/api";
import { startVisiblePoll } from "@/lib/visiblePoll";
import { useWireStore } from "@/pages/pmx/wire/wireStore";
import { canAccessSettings } from "@/lib/pmxPermissions";
import { openConnectors } from "@/lib/connectorsModalStore";
import { useTourStore } from "@/lib/tourStore";

const SOURCE_URL = (import.meta as any).env.VITE_SOURCE_URL || "https://github.com/kushal-byte/STAROX-teamspace";

const Sidebar = () => {
  const location = useLocation();
  const { user } = useAuthStore();
  const { signOut } = useClerk();
  const { collapsed, toggle, setCollapsed, hiddenNavPaths, openSearch } = useSidebarStore();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Mobile drawer: the account links fold away by default so the workspace
  // nav gets the height — they were squeezing it into a sliver on phones.
  const [accountOpen, setAccountOpen] = useState(false);
  const isMobile = useIsMobile();
  // Tablet widths (768–1023): the 224px rail eats a third of the screen, so
  // drop to the icon rail on the way in and back to full on the way out.
  // Only reacts to crossing the threshold — a manual toggle in between sticks.
  const isTablet = useMediaQuery("(min-width: 768px) and (max-width: 1023px)");
  const wasTablet = useRef(false);
  useEffect(() => {
    if (isTablet !== wasTablet.current) setCollapsed(isTablet);
    wasTablet.current = isTablet;
  }, [isTablet, setCollapsed]);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Close the profile dropdown on an outside click.
  useEffect(() => {
    if (!userMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [userMenuOpen]);

  const isPmxRoute = location.pathname.startsWith("/pmx");

  const { role, projectId, workspaces } = usePmxStore();
  const activeWorkspace = workspaces.find((w) => w.projectId === projectId);

  // Wire's sidebar badge — a lightweight periodic poll, not an always-open
  // socket just to keep a nav dot fresh. Once Wire's own module is open,
  // its live socket already keeps unread state current via push events —
  // polling on top of that would just be a redundant request every cycle,
  // so the poll is skipped (not removed) whenever that socket is connected.
  const [wireUnread, setWireUnread] = useState(0);
  useEffect(() => {
    if (!activeWorkspace) { setWireUnread(0); return; }
    let cancelled = false;
    const poll = () => {
      if (useWireStore.getState().connected) return;
      fetchUnreadSummary(activeWorkspace.projectId).then((json) => {
        if (!cancelled && json.success) setWireUnread(json.data.unreadConversations);
      });
    };
    const stop = startVisiblePoll(poll, 25000);
    return () => { cancelled = true; stop(); };
  }, [activeWorkspace?.projectId]);

  // Ops is a single link into its own module (see components/pmx/OpsLayout)
  // — the individual operational tools (Execution, Sprints, Development,
  // Timeline, Forms, Calendar, Team, Releases) live inside that module's
  // own local navigation, never as separate rows in this sidebar.
  const dynamicPmxNav = [
    { name: "Ops",        icon: Zap,           path: "/pmx/ops" },
    // Wire is likewise a single link into its own module (see
    // components/pmx/WireLayout) — its channel/DM picker is a real,
    // dynamically-rendered list, but it lives inside Wire's own three-column
    // layout, not duplicated into this sidebar.
    ...(activeWorkspace ? [{ name: "Wire", icon: MessageCircle, path: "/pmx/wire", badge: wireUnread }] : []),
    { name: "Workspaces", icon: Layers,        path: "/pmx/products" },
    // Owner/admin territory. The server enforces it too; this just keeps other
    // roles from seeing a link that would send them straight back.
    ...(canAccessSettings(role) ? [{ name: "Settings", icon: Settings, path: "/pmx/settings" }] : []),
  ];

  const currentNav = dynamicPmxNav.filter((item) => !hiddenNavPaths.includes(item.path));

  const isActive = (path: string) => {
    // Ops is a whole module — the sidebar shows it active for every page
    // inside it, never switching to highlight the specific Ops sub-page
    // (that's what Ops' own local navigation is for).
    if (path === "/pmx/ops" || path === "/pmx/wire") return location.pathname.startsWith(path);
    if (path === "/") return location.pathname === "/";
    const [pathname, search] = path.split("?");
    if (search) {
      return location.pathname === pathname && location.search.includes(search.split("=")[1]);
    }
    return location.pathname === pathname && !location.search;
  };

  const initials = user?.displayName
    ? user.displayName.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2)
    : user?.email?.[0]?.toUpperCase() ?? "?";
  const displayName = user?.displayName ?? user?.email?.split("@")[0] ?? "User";

  // Close drawer on route change
  useEffect(() => { setDrawerOpen(false); setAccountOpen(false); }, [location.pathname]);

  const NavLinks = ({ onClick }: { onClick?: () => void }) => (
    <>
      {isPmxRoute && activeWorkspace && (
        <div className="px-3 py-2 text-xs font-semibold text-sky-400 truncate border-b border-sidebar-border/30 mb-2 select-none md:hidden">
          <span className="text-[9px] text-muted-foreground/60 block font-light uppercase tracking-wider mb-0.5">Workspace</span>
          {activeWorkspace.name}
        </div>
      )}
      {currentNav.map((item) => {
        const active = isActive(item.path);
        const badge = (item as any).badge as number | undefined;
        return (
          <Link key={item.path} to={item.path} onClick={onClick}
            className={`relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-all ${
              active
                ? "bg-sidebar-accent text-sidebar-foreground"
                : "text-sidebar-foreground/50 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground/80"
            }`}>
            <item.icon className="h-4 w-4 shrink-0" />
            <span className="flex-1">{item.name}</span>
            {!!badge && <span className="ml-auto shrink-0 h-4 min-w-4 px-1 rounded-full bg-sky-500 text-[9.5px] font-bold text-black flex items-center justify-center">{badge}</span>}
          </Link>
        );
      })}
    </>
  );

  // ── MOBILE: topbar + drawer ──────────────────────────────────────
  if (isMobile) {
    return (
      <>
        {/* Top bar */}
        <header className="fixed top-0 left-0 right-0 z-50 flex h-14 items-center justify-between border-b border-sidebar-border bg-sidebar/90 px-4 backdrop-blur-xl">
          <button onClick={() => setDrawerOpen(o => !o)} aria-label="Open navigation" data-tour="wire"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors">
            <Menu className="h-5 w-5" />
          </button>

          <Link to="/pmx" className="flex items-center gap-2">
            <img src="/assets/images/strx.png" alt="STAROX" className="h-7 w-7 object-contain drop-shadow-[0_0_8px_rgba(102,214,255,0.5)]" />
            <span className="text-sm font-display font-bold tracking-tight text-sidebar-foreground">STAROX</span>
          </Link>

          <button onClick={() => {
              if (!user) { setAuthModalOpen(true); return; }
              // Mobile has no floating profile menu — open the drawer with
              // the account section already expanded instead.
              setAccountOpen(true);
              setDrawerOpen(true);
            }}
            aria-label={user ? "Account menu" : "Sign in"}
            className="flex h-9 w-9 items-center justify-center rounded-full overflow-hidden">
            {user?.photoURL
              ? <img src={user.photoURL} alt={displayName} className="h-9 w-9 object-cover rounded-full" />
              : <div className="gradient-starox flex h-9 w-9 items-center justify-center rounded-full text-[11px] font-bold text-white">
                  {user ? initials : <LogIn className="h-4 w-4" />}
                </div>
            }
          </button>
        </header>

        {/* Drawer overlay */}
        <AnimatePresence>
          {drawerOpen && (
            <>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                onClick={() => setDrawerOpen(false)}
                className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
              <motion.div
                initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }}
                transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
                className="fixed top-0 left-0 z-50 flex h-[100dvh] w-[min(18rem,85vw)] flex-col border-r border-sidebar-border bg-sidebar backdrop-blur-xl"
              >
                <div className="flex h-14 shrink-0 items-center justify-between border-b border-sidebar-border px-4">
                  <Link to="/pmx" className="flex items-center gap-2.5" onClick={() => setDrawerOpen(false)}>
                    <img src="/assets/images/strx.png" alt="STAROX" className="h-7 w-7 object-contain drop-shadow-[0_0_8px_rgba(102,214,255,0.5)]" />
                    <span className="text-sm font-display font-bold text-sidebar-foreground">STAROX</span>
                  </Link>
                  <button onClick={() => setDrawerOpen(false)} aria-label="Close navigation" className="p-1.5 rounded-lg text-sidebar-foreground/35 hover:text-sidebar-foreground/70 hover:bg-sidebar-accent/60">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {isPmxRoute && (
                  <div className="shrink-0 px-2 pt-2 space-y-0.5 border-b border-sidebar-border pb-2">
                    <button
                      onClick={() => { setDrawerOpen(false); openSearch(); }}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-sidebar-foreground/50 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground/80 transition-all"
                    >
                      <Search className="h-4 w-4 shrink-0" />
                      <span className="flex-1 text-left">Search workspace</span>
                      <kbd className="shrink-0 px-1.5 py-0.5 rounded-lg bg-sidebar-accent/60 text-[9px] text-sidebar-foreground/50 font-mono">⌘K</kbd>
                    </button>
                  </div>
                )}

                <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain px-2 py-3">
                  <NavLinks onClick={() => setDrawerOpen(false)} />
                </nav>

                <div className="shrink-0 max-h-[60%] overflow-y-auto overscroll-contain border-t border-sidebar-border px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] space-y-0.5">
                  {user ? (
                    <div>
                      <button onClick={() => setAccountOpen(o => !o)} aria-expanded={accountOpen}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-colors hover:bg-sidebar-accent/60">
                        {user.photoURL
                          ? <img src={user.photoURL} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
                          : <div className="gradient-starox flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white">{initials}</div>
                        }
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-sidebar-foreground truncate">{displayName}</p>
                          <p className="text-[10px] text-sidebar-foreground/35 truncate">{user.email}</p>
                        </div>
                        <ChevronDown className={`h-4 w-4 shrink-0 text-sidebar-foreground/35 transition-transform ${accountOpen ? "rotate-180" : ""}`} />
                      </button>
                      <AnimatePresence initial={false}>
                      {accountOpen && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18 }} className="overflow-hidden">
                      {[{ name: "Profile", icon: User, path: "/profile" }, { name: "Notifications", icon: Bell, path: "/notifications" }].map(item => (
                        <Link key={item.path} to={item.path} onClick={() => setDrawerOpen(false)}
                          className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all ${
                            isActive(item.path)
                              ? "bg-sidebar-accent text-sidebar-foreground"
                              : "text-sidebar-foreground/42 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground/72"
                          }`}>
                          <item.icon className="h-4 w-4 shrink-0" />
                          {item.name}
                        </Link>
                      ))}
                      {/* Connectors is a pop-up, not a page — a menu action
                          here rather than a nav destination. */}
                      <button onClick={() => { setDrawerOpen(false); openConnectors(); }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-sidebar-foreground/42 transition-all hover:bg-sidebar-accent/60 hover:text-sidebar-foreground/72">
                        <Plug className="h-4 w-4 shrink-0" />
                        Connectors
                      </button>
                      {isPmxRoute && (
                        <button onClick={() => { setDrawerOpen(false); useTourStore.getState().startTour(); }}
                          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-sidebar-foreground/42 transition-all hover:bg-sidebar-accent/60 hover:text-sidebar-foreground/72">
                          <Compass className="h-4 w-4 shrink-0" />
                          Show me around
                        </button>
                      )}
                      <a href={SOURCE_URL} target="_blank" rel="noreferrer"
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-sidebar-foreground/42 transition-all hover:bg-sidebar-accent/60 hover:text-sidebar-foreground/72">
                        <Code2 className="h-4 w-4 shrink-0" />
                        Source code
                      </a>
                      <button onClick={async () => { setDrawerOpen(false); await signOut(); }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-sm text-sidebar-foreground/40 hover:text-sidebar-foreground/70 hover:bg-sidebar-accent/40 rounded-xl transition-colors mt-1 border-t border-sidebar-border pt-2">
                        <LogOut className="h-3.5 w-3.5" /> Sign out
                      </button>
                      </motion.div>
                      )}
                      </AnimatePresence>
                    </div>
                  ) : (
                    <button onClick={() => { setDrawerOpen(false); setAuthModalOpen(true); }}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-sidebar-foreground/40 hover:bg-sidebar-accent/40 hover:text-sidebar-foreground/70 transition-colors">
                      <LogIn className="h-4 w-4" /> Sign In
                    </button>
                  )}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>

        <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      </>
    );
  }

  // ── DESKTOP: original sidebar ────────────────────────────────────
  return (
    <>
      <motion.aside
        animate={{ width: collapsed ? 56 : 224 }}
        transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
        className="fixed top-0 left-0 z-40 flex h-screen flex-col overflow-hidden border-r border-sidebar-border bg-sidebar/90 backdrop-blur-xl"
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_65%_at_5%_0%,rgba(90,189,255,0.10)_0%,rgba(90,189,255,0.03)_32%,transparent_60%),radial-gradient(95%_55%_at_110%_105%,rgba(72,118,210,0.08)_0%,transparent_60%)]" />
        <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-px bg-sidebar-border" />

        {/* Collapsed, the 56px rail only fits one of logo/toggle — keep the
            toggle, otherwise the logo gets squeezed down to a dot. */}
        <div className={`relative z-10 flex h-14 shrink-0 items-center border-b border-sidebar-border px-3 ${collapsed ? "justify-center" : ""}`}>
          <Link to="/pmx" className={`${collapsed ? "hidden" : "flex"} min-w-0 flex-1 items-center gap-2.5`}>
            <img src="/assets/images/strx.png" alt="STAROX" className="h-7 w-7 shrink-0 object-contain drop-shadow-[0_0_8px_rgba(102,214,255,0.5)]" />
            <AnimatePresence>
              {!collapsed && (
                <motion.span initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: "auto" }} exit={{ opacity: 0, width: 0 }} transition={{ duration: 0.18 }}
                  className="overflow-hidden whitespace-nowrap text-sm font-display font-bold tracking-tight text-sidebar-foreground">
                  STAROX
                </motion.span>
              )}
            </AnimatePresence>
          </Link>
          <button onClick={toggle} className="shrink-0 rounded-lg p-1.5 text-sidebar-foreground/35 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground/75"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <nav className="relative z-10 flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden px-2 py-3">
          {isPmxRoute && activeWorkspace && !collapsed && (
            <div className="px-3 py-2 text-xs font-semibold text-sky-400 truncate border-b border-sidebar-border/30 mb-2 select-none">
              <span className="text-[9px] text-muted-foreground/60 block font-light uppercase tracking-wider mb-0.5">Workspace</span>
              {activeWorkspace.name}
            </div>
          )}
          {currentNav.map((item) => {
            const active = isActive(item.path);
            const badge = (item as any).badge as number | undefined;
            return (
              <Link key={item.path} to={item.path} title={collapsed ? item.name : undefined} data-tour={item.name === "Wire" ? "wire" : undefined}
                className={`relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-all ${
                  active
                    ? "bg-sidebar-accent text-sidebar-foreground shadow-[inset_0_1px_0_hsl(var(--sidebar-foreground)/0.06),0_4px_12px_rgba(0,0,0,0.10)]"
                    : "text-sidebar-foreground/48 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground/78"
                }`}>
                <span className="relative shrink-0">
                  <item.icon className="h-4 w-4" />
                  {!!badge && collapsed && <span className="absolute -top-1 -right-1 h-1.5 w-1.5 rounded-full bg-sky-500" />}
                </span>
                <AnimatePresence>
                  {!collapsed && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
                      className="flex-1 flex items-center gap-1.5 overflow-hidden whitespace-nowrap">
                      <span className="flex-1">{item.name}</span>
                      {!!badge && <span className="shrink-0 h-4 min-w-4 px-1 rounded-full bg-sky-500 text-[9.5px] font-bold text-black flex items-center justify-center">{badge}</span>}
                    </motion.div>
                  )}
                </AnimatePresence>
              </Link>
            );
          })}
        </nav>

        <div className="relative z-10 shrink-0 space-y-0.5 border-t border-sidebar-border px-2 py-2">
          <div className="relative pt-1" ref={userMenuRef}>
            {user ? (
              <>
                <button onClick={() => setUserMenuOpen(o => !o)} title={collapsed ? displayName : undefined}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors hover:bg-sidebar-accent">
                  {user.photoURL
                    ? <img src={user.photoURL} alt={displayName} className="h-6 w-6 shrink-0 rounded-full object-cover" />
                    : <div className="gradient-starox flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white">{initials}</div>
                  }
                  <AnimatePresence>
                    {!collapsed && (
                      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
                        className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
                        <span className="flex-1 truncate text-left whitespace-nowrap text-sm text-sidebar-foreground/60">{displayName}</span>
                        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-sidebar-foreground/25 transition-transform ${userMenuOpen ? "rotate-180" : ""}`} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </button>
                <AnimatePresence>
                  {userMenuOpen && (
                    <motion.div initial={{ opacity: 0, y: 6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.97 }} transition={{ duration: 0.12 }}
                      className={`absolute bottom-full z-50 mb-1 overflow-hidden rounded-xl border border-sidebar-border bg-popover/95 py-1 shadow-2xl backdrop-blur-lg ${collapsed ? "left-12 w-48" : "left-0 right-0"}`}>
                      <div className="border-b border-border/50 px-3 py-2.5">
                        <p className="truncate text-xs font-medium text-popover-foreground">{displayName}</p>
                        <p className="truncate text-[10px] text-muted-foreground">{user.email}</p>
                      </div>
                      {[{ name: "Profile", icon: User, path: "/profile" }, { name: "Notifications", icon: Bell, path: "/notifications" }].map(item => (
                        <Link key={item.path} to={item.path} onClick={() => {
                          setUserMenuOpen(false);
                          if (item.path === "/profile") {
                            sessionStorage.setItem("starox_profile_referrer", "pmx");
                          }
                        }}
                          className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                          <item.icon className="h-3.5 w-3.5" />{item.name}
                        </Link>
                      ))}
                      <button onClick={() => { setUserMenuOpen(false); openConnectors(); }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                        <Plug className="h-3.5 w-3.5" />Connectors
                      </button>
                      {isPmxRoute && (
                        <button onClick={() => { setUserMenuOpen(false); useTourStore.getState().startTour(); }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                          <Compass className="h-3.5 w-3.5" />Show me around
                        </button>
                      )}
                      <a href={SOURCE_URL} target="_blank" rel="noreferrer" onClick={() => setUserMenuOpen(false)}
                        className="flex w-full items-center gap-2 px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                        <Code2 className="h-3.5 w-3.5" />Source code
                      </a>
                      <div className="mt-1 border-t border-border/50 pt-1">
                        <button onClick={async () => { setUserMenuOpen(false); await signOut(); }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                          <LogOut className="h-3.5 w-3.5" />Sign out
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            ) : (
              <button onClick={() => setAuthModalOpen(true)} title={collapsed ? "Sign In" : undefined}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-sidebar-foreground/40 transition-colors hover:bg-sidebar-accent/40 hover:text-sidebar-foreground/70">
                <LogIn className="h-4 w-4 shrink-0" />
                <AnimatePresence>
                  {!collapsed && (
                    <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="whitespace-nowrap">
                      Sign In
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
            )}
          </div>
        </div>
      </motion.aside>

      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </>
  );
};

export { Sidebar as default };
export const SIDEBAR_W_EXPANDED = 224;
export const SIDEBAR_W_COLLAPSED = 56;
