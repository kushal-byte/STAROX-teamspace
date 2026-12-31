import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import {
  X,
  Boxes,
  Target,
  Code2,
  Megaphone,
  Palette,
  Search,
  Workflow,
  FolderPlus,
  ArrowRight,
  ArrowLeft,
  Loader2,
  Plus,
  Mail,
  Check,
} from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";

export interface WorkspacePurposeOption {
  id: string;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const WORKSPACE_PURPOSES: WorkspacePurposeOption[] = [
  {
    id: "product_development",
    title: "Product Development",
    description: "Build and improve a digital product.",
    icon: Boxes,
  },
  {
    id: "product_management",
    title: "Product Management",
    description: "Plan, prioritize, and manage product work.",
    icon: Target,
  },
  {
    id: "software_development",
    title: "Software Development",
    description: "Build, test, and ship software.",
    icon: Code2,
  },
  {
    id: "marketing",
    title: "Marketing",
    description: "Plan campaigns, content, and growth.",
    icon: Megaphone,
  },
  {
    id: "design",
    title: "Design",
    description: "Explore and develop product experiences.",
    icon: Palette,
  },
  {
    id: "research_analysis",
    title: "Research & Analysis",
    description: "Investigate ideas, users, markets, and opportunities.",
    icon: Search,
  },
  {
    id: "operations",
    title: "Operations",
    description: "Organize internal processes and workflows.",
    icon: Workflow,
  },
  {
    id: "other",
    title: "Other",
    description: "Something else.",
    icon: FolderPlus,
  },
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface CreateWorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLimitReached?: () => void;
}

export default function CreateWorkspaceModal({
  isOpen,
  onClose,
  onLimitReached,
}: CreateWorkspaceModalProps) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { createWorkspace, sendEmailInvites, setProjectId } = usePmxStore();

  const [step, setStep] = useState<1 | 2>(1);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [selectedPurpose, setSelectedPurpose] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [inviteEmails, setInviteEmails] = useState<string[]>([]);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setDirection(1);
      setSelectedPurpose(null);
      setWorkspaceName("");
      setInviteInput("");
      setInviteEmails([]);
      setEmailError(null);
      setIsCreating(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (step === 2 && isOpen) {
      const timer = setTimeout(() => {
        nameInputRef.current?.focus();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [step, isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen || isCreating) return;
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isCreating, onClose]);

  const handleClose = () => {
    if (isCreating) return;
    onClose();
  };

  const handleContinue = () => {
    if (!selectedPurpose) return;
    setDirection(1);
    setStep(2);
  };

  const handleBack = () => {
    if (isCreating) return;
    setDirection(-1);
    setStep(1);
  };

  const addEmail = (raw: string) => {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) return;

    if (!EMAIL_REGEX.test(trimmed)) {
      setEmailError("Please enter a valid email address.");
      return;
    }

    if (inviteEmails.includes(trimmed)) {
      setEmailError("Email already added to the invite list.");
      return;
    }

    setInviteEmails((prev) => [...prev, trimmed]);
    setInviteInput("");
    setEmailError(null);
  };

  const handleAddEmailClick = () => {
    if (!inviteInput.trim()) return;
    addEmail(inviteInput);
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
      const parts = pasteData
        .split(/[\s,;]+/)
        .map((p) => p.trim().toLowerCase())
        .filter((p) => p && EMAIL_REGEX.test(p));

      if (parts.length > 0) {
        setInviteEmails((prev) => {
          const next = [...prev];
          for (const item of parts) {
            if (!next.includes(item)) next.push(item);
          }
          return next;
        });
        setInviteInput("");
        setEmailError(null);
      }
    }
  };

  const removeEmail = (emailToRemove: string) => {
    setInviteEmails((prev) => prev.filter((e) => e !== emailToRemove));
  };

  const handleCreate = async () => {
    const trimmedName = workspaceName.trim();
    if (!trimmedName || isCreating) return;

    setIsCreating(true);
    try {
      const newProjectId = await createWorkspace(trimmedName, selectedPurpose || undefined);

      if (inviteEmails.length > 0) {
        try {
          const inviteRes = await sendEmailInvites({
            emails: inviteEmails,
            role: "member",
            projectId: newProjectId,
          });
          if (inviteRes && inviteRes.length > 0) {
            const failed = inviteRes.filter((r) => r.status === "invalid" || (r.status === "sent" && r.emailSent === false));
            if (failed.length > 0) {
              toast({
                title: "Workspace created",
                description: `Created "${trimmedName}", but ${failed.length} invitation${
                  failed.length > 1 ? "s" : ""
                } could not be sent. You can invite team members anytime from Settings.`,
              });
            } else {
              toast({
                title: "Workspace created",
                description: `Created "${trimmedName}" and sent ${inviteEmails.length} invitation${
                  inviteEmails.length > 1 ? "s" : ""
                }.`,
              });
            }
          }
        } catch (inviteErr) {
          console.error("Failed to send invitations on workspace creation", inviteErr);
          toast({
            title: "Workspace created",
            description: "Workspace was created, but invitations could not be sent. You can invite teammates from Settings anytime.",
          });
        }
      } else {
        toast({
          title: "Workspace created",
          description: `"${trimmedName}" is ready.`,
        });
      }

      setProjectId(newProjectId);
      handleClose();
      navigate("/pmx/ops/today");
    } catch (err: any) {
      console.error(err);
      const errMsg = err?.message || "";
      if (errMsg.includes("WORKSPACE_LIMIT") || errMsg.toLowerCase().includes("workspace limit")) {
        handleClose();
        if (onLimitReached) {
          onLimitReached();
        } else {
          toast({
            variant: "destructive",
            title: "Workspace limit reached",
            description: "You have reached the workspace limit set for this server.",
          });
        }
      } else {
        toast({
          variant: "destructive",
          title: "Couldn't create workspace",
          description: errMsg || "An unexpected error occurred. Please try again.",
        });
      }
    } finally {
      setIsCreating(false);
    }
  };

  const selectedPurposeObj = WORKSPACE_PURPOSES.find((p) => p.id === selectedPurpose);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="w-full max-w-xl rounded-2xl border border-border/80 bg-card text-card-foreground shadow-2xl relative overflow-hidden my-auto"
          >
            {/* Header Close button */}
            <button
              onClick={handleClose}
              disabled={isCreating}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50 z-20"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Step Content */}
            <div className="p-6 sm:p-7">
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
                    {/* Header */}
                    <div className="pr-6 mb-5">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-400 bg-sky-500/10 border border-sky-500/20 px-2.5 py-0.5 rounded-full tracking-wide mb-2.5">
                        Step 1 of 2
                      </div>
                      <h2 className="text-xl font-bold tracking-tight text-foreground">
                        What will you use this workspace for?
                      </h2>
                      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                        Choose what you're working on so we can tailor your workspace experience.
                      </p>
                    </div>

                    {/* Purpose Options Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-6 max-h-[360px] overflow-y-auto pr-0.5 select-none">
                      {WORKSPACE_PURPOSES.map((option) => {
                        const isSelected = selectedPurpose === option.id;
                        const Icon = option.icon;
                        return (
                          <div
                            key={option.id}
                            onClick={() => setSelectedPurpose(option.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedPurpose(option.id);
                              }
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
                                <p
                                  className={`text-xs font-semibold leading-tight transition-colors ${
                                    isSelected ? "text-foreground font-bold" : "text-foreground"
                                  }`}
                                >
                                  {option.title}
                                </p>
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

                    {/* Step 1 Actions */}
                    <div className="flex items-center justify-between gap-3 pt-3 border-t border-border/40">
                      <button
                        type="button"
                        onClick={handleClose}
                        className="rounded-xl border border-border/60 bg-muted/40 hover:bg-muted hover:border-border px-4 py-2.5 text-xs font-semibold text-foreground transition-colors"
                      >
                        Cancel
                      </button>

                      <button
                        type="button"
                        onClick={handleContinue}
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
                    {/* Header */}
                    <div className="pr-6 mb-5">
                      <div className="flex items-center gap-2 mb-2.5">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-400 bg-sky-500/10 border border-sky-500/20 px-2.5 py-0.5 rounded-full tracking-wide">
                          Step 2 of 2
                        </span>
                        {selectedPurposeObj && (
                          <button
                            type="button"
                            onClick={handleBack}
                            disabled={isCreating}
                            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-sky-400 transition-colors bg-muted/40 border border-border/50 px-2 py-0.5 rounded-md"
                            title="Change purpose"
                          >
                            <span>{selectedPurposeObj.title}</span>
                            <span className="text-[10px] underline opacity-80">Change</span>
                          </button>
                        )}
                      </div>
                      <h2 className="text-xl font-bold tracking-tight text-foreground">
                        Set up your workspace
                      </h2>
                      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                        Give your workspace a name and invite your team if you're ready.
                      </p>
                    </div>

                    {/* Form Fields */}
                    <div className="space-y-4 mb-6">
                      {/* Workspace Name Input */}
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
                            if (e.key === "Enter" && workspaceName.trim() && !isCreating) {
                              e.preventDefault();
                              handleCreate();
                            }
                          }}
                          disabled={isCreating}
                          placeholder="e.g. Acme, My Startup, Project Atlas"
                          className="w-full bg-card/60 border border-border focus:border-sky-500 focus:ring-1 focus:ring-sky-500/30 rounded-xl py-2.5 px-3.5 text-xs text-foreground focus:outline-none placeholder:text-muted-foreground disabled:opacity-50 transition-all"
                        />
                      </div>


                      {/* Team Invitations */}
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
                              onChange={(e) => {
                                setInviteInput(e.target.value);
                                if (emailError) setEmailError(null);
                              }}
                              onKeyDown={handleInviteKeyDown}
                              onPaste={handleInvitePaste}
                              disabled={isCreating}
                              placeholder="colleague@example.com"
                              className="w-full bg-card/60 border border-border focus:border-sky-500 focus:ring-1 focus:ring-sky-500/30 rounded-xl py-2 pl-9 pr-3 text-xs text-foreground focus:outline-none placeholder:text-muted-foreground disabled:opacity-50 transition-all"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={handleAddEmailClick}
                            disabled={!inviteInput.trim() || isCreating}
                            className="inline-flex items-center justify-center gap-1 rounded-xl border border-border bg-muted/60 hover:bg-muted px-3 py-2 text-xs font-semibold text-foreground transition-all disabled:opacity-40 disabled:pointer-events-none"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add
                          </button>
                        </div>

                        {emailError && (
                          <p className="text-[11px] text-red-400 mt-1.5">{emailError}</p>
                        )}

                        <p className="text-[11px] text-muted-foreground mt-1.5">
                          Press Enter or comma to add multiple teammates. They will receive an invitation email.
                        </p>

                        {/* Email Chips List */}
                        {inviteEmails.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-3 max-h-24 overflow-y-auto p-1 bg-muted/20 border border-border/40 rounded-xl">
                            {inviteEmails.map((email) => (
                              <span
                                key={email}
                                className="inline-flex items-center gap-1.5 bg-card/80 border border-border text-foreground px-2.5 py-1 rounded-lg text-xs"
                              >
                                <span className="truncate max-w-[200px]">{email}</span>
                                <button
                                  type="button"
                                  onClick={() => removeEmail(email)}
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

                    {/* Step 2 Actions */}
                    <div className="flex items-center justify-between gap-3 pt-3 border-t border-border/40">
                      <button
                        type="button"
                        onClick={handleBack}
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
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
