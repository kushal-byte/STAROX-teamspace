import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { ArrowRight, ArrowLeft, Loader2, Plus, Mail, Check, X } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { useAuthStore } from "@/lib/authStore";
import { useToast } from "@/components/ui/use-toast";
import { WORKSPACE_PURPOSES } from "@/components/pmx/CreateWorkspaceModal";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// First-run workspace setup. Same two questions as CreateWorkspaceModal, but
// as a full page with no layout chrome: a user with zero workspaces has
// nothing to navigate back into, so there is nothing to dismiss this to.
// PmxLayout redirects here while `workspaces` is empty; the workspace this
// creates is what gives Ops and Wire something to show.
export default function PmxOnboarding() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { createWorkspace, sendEmailInvites, setProjectId, workspaces, workspacesLoading, fetchWorkspaces } = usePmxStore();
  const { user } = useAuthStore();
  const firstName = user?.displayName?.split(" ")[0] || "";

  const [step, setStep] = useState<1 | 2>(1);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [selectedPurpose, setSelectedPurpose] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [inviteEmails, setInviteEmails] = useState<string[]>([]);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { fetchWorkspaces(); }, [fetchWorkspaces]);

  // Landed here with workspaces after all (invite accepted elsewhere, or a
  // direct visit) — onboarding has nothing left to ask.
  useEffect(() => {
    if (!workspacesLoading && workspaces.length > 0 && !isCreating) {
      navigate("/pmx/ops/today", { replace: true });
    }
  }, [workspaces, workspacesLoading, isCreating, navigate]);

  useEffect(() => {
    if (step === 2) {
      const timer = setTimeout(() => nameInputRef.current?.focus(), 100);
      return () => clearTimeout(timer);
    }
  }, [step]);

  const addEmail = (raw: string) => {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) return;
    if (!EMAIL_REGEX.test(trimmed)) { setEmailError("Please enter a valid email address."); return; }
    if (inviteEmails.includes(trimmed)) { setEmailError("Email already added to the invite list."); return; }
    setInviteEmails((prev) => [...prev, trimmed]);
    setInviteInput("");
    setEmailError(null);
  };

  const handleInviteKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || e.key === " ") {
      e.preventDefault();
      addEmail(inviteInput);
    }
  };

  const handleInvitePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasteData = e.clipboardData.getData("text");
    if (pasteData.includes(",") || pasteData.includes("\n") || pasteData.includes(" ")) {
      e.preventDefault();
      const parts = pasteData.split(/[\s,;]+/).map((p) => p.trim().toLowerCase()).filter((p) => p && EMAIL_REGEX.test(p));
      if (parts.length > 0) {
        setInviteEmails((prev) => {
          const next = [...prev];
          for (const item of parts) if (!next.includes(item)) next.push(item);
          return next;
        });
        setInviteInput("");
        setEmailError(null);
      }
    }
  };

  const handleCreate = async () => {
    const trimmedName = workspaceName.trim();
    if (!trimmedName || isCreating) return;
    setIsCreating(true);
    try {
      const newProjectId = await createWorkspace(trimmedName, selectedPurpose || undefined);
      if (inviteEmails.length > 0) {
        try {
          await sendEmailInvites({ emails: inviteEmails, role: "member", projectId: newProjectId });
        } catch (inviteErr) {
          console.error("Failed to send invitations during onboarding", inviteErr);
          toast({
            title: "Workspace created",
            description: "Invitations could not be sent. You can invite teammates from Settings anytime.",
          });
        }
      }
      setProjectId(newProjectId);
      navigate("/pmx/ops/today", { replace: true });
    } catch (err: any) {
      console.error(err);
      toast({
        variant: "destructive",
        title: "Couldn't create workspace",
        description: err?.message || "An unexpected error occurred. Please try again.",
      });
      setIsCreating(false);
    }
  };

  const selectedPurposeObj = WORKSPACE_PURPOSES.find((p) => p.id === selectedPurpose);

  return (
    <div className="min-h-dvh w-full bg-background flex flex-col items-center px-5 py-12 sm:py-16">
      <div
        aria-hidden
        className="pointer-events-none fixed top-0 left-0 right-0 h-64 -z-0"
        style={{ background: "radial-gradient(ellipse 90% 100% at 50% 0%, rgba(56,189,248,0.10) 0%, transparent 70%)" }}
      />

      <div className="relative z-10 w-full max-w-xl">
        {/* Brand + greeting */}
        <div className="flex flex-col items-center text-center mb-8">
          <img src="/assets/images/strx.png" alt="" className="h-9 w-9 object-contain mb-4" />
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-foreground leading-tight">
            {firstName ? `Welcome, ${firstName}.` : "Welcome to STAROX."}
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1.5 leading-relaxed max-w-sm">
            Set up your first workspace. Tasks, plans and team chat all live inside it.
          </p>
        </div>

        {/* Step dots */}
        <div className="flex items-center justify-center gap-2 mb-6">
          {[1, 2].map((n) => (
            <span
              key={n}
              className={`h-1.5 rounded-full transition-all duration-200 ${step === n ? "w-7 bg-sky-400" : "w-1.5 bg-border"}`}
            />
          ))}
        </div>

        <motion.div
          layout
          transition={{ layout: { duration: 0.22, ease: [0.22, 1, 0.36, 1] } }}
          className="rounded-2xl border border-border/70 bg-card/60 backdrop-blur-md shadow-xl p-6 sm:p-7 overflow-hidden"
        >
          <AnimatePresence mode="wait" initial={false}>
            {step === 1 && (
              <motion.div
                key="step-1"
                initial={{ opacity: 0, x: direction === 1 ? -16 : 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: direction === 1 ? -16 : 16 }}
                transition={{ duration: 0.18, ease: "easeInOut" }}
                className="flex flex-col"
              >
                <div className="mb-5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-400 bg-sky-500/10 border border-sky-500/20 px-2.5 py-0.5 rounded-full tracking-wide mb-2.5">
                    Step 1 of 2
                  </span>
                  <h2 className="text-xl font-bold tracking-tight text-foreground">
                    What will you use this workspace for?
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    Choose what you're working on so we can tailor your workspace experience.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-6 select-none">
                  {WORKSPACE_PURPOSES.map((option) => {
                    const isSelected = selectedPurpose === option.id;
                    const Icon = option.icon;
                    return (
                      <div
                        key={option.id}
                        onClick={() => setSelectedPurpose(option.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedPurpose(option.id); }
                        }}
                        tabIndex={0}
                        role="button"
                        aria-pressed={isSelected}
                        className={`group relative flex items-start gap-3 rounded-xl border p-3.5 text-left cursor-pointer transition-all duration-150 outline-none focus-visible:ring-1 focus-visible:ring-sky-500 ${
                          isSelected
                            ? "border-sky-500/60 bg-sky-500/[0.08] shadow-[0_0_0_1px_rgba(56,189,248,0.25)]"
                            : "border-border/60 bg-card/40 hover:border-border hover:bg-muted/30"
                        }`}
                      >
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                            isSelected
                              ? "bg-sky-500/20 border-sky-500/35 text-sky-400"
                              : "bg-muted/60 border-border/60 text-muted-foreground group-hover:text-foreground"
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <p className="text-xs font-semibold leading-tight text-foreground">{option.title}</p>
                            {isSelected && (
                              <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-sky-500 text-black">
                                <Check className="h-2.5 w-2.5 stroke-[3]" />
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5 leading-normal line-clamp-2">
                            {option.description}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-end pt-3 border-t border-border/40">
                  <button
                    type="button"
                    onClick={() => { setDirection(1); setStep(2); }}
                    disabled={!selectedPurpose}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 px-5 py-2.5 text-xs font-semibold text-primary-foreground transition-all duration-200 shadow-[0_2px_12px_rgba(56,189,248,0.22)] disabled:opacity-45 disabled:pointer-events-none disabled:shadow-none"
                  >
                    Continue
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="step-2"
                initial={{ opacity: 0, x: direction === 1 ? 16 : -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: direction === 1 ? 16 : -16 }}
                transition={{ duration: 0.18, ease: "easeInOut" }}
                className="flex flex-col"
              >
                <div className="mb-5">
                  <div className="flex items-center gap-2 mb-2.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-400 bg-sky-500/10 border border-sky-500/20 px-2.5 py-0.5 rounded-full tracking-wide">
                      Step 2 of 2
                    </span>
                    {selectedPurposeObj && (
                      <button
                        type="button"
                        onClick={() => { if (!isCreating) { setDirection(-1); setStep(1); } }}
                        disabled={isCreating}
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-sky-400 transition-colors bg-muted/40 border border-border/50 px-2 py-0.5 rounded-md"
                        title="Change purpose"
                      >
                        <span>{selectedPurposeObj.title}</span>
                        <span className="text-[10px] underline opacity-80">Change</span>
                      </button>
                    )}
                  </div>
                  <h2 className="text-xl font-bold tracking-tight text-foreground">Name your workspace</h2>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    Give it a name and invite your team if you're ready.
                  </p>
                </div>

                <div className="space-y-4 mb-6">
                  <div>
                    <label className="block text-xs font-semibold text-foreground mb-1.5">
                      Workspace name <span className="text-sky-400">*</span>
                    </label>
                    <input
                      ref={nameInputRef}
                      type="text"
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && workspaceName.trim() && !isCreating) { e.preventDefault(); handleCreate(); }
                      }}
                      disabled={isCreating}
                      placeholder="e.g. Acme, My Startup, Project Atlas"
                      className="w-full bg-card/60 border border-border focus:border-sky-500 focus:ring-1 focus:ring-sky-500/30 rounded-xl py-2.5 px-3.5 text-xs text-foreground focus:outline-none placeholder:text-muted-foreground disabled:opacity-50 transition-all"
                    />
                  </div>


                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-foreground">
                        Invite teammates <span className="text-muted-foreground font-normal">(optional)</span>
                      </label>
                      {inviteEmails.length > 0 && (
                        <span className="text-[11px] text-sky-400 font-medium">
                          {inviteEmails.length} invite{inviteEmails.length === 1 ? "" : "s"}
                        </span>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                        <input
                          type="email"
                          value={inviteInput}
                          onChange={(e) => { setInviteInput(e.target.value); if (emailError) setEmailError(null); }}
                          onKeyDown={handleInviteKeyDown}
                          onPaste={handleInvitePaste}
                          disabled={isCreating}
                          placeholder="colleague@example.com"
                          className="w-full bg-card/60 border border-border focus:border-sky-500 focus:ring-1 focus:ring-sky-500/30 rounded-xl py-2 pl-9 pr-3 text-xs text-foreground focus:outline-none placeholder:text-muted-foreground disabled:opacity-50 transition-all"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => { if (inviteInput.trim()) addEmail(inviteInput); }}
                        disabled={!inviteInput.trim() || isCreating}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-border bg-muted/60 hover:bg-muted px-3 py-2 text-xs font-semibold text-foreground transition-all disabled:opacity-40 disabled:pointer-events-none"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </button>
                    </div>

                    {emailError && <p className="text-[11px] text-red-400 mt-1.5">{emailError}</p>}

                    <p className="text-[11px] text-muted-foreground mt-1.5">
                      Press Enter or comma to add multiple teammates. They will receive an invitation email.
                    </p>

                    {inviteEmails.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-3 max-h-24 overflow-y-auto overscroll-contain p-1 bg-muted/20 border border-border/40 rounded-xl">
                        {inviteEmails.map((email) => (
                          <span
                            key={email}
                            className="inline-flex items-center gap-1.5 bg-card/80 border border-border text-foreground px-2.5 py-1 rounded-lg text-xs"
                          >
                            <span className="truncate max-w-[200px]">{email}</span>
                            <button
                              type="button"
                              onClick={() => setInviteEmails((prev) => prev.filter((e) => e !== email))}
                              disabled={isCreating}
                              className="text-muted-foreground hover:text-foreground rounded p-0.5"
                              title="Remove"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 border-t border-border/40">
                  <button
                    type="button"
                    onClick={() => { if (!isCreating) { setDirection(-1); setStep(1); } }}
                    disabled={isCreating}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border/60 bg-muted/40 hover:bg-muted hover:border-border px-4 py-2.5 text-xs font-semibold text-foreground transition-colors disabled:opacity-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleCreate}
                    disabled={!workspaceName.trim() || isCreating}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary/90 px-5 py-2.5 text-xs font-semibold text-primary-foreground transition-all duration-200 shadow-[0_2px_12px_rgba(56,189,248,0.22)] disabled:opacity-45 disabled:pointer-events-none disabled:shadow-none"
                  >
                    {isCreating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Creating workspace…
                      </>
                    ) : (
                      <>
                        Create Workspace
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Joining someone else's workspace instead */}
        <p className="text-center text-[11.5px] text-muted-foreground mt-5">
          Have an invite code?{" "}
          <button
            onClick={() => navigate("/pmx/join")}
            className="text-sky-400 hover:text-sky-300 font-medium transition-colors"
          >
            Join an existing workspace
          </button>
        </p>
      </div>
    </div>
  );
}
