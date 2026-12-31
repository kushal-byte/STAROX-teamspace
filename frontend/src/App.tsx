import { lazy, Suspense, useEffect, useState } from "react";
import { unstable_HistoryRouter as HistoryRouter, Routes, Route, Navigate, Outlet, useNavigate, useLocation } from "react-router-dom";
import { ClerkProvider, AuthenticateWithRedirectCallback, useUser } from "@clerk/clerk-react";
import { pmxHistory } from "@/lib/pmxUrl";
import { titleFor } from "@/lib/routeMeta";
import DialogHost from "@/components/DialogHost";
import AppLoader from "@/components/AppLoader";
import AppErrorBoundary from "@/components/AppErrorBoundary";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/toaster";
import { useAuthStore } from "@/lib/authStore";
import AuthModal from "@/components/AuthModal";
import Welcome from "@/pages/Welcome";
import NotFound from "@/pages/NotFound";
import Connectors, { ConnectorsModal } from "@/pages/Connectors";

// Pages load on demand, one chunk per route.
const Notifications = lazy(() => import("@/pages/Notifications"));
const Profile = lazy(() => import("@/pages/Profile"));
const PmxLayout = lazy(() => import("@/components/pmx/PmxLayout"));
const PmxOnboarding = lazy(() => import("@/pages/pmx/PmxOnboarding"));
const PmxProducts = lazy(() => import("@/pages/pmx/PmxProducts"));
const PmxSettings = lazy(() => import("@/pages/pmx/PmxSettings"));
const PmxJoin = lazy(() => import("@/pages/pmx/PmxJoin"));
const PmxJoinCode = lazy(() => import("@/pages/pmx/PmxJoinCode"));
const PmxAcceptInvite = lazy(() => import("@/pages/pmx/PmxAcceptInvite"));

// Ops
const OpsLayout = lazy(() => import("@/components/pmx/OpsLayout"));
const OpsToday = lazy(() => import("@/pages/pmx/ops/OpsToday"));
const PmxOpsSummary = lazy(() => import("@/pages/pmx/PmxOpsSummary"));
const PmxBacklog = lazy(() => import("@/pages/pmx/PmxBacklog"));
const PmxExecution = lazy(() => import("@/pages/pmx/PmxExecution"));
const PmxSprints = lazy(() => import("@/pages/pmx/PmxSprints"));
const PmxReports = lazy(() => import("@/pages/pmx/PmxReports"));
const PmxDashboards = lazy(() => import("@/pages/pmx/PmxDashboards"));
const PmxAutomations = lazy(() => import("@/pages/pmx/PmxAutomations"));
const PmxRoadmap = lazy(() => import("@/pages/pmx/PmxRoadmap"));
const PmxFeatures = lazy(() => import("@/pages/pmx/PmxFeatures"));
const PmxInsights = lazy(() => import("@/pages/pmx/PmxInsights"));
const PmxObjectives = lazy(() => import("@/pages/pmx/PmxObjectives"));
const PmxDevelopment = lazy(() => import("@/pages/pmx/PmxDevelopment"));
const PmxTimeline = lazy(() => import("@/pages/pmx/PmxTimeline"));
const PmxForms = lazy(() => import("@/pages/pmx/PmxForms"));
const PmxCalendar = lazy(() => import("@/pages/pmx/PmxCalendar"));
const PmxTeam = lazy(() => import("@/pages/pmx/PmxTeam"));
const PmxReleases = lazy(() => import("@/pages/pmx/PmxReleases"));
const PmxAllWork = lazy(() => import("@/pages/pmx/PmxAllWork"));

// Wire
const WireLayout = lazy(() => import("@/components/pmx/WireLayout"));
const WireHome = lazy(() => import("@/pages/pmx/wire/WireHome"));
const ConversationView = lazy(() => import("@/pages/pmx/wire/ConversationView"));
const WireActivity = lazy(() => import("@/pages/pmx/wire/WireActivity"));
const WireThreads = lazy(() => import("@/pages/pmx/wire/WireThreads"));
const WireFiles = lazy(() => import("@/pages/pmx/wire/WireFiles"));
const WireMeetings = lazy(() => import("@/pages/pmx/wire/WireMeetings"));
const WireSaved = lazy(() => import("@/pages/pmx/wire/WireSaved"));

// Public pages a workspace can choose to publish
const PublicRoadmapView = lazy(() => import("@/pages/public/PublicRoadmapView"));
const PublicPortalView = lazy(() => import("@/pages/public/PublicPortalView"));
const PublicBoardView = lazy(() => import("@/pages/public/PublicBoardView"));

const CLERK_PUBLISHABLE_KEY = (import.meta as any).env.VITE_CLERK_PUBLISHABLE_KEY;
const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

if (!CLERK_PUBLISHABLE_KEY) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY. See “Get your keys” in the README.");
}

// Helper component to sync Clerk Auth state into the app.
// Rendered inside <BrowserRouter> so it can resume a pending workspace
// invite (see PmxJoin.tsx) once sign-in completes — the invite-accept flow
// stashes a token in sessionStorage before opening AuthModal, since every
// existing AuthModal success path navigates to "/" with no "return to X" plumbing of its own.
function ClerkAuthSync() {
  const { isLoaded, isSignedIn, user: clerkUser } = useUser();
  const { setUser, setLoading } = useAuthStore();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isLoaded) {
      setLoading(true);
      return;
    }

    const syncUserSession = () => {
      if (isSignedIn && clerkUser) {
        setUser({
          uid: clerkUser.id,
          email: clerkUser.primaryEmailAddress?.emailAddress || null,
          displayName: clerkUser.fullName || clerkUser.username || null,
          photoURL: clerkUser.imageUrl || null,
        });
        setLoading(false);

        // Mirrors the person into this server's database, so teammates see
        // their name. The page doesn't wait for it.
        void (async () => {
          try {
            const token = await (window as any).Clerk?.session?.getToken();
            await fetch(`${API_URL}/users/me`, {
              headers: { Authorization: `Bearer ${token}` },
              signal: AbortSignal.timeout(20_000),
            });
          } catch (err) {
            console.error("[ClerkAuthSync] Profile sync error:", err);
          }
        })();

        const pendingInviteToken = sessionStorage.getItem("pmx_pending_invite_token");
        const pendingInviteCode = sessionStorage.getItem("pmx_pending_invite_code");
        const pendingEmailInviteToken = sessionStorage.getItem("pmx_pending_email_invite_token");
        if (pendingInviteToken) {
          sessionStorage.removeItem("pmx_pending_invite_token");
          navigate(`/pmx/join/${pendingInviteToken}`);
        } else if (pendingInviteCode) {
          sessionStorage.removeItem("pmx_pending_invite_code");
          navigate(`/pmx/join?code=${encodeURIComponent(pendingInviteCode)}`);
        } else if (pendingEmailInviteToken) {
          sessionStorage.removeItem("pmx_pending_email_invite_token");
          navigate(`/pmx/invite/${pendingEmailInviteToken}`);
        }
      } else {
        setUser(null);
        setLoading(false);
      }
    };

    syncUserSession();
    // Depends on clerkUser?.id rather than the whole clerkUser object —
    // Clerk hands out a new object reference on internal session-refresh
    // cycles even when the signed-in identity hasn't changed, which was
    // re-running this effect (and its /api/users/me call) far more often
    // than an actual sign-in/out/account-switch. clerkUser itself is still
    // read from the closure inside syncUserSession above; only the
    // re-run trigger is narrowed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, isSignedIn, clerkUser?.id, setUser, setLoading, navigate]);

  return null;
}

// Authentication route protector
function ProtectedRoute() {
  const { user, loading } = useAuthStore();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) {
      setShowAuthModal(true);
    } else {
      setShowAuthModal(false);
    }
  }, [user, loading]);

  if (loading) {
    return <AppLoader />;
  }

  if (!user) {
    return (
      <div className="h-screen w-screen bg-background relative overflow-hidden flex items-center justify-center font-sans">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_65%_at_5%_0%,rgba(90,189,255,0.06)_0%,transparent_50%)]" />
        <div className="text-center space-y-4 max-w-sm px-6 relative z-10">
          <img src="/assets/images/strx.png" alt="STAROX Logo" className="h-10 w-10 mx-auto object-contain drop-shadow-[0_0_8px_rgba(102,214,255,0.5)]" />
          <h2 className="text-lg font-bold text-white font-display">Authentication Required</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Please sign in to access your workspace.
          </p>
          <button
            onClick={() => setShowAuthModal(true)}
            className="inline-flex items-center justify-center rounded-xl bg-primary text-primary-foreground font-semibold px-4 py-2 text-xs hover:bg-primary/90 transition-all shadow-[0_4px_12px_rgba(14,165,233,0.25)]"
          >
            Sign In / Sign Up
          </button>
        </div>
        <AuthModal isOpen={showAuthModal} onClose={() => navigate("/")} />
      </div>
    );
  }

  return <Outlet />;
}

// The Connectors pop-up (lib/connectorsModalStore) can be opened from any
// signed-in page, so it is mounted once here. Signed-out visitors never see it.
function GlobalConnectorsModal() {
  const { user } = useAuthStore();
  return user ? <ConnectorsModal /> : null;
}

function RouteTitle() {
  const { pathname } = useLocation();
  useEffect(() => { document.title = titleFor(pathname); }, [pathname]);
  return null;
}

function RoutedErrorBoundary({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return <AppErrorBoundary resetKey={pathname}>{children}</AppErrorBoundary>;
}

export default function App() {
  return (
    <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY} afterSignOutUrl="/">
      <ThemeProvider attribute="class" defaultTheme="dark" storageKey="starox-theme">
        {/* Custom history: pretty /pmx/<workspace>/... URLs — see lib/pmxUrl.ts. */}
        <HistoryRouter history={pmxHistory as any} future={{ v7_startTransition: true, v7_relativeSplatPath: false }}>
          <ClerkAuthSync />
          <RouteTitle />
          {/* Last line of defence: a layout chunk that fails to load shows a
              recoverable message instead of a blank page. */}
          <RoutedErrorBoundary>
          <Suspense fallback={<AppLoader fullScreen={false} />}>
          <Routes>
            <Route
              path="/sso-callback"
              element={<AuthenticateWithRedirectCallback signInForceRedirectUrl="/" signUpForceRedirectUrl="/" />}
            />
            <Route path="/" element={<Welcome />} />

            {/* Invite links open before sign-in. */}
            <Route path="/pmx/join" element={<PmxJoinCode />} />
            <Route path="/pmx/join/:token" element={<PmxJoin />} />
            <Route path="/pmx/invite/:token" element={<PmxAcceptInvite />} />

            <Route path="/public/roadmap/:token" element={<PublicRoadmapView />} />
            <Route path="/public/portal/:token" element={<PublicPortalView />} />
            <Route path="/public/board/:token" element={<PublicBoardView />} />

            <Route element={<ProtectedRoute />}>
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/profile" element={<Profile />} />

              {/* First-run setup sits outside the layout: with no workspace yet
                  there is nothing for the sidebar to show. */}
              <Route path="/pmx/onboarding" element={<PmxOnboarding />} />

              <Route path="/pmx" element={<PmxLayout />}>
                <Route index element={<Navigate to="/pmx/ops/today" replace />} />
                <Route path="products" element={<PmxProducts />} />

                <Route path="ops" element={<OpsLayout />}>
                  <Route index element={<Navigate to="today" replace />} />
                  <Route path="today" element={<OpsToday />} />
                  <Route path="summary" element={<PmxOpsSummary />} />
                  <Route path="backlog" element={<PmxBacklog />} />
                  <Route path="board" element={<PmxExecution />} />
                  <Route path="sprints" element={<PmxSprints />} />
                  <Route path="reports" element={<PmxReports />} />
                  <Route path="dashboards" element={<PmxDashboards />} />
                  <Route path="automations" element={<PmxAutomations />} />
                  <Route path="roadmap" element={<PmxRoadmap />} />
                  <Route path="features" element={<PmxFeatures />} />
                  <Route path="insights" element={<PmxInsights />} />
                  <Route path="objectives" element={<PmxObjectives />} />
                  <Route path="development" element={<PmxDevelopment />} />
                  <Route path="timeline" element={<PmxTimeline />} />
                  <Route path="forms" element={<PmxForms />} />
                  <Route path="calendar" element={<PmxCalendar />} />
                  <Route path="team" element={<PmxTeam />} />
                  <Route path="releases" element={<PmxReleases />} />
                  <Route path="all-work" element={<PmxAllWork />} />
                </Route>

                <Route path="wire" element={<WireLayout />}>
                  <Route index element={<WireHome />} />
                  <Route path="channel/:channelId" element={<ConversationView />} />
                  <Route path="channel/:channelId/thread/:threadId" element={<ConversationView />} />
                  <Route path="dm/:conversationId" element={<ConversationView />} />
                  <Route path="group/:conversationId" element={<ConversationView />} />
                  <Route path="activity" element={<WireActivity />} />
                  <Route path="threads" element={<WireThreads />} />
                  <Route path="files" element={<WireFiles />} />
                  <Route path="meetings" element={<WireMeetings />} />
                  <Route path="saved" element={<WireSaved />} />
                </Route>

                <Route path="settings" element={<PmxSettings />} />
                <Route path="connectors" element={<Connectors />} />
              </Route>
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
          </RoutedErrorBoundary>
          <GlobalConnectorsModal />
        </HistoryRouter>
        <Toaster />
        <DialogHost />
      </ThemeProvider>
    </ClerkProvider>
  );
}
