import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, Loader2 } from "lucide-react";
import { getPmxHeaders, PMX_ROLE_LABELS, type PmxWorkspaceMember } from "@/lib/pmxStore";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

interface Summary {
  openTaskCount: number;
  currentSprintName: string | null;
}

// A lightweight profile — real, derivable data only. No presence/"Status:
// Available" field: no presence system exists in this codebase, and one
// isn't being fabricated here just to fill the panel out.
export default function MemberProfilePanel({
  projectId, member, onClose, onMessage,
}: {
  projectId: string;
  member: PmxWorkspaceMember;
  onClose: () => void;
  onMessage?: (userId: string) => void;
}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const headers = await getPmxHeaders();
        const res = await fetch(`${API_URL}/pmx/projects/${projectId}/members/${member._id}/summary`, { headers });
        const json = await res.json();
        if (!cancelled && json.success) setSummary(json.data);
      } catch {
        /* leave summary null — panel still shows identity/role */
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, member._id]);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm px-4">
        <motion.div
          initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.96, opacity: 0 }}
          className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden"
        >
          <div className="flex items-center justify-between px-4 pt-4">
            <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center text-[13px] font-semibold text-foreground overflow-hidden">
              {member.avatar ? <img src={member.avatar} alt="" className="h-full w-full object-cover" /> : member.name?.[0]?.toUpperCase() || "?"}
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="px-4 pt-2 pb-4">
            <h3 className="text-[15px] font-bold text-foreground">{member.name}</h3>
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground mt-0.5">{PMX_ROLE_LABELS[member.role] || member.role}</p>

            <div className="mt-4 space-y-3">
              {loading ? (
                <div className="py-4 flex justify-center"><Loader2 className="h-4 w-4 text-muted-foreground animate-spin" /></div>
              ) : (
                <>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">Current work</p>
                    <p className="text-[13px] text-foreground mt-0.5">{summary?.openTaskCount ?? 0} open task{summary?.openTaskCount === 1 ? "" : "s"}</p>
                  </div>
                  {summary?.currentSprintName && (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">Current sprint</p>
                      <p className="text-[13px] text-foreground mt-0.5">{summary.currentSprintName}</p>
                    </div>
                  )}
                </>
              )}
            </div>

            {onMessage && (
              <button
                onClick={() => onMessage(member.userId)}
                className="mt-5 w-full h-9 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[12.5px] font-semibold transition-colors"
              >
                Message on Wire
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
