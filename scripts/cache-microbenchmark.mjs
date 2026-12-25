// Cache microbenchmark script for IQ4U Admin Performance Optimization
// Measures cold vs warm cache performance for normalizeCanonicalHistory and buildEngineArrows

import { performance } from "node:perf_hooks";
import { normalizeCanonicalHistory, rebuildMoveEntries, normalizeMoveEntries } from "../src/domain/moveHistory.js";
import { buildEngineArrows } from "../src/utils/engineArrows.js";
import { AdminL1Cache, adminL1Cache } from "../src/utils/adminL1Cache.js";
import { adminL2Cache } from "../src/utils/adminL2Cache.js";

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function p95(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil(sorted.length * 0.95) - 1;
  return sorted[Math.max(0, idx)];
}

function mean(values) {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

// Deterministic history inputs for testing
const roomHistorySnapshot = [
  { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", by: "white", ts: 1000 },
  { fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", by: "white", ts: 2000, san: "e4", lastMove: ["e2", "e4"] },
  { fen: "rnbqkbnr/pppppppp/8/8/4P3/3P4/PPPP2PP/RNBQKBNR w KQkq d3 0 2", by: "black", ts: 3000, san: "d5", lastMove: ["d7", "d5"] },
  { fen: "rnbqkbnr/pp3ppp/8/3pP3/3P4/2P5/PPP1P1PP/RNBQKBNR w KQkq e6 0 3", by: "white", ts: 4000, san: "exd5", lastMove: ["e4", "d5"] },
  { fen: "rnbqkbnr/pp3ppp/8/8/3P4/2P5/PPP1P1PP/RNBQKBNR b KQkq - 0 3", by: "black", ts: 5000, san: "c6", lastMove: ["c7", "c6"] },
];

const directGameHistory = [
  { san: "e4", fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", from: "e2", to: "e4", ply: 1, timestamp: 1000 },
  { san: "e5", fen: "rnbqkbnr/pppp1ppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1", from: "e7", to: "e5", ply: 2, timestamp: 2000 },
  { san: "Nf3", fen: "rnbqkbnr/pppp1ppp/8/8/4P3/5N2/PPPP1PPP/RNBQKBNR b KQkq - 1 2", from: "g1", to: "f3", ply: 3, timestamp: 3000 },
  { san: "Nc6", fen: "rnbqkbnr/pp1p1ppp/8/8/4P3/5N2/PPPP1PPP/RNBQKBNR w KQkq - 2 3", from: "b8", to: "c6", ply: 4, timestamp: 4000 },
];

const pvState = {
  "1": { fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", pv: "e5 Nf3 Nc6", cp: 25 },
  "2": { fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", pv: "c5 Nc3 Nf6", cp: 18 },
};

const opponentState = {
  "1": { fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1", pv: "e2e4 e7e5 g1f3", cp: -22 },
};

console.log("=== Admin Cache Microbenchmarks ===\n");

// 1. normalizeCanonicalHistory cold vs warm
console.log("--- normalizeCanonicalHistory ---");

const iterations = 100;
const coldTimes = [];
const warmTimes = [];

// Clear cache first
adminL1Cache.clearAll();

// Cold runs
for (let i = 0; i < iterations; i++) {
  const start = performance.now();
  const result = normalizeCanonicalHistory(roomHistorySnapshot);
  const end = performance.now();
  coldTimes.push(end - start);
}

// Warm runs
for (let i = 0; i < iterations; i++) {
  const start = performance.now();
  const result = normalizeCanonicalHistory(roomHistorySnapshot);
  const end = performance.now();
  warmTimes.push(end - start);
}

// Verify equivalence
const coldResult = normalizeCanonicalHistory(roomHistorySnapshot);
const warmResult = normalizeCanonicalHistory(roomHistorySnapshot);
const equivalent = JSON.stringify(coldResult) === JSON.stringify(warmResult);

console.log(`Cold cache:  median=${median(coldTimes).toFixed(3)}ms, p95=${p95(coldTimes).toFixed(3)}ms, mean=${mean(coldTimes).toFixed(3)}ms`);
console.log(`Warm cache:  median=${median(warmTimes).toFixed(3)}ms, p95=${p95(warmTimes).toFixed(3)}ms, mean=${mean(warmTimes).toFixed(3)}ms`);
const speedup = mean(coldTimes) / mean(warmTimes);
console.log(`Speedup: ${speedup.toFixed(2)}x`);
console.log(`Functional equivalence: ${equivalent}`);
console.log(`Moves generated: ${coldResult.length}\n`);

// 2. buildEngineArrows cold vs warm
console.log("--- buildEngineArrows ---");

const arrowColdTimes = [];
const arrowWarmTimes = [];

// Clear cache
adminL1Cache.clearAll();

// Cold runs
for (let i = 0; i < iterations; i++) {
  const start = performance.now();
  const result = buildEngineArrows({ primaryState: pvState, otherState: opponentState, currentFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1" });
  const end = performance.now();
  arrowColdTimes.push(end - start);
}

// Warm runs
for (let i = 0; i < iterations; i++) {
  const start = performance.now();
  const result = buildEngineArrows({ primaryState: pvState, otherState: opponentState, currentFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1" });
  const end = performance.now();
  arrowWarmTimes.push(end - start);
}

// Verify equivalence
const arrowColdResult = buildEngineArrows({ primaryState: pvState, otherState: opponentState, currentFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1" });
const arrowWarmResult = buildEngineArrows({ primaryState: pvState, otherState: opponentState, currentFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1" });
const arrowEquivalent = JSON.stringify(arrowColdResult) === JSON.stringify(arrowWarmResult);

console.log(`Cold cache:  median=${median(arrowColdTimes).toFixed(3)}ms, p95=${p95(arrowColdTimes).toFixed(3)}ms, mean=${mean(arrowColdTimes).toFixed(3)}ms`);
console.log(`Warm cache:  median=${median(arrowWarmTimes).toFixed(3)}ms, p95=${p95(arrowWarmTimes).toFixed(3)}ms, mean=${mean(arrowWarmTimes).toFixed(3)}ms`);
const arrowSpeedup = mean(arrowColdTimes) / mean(arrowWarmTimes);
console.log(`Speedup: ${arrowSpeedup.toFixed(2)}x`);
console.log(`Functional equivalence: ${arrowEquivalent}\n`);

// 3. Cache hit/miss behavior
console.log("--- Cache Hit/Miss Behavior ---");

const testCache = new AdminL1Cache({ maxEntries: 10 });
testCache.set("user1", "history", "key1", "value1");
testCache.set("user1", "history", "key2", "value2");

let hits = 0, misses = 0;
for (let i = 0; i < 100; i++) {
  if (testCache.get("user1", "history", "key1") !== null) hits++;
  else misses++;
}
for (let i = 0; i < 100; i++) {
  if (testCache.get("user1", "history", "key3") !== null) hits++;
  else misses++;
}
console.log(`Hits: ${hits}, Misses: ${misses}`);
console.log(`Stats: ${JSON.stringify(testCache.getStats())}\n`);

// 4. L1 Eviction
console.log("--- L1 Eviction ---");

const evictCache = new AdminL1Cache({ maxEntries: 3 });
evictCache.set("user1", "test", "a", 1);
evictCache.set("user1", "test", "b", 2);
evictCache.set("user1", "test", "c", 3);
evictCache.get("user1", "test", "a"); // make 'a' most recently used
evictCache.set("user1", "test", "d", 4); // should evict 'b'

console.log(`'a' present: ${evictCache.get("user1", "test", "a") !== null}`);
console.log(`'b' evicted: ${evictCache.get("user1", "test", "b") === null}`);
console.log(`'c' present: ${evictCache.get("user1", "test", "c") !== null}`);
console.log(`'d' present: ${evictCache.get("user1", "test", "d") !== null}`);
console.log(`Evictions: ${evictCache.getStats().evictions}\n`);

// 5. TTL expiration
console.log("--- TTL Expiration ---");

const ttlCache = new AdminL1Cache();
ttlCache.set("user1", "authorization", "uid123", { roles: { teacher: true } }, 50); // 50ms TTL
console.log(`Immediately after set: ${ttlCache.get("user1", "authorization", "uid123") !== null}`);

await new Promise((resolve) => setTimeout(resolve, 60));
console.log(`After 60ms (expired): ${ttlCache.get("user1", "authorization", "uid123") === null}\n`);

// 6. Cross-user partitioning
console.log("--- Cross-User Partitioning ---");

const partCache = new AdminL1Cache();
partCache.set("userA", "authorization", "uid1", { roles: { platformAdmin: true } });
partCache.set("userB", "authorization", "uid1", { roles: { teacher: true } });
console.log(`userA sees: ${JSON.stringify(partCache.get("userA", "authorization", "uid1"))}`);
console.log(`userB sees: ${JSON.stringify(partCache.get("userB", "authorization", "uid1"))}\n`);

// 7. IndexedDB latency (if available)
if (adminL2Cache.available) {
  console.log("--- IndexedDB Latency ---");
  const l2Times = [];
  for (let i = 0; i < 20; i++) {
    await adminL2Cache.set("user1", "history", `key${i}`, { data: "x".repeat(1000) }, 60000);
  }
  for (let i = 0; i < 20; i++) {
    const start = performance.now();
    await adminL2Cache.get("user1", "history", `key${i}`);
    const end = performance.now();
    l2Times.push(end - start);
  }
  console.log(`L2 read: median=${median(l2Times).toFixed(3)}ms, p95=${p95(l2Times).toFixed(3)}ms`);
  console.log(`L2 stats: ${JSON.stringify(adminL2Cache.getStats())}\n`);
} else {
  console.log("--- IndexedDB Latency ---\nIndexedDB not available in this environment\n");
}

// 8. Direct game history (move-based)
console.log("--- Direct Game History (move-based) ---");

const directColdTimes = [];
const directWarmTimes = [];

adminL1Cache.clearAll();

for (let i = 0; i < iterations; i++) {
  const start = performance.now();
  const result = normalizeCanonicalHistory(directGameHistory);
  const end = performance.now();
  directColdTimes.push(end - start);
}

for (let i = 0; i < iterations; i++) {
  const start = performance.now();
  const result = normalizeCanonicalHistory(directGameHistory);
  const end = performance.now();
  directWarmTimes.push(end - start);
}

console.log(`Cold cache:  median=${median(directColdTimes).toFixed(3)}ms, p95=${p95(directColdTimes).toFixed(3)}ms`);
console.log(`Warm cache:  median=${median(directWarmTimes).toFixed(3)}ms, p95=${p95(directWarmTimes).toFixed(3)}ms`);

console.log("\n=== Microbenchmark Complete ===");
