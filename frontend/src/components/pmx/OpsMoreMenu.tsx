import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Download } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { OpsTool, OpsToolGroup } from "@/lib/opsTools";
import { cn } from "@/lib/utils";

const GROUPS: OpsToolGroup[] = ["Do the work", "Plan ahead", "Listen to customers", "See how it's going", "Set up"];

/** Every tool that isn't on the tab strip, grouped by why you'd open it. */
export default function OpsMoreMenu({ tools, onImport }: { tools: OpsTool[]; onImport: () => void }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="ops-more"
          className="flex h-9 items-center gap-1 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          More <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} className="w-[min(620px,92vw)] p-4">
        <div className="gap-x-6 sm:columns-2">
          {GROUPS.map((group) => {
            const items = tools.filter((t) => t.group === group);
            if (!items.length) return null;
            return (
              <section key={group} className="mb-4 break-inside-avoid">
                <h2 className="px-2 pb-1 text-[12px] font-semibold text-muted-foreground">{group}</h2>
                {items.map((t) => (
                  <button
                    key={t.path}
                    type="button"
                    onClick={() => { setOpen(false); navigate(`/pmx/ops/${t.path}`); }}
                    className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-muted/60"
                  >
                    <t.icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <span>
                      <span className="block text-[13px] font-medium text-foreground">{t.name}</span>
                      <span className="block text-[12px] leading-snug text-muted-foreground">{t.hint}</span>
                    </span>
                  </button>
                ))}
              </section>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => { setOpen(false); onImport(); }}
          className="flex w-full items-center gap-2.5 border-t border-border/60 px-2 pt-3 text-left text-[13px] text-foreground hover:text-primary"
        >
          <Download className="h-4 w-4 text-muted-foreground" /> Bring work in from Jira, Linear, Asana, ClickUp, Monday or a CSV
        </button>
      </PopoverContent>
    </Popover>
  );
}
