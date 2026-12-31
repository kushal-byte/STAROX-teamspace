/**
 * Plan limits — stubbed out.
 *
 * STAROX's hosted product checks a workspace's plan before it creates a
 * channel, invites a member, runs an automation and so on. This edition has no
 * plans and no billing, so every check passes. The call sites are untouched:
 * to enforce your own limits, throw `new LimitError(code, message)` here and
 * the API answers 402 with that message.
 *
 * These are usage limits only. Sign-in and workspace membership are enforced
 * separately, in middleware/auth.ts and workspaces/pmx/middleware/workspaceAccess.ts.
 */
export class LimitError extends Error {
  constructor(
    public readonly code: string,
    public readonly userMessage: string,
    public readonly meta: Record<string, unknown> = {}
  ) {
    super(userMessage);
    this.name = "LimitError";
  }
}

export async function assertCanCreateWorkspace(_ownerUserId: string): Promise<void> {}
export async function assertCanInviteMember(_projectId: string, _currentMemberCount: number): Promise<void> {}
export async function assertCanCreateWireChannel(_projectId: string, _currentChannelCount: number): Promise<void> {}

export async function canRunAutomation(_projectId: string): Promise<{ allowed: boolean; used: number; limit: number | null }> {
  return { allowed: true, used: 0, limit: null };
}

// One workspace-creating request at a time per user, so a double click can't
// create two workspaces.
const locks = new Map<string, Promise<unknown>>();
export async function runWithUserWorkspaceLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(userId) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const settled = run.catch(() => undefined);
  locks.set(userId, settled);
  try {
    return await run;
  } finally {
    if (locks.get(userId) === settled) locks.delete(userId);
  }
}
