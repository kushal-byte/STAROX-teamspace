import {
  BarChart3, Bot, CalendarDays, ClipboardList, Code2, Compass, Gauge, Globe2, Inbox, Kanban, Layers,
  LayoutDashboard, ListChecks, Milestone, Repeat, Rocket, Sun, Target, Users, type LucideIcon,
} from "lucide-react";

export type OpsToolGroup = "Do the work" | "Plan ahead" | "Listen to customers" | "See how it's going" | "Set up";

export interface OpsTool {
  name: string;
  path: string;
  icon: LucideIcon;
  group: OpsToolGroup;
  /** When you'd open it, in plain words. */
  hint: string;
  adminOnly?: boolean;
}

/** Every Ops tool, once. The tab strip, More menu, search palette and "/go" all read this. */
export const OPS_TOOLS: OpsTool[] = [
  { name: "Today", path: "today", icon: Sun, group: "Do the work", hint: "What to do next, and how you're doing" },
  { name: "Board", path: "board", icon: Kanban, group: "Do the work", hint: "Drag work from To do to Done" },
  { name: "Plan", path: "backlog", icon: ListChecks, group: "Do the work", hint: "Everything to do, sorted into sprints" },
  { name: "Calendar", path: "calendar", icon: CalendarDays, group: "Do the work", hint: "Work by due date" },
  { name: "Development", path: "development", icon: Code2, group: "Do the work", hint: "Pull requests, builds and deploys" },
  { name: "Roadmap", path: "roadmap", icon: Compass, group: "Plan ahead", hint: "What's coming now, next and later" },
  { name: "Goals", path: "objectives", icon: Target, group: "Plan ahead", hint: "What you're aiming for, in numbers" },
  { name: "Timeline", path: "timeline", icon: Milestone, group: "Plan ahead", hint: "Dates, milestones and what waits on what" },
  { name: "Features", path: "features", icon: Layers, group: "Plan ahead", hint: "Your product, broken into parts" },
  { name: "Releases", path: "releases", icon: Rocket, group: "Plan ahead", hint: "What ships together, and release notes" },
  { name: "Feedback", path: "insights", icon: Inbox, group: "Listen to customers", hint: "What customers ask for, linked to features" },
  { name: "Forms", path: "forms", icon: ClipboardList, group: "Listen to customers", hint: "Collect bugs and requests" },
  { name: "Health", path: "summary", icon: Gauge, group: "See how it's going", hint: "Late, stuck and in-progress work at a glance" },
  { name: "Sprints", path: "sprints", icon: Repeat, group: "See how it's going", hint: "Progress of each sprint" },
  { name: "Reports", path: "reports", icon: BarChart3, group: "See how it's going", hint: "Speed and progress over time" },
  { name: "Dashboards", path: "dashboards", icon: LayoutDashboard, group: "See how it's going", hint: "Build your own view of the numbers" },
  { name: "All Work", path: "all-work", icon: Globe2, group: "See how it's going", hint: "Every task across the workspace", adminOnly: true },
  { name: "Team", path: "team", icon: Users, group: "Set up", hint: "Who's on which team" },
  { name: "Automations", path: "automations", icon: Bot, group: "Set up", hint: "Let routine steps happen on their own" },
];

