import {
  ClipboardList, File as FileIcon, Inbox, Layers, LayoutDashboard, ListChecks, Milestone, Repeat, Rocket, Target, Video,
  type LucideIcon,
} from "lucide-react";

type Module = "Ops" | "Wire";

/** Icon tile colour per module, so a card's origin reads at a glance. */
const TILE: Record<Module, string> = {
  Ops: "bg-sky-500/10 text-sky-500",
  Wire: "bg-teal-500/10 text-teal-500",
};

/** How each kind of STAROX card looks in a chat and in the picker. */
const KINDS: Record<string, { icon: LucideIcon; plural: string; one: string; module: Module }> = {
  task: { icon: ListChecks, plural: "Tasks", one: "Task", module: "Ops" },
  sprint: { icon: Repeat, plural: "Sprints", one: "Sprint", module: "Ops" },
  feature: { icon: Layers, plural: "Features and roadmap", one: "Feature", module: "Ops" },
  objective: { icon: Target, plural: "Goals", one: "Goal", module: "Ops" },
  feedback: { icon: Inbox, plural: "Feedback", one: "Feedback", module: "Ops" },
  release: { icon: Rocket, plural: "Releases", one: "Release", module: "Ops" },
  milestone: { icon: Milestone, plural: "Milestones", one: "Milestone", module: "Ops" },
  form: { icon: ClipboardList, plural: "Form requests", one: "Form request", module: "Ops" },
  dashboard: { icon: LayoutDashboard, plural: "Dashboards", one: "Dashboard", module: "Ops" },
  meeting: { icon: Video, plural: "Meetings", one: "Meeting", module: "Wire" },
};

export function sharedKind(kind: string) {
  const known = KINDS[kind];
  if (!known) return { icon: FileIcon, plural: "Other", label: "STAROX", tile: "bg-muted text-muted-foreground" };
  return { icon: known.icon, plural: known.plural, label: `${known.module} ${known.one.toLowerCase()}`, tile: TILE[known.module] };
}
