import type { PmxWorkspaceMember } from "@/lib/pmxStore";
import { cn } from "@/lib/utils";

const SIZE_CLASSES = {
  xs: "h-4 w-4 text-[8px]",
  sm: "h-5 w-5 text-[9px]",
  md: "h-6 w-6 text-[10px]",
  lg: "h-8 w-8 text-[13px]",
};

const COLORS = ["bg-sky-700", "bg-emerald-700", "bg-rose-700", "bg-amber-700", "bg-teal-700", "bg-slate-600"];

/** The same person always gets the same colour. */
function colorFor(seed: string) {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

type AvatarMember = Pick<PmxWorkspaceMember, "name"> & Partial<Pick<PmxWorkspaceMember, "avatar" | "userId">>;

/** Photo when the member has one, coloured initial otherwise, and a dashed
 *  empty ring when there's no member at all (unassigned). */
export default function Avatar({ member, size = "sm", className }: { member?: AvatarMember | null; size?: keyof typeof SIZE_CLASSES; className?: string }) {
  const sizeClass = SIZE_CLASSES[size];
  if (!member) {
    return <span className={cn("rounded-full border border-dashed border-border/50 shrink-0", sizeClass, className)} />;
  }
  if (member.avatar) {
    return <img src={member.avatar} alt="" className={cn("rounded-full object-cover shrink-0", sizeClass, className)} />;
  }
  return (
    <span className={cn("rounded-full flex items-center justify-center font-semibold text-white shrink-0", colorFor(member.userId || member.name || "?"), sizeClass, className)}>
      {member.name?.[0]?.toUpperCase() || "?"}
    </span>
  );
}
