import { useNavigate } from "react-router-dom";
import { AlertTriangle, ShieldAlert, GitPullRequest, ListChecks, Rocket, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface NeedsAttentionItem {
  type: "stale_pr" | "critical_vuln" | "unestimated" | "overdue_release";
  severity: "critical" | "high" | "medium";
  title: string;
  detail: string;
  link: string;
}

const ICON: Record<NeedsAttentionItem["type"], typeof AlertTriangle> = {
  stale_pr: GitPullRequest,
  critical_vuln: ShieldAlert,
  unestimated: ListChecks,
  overdue_release: Rocket,
};

const SEVERITY_STYLE: Record<NeedsAttentionItem["severity"], string> = {
  critical: "text-red-400 bg-red-500/10 border-red-500/20",
  high: "text-orange-400 bg-orange-500/10 border-orange-500/20",
  medium: "text-amber-400 bg-amber-500/10 border-amber-500/20",
};

export default function NeedsAttentionList({ items }: { items: NeedsAttentionItem[] }) {
  const navigate = useNavigate();

  return (
    <div className="rounded-lg border border-border/40 bg-card/10 px-4 py-3.5">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-2.5">What needs attention</p>
      {items.length === 0 ? (
        <div className="flex items-center gap-2 py-2 text-[12.5px] text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          Nothing needs attention right now.
        </div>
      ) : (
        <div className="space-y-1.5">
          {items.map((item, i) => {
            const Icon = ICON[item.type];
            return (
              <button
                key={i}
                onClick={() => navigate(item.link)}
                className="w-full flex items-start gap-2.5 text-left rounded-md px-2 py-1.5 hover:bg-muted/15 transition-colors"
              >
                <span className={cn("h-5 w-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5", SEVERITY_STYLE[item.severity])}>
                  <Icon className="h-3 w-3" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-medium text-foreground/90 truncate">{item.title}</span>
                  <span className="block text-[11px] text-muted-foreground/70 truncate">{item.detail}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
