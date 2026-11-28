import assert from "node:assert/strict";
import test from "node:test";
import { AdminL1Cache, adminL1Cache as sharedL1 } from "../src/utils/adminL1Cache.js";
import { adminL2Cache } from "../src/utils/adminL2Cache.js";
import { adminSessionCache } from "../src/utils/adminSessionCache.js";
import { normalizeCanonicalHistory } from "../src/domain/moveHistory.js";

test("L1 set and get returns the value", () => {
  const cache = new AdminL1Cache({ maxEntries: 10 });
  cache.set("user1", "authorization", "uid123", { roles: { teacher: true } });
  const val = cache.get("user1", "authorization", "uid123");
  assert.deepStrictEqual(val, { roles: { teacher: true } });
});

test("L1 returns null for missing key", () => {
  const cache = new AdminL1Cache();
  assert.strictEqual(cache.get("user1", "authorization", "missing"), null);
});

test("L1 TTL expiration removes expired entries", async () => {
  const cache = new AdminL1Cache({ maxEntries: 10 });
  cache.set("user1", "authorization", "uid123", { roles: {} }, 10);
  assert.deepStrictEqual(cache.get("user1", "authorization", "uid123"), { roles: {} });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.strictEqual(cache.get("user1", "authorization", "uid123"), null);
});

test("L1 LRU eviction removes oldest entries when over capacity", () => {
  const cache = new AdminL1Cache({ maxEntries: 3 });
  cache.set("user1", "test", "a", 1);
  cache.set("user1", "test", "b", 2);
  cache.set("user1", "test", "c", 3);
  cache.get("user1", "test", "a");
  cache.set("user1", "test", "d", 4);
  assert.strictEqual(cache.get("user1", "test", "a"), 1);
  assert.strictEqual(cache.get("user1", "test", "b"), null);
  assert.strictEqual(cache.get("user1", "test", "c"), 3);
  assert.strictEqual(cache.get("user1", "test", "d"), 4);
});

test("L1 no cross-user data contamination", () => {
  const cache = new AdminL1Cache();
  cache.set("userA", "authorization", "uid", { roles: { platformAdmin: true } });
  cache.set("userB", "authorization", "uid", { roles: { teacher: true } });
  assert.deepStrictEqual(cache.get("userA", "authorization", "uid"), { roles: { platformAdmin: true } });
  assert.deepStrictEqual(cache.get("userB", "authorization", "uid"), { roles: { teacher: true } });
});

test("L1 clearUser removes only that user's entries", () => {
  const cache = new AdminL1Cache();
  cache.set("userA", "authorization", "uid1", { roles: {} });
  cache.set("userA", "history", "hash1", []);
  cache.set("userB", "authorization", "uid2", { roles: {} });
  const cleared = cache.clearUser("userA");
  assert.strictEqual(cleared, 2);
  assert.strictEqual(cache.get("userA", "authorization", "uid1"), null);
  assert.strictEqual(cache.get("userA", "history", "hash1"), null);
  assert.deepStrictEqual(cache.get("userB", "authorization", "uid2"), { roles: {} });
});

test("L1 clearAll removes all entries", () => {
  const cache = new AdminL1Cache();
  cache.set("userA", "authorization", "uid1", { roles: {} });
  cache.set("userB", "history", "hash1", []);
  const cleared = cache.clearAll();
  assert.strictEqual(cleared, 2);
  assert.strictEqual(cache.get("userA", "authorization", "uid1"), null);
  assert.strictEqual(cache.get("userB", "history", "hash1"), null);
});

test("L1 has returns true for existing non-expired entries", () => {
  const cache = new AdminL1Cache();
  cache.set("user1", "test", "key1", "value");
  assert.strictEqual(cache.has("user1", "test", "key1"), true);
  assert.strictEqual(cache.has("user1", "test", "missing"), false);
});

test("L1 delete removes a specific entry", () => {
  const cache = new AdminL1Cache();
  cache.set("user1", "test", "key1", "value");
  assert.strictEqual(cache.delete("user1", "test", "key1"), true);
  assert.strictEqual(cache.delete("user1", "test", "key1"), false);
  assert.strictEqual(cache.get("user1", "test", "key1"), null);
});

test("L1 getOrCompute deduplicates concurrent calls", async () => {
  const cache = new AdminL1Cache();
  let callCount = 0;
  const compute = async () => {
    callCount += 1;
    await new Promise((r) => setTimeout(r, 5));
    return callCount;
  };
  const p1 = cache.getOrCompute("user1", "test", "key", compute);
  const p2 = cache.getOrCompute("user1", "test", "key", compute);
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.strictEqual(r1, r2);
  assert.strictEqual(callCount, 1);
  assert.strictEqual(cache.stats.dedupes, 1);
});

test("L1 getOrCompute caches the result", async () => {
  const cache = new AdminL1Cache();
  let callCount = 0;
  await cache.getOrCompute("user1", "test", "key", async () => { callCount += 1; return "computed"; });
  assert.strictEqual(callCount, 1);
  const result = cache.get("user1", "test", "key");
  assert.strictEqual(result, "computed");
  assert.strictEqual(callCount, 1);
});

test("L1 stats track hits, misses, evictions, dedupes", () => {
  const cache = new AdminL1Cache({ maxEntries: 2 });
  cache.set("u1", "t", "a", 1);
  cache.set("u1", "t", "b", 2);
  cache.get("u1", "t", "a");
  cache.get("u1", "t", "c");
  cache.set("u1", "t", "d", 3);
  const stats = cache.getStats();
  assert.strictEqual(stats.hits, 1);
  assert.strictEqual(stats.misses, 1);
  assert.strictEqual(stats.evictions, 1);
});

test("L2 set and get round-trips through IndexedDB", async () => {
  if (!adminL2Cache.available) {
    console.log("Skipping L2 test: IndexedDB unavailable");
    return;
  }
  await adminL2Cache.set("user1", "authorization", "uid123", { roles: { teacher: true } }, 60000);
  const val = await adminL2Cache.get("user1", "authorization", "uid123");
  assert.deepStrictEqual(val, { roles: { teacher: true } });
});

test("L2 returns null for missing key", async () => {
  if (!adminL2Cache.available) return;
  const val = await adminL2Cache.get("user1", "authorization", "missing");
  assert.strictEqual(val, null);
});

test("L2 expired entries return null", async () => {
  if (!adminL2Cache.available) return;
  await adminL2Cache.set("user1", "authorization", "uid123", { roles: {} }, 10);
  await new Promise((r) => setTimeout(r, 20));
  const val = await adminL2Cache.get("user1", "authorization", "uid123");
  assert.strictEqual(val, null);
});

test("L2 delete removes an entry", async () => {
  if (!adminL2Cache.available) return;
  await adminL2Cache.set("user1", "test", "key1", "value", 60000);
  await adminL2Cache.delete("user1", "test", "key1");
  const val = await adminL2Cache.get("user1", "test", "key1");
  assert.strictEqual(val, null);
});

test("L2 clearUser removes only that user's entries", async () => {
  if (!adminL2Cache.available) return;
  await adminL2Cache.set("userA", "authorization", "uid1", { roles: {} });
  await adminL2Cache.set("userB", "authorization", "uid2", { roles: {} });
  const cleared = await adminL2Cache.clearUser("userA");
  assert.strictEqual(cleared, 1);
  assert.strictEqual(await adminL2Cache.get("userA", "authorization", "uid1"), null);
  assert.deepStrictEqual(await adminL2Cache.get("userB", "authorization", "uid2"), { roles: {} });
});

test("Session cache set and get", async () => {
  adminSessionCache.clearAll();
  adminSessionCache.initialize({ userId: "user1", authTime: 1000, generation: 1 });
  adminSessionCache.set("authorization", "uid123", { roles: { teacher: true }, _fetchedAt: Date.now() });
  const val = await adminSessionCache.get("authorization", "uid123");
  assert.ok(val);
  assert.strictEqual(val.roles.teacher, true);
});

test("Session cache clearCurrentUser removes all entries", async () => {
  adminSessionCache.clearAll();
  adminSessionCache.initialize({ userId: "userA", authTime: 1000, generation: 1 });
  adminSessionCache.set("authorization", "uid1", { roles: {} });
  adminSessionCache.set("history", "hash1", []);
  const cleared = adminSessionCache.clearCurrentUser();
  assert.ok(cleared >= 0);
  assert.strictEqual(await adminSessionCache.get("authorization", "uid1"), null);
  assert.strictEqual(await adminSessionCache.get("history", "hash1"), null);
});

test("Session cache user switching clears previous user's cache", async () => {
  adminSessionCache.clearAll();
  adminSessionCache.initialize({ userId: "userA", authTime: 1000, generation: 1 });
  adminSessionCache.set("authorization", "uid1", { roles: { platformAdmin: true } });
  adminSessionCache.initialize({ userId: "userB", authTime: 2000, generation: 1 });
  assert.strictEqual(await adminSessionCache.get("authorization", "uid1"), null);
  adminSessionCache.set("authorization", "uid2", { roles: { teacher: true } });
  assert.deepStrictEqual((await adminSessionCache.get("authorization", "uid2"))?.roles, { teacher: true });
});

test("Session cache updateGeneration invalidates authorization and history", () => {
  adminSessionCache.clearAll();
  adminSessionCache.initialize({ userId: "user1", authTime: 1000, generation: 1 });
  adminSessionCache.set("authorization", "uid1", { roles: { teacher: true }, generation: 1 });
  adminSessionCache.set("history", "hash1", [{ san: "e4" }]);
  adminSessionCache.updateGeneration(2);
  assert.strictEqual(adminSessionCache._l1.getStats().mapSize, 0);
});

test("Session cache updateAuthTime with different value invalidates authorization", () => {
  adminSessionCache.clearAll();
  adminSessionCache.initialize({ userId: "user1", authTime: 1000, generation: 1 });
  adminSessionCache.set("authorization", "uid1", { roles: { teacher: true }, authTime: 1000 });
  adminSessionCache.updateAuthTime(2000);
  assert.strictEqual(adminSessionCache._l1.getStats().mapSize, 0);
});

test("normalizeCanonicalHistory returns same result for same input (L1 cache hit)", () => {
  const raw = [
    { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", by: "white", ts: 1000 },
    { fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", by: "white", ts: 2000, san: "e4", lastMove: ["e2", "e4"] }
  ];
  const result1 = normalizeCanonicalHistory(raw);
  const result2 = normalizeCanonicalHistory(raw);
  assert.deepStrictEqual(result1, result2);
});

test("normalizeCanonicalHistory returns different results for different input", () => {
  const raw1 = [{ fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", by: "white", ts: 1000 }];
  const raw2 = [{ fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", by: "black", ts: 2000, san: "e4", lastMove: ["e2", "e4"] }];
  assert.notDeepStrictEqual(normalizeCanonicalHistory(raw1), normalizeCanonicalHistory(raw2));
});

test("normalizeCanonicalHistory returns empty for empty input", () => {
  assert.deepStrictEqual(normalizeCanonicalHistory([]), []);
  assert.deepStrictEqual(normalizeCanonicalHistory({}), []);
});
