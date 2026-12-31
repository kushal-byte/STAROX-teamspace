import { useState } from "react";
import { Navigate } from "react-router-dom";
import AppLoader from "@/components/AppLoader";
import AuthModal from "@/components/AuthModal";
import { useAuthStore } from "@/lib/authStore";

/** "/" — signed-in people go straight to their work, everyone else signs in. */
export default function Welcome() {
  const { user, loading } = useAuthStore();
  const [authOpen, setAuthOpen] = useState(false);

  if (loading) return <AppLoader />;
  if (user) return <Navigate to="/pmx" replace />;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6">
      <div className="max-w-md text-center">
        <img src="/assets/images/strx.png" alt="" className="mx-auto h-12 w-12 object-contain" />
        <h1 className="mt-5 text-[28px] font-semibold tracking-tight text-foreground">STAROX Teamspace</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">Plan the work in Ops and talk it through in Wire, side by side.</p>
        <button type="button" onClick={() => setAuthOpen(true)} className="mt-7 h-11 rounded-xl bg-primary px-6 text-[14px] font-medium text-primary-foreground hover:bg-primary/90">
          Sign in or create an account
        </button>
      </div>
      <AuthModal isOpen={authOpen} onClose={() => setAuthOpen(false)} />
    </main>
  );
}
