import { Response, NextFunction } from "express";
import { AuthenticatedRequest } from "../middleware/auth";
import { broadcastToProject } from "./wireHub";

// Live sync for the rest of PMX (Ops, Board, Sprints, Timeline, Team...).
// Before this, only Wire pushed anything over the socket — every other
// screen fetched once on mount, so a teammate's edit never showed up until
// a reload. Rather than hand-adding a broadcast to ~100 mutation handlers,
// this wraps res.json once: any successful non-GET response on the router
// emits a lightweight "pmx:changed" ping to the workspace's socket room,
// and clients refetch just the affected slice.
//
// projectId resolution, in order: route params/query/body (routes gated by
// requireWorkspaceAccess), an explicit markPmxChanged() from the handler,
// then the response document's own projectId (PUT /tasks/:id and friends,
// which are keyed by entity id).

// `resource` overrides the path-derived one, for routes whose URL doesn't
// say what they changed (e.g. POST /invite-codes/accept adds a member).
export function markPmxChanged(req: AuthenticatedRequest, projectId: string | undefined | null, resource?: string) {
  if (projectId) (req as any)._pmxChangedProjectId = projectId;
  if (resource) (req as any)._pmxChangedResource = resource;
}

function resourceFromPath(path: string): string {
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "pmx") parts.shift();
  // "/projects/:projectId/<resource>/..." → <resource>
  if (parts[0] === "projects") return parts[2] || "workspace";
  return parts[0] || "workspace";
}

export function pmxLiveSync(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  // Several routers mount this; never wrap (and broadcast) twice.
  if ((res as any)._pmxLiveSyncWrapped) return next();
  (res as any)._pmxLiveSyncWrapped = true;
  const originalJson = res.json.bind(res);
  res.json = (body?: any) => {
    try {
      if (res.statusCode < 400 && body?.success !== false) {
        const projectId =
          (req.params?.projectId as string) ||
          (req.query?.projectId as string) ||
          (req.body?.projectId as string) ||
          (req as any)._pmxChangedProjectId ||
          body?.data?.projectId ||
          body?.data?.task?.projectId ||
          body?.data?.sprint?.projectId;
        if (projectId && typeof projectId === "string") {
          const entityId = (req.params?.id as string) || (typeof body?.data?._id === "string" ? body.data._id : body?.data?._id?.toString?.()) || null;
          const resource = (req as any)._pmxChangedResource || resourceFromPath(req.path);
          const event = { type: "pmx:changed", resource, entityId, actorId: req.userId || null };
          setImmediate(() => broadcastToProject(projectId, event));
        }
      }
    } catch {
      // never let sync bookkeeping break the actual response
    }
    return originalJson(body);
  };
  next();
}
