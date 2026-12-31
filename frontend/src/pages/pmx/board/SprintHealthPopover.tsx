import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import type { PmxExecutionTask } from "@/lib/pmxStore";
import { computeSprintHealth, HEALTH_STYLES, isTaskBlocked } from "@/lib/pmxExecutionHealth";

export default function SprintHealthPopover({ tasks }: { tasks: PmxExecutionTask[] }) {
  const health = computeSprintHealth(tasks);
  const style = HEALTH_STYLES[health.status];

  const done = tasks.filter((t) => t.status === "done").length;
  const blocked = tasks.filter((t) => isTaskBlocked(t, tasks)).length;
  const inProgress = tasks.filter((t) => t.status === "in_progress").length;
  const review = tasks.filter((t) => t.status === "review").length;
  const remaining = tasks.length - done;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground hover:text-foreground transition-colors">
          <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${style.bar}`} />
          Sprint health · <span className={`font-medium ${style.text}`}>{health.status}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-3 space-y-2">
        <p className="text-[11px] font-semibold text-foreground">
          Sprint health <span className={style.text}>{health.score}% · {health.status}</span>
        </p>
        <div className="space-y-1 text-[11.5px]">
          <Row label="Completion" value={`${done} / ${tasks.length}`} />
          <Row label="Blocked" value={blocked} tone={blocked > 0 ? "text-red-400" : undefined} />
          <Row label="In progress" value={inProgress} />
          <Row label="Review" value={review} />
          <Row label="Remaining" value={remaining} />
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Row({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={`font-mono font-medium ${tone || "text-foreground"}`}>{value}</span>
    </div>
  );
}
