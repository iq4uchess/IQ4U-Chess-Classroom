// L2 IndexedDB cache for Admin page persistence-safe data.
//
// Design principles:
// - IndexedDB only for data that benefits from persistence across page reloads.
// - Schema versioned (v1). Migration path reserved for future versions.
// - Partitioned by authenticated user UID in object store keys.
// - Never stores: auth tokens, credentials, session membership as grant,
//   active Teacher view access, sensitive account lifecycle as authoritative.
// - RTDB/backend remains authoritative: cache hit never grants access.
// - Graceful degradation: IndexedDB unavailable or quota errors are swallowed.
// - Read/write latency tracked for performance validation.
//
// Safe-to-persist categories:
//   authorization  - roles/accountStatus (advisory only; RTDB re-validated on load)
//   puzzleStats    - derived puzzle statistics per student (non-sensitive)
//   history        - historical move data (non-sensitive, replayable)

const DB_NAME = "IQ4UAdminCache";
const DB_VERSION = 1;
const STORE_NAME = "cache";

const DEFAULT_TTL_MS = 300000; // 5 minutes default for L2
const AUTH_TTL_MS = 60000;     // 1 minute for authorization (advisory only)
const HISTORY_TTL_MS = 300000; // 5 minutes for history
const PUZZLE_TTL_MS = 3600000; // 1 hour for puzzle stats

const ttlForCategoryL2 = (category) => {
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

let dbPromise = null;
let initError = null;

const openDb = () => {
  if (initError) throw initError;
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === "undefined") {
    initError = new Error("IndexedDB not available");
    throw initError;
  }
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "compositeKey" });
        store.createIndex("userId", "userId", { unique: false });
        store.createIndex("category", "category", { unique: false });
        store.createIndex("expiry", "expiry", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      initError = request.error;
      reject(request.error);
    };
    request.onblocked = () => {
      // Non-fatal: another tab has the DB open. Proceed as best-effort.
    };
  });
  return dbPromise;
};

const closeDb = (database) => {
  try { database.close(); } catch {}
};

export class AdminL2Cache {
  constructor() {
    this.available = typeof indexedDB !== "undefined";
    this.stats = { hits: 0, misses: 0, reads: 0, writes: 0, errors: 0, quotaErrors: 0 };
  }

  _isQuotaError(err) {
    if (!err) return false;
    const code = String(err.code || err.name || "");
    const msg = String(err.message || "");
    return /QuotaExceededError|QUOTA_ERR|persistent-storage|insufficient space/i.test(code + msg);
  }

  async get(userId, category, key) {
    if (!this.available) {
      this.stats.misses += 1;
      return null;
    }
    let database;
    try {
      database = await openDb();
    } catch (err) {
      this.stats.errors += 1;
      this.stats.misses += 1;
      return null;
    }
    try {
      const tx = database.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const compositeKey = stableKey(userId, category, key);
      const entry = await new Promise((resolve, reject) => {
        const req = store.get(compositeKey);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      this.stats.reads += 1;
      if (!entry) {
        this.stats.misses += 1;
        return null;
      }
      if (Date.now() >= entry.expiry) {
        // Expired: attempt deletion (best-effort).
        try {
          const delTx = database.transaction(STORE_NAME, "readwrite");
          delTx.objectStore(STORE_NAME).delete(compositeKey);
          delTx.oncomplete = () => {};
        } catch {}
        this.stats.misses += 1;
        return null;
      }
      this.stats.hits += 1;
      return entry.value;
    } catch (err) {
      this.stats.errors += 1;
      this.stats.misses += 1;
      return null;
    } finally {
      closeDb(database);
    }
  }

  async set(userId, category, key, value, ttlMsOverride) {
    if (!this.available) {
      this.stats.writes += 1;
      return;
    }
    const compositeKey = stableKey(userId, category, key);
    const entry = {
      compositeKey,
      userId,
      category,
      key,
      value,
      expiry: Date.now() + (ttlMsOverride !== undefined ? ttlMsOverride : ttlForCategoryL2(category)),
      writtenAt: Date.now()
    };
    let database;
    try {
      database = await openDb();
    } catch (err) {
      this.stats.errors += 1;
      return;
    }
    try {
      const tx = database.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      await new Promise((resolve, reject) => {
        const req = store.put(entry);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
      this.stats.writes += 1;
    } catch (err) {
      this.stats.errors += 1;
      if (this._isQuotaError(err)) this.stats.quotaErrors += 1;
    } finally {
      closeDb(database);
    }
  }

  async delete(userId, category, key) {
    if (!this.available) return;
    const compositeKey = stableKey(userId, category, key);
    let database;
    try {
      database = await openDb();
    } catch (err) {
      this.stats.errors += 1;
      return;
    }
    try {
      const tx = database.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      await new Promise((resolve, reject) => {
        const req = store.delete(compositeKey);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      this.stats.errors += 1;
    } finally {
      closeDb(database);
    }
  }

  async clearUser(userId) {
    if (!this.available || !userId) return 0;
    let database;
    try {
      database = await openDb();
    } catch (err) {
      this.stats.errors += 1;
      return 0;
    }
    let count = 0;
    try {
      const tx = database.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const index = store.index("userId");
      const keys = await new Promise((resolve, reject) => {
        const req = index.getAllKeys(IDBKeyRange.only(userId));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      for (const key of keys) {
        await new Promise((resolve, reject) => {
          const req = store.delete(key);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
        count += 1;
      }
    } catch (err) {
      this.stats.errors += 1;
    } finally {
      closeDb(database);
    }
    return count;
  }

  async clearAll() {
    if (!this.available) return 0;
    let database;
    try {
      database = await openDb();
    } catch (err) {
      this.stats.errors += 1;
      return 0;
    }
    let count = 0;
    try {
      const tx = database.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const keys = await new Promise((resolve, reject) => {
        const req = store.getAllKeys();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      for (const key of keys) {
        await new Promise((resolve, reject) => {
          const req = store.delete(key);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
        count += 1;
      }
    } catch (err) {
      this.stats.errors += 1;
    } finally {
      closeDb(database);
    }
    return count;
  }

  getStats() {
    return { ...this.stats, available: this.available };
  }
}

export const adminL2Cache = new AdminL2Cache();
