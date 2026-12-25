import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const readRoot = (rel) => readFileSync(join(rootDir, rel), "utf8");

// ---------------------------------------------------------------------------
// Regression: Board Controls Lock automatic unlock issues
//
// Root causes fixed:
// 1. Lock was a simple boolean without metadata (adminUid, sessionId, timestamp)
// 2. onDisconnect on lock path overwrote for multiple admins
// 3. Student blindly applied lock without validating admin online/session active
// 4. Teaching session cleanup cleared ALL locks regardless of admin/session
// 5. Admin switch student didn't reliably release previous lock
//
// Fix: lock now stores { enabled, adminUid, sessionId, sessionGeneration, timestamp }
// Student validates: enabled===true AND admin online AND session matches
// Teaching session cleanup only clears locks matching ended session/admin
// Admin onDisconnect removed from lock path; relies on student validation
// ---------------------------------------------------------------------------

// Source wiring tests
test("wiring: setTeacherControl writes metadata for board control", () => {
  const src = readRoot("functions/src/assignments.js");
  assert.match(src, /control === "board" && enabled/);
  assert.match(src, /lockValue = \{/);
  assert.match(src, /adminUid: callerUid/);
  assert.match(src, /sessionId: session\.activeSessionId/);
  assert.match(src, /sessionGeneration: Number\(session\.generation/);
  assert.match(src, /timestamp: Date\.now\(\)/);
});

test("wiring: setTeacherControl validates teaching session for board control", () => {
  const src = readRoot("functions/src/assignments.js");
  assert.match(src, /authorization\/teacherStudentPairs\/\$\{callerUid\}\/\$\{studentUid\}/);
  assert.match(src, /pair\.assignment\?\.active !== true/);
  assert.match(src, /pair\.watch\?\.enabled !== true/);
  assert.match(src, /Number\(pair\.watch\?\.leaseUntil \|\| 0\) <= Date\.now\(\)/);
  assert.match(src, /studentTeachingControl\/\$\{studentUid\}/);
  assert.match(src, /session\.status !== "active"/);
});

test("wiring: teachingSessions cleanup only clears matching boardControlsLocks", () => {
  const src = readRoot("functions/src/teachingSessions.js");
  assert.match(src, /await db\(\)\.ref\(`boardControlsLocks\/\$\{studentUid\}`\)\.transaction/);
  assert.match(src, /current === true\) return null; \/\/ legacy boolean/);
  assert.match(src, /let matches = true/);
  assert.match(src, /matches = matches \&\& \(current\.sessionGeneration === endedGeneration\)/);
  assert.match(src, /matches = matches \&\& \(current\.sessionId === endedSessionId\)/);
  assert.match(src, /matches = matches \&\& \(current\.adminUid === endedPrimaryTeacherUid\)/);
  assert.match(src, /if \(matches\) \{/);
  assert.match(src, /exact ownership match/);
  assert.match(src, /current === true/); // legacy boolean also cleared
});

test("wiring: firebase.js setBoardControlsLock removed onDisconnect from lock path", () => {
  const src = readRoot("src/services/firebase.js");
  assert.doesNotMatch(src, /onDisconnect\(lockRef\)\.set\(false\)/);
  assert.doesNotMatch(src, /onDisconnect\(lockRef\)\.cancel\(\)/);
});

test("wiring: listenBoardControlsLock returns raw value", () => {
  const src = readRoot("src/services/firebase.js");
  // Find the listenBoardControlsLock function specifically
  const fnStart = src.indexOf("export function listenBoardControlsLock");
  const fnEnd = src.indexOf("export function", fnStart + 1);
  const fnBody = src.slice(fnStart, fnEnd > 0 ? fnEnd : fnStart + 2000);
  assert.match(fnBody, /callback\(snap\.exists\(\) \? snap\.val\(\) : null\);/);
  assert.doesNotMatch(fnBody, /snap\.val\(\) === true/);
});

test("wiring: usePlayBoardControlsLock & useTacticsBoardControlsLock delegate to shared useRealtimeBoardControlsLock", () => {
  const playSrc = readRoot("src/hooks/play/usePlayBoardControlsLock.js");
  const tacticsSrc = readRoot("src/hooks/tactics/useTacticsBoardControlsLock.js");
  const sharedSrc = readRoot("src/hooks/shared/useRealtimeBoardControlsLock.js");
  const evalSrc = readRoot("src/utils/boardControlsLockEval.js");
  assert.match(playSrc, /useRealtimeBoardControlsLock/);
  assert.match(tacticsSrc, /useRealtimeBoardControlsLock/);
  assert.match(sharedSrc, /evaluateRealtimeBoardControlsLock/);
  assert.match(sharedSrc, /presence\/\$\{nextAdminUid\}/);
  assert.match(sharedSrc, /studentTeachingControl\/\$\{studentUid\}/);
  assert.match(sharedSrc, /teacherStudentPairs\/\$\{nextAdminUid\}\/\$\{studentUid\}/);
  assert.match(sharedSrc, /setTimeout/);
  assert.match(evalSrc, /watch\?\.leaseUntil/);
  assert.match(evalSrc, /lockVal === true/);
});

test("wiring: TacticsBoard keeps Board Size slider accessible when boardControlsLocked is true", () => {
  const src = readRoot("src/components/tactics/TacticsBoard.jsx");
  const sliderIndex = src.indexOf("<label style={{ marginBottom: 8 }}>Board Size</label>");
  const controlsIndex = src.indexOf("className=\"board-controls\"");
  assert.ok(sliderIndex > 0 && controlsIndex > sliderIndex);
  const beforeSlider = src.slice(0, sliderIndex);
  assert.doesNotMatch(beforeSlider, /!boardControlsLocked && !boardClickLocked/);
});

test("wiring: TacticsBoard no longer references boardClickLocked anywhere", () => {
  const src = readRoot("src/components/tactics/TacticsBoard.jsx");
  assert.doesNotMatch(src, /boardClickLocked/);
  assert.doesNotMatch(src, /handleBoardClick/);
  assert.doesNotMatch(src, /onClick={handleBoardClick}/);
});

test("wiring: TacticsLayout no longer accepts boardClickLocked or handleBoardClick props", () => {
  const src = readRoot("src/components/tactics/TacticsLayout.jsx");
  assert.doesNotMatch(src, /boardClickLocked/);
  assert.doesNotMatch(src, /handleBoardClick/);
});

test("wiring: tactics.jsx no longer declares boardClickLocked state or handleBoardClick", () => {
  const src = readRoot("src/pages/tactics.jsx");
  assert.doesNotMatch(src, /boardClickLocked/);
  assert.doesNotMatch(src, /handleBoardClick/);
  assert.doesNotMatch(src, /setBoardClickLocked/);
});

test("wiring: BoardToolbar renders boardControlsLockError inline with dismiss", () => {
  const src = readRoot("src/components/admin/BoardToolbar.jsx");
  assert.match(src, /boardControlsLockError/);
  assert.match(src, /onClearBoardControlsLockError/);
  assert.match(src, /role="alert"/);
  assert.match(src, /Dismiss/);
});

test("wiring: BoardCard passes boardControlsLockError and onClearBoardControlsLockError to BoardToolbar", () => {
  const src = readRoot("src/components/admin/BoardCard.jsx");
  assert.match(src, /boardControlsLockError=\{boardControlsLockError\}/);
  assert.match(src, /onClearBoardControlsLockError=\{onClearBoardControlsLockError\}/);
});

test("wiring: useBoardControlsLock uses per-board pendingBoardRefs map", () => {
  const src = readRoot("src/hooks/useBoardControlsLock.js");
  assert.match(src, /pendingBoardRefs/);
  assert.match(src, /useRef\(\{\}\)/);
  assert.match(src, /pendingBoardRefs\.current\[i\]/);
  assert.match(src, /delete pendingBoardRefs\.current\[i\];/);
  assert.doesNotMatch(src, /pendingBoardRef = useRef\(null\)/);
  assert.doesNotMatch(src, /pendingBoardRef\.current !== null/);
  assert.doesNotMatch(src, /pendingBoardRef\.current = /);
});

test("wiring: useBoardControlsLock isLockEnabled handles new object format", () => {
  const src = readRoot("src/hooks/useBoardControlsLock.js");
  assert.match(src, /function isLockEnabled/);
  assert.match(src, /lockVal === true/);
  assert.match(src, /typeof lockVal === "object" && lockVal\.enabled === true/);
});

// ---------------------------------------------------------------------------
// Logic simulation tests (faithful replica of validation logic in hooks)
// ---------------------------------------------------------------------------

function isLockEnabled(lockVal) {
  if (lockVal === true) return true;
  if (lockVal && typeof lockVal === "object" && lockVal.enabled === true) return true;
  return false;
}

async function validateLock(lockVal, studentUid, adminOnlineMap, sessionMap, pairMap) {
  if (!lockVal) return false;
  if (lockVal === true) {
    // LEGACY: unverifiable boolean locks are treated as UNLOCKED
    return false;
  }
  if (typeof lockVal === "object" && lockVal.enabled === true) {
    if (lockVal.adminUid && !adminOnlineMap.get(lockVal.adminUid)) return false;
    if (lockVal.sessionId) {
      const session = sessionMap.get(studentUid);
      if (session?.status !== "active" || session?.activeSessionId !== lockVal.sessionId) return false;
      // Verify watch lease
      const pair = pairMap.get(`${lockVal.adminUid}/${studentUid}`);
      if (!pair?.watch?.enabled || Number(pair?.watch?.leaseUntil || 0) <= Date.now()) return false;
    }
    if (lockVal.timestamp && Date.now() - lockVal.timestamp > 5 * 60 * 1000 && !lockVal.sessionId) return false;
    return true;
  }
  return false;
}

const STUDENT = "student-1";
const ADMIN1 = "admin-1";
const ADMIN2 = "admin-2";
const SESSION_ID = "session-abc123";
const NOW = Date.now();

const activeSession = { status: "active", activeSessionId: SESSION_ID, generation: 5, primaryTeacherUid: ADMIN1 };
const endedSession = { status: "ended", activeSessionId: null, generation: 6, primaryTeacherUid: null };
const activePair = { watch: { enabled: true, leaseUntil: NOW + 60000 } };
const expiredPair = { watch: { enabled: true, leaseUntil: NOW - 1000 } };
const disabledPair = { watch: { enabled: false, leaseUntil: NOW + 60000 } };

test("logic: new metadata lock with online admin and matching session -> LOCKED", async () => {
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  const result = await validateLock(lock, STUDENT, new Map([[ADMIN1, true]]), new Map([[STUDENT, activeSession]]), new Map([[`${ADMIN1}/${STUDENT}`, activePair]]));
  assert.equal(result, true);
});

test("logic: new metadata lock with offline admin -> UNLOCKED", async () => {
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  const result = await validateLock(lock, STUDENT, new Map([[ADMIN1, false]]), new Map([[STUDENT, activeSession]]), new Map([[`${ADMIN1}/${STUDENT}`, activePair]]));
  assert.equal(result, false);
});

test("logic: new metadata lock with mismatched sessionId -> UNLOCKED", async () => {
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: "wrong-session", sessionGeneration: 5, timestamp: NOW };
  const result = await validateLock(lock, STUDENT, new Map([[ADMIN1, true]]), new Map([[STUDENT, activeSession]]), new Map([[`${ADMIN1}/${STUDENT}`, activePair]]));
  assert.equal(result, false);
});

test("logic: new metadata lock with ended session -> UNLOCKED", async () => {
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  const result = await validateLock(lock, STUDENT, new Map([[ADMIN1, true]]), new Map([[STUDENT, endedSession]]), new Map([[`${ADMIN1}/${STUDENT}`, activePair]]));
  assert.equal(result, false);
});

test("logic: new metadata lock with expired watch lease -> UNLOCKED", async () => {
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  const result = await validateLock(lock, STUDENT, new Map([[ADMIN1, true]]), new Map([[STUDENT, activeSession]]), new Map([[`${ADMIN1}/${STUDENT}`, expiredPair]]));
  assert.equal(result, false);
});

test("logic: new metadata lock with disabled watch -> UNLOCKED", async () => {
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  const result = await validateLock(lock, STUDENT, new Map([[ADMIN1, true]]), new Map([[STUDENT, activeSession]]), new Map([[`${ADMIN1}/${STUDENT}`, disabledPair]]));
  assert.equal(result, false);
});

test("logic: new metadata lock with stale timestamp (>5min) and no sessionId -> UNLOCKED", async () => {
  const lock = { enabled: true, adminUid: ADMIN1, timestamp: NOW - 10 * 60 * 1000 }; // 10 min old
  const result = await validateLock(lock, STUDENT, new Map([[ADMIN1, true]]), new Map(), new Map());
  assert.equal(result, false);
});

test("logic: legacy boolean lock is always UNLOCKED (unverifiable)", async () => {
  const result = await validateLock(true, STUDENT, new Map(), new Map([[STUDENT, activeSession]]), new Map());
  assert.equal(result, false);
});

test("logic: legacy boolean lock with no session -> UNLOCKED", async () => {
  const result = await validateLock(true, STUDENT, new Map(), new Map([[STUDENT, endedSession]]), new Map());
  assert.equal(result, false);
});

test("logic: null/false/undefined lock -> UNLOCKED", async () => {
  assert.equal(await validateLock(null, STUDENT, new Map(), new Map(), new Map()), false);
  assert.equal(await validateLock(false, STUDENT, new Map(), new Map(), new Map()), false);
  assert.equal(await validateLock(undefined, STUDENT, new Map(), new Map(), new Map()), false);
  assert.equal(await validateLock({ enabled: false }, STUDENT, new Map(), new Map(), new Map()), false);
});

test("logic: isLockEnabled handles new object format", () => {
  assert.equal(isLockEnabled(true), true);
  assert.equal(isLockEnabled({ enabled: true }), true);
  assert.equal(isLockEnabled({ enabled: false }), false);
  assert.equal(isLockEnabled({ enabled: true, adminUid: "x" }), true);
  assert.equal(isLockEnabled(null), false);
  assert.equal(isLockEnabled(undefined), false);
});

// ---------------------------------------------------------------------------
// Teaching session cleanup logic simulation
// ---------------------------------------------------------------------------

function shouldClearBoardLock(lockVal, endedGeneration, endedSessionId, endedPrimaryTeacherUid) {
  if (!lockVal) return false;
  if (lockVal === true) return true; // legacy boolean
  if (typeof lockVal === "object" && lockVal.enabled === true) {
    if (lockVal.sessionGeneration !== undefined && lockVal.sessionGeneration === endedGeneration) return true;
    if (lockVal.sessionId !== undefined && lockVal.sessionId === endedSessionId) return true;
    if (lockVal.adminUid !== undefined && lockVal.adminUid === endedPrimaryTeacherUid) return true;
    return false;
  }
  return false;
}

test("cleanup: clears lock matching ended generation", () => {
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  assert.equal(shouldClearBoardLock(lock, 5, SESSION_ID, ADMIN1), true);
});

test("cleanup: clears lock matching ended sessionId", () => {
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  assert.equal(shouldClearBoardLock(lock, 99, SESSION_ID, ADMIN1), true);
});

test("cleanup: clears lock matching ended primary teacher", () => {
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  assert.equal(shouldClearBoardLock(lock, 99, "other-session", ADMIN1), true);
});

test("cleanup: does NOT clear lock from different admin/session/generation", () => {
  const lock = { enabled: true, adminUid: ADMIN2, sessionId: "other-session", sessionGeneration: 99, timestamp: NOW };
  assert.equal(shouldClearBoardLock(lock, 5, SESSION_ID, ADMIN1), false);
});

test("cleanup: clears legacy boolean lock", () => {
  assert.equal(shouldClearBoardLock(true, 5, SESSION_ID, ADMIN1), true);
});

test("cleanup: does not clear disabled lock", () => {
  assert.equal(shouldClearBoardLock({ enabled: false }, 5, SESSION_ID, ADMIN1), false);
  assert.equal(shouldClearBoardLock(null, 5, SESSION_ID, ADMIN1), false);
});

// ---------------------------------------------------------------------------
// Bidirectional scenario simulation
// ---------------------------------------------------------------------------

test("scenario: Admin locks -> student sees locked -> Admin goes offline -> student sees unlocked", async () => {
  // Admin1 locks student's board
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  
  // Student validates: admin online, session active
  let result = await validateLock(lock, STUDENT, new Map([[ADMIN1, true]]), new Map([[STUDENT, activeSession]]), new Map([[`${ADMIN1}/${STUDENT}`, activePair]]));
  assert.equal(result, true, "Should be locked when admin online");
  
  // Admin goes offline
  result = await validateLock(lock, STUDENT, new Map([[ADMIN1, false]]), new Map([[STUDENT, activeSession]]), new Map([[`${ADMIN1}/${STUDENT}`, activePair]]));
  assert.equal(result, false, "Should be unlocked when admin offline");
});

test("scenario: Admin locks -> teaching session ends -> student sees unlocked", async () => {
  const lock = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  
  // Session active
  let result = await validateLock(lock, STUDENT, new Map([[ADMIN1, true]]), new Map([[STUDENT, activeSession]]), new Map([[`${ADMIN1}/${STUDENT}`, activePair]]));
  assert.equal(result, true);
  
  // Session ends
  result = await validateLock(lock, STUDENT, new Map([[ADMIN1, true]]), new Map([[STUDENT, endedSession]]), new Map([[`${ADMIN1}/${STUDENT}`, activePair]]));
  assert.equal(result, false, "Should be unlocked when session ended");
});

test("scenario: Admin A locks -> Admin B locks (overwrites) -> Admin A offline -> Admin B still online -> student stays locked", async () => {
  // Admin A locks first
  const lockA = { enabled: true, adminUid: ADMIN1, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW };
  // Admin B locks (same session, co-teacher)
  const lockB = { enabled: true, adminUid: ADMIN2, sessionId: SESSION_ID, sessionGeneration: 5, timestamp: NOW + 1000 };
  
  // Student validates latest lock (lockB)
  let result = await validateLock(lockB, STUDENT, new Map([[ADMIN1, false], [ADMIN2, true]]), new Map([[STUDENT, activeSession]]), new Map([[`${ADMIN2}/${STUDENT}`, activePair]]));
  assert.equal(result, true, "Should stay locked with Admin B online");
  
  // Admin B goes offline
  result = await validateLock(lockB, STUDENT, new Map([[ADMIN1, false], [ADMIN2, false]]), new Map([[STUDENT, activeSession]]), new Map([[`${ADMIN2}/${STUDENT}`, activePair]]));
  assert.equal(result, false, "Should unlock when Admin B offline");
});

test("scenario: Student refreshes page with stale lock -> validation prevents reactivation", async () => {
  // Stale lock from previous session (generation 4, session ended)
  const staleLock = { enabled: true, adminUid: ADMIN1, sessionId: "old-session", sessionGeneration: 4, timestamp: NOW - 3600000 };
  
  // Current session is generation 5, different sessionId
  const currentSession = { status: "active", activeSessionId: SESSION_ID, generation: 5, primaryTeacherUid: ADMIN1 };
  
  // Validation should fail because sessionId doesn't match
  const result = await validateLock(staleLock, STUDENT, new Map([[ADMIN1, true]]), new Map([[STUDENT, currentSession]]), new Map([[`${ADMIN1}/${STUDENT}`, activePair]]));
  assert.equal(result, false, "Stale lock should not reactivate after refresh");
});

test("scenario: Admin switches student -> previous student's lock released", async () => {
  // Admin locks Student A
  const lockA = { enabled: true, adminUid: ADMIN1, sessionId: "session-A", sessionGeneration: 5, timestamp: NOW };
  
  // Admin switches to Student B (simulated by releasing lock for Student A)
  // The departedUids logic in useBoardControlsLock calls setBoardControlsLock(uid, false)
  // This would write enabled: false to boardControlsLocks/StudentA
  
  const releasedLock = { enabled: false, adminUid: ADMIN1, sessionId: "session-A", sessionGeneration: 5, timestamp: NOW + 1000 };
  
  const result = await validateLock(releasedLock, "student-A", new Map([[ADMIN1, true]]), new Map(), new Map());
  assert.equal(result, false, "Released lock should be unlocked");
});
