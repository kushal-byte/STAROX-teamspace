/**
 * Everything from Ops a person can bring into a Wire chat as a card. Each part
 * follows the same access rule as its own
 * page, so the picker never lists something the person couldn't open.
 */
import type { PmxWorkspaceRole } from "../models/Pmx";
import {
  PmxDashboardModel,
  PmxExecutionTaskModel,
  PmxFeatureModel,
  PmxFormSubmissionModel,
  PmxInsightModel,
  PmxMilestoneModel,
  PmxObjectiveModel,
  PmxReleaseModel,
  PmxSprintModel,
} from "../models/Pmx";
import { WIRE_SHARED_KINDS, type WireSharedKind } from "../models/WireModel";

export type ShareableGroup = "Ops";
export interface ShareableItem {
  group: ShareableGroup;
  kind: WireSharedKind;
  refId: string;
  title: string;
  subtitle?: string;
  url: string;
  externalUrl?: string;
}

const PER_KIND = 25;
const words = (s?: string | null) => (s || "").replace(/_/g, " ");
const day = (d?: Date | string | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const line = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" · ") || undefined;
const clip = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

export async function listShareable(projectId: string, userId: string, role: PmxWorkspaceRole | null, search = ""): Promise<ShareableItem[]> {
  const q = search.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matching = (...fields: string[]) => (q ? { $and: [{ $or: fields.map((f) => ({ [f]: { $regex: q, $options: "i" } })) }] } : {});
  const live = { projectId, isDeleted: { $ne: true } };
  const recent = { updatedAt: -1 } as const;
  const find = (model: any, filter: object, fields: string): Promise<any[]> =>
    model.find(filter).select(fields).sort(recent).limit(PER_KIND).lean();

  const [tasks, sprints, features, objectives, feedback, releases, milestones, forms, dashboards] =
    await Promise.all([
      find(PmxExecutionTaskModel, { ...live, ...matching("title", "key") }, "title key priority status"),
      find(PmxSprintModel, { ...live, ...matching("name") }, "name status"),
      find(PmxFeatureModel, { projectId, status: { $ne: "archived" }, ...matching("title") }, "title status roadmapColumn"),
      find(PmxObjectiveModel, { projectId, ...matching("name") }, "name status timeframe"),
      find(PmxInsightModel, { projectId, status: { $ne: "archived" }, ...matching("title", "rawText") }, "title rawText source"),
      find(PmxReleaseModel, { ...live, ...matching("name") }, "name status releaseDate"),
      find(PmxMilestoneModel, { ...live, ...matching("name") }, "name targetDate"),
      find(PmxFormSubmissionModel, { ...live, ...matching("title") }, "title type status"),
      find(PmxDashboardModel, { projectId, $or: [{ ownerId: userId }, { isShared: true }], ...matching("name") }, "name"),
    ]);

  const item = (group: ShareableGroup, kind: WireSharedKind, refId: unknown, title: string | undefined, url: string, subtitle?: string): ShareableItem =>
    ({ group, kind, refId: String(refId), title: clip((title || "Untitled").replace(/\s+/g, " ").trim()), subtitle, url });

  return [
    ...tasks.map((t) => item("Ops", "task", t._id, t.title, t.key ? `/pmx/ops/backlog?issue=${encodeURIComponent(t.key)}` : "/pmx/ops/board", line(t.key, `${t.priority} priority`, words(t.status)))),
    ...sprints.map((s) => item("Ops", "sprint", s._id, s.name, "/pmx/ops/sprints", words(s.status))),
    ...features.map((f) => item("Ops", "feature", f._id, f.title, f.roadmapColumn ? "/pmx/ops/roadmap" : "/pmx/ops/features", line(words(f.status), f.roadmapColumn && `roadmap: ${f.roadmapColumn}`))),
    ...objectives.map((o) => item("Ops", "objective", o._id, o.name, "/pmx/ops/objectives", line(words(o.status), o.timeframe))),
    ...feedback.map((f) => item("Ops", "feedback", f._id, f.title || f.rawText, "/pmx/ops/insights", `from ${words(f.source || "manual")}`)),
    ...releases.map((r) => item("Ops", "release", r._id, r.name, "/pmx/ops/releases", line(words(r.status), day(r.releaseDate)))),
    ...milestones.map((m) => item("Ops", "milestone", m._id, m.name, `/pmx/ops/timeline?milestone=${m._id}`, m.targetDate && `due ${day(m.targetDate)}`)),
    ...forms.map((f) => item("Ops", "form", f._id, f.title, "/pmx/ops/forms", line(f.type, f.status))),
    ...dashboards.map((x) => item("Ops", "dashboard", x._id, x.name, "/pmx/ops/dashboards")),
  ];
}

/** A card from the browser, reduced to known fields; null when it isn't one of ours. */
export function cleanSharedRef(ref: any): Omit<ShareableItem, "group"> | null {
  const text = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
  const url = text(ref?.url, 500);
  if (!WIRE_SHARED_KINDS.includes(ref?.kind) || !text(ref?.title, 1) || !/^\/pmx\//.test(url)) return null;
  const externalUrl = text(ref.externalUrl, 2000);
  return {
    kind: ref.kind, refId: text(ref.refId, 100), title: text(ref.title, 300), url,
    ...(ref.subtitle ? { subtitle: text(ref.subtitle, 300) } : {}),
    ...(/^https?:\/\//i.test(externalUrl) ? { externalUrl } : {}),
  };
}
