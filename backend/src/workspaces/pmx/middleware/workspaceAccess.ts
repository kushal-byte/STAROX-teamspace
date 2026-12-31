import { Response, NextFunction } from "express";
import { AuthenticatedRequest } from "../../../middleware/auth";
import { PmxWorkspaceMemberModel, PmxUnderstandingModel, PmxWorkspaceRole } from "../../../models/Pmx";
import * as PmxModels from "../../../models/Pmx";
import { slugify } from "../../../lib/slugify";

export type WorkspaceRole = PmxWorkspaceRole;

function getRoleCache(): Map<string, { at: number; role: PmxWorkspaceRole }> | undefined {
  try {
    return (PmxModels as any).memberRoleCache;
  } catch {
    return undefined;
  }
}

// Access-level ranking, used for the minRole gate (member/admin/owner
// routes). Every named role besides owner/admin (member, product_manager,
// engineering, designer, qa, marketing, sales, support, viewer) ranks
// alongside plain "member" here — they all have *access* to the workspace.
// Whether a role can *write* is a separate axis, see canWrite() below —
// deliberately not folded into this rank, since "viewer" needs the same
// access rank as everyone else but zero write permission.
const RANK: Record<WorkspaceRole, number> = {
  member: 0, product_manager: 0, engineering: 0, designer: 0, qa: 0,
  marketing: 0, sales: 0, support: 0, viewer: 0,
  admin: 1, owner: 2,
};

export interface WorkspaceScopedRequest extends AuthenticatedRequest {
  workspaceRole?: WorkspaceRole;
}

// A page load fires ~10 workspace requests at once; they share one lookup
// (in-flight de-dupe) and a found role is reused briefly. Only real roles
// are cached — "not a member" never is, so a fresh join works instantly.
// The cache is cleared on any membership write (see models/Pmx.ts).
const MEMBER_ROLE_TTL_MS = 10_000;
const memberRoleInFlight = new Map<string, Promise<WorkspaceRole | null>>();

export async function getMemberRole(projectId: string, userId: string): Promise<WorkspaceRole | null> {
  const key = `${projectId}:${userId}`;
  const cache = process.env.NODE_ENV !== "test" ? getRoleCache() : undefined;
  const hit = cache?.get(key);
  if (hit && Date.now() - hit.at < MEMBER_ROLE_TTL_MS) return hit.role;
  const pending = memberRoleInFlight.get(key);
  if (pending) return pending;

  const query: any = PmxWorkspaceMemberModel.findOne({ projectId, userId }, { role: 1 });
  const promise = typeof query?.lean === "function" ? query.lean() : Promise.resolve(query);
  const lookup = promise
    .then((row: any) => {
      const role = (row?.role as WorkspaceRole | undefined) ?? null;
      if (role && cache) {
        if (cache.size > 5000) cache.clear();
        cache.set(key, { at: Date.now(), role });
      }
      return role;
    })
    .finally(() => memberRoleInFlight.delete(key));
  memberRoleInFlight.set(key, lookup);
  return lookup;
}

// The one centrally-enforced write restriction for this pass: Viewer is
// read-only, everywhere, full stop. Every other non-owner/admin role
// (including plain "member") gets standard read-write access — per-section
// scoping between those roles is a deliberate later pass, not this one.
export function canWrite(role: WorkspaceRole | null): boolean {
  return !!role && role !== "viewer";
}

// Express middleware factory — resolves projectId from params/query/body,
// 403s unless the caller is a member of that workspace at or above minRole.
// Applied as an explicit second argument on individual route registrations
// rather than a blanket pmxRouter.use(...), since a handful of routes
// (GET/POST /projects, and the "genesis" routes POST /inputs,
// POST /idea/generate, PUT /understanding) intentionally have no membership
// row to check yet for a workspace that hasn't materialized — see their own
// inline gates.
//
// For the default member-level gate specifically: fetchAll() polls every
// list/detail route (GET /inputs, /evidence, /problems, ...) immediately
// after a brand-new client-generated projectId is set, before any source or
// idea has run ensureWorkspace and before any membership row exists. Those
// requests must behave like "nothing here yet" (empty list), not 403 — so
// a member-level gate only enforces membership once the workspace actually
// exists; a non-existent workspace passes through with no role attached.
// Admin/owner gates (rename, delete, member management) always require a
// real membership row regardless, since those operations are meaningless
// (and should just be denied) on a workspace that was never created.
export function requireWorkspaceAccess(minRole: WorkspaceRole = "member") {
  return async (req: WorkspaceScopedRequest, res: Response, next: NextFunction) => {
    try {
      let projectId =
        (req.params.projectId as string) ||
        (req.query.projectId as string) ||
        (req.body?.projectId as string);

      if (!projectId) {
        return res.status(400).json({ success: false, error: "projectId is required" });
      }

      let role = await getMemberRole(projectId, req.userId!);
      if (!role && req.userId) {
        const escaped = projectId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        let ws = await PmxUnderstandingModel.findOne({
          $or: [
            { projectId },
            { workspaceName: { $regex: new RegExp(`^${escaped}$`, "i") } },
          ],
          isDeleted: false,
        });

        if (!ws && projectId === "default") {
          const memberRow = await PmxWorkspaceMemberModel.findOne({ userId: req.userId }).sort({ joinedAt: -1 });
          if (memberRow) {
            ws = await PmxUnderstandingModel.findOne({ projectId: memberRow.projectId, isDeleted: false });
          }
        }

        // A URL workspace slug ("acme-app" for "acme.app") — only
        // matched against the caller's own workspaces.
        if (!ws && projectId !== "default") {
          const myIds = (await PmxWorkspaceMemberModel.find({ userId: req.userId }, { projectId: 1 }).lean()).map((m) => m.projectId);
          const mine = myIds.length ? await PmxUnderstandingModel.find({ projectId: { $in: myIds }, isDeleted: false }) : [];
          const wanted = projectId.toLowerCase();
          ws = mine.find((w) => slugify(w.workspaceName || "") === wanted) || null;
        }

        if (ws && ws.projectId !== projectId) {
          projectId = ws.projectId;
          if (req.params.projectId) req.params.projectId = ws.projectId;
          if (req.query.projectId) req.query.projectId = ws.projectId;
          role = await getMemberRole(projectId, req.userId);
        }
      }

      if (role) {
        if (RANK[role] < RANK[minRole]) {
          return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
        }
        if (req.method !== "GET" && !canWrite(role)) {
          return res.status(403).json({ success: false, error: "Viewers have read-only access to this workspace." });
        }
        req.workspaceRole = role;
        return next();
      }

      if (minRole === "member") {
        const exists = await PmxUnderstandingModel.exists({ projectId, isDeleted: false });
        if (!exists) return next();
      }

      return res.status(403).json({ success: false, error: "You do not have access to this workspace." });
    } catch (err) {
      next(err);
    }
  };
}
