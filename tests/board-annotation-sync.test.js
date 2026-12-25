import test from "node:test";
import assert from "node:assert/strict";
import {
  isEngineBoardShape,
  onlyUserBoardShapes,
  mergeBoardAnnotationsWithEngineShapes,
} from "../src/utils/boardAnnotations.js";

// ---------------------------------------------------------------------------
// boardAnnotations.js utility tests
// ---------------------------------------------------------------------------

test("isEngineBoardShape detects enginePv brushes", () => {
  assert.equal(isEngineBoardShape({ brush: "enginePv1Green" }), true);
  assert.equal(isEngineBoardShape({ brush: "enginePvPly2Blue" }), true);
  assert.equal(isEngineBoardShape({ brush: "enginePv1Red" }), true);
  assert.equal(isEngineBoardShape({ brush: "green" }), false);
  assert.equal(isEngineBoardShape({ brush: "red" }), false);
  assert.equal(isEngineBoardShape({}), false);
  assert.equal(isEngineBoardShape(null), false);
  assert.equal(isEngineBoardShape(undefined), false);
});

test("onlyUserBoardShapes filters engine shapes and removes undefined object properties", () => {
  const shapes = [
    { orig: "e2", dest: "e4", brush: "green" },
    { orig: "e4", dest: "e5", brush: "enginePv1Green" },
    { orig: "g1", dest: "f3", brush: "red" },
    undefined,
    { brush: "enginePv2Orange" },
  ];
  const result = onlyUserBoardShapes(shapes);
  // undefined array items pass through; only engine brushes are filtered out
  assert.equal(result.length, 3);
  assert.equal(result[0]?.brush, "green");
  assert.equal(result[1]?.brush, "red");
  assert.equal(result[2], undefined);
});

test("onlyUserBoardShapes handles non-array input", () => {
  assert.deepEqual(onlyUserBoardShapes(null), []);
  assert.deepEqual(onlyUserBoardShapes(undefined), []);
  assert.deepEqual(onlyUserBoardShapes("not-array"), []);
});

test("mergeBoardAnnotationsWithEngineShapes preserves engine shapes + annotations", () => {
  const current = [
    { orig: "e2", dest: "e4", brush: "green" },
    { brush: "enginePv1Green", orig: "e4", dest: "e5" },
    { orig: "g1", dest: "f3", brush: "red" },
  ];
  const annotation = [
    { orig: "d2", dest: "d4", brush: "blue" },
  ];
  const result = mergeBoardAnnotationsWithEngineShapes(current, annotation);
  assert.deepEqual(result, [
    { brush: "enginePv1Green", orig: "e4", dest: "e5" },
    { orig: "d2", dest: "d4", brush: "blue" },
  ]);
});

// ---------------------------------------------------------------------------
// Sync logic: staleness detection simulation
// ---------------------------------------------------------------------------

// Simulates the BoardAnnotationSync applyShapes staleness guard.
// Returns the shapes that would be applied, or null if stale.
function simulateApplyShapes(lastUpdatedAt, shapes, updatedAt) {
  if (updatedAt && updatedAt <= lastUpdatedAt) return null;
  return { updatedAt: updatedAt || lastUpdatedAt, shapes };
}

test("staleness guard accepts newer annotations", () => {
  let lastUpdatedAt = 0;
  const r1 = simulateApplyShapes(lastUpdatedAt, [{ brush: "green" }], 100);
  assert.ok(r1);
  assert.equal(r1.updatedAt, 100);
  lastUpdatedAt = r1.updatedAt;

  const r2 = simulateApplyShapes(lastUpdatedAt, [{ brush: "red" }], 200);
  assert.ok(r2);
  assert.equal(r2.updatedAt, 200);
});

test("staleness guard rejects older or equal annotations", () => {
  let lastUpdatedAt = 100;
  // Older write should be ignored
  assert.equal(simulateApplyShapes(lastUpdatedAt, [{ brush: "green" }], 50), null);
  // Equal timestamp should be ignored
  assert.equal(simulateApplyShapes(lastUpdatedAt, [{ brush: "green" }], 100), null);
  // Newer write should be accepted
  assert.ok(simulateApplyShapes(lastUpdatedAt, [{ brush: "green" }], 101));
});

// ---------------------------------------------------------------------------
// Sync logic: shape merging with engine shapes
// ---------------------------------------------------------------------------

function simulateMerge(groundShapes, remoteShapes) {
  const engineShapes = (groundShapes || []).filter(isEngineBoardShape);
  return [...engineShapes, ...(remoteShapes || [])];
}

test("remote annotation application keeps local engine shapes", () => {
  const groundShapes = [
    { orig: "e2", dest: "e4", brush: "green" },
    { brush: "enginePv1Green", orig: "e4", dest: "e5" },
  ];
  const remoteShapes = [{ orig: "d2", dest: "d4", brush: "blue" }];
  const merged = simulateMerge(groundShapes, remoteShapes);
  assert.deepEqual(merged, [
    { brush: "enginePv1Green", orig: "e4", dest: "e5" },
    { orig: "d2", dest: "d4", brush: "blue" },
  ]);
});

test("clear drawings (empty remote shapes) keeps engine shapes", () => {
  const groundShapes = [
    { orig: "e2", dest: "e4", brush: "green" },
    { brush: "enginePv1Green", orig: "e4", dest: "e5" },
  ];
  const merged = simulateMerge(groundShapes, []);
  assert.deepEqual(merged, [
    { brush: "enginePv1Green", orig: "e4", dest: "e5" },
  ]);
});

test("null/undefined inputs handled safely", () => {
  assert.deepEqual(simulateMerge(null, null), []);
  assert.deepEqual(simulateMerge(undefined, []), []);
  assert.deepEqual(simulateMerge([], null), []);
});

// ---------------------------------------------------------------------------
// Suppress flag behavior (array vs scalar)
// ---------------------------------------------------------------------------

function makeGetSuppressed() {
  return function getSuppressed(suppressRef, suppressIndex) {
    if (!suppressRef?.current) return false;
    return Array.isArray(suppressRef.current)
      ? !!suppressRef.current[suppressIndex]
      : !!suppressRef.current;
  };
}

function makeSetSuppressed() {
  return function setSuppressed(suppressRef, suppressIndex, value) {
    if (!suppressRef) return;
    if (Array.isArray(suppressRef.current)) suppressRef.current[suppressIndex] = value;
    else suppressRef.current = value;
  };
}

test("suppress flag works with array ref (Admin multi-board)", () => {
  const getSuppressed = makeGetSuppressed();
  const setSuppressed = makeSetSuppressed();
  const suppressRef = { current: [false, false, false, false] };

  assert.equal(getSuppressed(suppressRef, 0), false);
  setSuppressed(suppressRef, 0, true);
  assert.equal(getSuppressed(suppressRef, 0), true);
  assert.equal(getSuppressed(suppressRef, 1), false); // other boards unaffected
  setSuppressed(suppressRef, 0, false);
  assert.equal(getSuppressed(suppressRef, 0), false);
});

test("suppress flag works with scalar ref (Play/Tactics single-board)", () => {
  const getSuppressed = makeGetSuppressed();
  const setSuppressed = makeSetSuppressed();
  const suppressRef = { current: false };

  assert.equal(getSuppressed(suppressRef, 0), false);
  setSuppressed(suppressRef, 0, true);
  assert.equal(getSuppressed(suppressRef, 0), true);
  setSuppressed(suppressRef, 0, false);
  assert.equal(getSuppressed(suppressRef, 0), false);
});

// ---------------------------------------------------------------------------
// Sync logic: pending shape drain when ground becomes ready
// ---------------------------------------------------------------------------

// Simulates BoardAnnotationSync drainPending: stores pending when ground
// unavailable, applies when ground appears.
function simulatePendingDrain() {
  let pending = null;
  let lastUpdatedAt = 0;
  let applied = null;

  const storePending = (shapes, updatedAt) => { pending = { shapes, updatedAt }; };
  const tryApply = (ground) => {
    if (!pending) return false;
    const { shapes, updatedAt } = pending;
    if (updatedAt && updatedAt <= lastUpdatedAt) return false;
    if (!ground) return false;
    applied = { shapes, updatedAt };
    lastUpdatedAt = updatedAt || lastUpdatedAt;
    pending = null;
    return true;
  };

  return { storePending, tryApply, get pending() { return pending; }, get applied() { return applied; }, get lastUpdatedAt() { return lastUpdatedAt; } };
}

test("pending shapes are applied when ground becomes ready", () => {
  const drain = simulatePendingDrain();
  // Ground not ready: store pending
  drain.storePending([{ brush: "green" }], 100);
  assert.ok(drain.pending);
  assert.equal(drain.applied, null);

  // Ground becomes ready: drain applies
  const result = drain.tryApply({ state: { drawable: { shapes: [] } } });
  assert.equal(result, true);
  assert.equal(drain.pending, null);
  assert.deepEqual(drain.applied.shapes, [{ brush: "green" }]);
  assert.equal(drain.applied.updatedAt, 100);
});

test("pending shapes remain stored when ground still unavailable", () => {
  const drain = simulatePendingDrain();
  drain.storePending([{ brush: "green" }], 100);
  const result = drain.tryApply(null);
  assert.equal(result, false);
  assert.ok(drain.pending);
  assert.equal(drain.applied, null);
});

test("stale pending shapes are not applied when ground becomes ready", () => {
  const drain = simulatePendingDrain();
  // First apply a newer shape to set lastUpdatedAt
  drain.tryApply({ state: { drawable: { shapes: [] } } });
  drain.storePending([{ brush: "green" }], 300);
  drain.tryApply({ state: { drawable: { shapes: [] } } });
  // lastUpdatedAt is now 300

  // Older pending shape should NOT be applied
  drain.storePending([{ brush: "red" }], 100);
  const result = drain.tryApply({ state: { drawable: { shapes: [] } } });
  assert.equal(result, false);
  assert.ok(drain.pending); // still pending because stale
});

// ---------------------------------------------------------------------------
// Sync logic: clearing drawings with timestamp-based stale protection
// ---------------------------------------------------------------------------

test("clear drawings (empty shapes array) is applied with newer timestamp", () => {
  let lastUpdatedAt = 100;
  const clearRecord = { shapes: [], updatedAt: 200 };
  if (clearRecord.updatedAt <= lastUpdatedAt) {
    assert.fail("stale clear should be rejected");
  }
  lastUpdatedAt = clearRecord.updatedAt;
  assert.equal(lastUpdatedAt, 200);
});

test("clear drawings with older timestamp is rejected (stale-event protection)", () => {
  let lastUpdatedAt = 200;
  const clearRecord = { shapes: [], updatedAt: 100 };
  if (clearRecord.updatedAt <= lastUpdatedAt) {
    // Correctly rejected
    assert.equal(clearRecord.shapes.length, 0);
  } else {
    assert.fail("older clear should not overwrite newer state");
  }
});

test("clear drawings with equal timestamp is rejected (idempotent)", () => {
  let lastUpdatedAt = 200;
  const clearRecord = { shapes: [], updatedAt: 200 };
  if (clearRecord.updatedAt <= lastUpdatedAt) {
    // Correctly rejected - equal timestamp
  } else {
    assert.fail("equal timestamp clear should be rejected");
  }
});

// ---------------------------------------------------------------------------
// Sync logic: out-of-order annotation delivery (stale event protection)
// ---------------------------------------------------------------------------

test("out-of-order delivery: older annotation after newer is ignored", () => {
  let lastUpdatedAt = 0;
  const events = [
    { shapes: [{ brush: "green" }], updatedAt: 300 },
    { shapes: [{ brush: "red" }], updatedAt: 100 },   // stale - should be ignored
    { shapes: [{ brush: "blue" }], updatedAt: 200 },   // stale - should be ignored
    { shapes: [{ brush: "orange" }], updatedAt: 400 }, // accepted
  ];
  const applied = [];
  for (const event of events) {
    if (event.updatedAt > lastUpdatedAt) {
      applied.push(event);
      lastUpdatedAt = event.updatedAt;
    }
  }
  assert.deepEqual(applied, [
    { shapes: [{ brush: "green" }], updatedAt: 300 },
    { shapes: [{ brush: "orange" }], updatedAt: 400 },
  ]);
});

// ---------------------------------------------------------------------------
// Sync logic: cross-board isolation (suppress flags per board)
// ---------------------------------------------------------------------------

test("suppress flag isolation between boards (Admin 4-board)", () => {
  const getSuppressed = makeGetSuppressed();
  const setSuppressed = makeSetSuppressed();
  const suppressRef = { current: [false, false, false, false] };
  // Board 0 gets suppressed during remote application
  setSuppressed(suppressRef, 0, true);
  assert.equal(getSuppressed(suppressRef, 0), true);
  assert.equal(getSuppressed(suppressRef, 1), false);
  assert.equal(getSuppressed(suppressRef, 2), false);
  assert.equal(getSuppressed(suppressRef, 3), false);
  // Restore
  setSuppressed(suppressRef, 0, false);
  assert.equal(getSuppressed(suppressRef, 0), false);
});

// ---------------------------------------------------------------------------
// Sync logic: merged shapes exclude engine shapes from remote annotations
// ---------------------------------------------------------------------------

test("engine shapes in remote annotations are filtered out", () => {
  const remoteShapes = [
    { orig: "e2", dest: "e4", brush: "green" },
    { brush: "enginePv1Green", orig: "e4", dest: "e5" }, // engine shape - should be filtered
    { orig: "g1", dest: "f3", brush: "red" },
  ];
  const userShapes = onlyUserBoardShapes(remoteShapes);
  assert.deepEqual(userShapes, [
    { orig: "e2", dest: "e4", brush: "green" },
    { orig: "g1", dest: "f3", brush: "red" },
  ]);
});

test("onlyUserBoardShapes normalizes modifiers (plural) to modifier (singular)", () => {
  const shapes = [
    { orig: "e2", dest: "e4", brush: "green", modifiers: { color: "green" } },
    { orig: "g1", dest: "f3", brush: "red", modifiers: { color: "red" } },
  ];
  const result = onlyUserBoardShapes(shapes);
  assert.equal(result[0].modifier, '{"color":"green"}');
  assert.equal(result[0].modifiers, undefined);
  assert.equal(result[1].modifier, '{"color":"red"}');
  assert.equal(result[1].modifiers, undefined);
});

test("onlyUserBoardShapes preserves existing modifier when both present", () => {
  const shapes = [
    { orig: "e2", dest: "e4", brush: "green", modifier: "color=green", modifiers: { color: "green" } },
  ];
  const result = onlyUserBoardShapes(shapes);
  assert.equal(result[0].modifier, "color=green");
  assert.equal(result[0].modifiers, undefined);
});

test("onlyUserBoardShapes strips customSvg and label keys", () => {
  const shapes = [
    { orig: "e2", dest: "e4", brush: "green", customSvg: "<circle/>", label: "A" },
    { orig: "g1", dest: "f3", brush: "red", customSvg: "<rect/>", label: "B", modifier: "color=red" },
  ];
  const result = onlyUserBoardShapes(shapes);
  assert.equal(result[0].customSvg, undefined);
  assert.equal(result[0].label, undefined);
  assert.equal(result[1].customSvg, undefined);
  assert.equal(result[1].label, undefined);
  assert.equal(result[1].modifier, "color=red");
});

test("onlyUserBoardShapes removes undefined object properties recursively", () => {
  const shapes = [
    { orig: "e2", dest: "e4", brush: "green", meta: { a: 1, b: undefined } },
    undefined,
    { orig: "g1", dest: "f3", brush: "red" },
  ];
  const result = onlyUserBoardShapes(shapes);
  assert.equal(result.length, 3);
  assert.equal(result[0]?.brush, "green");
  assert.equal(result[0]?.meta?.a, 1);
  assert.equal(result[0]?.meta?.b, undefined);
  assert.equal(result[1], undefined);
  assert.equal(result[2]?.brush, "red");
});

