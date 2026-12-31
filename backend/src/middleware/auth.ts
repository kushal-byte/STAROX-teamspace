import { Request, Response, NextFunction } from 'express';
import { createClerkClient, verifyToken } from '@clerk/backend';
import UserModel from '../models/User.js';

type UserDoc = Awaited<ReturnType<typeof UserModel.findOne>>;

const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });

// authMiddleware used to call clerk.users.getUser() — a real network call to
// Clerk's own REST API — on EVERY authenticated request, unconditionally.
// Clerk's backend API has its own rate limit; a normal page load firing
// several parallel requests (which this app deliberately does more of after
// the Wire performance pass) was enough to trip it, and once tripped every
// request in the burst 401'd, since each one independently re-tried the
// same call. Profile fields (name/avatar/email) don't need to be this
// fresh — this cache makes the expensive Clerk lookup happen at most once
// per user per interval, and inFlightSync de-dupes a burst of concurrent
// requests for the same not-yet-cached user down to a single Clerk call
// instead of one per request.
const lastProfileSyncAt = new Map<string, number>();
const inFlightSync = new Map<string, Promise<NonNullable<UserDoc>>>();
const PROFILE_SYNC_INTERVAL_MS = 10 * 60 * 1000;

// clerkId -> the two fields authMiddleware attaches. Short TTL so an admin
// role change applies within a minute.
const AUTH_USER_CACHE_MS = 60 * 1000;
const authUserCache = new Map<string, { at: number; role: string; mongoUserId: string }>();

async function syncUserFromClerk(clerkUserId: string, existingUser: UserDoc): Promise<NonNullable<UserDoc>> {
  const clerkUser = await clerk.users.getUser(clerkUserId);
  const email = clerkUser.emailAddresses[0]?.emailAddress || '';
  const username = clerkUser.username || email.split('@')[0] || `user_${clerkUserId.substring(5, 12)}`;
  const firstName = clerkUser.firstName || '';
  const lastName = clerkUser.lastName || '';
  const avatar = clerkUser.imageUrl || '';

  // If still not found by clerkId, search by email
  if (!existingUser && email) {
    existingUser = await UserModel.findOne({ email });
  }

  if (!existingUser) {
    console.log('[Clerk Sync] Auto-creating user in MongoDB:', clerkUserId);
    existingUser = await UserModel.create({
      clerkId: clerkUserId,
      email,
      username,
      firstName,
      lastName,
      avatar,
      role: 'user'
    });
    console.log('[Clerk Sync] Created user successfully:', existingUser._id);
    return existingUser;
  }

  let hasChanges = false;
  if (existingUser.clerkId !== clerkUserId) { existingUser.clerkId = clerkUserId; hasChanges = true; }
  if (email && existingUser.email !== email) { existingUser.email = email; hasChanges = true; }
  if (username && existingUser.username !== username) { existingUser.username = username; hasChanges = true; }
  if (firstName && existingUser.firstName !== firstName) { existingUser.firstName = firstName; hasChanges = true; }
  if (lastName && existingUser.lastName !== lastName) { existingUser.lastName = lastName; hasChanges = true; }
  if (avatar && existingUser.avatar !== avatar) { existingUser.avatar = avatar; hasChanges = true; }

  if (hasChanges) {
    console.log('[Clerk Sync] Syncing user profile updates:', clerkUserId);
    await existingUser.save();
  }
  return existingUser;
}

// Only one Clerk sync in flight per user at a time — concurrent requests
// for the same user share the same promise instead of each firing their
// own Clerk API call.
function getOrSyncUser(clerkUserId: string, existingUser: UserDoc): Promise<NonNullable<UserDoc>> {
  const inFlight = inFlightSync.get(clerkUserId);
  if (inFlight) return inFlight;

  const promise = syncUserFromClerk(clerkUserId, existingUser).finally(() => {
    inFlightSync.delete(clerkUserId);
  });
  inFlightSync.set(clerkUserId, promise);
  lastProfileSyncAt.set(clerkUserId, Date.now());
  return promise;
}

export interface AuthenticatedRequest extends Request {
  userId?: string;
  userRole?: string;
  mongoUserId?: string; // Storing MongoDB document ObjectId string
}

export const authMiddleware = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    if (process.env.NODE_ENV === "test" && req.userId) {
      const existingUser = await UserModel.findOne({ clerkId: req.userId });
      if (existingUser) {
        req.userRole = existingUser.role;
        req.mongoUserId = (existingUser._id as any).toString();
      }
      return next();
    }
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, error: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];

    // Verify Clerk Token. clockSkewInMs widens Clerk's own default (5000ms —
    // see @clerk/backend's DEFAULT_CLOCK_SKEW_IN_MS) to 10000ms: dev/hosting
    // machines can drift a few seconds from Clerk's issuing clock, which
    // otherwise intermittently fails the iat/exp/nbf checks below with
    // "issued at date claim (iat) is in the future" even for a genuinely
    // valid, freshly-issued token. This does not disable or loosen claim
    // verification itself — exp/nbf/iat are still fully checked, just with
    // a slightly wider, officially-supported tolerance window instead of
    // Clerk's default, which this codebase's observed drift (5-7s) sits
    // right at the edge of.
    const verifiedToken = await verifyToken(token, { secretKey: process.env.CLERK_SECRET_KEY, clockSkewInMs: 10_000 });
    const clerkUserId = verifiedToken.sub;

    if (!clerkUserId) {
      return res.status(401).json({ success: false, error: 'Invalid token claims' });
    }

    req.userId = clerkUserId;

    const lastSynced = lastProfileSyncAt.get(clerkUserId) || 0;

    // A page load sends ~10 authenticated requests at once; reuse the
    // role/_id from a recent lookup instead of a Mongo round trip each.
    const cached = authUserCache.get(clerkUserId);
    if (cached && Date.now() - cached.at < AUTH_USER_CACHE_MS && Date.now() - lastSynced <= PROFILE_SYNC_INTERVAL_MS) {
      req.userRole = cached.role;
      req.mongoUserId = cached.mongoUserId;
      return next();
    }

    let existingUser = await UserModel.findOne({ clerkId: clerkUserId });
    const needsSync = !existingUser || Date.now() - lastSynced > PROFILE_SYNC_INTERVAL_MS;

    if (needsSync) {
      try {
        existingUser = await getOrSyncUser(clerkUserId, existingUser);
      } catch (syncErr) {
        // A Clerk API hiccup (rate limit, transient network error) for an
        // already-known user must not take the request down — fall back to
        // the existing Mongo row and retry the sync on the next request
        // past the interval. Only a genuinely new user (no local row yet)
        // can't be authenticated without this call, so that case still
        // propagates to the outer catch below.
        if (!existingUser) throw syncErr;
        console.error('[Auth Middleware] Clerk profile sync failed, continuing with cached profile:', syncErr);
      }
    }

    if (!existingUser) {
      return res.status(401).json({ success: false, error: 'Authentication failed' });
    }

    req.userRole = existingUser.role;
    req.mongoUserId = (existingUser._id as any).toString();
    if (authUserCache.size > 10_000) authUserCache.clear();
    authUserCache.set(clerkUserId, { at: Date.now(), role: existingUser.role, mongoUserId: req.mongoUserId! });

    next();
  } catch (error) {
    // An expired token is routine (a background tab sent a stale one; the
    // client retries with a fresh token), so one short line, no stack.
    if ((error as any)?.reason === 'token-expired') {
      console.warn(`[Auth Middleware] Expired token: ${req.method} ${req.originalUrl}`);
    } else {
      console.error('[Auth Middleware] Verification failed:', error);
    }
    return res.status(401).json({ success: false, error: 'Authentication failed' });
  }
};

export const optionalAuth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      // Same widened tolerance as authMiddleware above — see the comment there.
      const verifiedToken = await verifyToken(token, { secretKey: process.env.CLERK_SECRET_KEY, clockSkewInMs: 10_000 });
      const clerkUserId = verifiedToken.sub;

      if (clerkUserId) {
        req.userId = clerkUserId;

        // Find MongoDB user
        const existingUser = await UserModel.findOne({ clerkId: clerkUserId });
        if (existingUser) {
          req.userRole = existingUser.role;
          req.mongoUserId = (existingUser._id as any).toString();
        }
      }
    }

    next();
  } catch (error) {
    next();
  }
};
