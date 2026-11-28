// Session-aware cache manager for Admin page.
//
// Ties L1 (in-memory) and L2 (IndexedDB) caches to the authenticated user
// session lifecycle. Ensures privacy correctness:
//   - Cache is partitioned by userId (embedded in every cache key).
//   - Logout/user-switch clears all cache entries for the departing user.
//   - Account lifecycle changes (revocation, generation change) invalidate
//     cached authorization data.
//   - Cache hits are advisory only: RTDB/backend remains authoritative.
//   - Never stores auth tokens, credentials, or session membership as grant.
//   - Graceful degradation when IndexedDB is unavailable or quota-exceeded.

import { adminL1Cache } from "./adminL1Cache.js";
import { adminL2Cache } from "./adminL2Cache.js";

// Cache schema version. Increment when cache entry shape changes.
// Entries with older schema are treated as stale on read.
export const CACHE_SCHEMA_VERSION = 1;

// Category TTLs (ms). Authorization is short-lived because it is
// security-sensitive and must be re-validated against RTDB.
export const CACHE_TTL_MS = {
  authorization: 60000,   // 1 minute
  history: 120000,        // 2 minutes
  puzzleStats: 300000,    // 5 minutes
  default: 30000          // 30 seconds
};

// Track the current authenticated user for partitioning.
let currentUserId = null;
let currentAuthTime = 0; // auth time from Firebase user metadata
let currentGeneration = null; // current teaching session generation

// Listeners notified when cache is invalidated for the current user.
const invalidationListeners = new Set();

// Partitioned cache key builder. Every key includes userId so there is
// zero possibility of cross-user data contamination.
const key = (category, subKey) => {
  if (!currentUserId) return null;
  return { userId: currentUserId, category, subKey };
};

// Check if a cached authorization entry is stale relative to the current
// auth time / generation. Returns true if the entry should be rejected.
const isAuthorizationStale = (entry) => {
  if (!entry || typeof entry !== "object") return true;
  // If the account lifecycle changed (revokedAfterAuthTimeSeconds changed),
  // the cached roles are no longer trustworthy.
  const entryAuthTime = Number(entry.authTime || 0);
  if (currentAuthTime && entryAuthTime && entryAuthTime !== currentAuthTime) return true;
  // If the teaching session generation changed, cached authorization may
  // no longer apply to the current session.
  if (currentGeneration !== null && entry.generation !== undefined && entry.generation !== currentGeneration) return true;
  return false;
};

export const adminSessionCache = {
  // Initialize cache for a newly authenticated user. Must be called after
  // Firebase auth state changes (sign-in, token refresh, user switch).
  initialize({ userId, authTime, generation } = {}) {
    // If switching users, clear the previous user's cache entirely.
    if (currentUserId && currentUserId !== userId) {
      this.clearCurrentUser();
    }
    currentUserId = userId || null;
    currentAuthTime = authTime || 0;
    currentGeneration = generation || null;
  },

  // Update auth time (e.g. after token refresh). Invalidates cached
  // authorization if the auth time changed.
  updateAuthTime(authTime) {
    const prev = currentAuthTime;
    currentAuthTime = authTime || 0;
    if (prev && currentAuthTime && prev !== currentAuthTime) {
      // Auth time changed: invalidate authorization cache for current user.
      this.invalidateCategory("authorization");
    }
  },

  // Update teaching session generation. Invalidates cached authorization
  // and history tied to the old generation.
  updateGeneration(generation) {
    const prev = currentGeneration;
    currentGeneration = generation || null;
    if (prev !== null && currentGeneration !== null && prev !== currentGeneration) {
      this.invalidateCategory("authorization");
      this.invalidateCategory("history");
    }
  },

  // Get from L1 then L2. L2 result is promoted to L1.
  async get(category, subKey) {
    const k = key(category, subKey);
    if (!k || !currentUserId) return null;
    const { userId, category: cat, subKey: sk } = k;

    // L1 first (fast, no disk).
    const l1 = adminL1Cache.get(userId, cat, sk);
    if (l1 !== null) {
      // Reject stale authorization entries.
      if (cat === "authorization" && isAuthorizationStale(l1)) {
        adminL1Cache.delete(userId, cat, sk);
      } else {
        return l1;
      }
    }

    // L2 (IndexedDB, persists across reloads).
    const l2 = await adminL2Cache.get(userId, cat, sk);
    if (l2 !== null) {
      if (cat === "authorization" && isAuthorizationStale(l2)) {
        await adminL2Cache.delete(userId, cat, sk);
      } else {
        // Promote to L1.
        adminL1Cache.set(userId, cat, sk, l2);
        return l2;
      }
    }
    return null;
  },

  // Set in both L1 and L2. L2 write is fire-and-forget.
  set(category, subKey, value, ttlMsOverride) {
    const k = key(category, subKey);
    if (!k || !currentUserId) return;
    const { userId, category: cat, subKey: sk } = k;
    adminL1Cache.set(userId, cat, sk, value, ttlMsOverride);
    // L2 write is async and non-blocking.
    adminL2Cache.set(userId, cat, sk, value, ttlMsOverride).catch(() => {});
    return value;
  },

  // Invalidate a single entry.
  invalidate(category, subKey) {
    const k = key(category, subKey);
    if (!k || !currentUserId) return;
    const { userId, category: cat, subKey: sk } = k;
    adminL1Cache.delete(userId, cat, sk);
    adminL2Cache.delete(userId, cat, sk).catch(() => {});
  },

  // Invalidate all entries of a category for the current user.
  invalidateCategory(category) {
    if (!currentUserId) return;
    adminL1Cache.clearUser(currentUserId);
    adminL2Cache.clearUser(currentUserId).catch(() => {});
    invalidationListeners.forEach((fn) => { try { fn(category); } catch {} });
  },

  // Clear all cache for the current user (logout, account switch).
  clearCurrentUser() {
    if (!currentUserId) return;
    const clearedL1 = adminL1Cache.clearUser(currentUserId);
    adminL2Cache.clearUser(currentUserId).catch(() => {});
    invalidationListeners.forEach((fn) => { try { fn("all"); } catch {} });
    currentUserId = null;
    currentAuthTime = 0;
    currentGeneration = null;
    return clearedL1;
  },

  // Clear all cache for all users (emergency reset).
  clearAll() {
    adminL1Cache.clearAll();
    adminL2Cache.clearAll().catch(() => {});
    invalidationListeners.forEach((fn) => { try { fn("all"); } catch {} });
    currentUserId = null;
    currentAuthTime = 0;
    currentGeneration = null;
  },

  // Register a listener for cache invalidation events.
  onInvalidate(listener) {
    invalidationListeners.add(listener);
    return () => invalidationListeners.delete(listener);
  },

  // Get combined stats.
  getStats() {
    return {
      l1: adminL1Cache.getStats(),
      l2: adminL2Cache.getStats(),
      currentUserId,
      schemaVersion: CACHE_SCHEMA_VERSION
    };
  },

  // Expose internal caches for testing/advanced use.
  _l1: adminL1Cache,
  _l2: adminL2Cache
};

export default adminSessionCache;
