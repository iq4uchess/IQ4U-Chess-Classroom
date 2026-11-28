// L1 bounded in-memory cache for Admin page frequently-accessed data.
//
// Design principles:
// - Bounded memory usage (LRU eviction when over maxEntries).
// - Per-entry-type TTL with absolute expiry timestamps.
// - Stable cache keys incorporating the authenticated user UID (partitioning).
// - Promise deduplication: concurrent callers for the same key share one fetch.
// - No cross-user data contamination (userId embedded in every cache key).
// - RTDB/backend remains authoritative: cache is advisory, never a grant.
//
// Safe-to-cache categories:
//   authorization  - roles/accountStatus from authorization/users/{uid} (advisory only)
//   history        - normalized move history results (deterministic from raw input)
//   puzzleStats    - derived puzzle statistics per student
//
// Never cache: auth tokens, credentials, session membership as grant,
// live board state as authoritative, sensitive account lifecycle as authoritative.

const DEFAULT_MAX_ENTRIES = 256;
const DEFAULT_TTL_MS = 30000; // 30 seconds default
const AUTH_TTL_MS = 60000;    // 1 minute for authorization (security-sensitive)
const HISTORY_TTL_MS = 120000; // 2 minutes for history (changes on moves)
const PUZZLE_TTL_MS = 300000;  // 5 minutes for puzzle stats (changes infrequently)

const ttlForCategory = (category) => {
  switch (category) {
    case "authorization": return AUTH_TTL_MS;
    case "history": return HISTORY_TTL_MS;
    case "puzzleStats": return PUZZLE_TTL_MS;
    default: return DEFAULT_TTL_MS;
  }
};

const stableKey = (userId, category, key) => {
  if (!userId || !category || !key) throw new Error("cacheKey requires userId, category, key");
  return `${userId}|${category}|${key}`;
};

class CacheEntry {
  constructor(value, ttlMs) {
    this.value = value;
    this.expiry = Date.now() + ttlMs;
    this.createdAt = Date.now();
    this.hits = 0;
  }
  isExpired() {
    return Date.now() >= this.expiry;
  }
  touch() {
    this.hits += 1;
    this.expiry = Date.now() + ttlForCategory(this._category);
  }
}

export class AdminL1Cache {
  constructor({ maxEntries = DEFAULT_MAX_ENTRIES } = {}) {
    this.maxEntries = Math.max(1, Math.min(4096, Number(maxEntries) || DEFAULT_MAX_ENTRIES));
    // Map of cacheKey -> CacheEntry. Insertion order = LRU order.
    this.map = new Map();
    // In-flight promise deduplication: cacheKey -> Promise
    this.pending = new Map();
    this.stats = { hits: 0, misses: 0, evictions: 0, dedupes: 0, sets: 0 };
  }

  _evictIfNeeded() {
    while (this.map.size > this.maxEntries) {
      const firstKey = this.map.keys().next().value;
      this.map.delete(firstKey);
      this.stats.evictions += 1;
    }
  }

  get(userId, category, key) {
    const cacheKey = stableKey(userId, category, key);
    const entry = this.map.get(cacheKey);
    if (!entry || entry.isExpired()) {
      if (entry) this.map.delete(cacheKey);
      this.stats.misses += 1;
      return null;
    }
    // Move to end (most recently used).
    this.map.delete(cacheKey);
    this.map.set(cacheKey, entry);
    this.stats.hits += 1;
    return entry.value;
  }

  set(userId, category, key, value, ttlMsOverride) {
    const cacheKey = stableKey(userId, category, key);
    const entry = new CacheEntry(value, ttlMsOverride !== undefined ? ttlMsOverride : ttlForCategory(category));
    entry._category = category;
    // If key exists, delete and re-insert to mark as most recently used.
    if (this.map.has(cacheKey)) this.map.delete(cacheKey);
    this.map.set(cacheKey, entry);
    this._evictIfNeeded();
    this.stats.sets += 1;
    return value;
  }

  has(userId, category, key) {
    const cacheKey = stableKey(userId, category, key);
    const entry = this.map.get(cacheKey);
    return !!entry && !entry.isExpired();
  }

  delete(userId, category, key) {
    const cacheKey = stableKey(userId, category, key);
    const existed = this.map.has(cacheKey);
    this.map.delete(cacheKey);
    return existed;
  }

  clearUser(userId) {
    if (!userId) return 0;
    const prefix = `${userId}|`;
    let count = 0;
    for (const k of this.map.keys()) {
      if (k.startsWith(prefix)) {
        this.map.delete(k);
        count += 1;
      }
    }
    return count;
  }

  clearAll() {
    const count = this.map.size;
    this.map.clear();
    this.pending.clear();
    return count;
  }

  /**
   * Get-or-compute with promise deduplication. If a fetch is already in flight
   * for the same key, all callers share the same promise. The result is cached
   * on success; on error the pending entry is removed so callers can retry.
   */
  async getOrCompute(userId, category, key, computeFn) {
    const cacheKey = stableKey(userId, category, key);

    // Check cache first.
    const cached = this.get(userId, category, key);
    if (cached !== null) return cached;

    // Return in-flight promise if one exists.
    if (this.pending.has(cacheKey)) {
      this.stats.dedupes += 1;
      return this.pending.get(cacheKey);
    }

    const promise = (async () => {
      try {
        const value = await computeFn();
        this.set(userId, category, key, value);
        return value;
      } finally {
        this.pending.delete(cacheKey);
      }
    })();

    this.pending.set(cacheKey, promise);
    return promise;
  }

  invalidate(userId, category, key) {
    return this.delete(userId, category, key);
  }

  getStats() {
    return { ...this.stats, mapSize: this.map.size, pendingSize: this.pending.size };
  }
}

export const adminL1Cache = new AdminL1Cache();
