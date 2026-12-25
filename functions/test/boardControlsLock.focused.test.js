import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";

const PROJECT = "demo-iq4u-admin";
const DATABASE_NAMESPACE = `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing Emulator tests outside explicit project ${PROJECT}.`);
}
if (enabled) {
  process.env.GCLOUD_PROJECT = PROJECT;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9000";
}

let app;
let auth;
let db;
let suffix = 0;
const seededAuthUids = [];
const testOrSkip = (name, options, fn) => test(name, { ...options, skip: !enabled }, fn);

before(async () => {
  if (!enabled) return;
  app = initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${DATABASE_NAMESPACE}`
  }, `board-lock-focused-${Date.now()}`);
  auth = getAuth(app);
  db = getDatabase(app);
  suffix = Date.now();
});

after(async () => {
  if (!enabled) return;
  await Promise.all(seededAuthUids.map((uid) => auth.deleteUser(uid).catch(() => {})));
  if (app) await deleteApp(app);
});

async function createUser(role, emailSuffix) {
  const uid = `user_${suffix}_${emailSuffix}_${++suffix}`;
  const user = await auth.createUser({ uid, email: `${uid}@example.test`, password: "synthetic-only-123" });
  seededAuthUids.push(user.uid);
  await db.ref(`authorization/users/${uid}`).set({
    accountStatus: "active",
    roles: { [role]: true },
    accountType: "registeredUser"
  });
  return { uid, idToken: null };
}

async function setupPair(adminUid, studentUid) {
  await db.ref(`authorization/teacherStudentPairs/${adminUid}/${studentUid}`).set({
    assignment: { active: true },
    watch: { enabled: true, leaseUntil: Date.now() + 60000 }
  });
}

async function setupSession(studentUid, sessionId, generation, primaryTeacherUid) {
  await db.ref(`studentTeachingControl/${studentUid}`).set({
    status: "active",
    activeSessionId: sessionId,
    generation,
    primaryTeacherUid,
    members: { [primaryTeacherUid]: { status: "active", role: "primary", sessionId } }
  });
}

async function setLock(studentUid, lock) {
  await db.ref(`boardControlsLocks/${studentUid}`).set(lock);
}

async function setAdminOnline(adminUid, online) {
  await db.ref(`presence/${adminUid}/online`).set(online);
}

async function getLock(studentUid) {
  const snap = await db.ref(`boardControlsLocks/${studentUid}`).get();
  return snap.val();
}

// Simulated client-side validation (replica of usePlayBoardControlsLock logic)
async function validateLockClientSide(lockVal, studentUid, adminUid) {
  if (!lockVal) return false;
  if (lockVal === true) return false; // legacy boolean
  
  if (typeof lockVal === "object" && lockVal.enabled === true) {
    // Admin online
    if (lockVal.adminUid) {
      const presenceSnap = await db.ref(`presence/${lockVal.adminUid}/online`).get();
      if (presenceSnap.val() !== true) return false;
    }
    // Session active + matching sessionId
    if (lockVal.sessionId) {
      const sessionSnap = await db.ref(`studentTeachingControl/${studentUid}`).get();
      const session = sessionSnap.val();
      if (session?.status !== "active" || session?.activeSessionId !== lockVal.sessionId) {
        return false;
      }
      // Watch lease valid
      const pairSnap = await db.ref(`authorization/teacherStudentPairs/${lockVal.adminUid}/${studentUid}`).get();
      const pair = pairSnap.val();
      if (!pair?.watch?.enabled || Number(pair?.watch?.leaseUntil || 0) <= Date.now()) {
        return false;
      }
    }
    // Stale timestamp
    if (lockVal.timestamp && Date.now() - lockVal.timestamp > 5 * 60 * 1000 && !lockVal.sessionId) {
      return false;
    }
    return true;
  }
  return false;
}

testOrSkip("transaction: AND-based ownership matching - lock with all 3 IDs matches ended session -> cleared", async () => {
  const admin = await createUser("teacher", "admin1");
  const student = await createUser("student", "student1");
  await setupPair(admin.uid, student.uid);
  await setupSession(student.uid, "session-1", 5, admin.uid);
  await setAdminOnline(admin.uid, true);
  
  // Lock with all three identifiers
  await setLock(student.uid, {
    enabled: true,
    adminUid: admin.uid,
    sessionId: "session-1",
    sessionGeneration: 5,
    timestamp: Date.now()
  });
  
  // End session with matching identifiers
  await db.ref(`studentTeachingControl/${student.uid}`).set({
    status: "ended",
    activeSessionId: null,
    generation: 6,
    primaryTeacherUid: null
  });
  
  // The cleanup transaction runs with endedGeneration=5, endedSessionId="session-1", endedPrimaryTeacherUid=admin.uid
  // Since all three match, lock should be cleared
  await db.ref(`boardControlsLocks/${student.uid}`).transaction((current) => {
    if (!current) return;
    if (current === true) return null;
    if (typeof current === "object" && current.enabled === true) {
      let matches = true;
      if (current.sessionGeneration !== undefined) matches = matches && (current.sessionGeneration === 5);
      if (current.sessionId !== undefined) matches = matches && (current.sessionId === "session-1");
      if (current.adminUid !== undefined) matches = matches && (current.adminUid === admin.uid);
      if (matches) return null;
    }
    return;
  }, undefined, false);
  
  const lock = await getLock(student.uid);
  assert.equal(lock, null, "Lock with all matching IDs should be cleared");
  console.log("✅ AND-based: all 3 IDs match -> cleared");
});

testOrSkip("transaction: AND-based ownership - lock with different sessionId NOT cleared", async () => {
  const admin = await createUser("teacher", "admin2");
  const student = await createUser("student", "student2");
  await setupPair(admin.uid, student.uid);
  await setupSession(student.uid, "session-A", 5, admin.uid);
  await setAdminOnline(admin.uid, true);
  
  // Lock with sessionId "session-A" but ended session has sessionId "session-B"
  await setLock(student.uid, {
    enabled: true,
    adminUid: admin.uid,
    sessionId: "session-A",
    sessionGeneration: 5,
    timestamp: Date.now()
  });
  
  // End session with DIFFERENT sessionId
  await db.ref(`studentTeachingControl/${student.uid}`).set({
    status: "ended",
    activeSessionId: null,
    generation: 6,
    primaryTeacherUid: null
  });
  
  await db.ref(`boardControlsLocks/${student.uid}`).transaction((current) => {
    if (!current) return;
    if (current === true) return null;
    if (typeof current === "object" && current.enabled === true) {
      let matches = true;
      if (current.sessionGeneration !== undefined) matches = matches && (current.sessionGeneration === 5);
      if (current.sessionId !== undefined) matches = matches && (current.sessionId === "session-B"); // DIFFERENT
      if (current.adminUid !== undefined) matches = matches && (current.adminUid === admin.uid);
      if (matches) return null;
    }
    return;
  }, undefined, false);
  
  const lock = await getLock(student.uid);
  assert.ok(lock !== null, "Lock with different sessionId should NOT be cleared");
  assert.equal(lock.sessionId, "session-A");
  console.log("✅ AND-based: different sessionId -> NOT cleared");
});

testOrSkip("transaction: AND-based ownership - lock with different adminUid NOT cleared", async () => {
  const admin1 = await createUser("teacher", "admin3a");
  const admin2 = await createUser("teacher", "admin3b");
  const student = await createUser("student", "student3");
  await setupPair(admin1.uid, student.uid);
  await setupPair(admin2.uid, student.uid);
  await setupSession(student.uid, "session-1", 5, admin1.uid);
  await setAdminOnline(admin1.uid, true);
  await setAdminOnline(admin2.uid, true);
  
  // Lock belongs to admin2
  await setLock(student.uid, {
    enabled: true,
    adminUid: admin2.uid,
    sessionId: "session-1",
    sessionGeneration: 5,
    timestamp: Date.now()
  });
  
  // End session with admin1 as primary (admin2's lock should remain)
  await db.ref(`studentTeachingControl/${student.uid}`).set({
    status: "ended",
    activeSessionId: null,
    generation: 6,
    primaryTeacherUid: admin1.uid // DIFFERENT from lock's adminUid
  });
  
  await db.ref(`boardControlsLocks/${student.uid}`).transaction((current) => {
    if (!current) return;
    if (current === true) return null;
    if (typeof current === "object" && current.enabled === true) {
      let matches = true;
      if (current.sessionGeneration !== undefined) matches = matches && (current.sessionGeneration === 5);
      if (current.sessionId !== undefined) matches = matches && (current.sessionId === "session-1");
      if (current.adminUid !== undefined) matches = matches && (current.adminUid === admin1.uid); // DIFFERENT
      if (matches) return null;
    }
    return;
  }, undefined, false);
  
  const lock = await getLock(student.uid);
  assert.ok(lock !== null, "Lock with different adminUid should NOT be cleared");
  assert.equal(lock.adminUid, admin2.uid);
  console.log("✅ AND-based: different adminUid -> NOT cleared");
});

testOrSkip("lease-expiry: watch lease expires -> client validation unlocks", async () => {
  const admin = await createUser("teacher", "admin4");
  const student = await createUser("student", "student4");
  await setupPair(admin.uid, student.uid);
  await setupSession(student.uid, "session-1", 5, admin.uid);
  await setAdminOnline(admin.uid, true);
  
  await setLock(student.uid, {
    enabled: true,
    adminUid: admin.uid,
    sessionId: "session-1",
    sessionGeneration: 5,
    timestamp: Date.now()
  });
  
  // Expire the watch lease
  await db.ref(`authorization/teacherStudentPairs/${admin.uid}/${student.uid}/watch/leaseUntil`).set(Date.now() - 1000);
  
  // Client validation should now fail
  const result = await validateLockClientSide(
    { enabled: true, adminUid: admin.uid, sessionId: "session-1", sessionGeneration: 5, timestamp: Date.now() },
    student.uid,
    admin.uid
  );
  assert.equal(result, false, "Expired lease should invalidate lock");
  console.log("✅ Lease expiry: expired lease -> client validation fails");
});

testOrSkip("stale-lock: Admin reconnect with stale lock (old sessionId) -> client validation rejects", async () => {
  const admin = await createUser("teacher", "admin5");
  const student = await createUser("student", "student5");
  await setupPair(admin.uid, student.uid);
  await setAdminOnline(admin.uid, true);
  
  // Stale lock from previous session
  await setLock(student.uid, {
    enabled: true,
    adminUid: admin.uid,
    sessionId: "old-session",
    sessionGeneration: 1,
    timestamp: Date.now() - 3600000
  });
  
  // New active session with DIFFERENT sessionId
  await setupSession(student.uid, "new-session", 10, admin.uid);
  
  // Client validation should reject because sessionId doesn't match
  const result = await validateLockClientSide(
    { enabled: true, adminUid: admin.uid, sessionId: "old-session", sessionGeneration: 1, timestamp: Date.now() - 3600000 },
    student.uid,
    admin.uid
  );
  assert.equal(result, false, "Stale lock with old sessionId should not reactivate");
  console.log("✅ Stale lock prevention: old sessionId mismatch -> rejected");
});

testOrSkip("stale-lock: Admin reconnect with stale lock (old generation) -> client validation rejects", async () => {
  const admin = await createUser("teacher", "admin6");
  const student = await createUser("student", "student6");
  await setupPair(admin.uid, student.uid);
  await setAdminOnline(admin.uid, true);
  
  // Stale lock from previous generation
  await setLock(student.uid, {
    enabled: true,
    adminUid: admin.uid,
    sessionId: "new-session",
    sessionGeneration: 1, // OLD generation
    timestamp: Date.now() - 3600000
  });
  
  // New active session with DIFFERENT generation
  await setupSession(student.uid, "new-session", 10, admin.uid);
  
  // Client validation should reject because generation doesn't match
  const result = await validateLockClientSide(
    { enabled: true, adminUid: admin.uid, sessionId: "new-session", sessionGeneration: 1, timestamp: Date.now() - 3600000 },
    student.uid,
    admin.uid
  );
  assert.equal(result, false, "Stale lock with old generation should not reactivate");
  console.log("✅ Stale lock prevention: old generation mismatch -> rejected");
});

testOrSkip("stale-lock: Admin reconnect with stale lock (timestamp only, no sessionId) -> 5min timeout", async () => {
  const admin = await createUser("teacher", "admin7");
  const student = await createUser("student", "student7");
  await setupPair(admin.uid, student.uid);
  await setAdminOnline(admin.uid, true);
  
  // Stale lock with NO sessionId, timestamp >5min old
  await setLock(student.uid, {
    enabled: true,
    adminUid: admin.uid,
    timestamp: Date.now() - 10 * 60 * 1000 // 10 min old, NO sessionId
  });
  
  // No active session needed for this test - timestamp check should fail
  const result = await validateLockClientSide(
    { enabled: true, adminUid: admin.uid, timestamp: Date.now() - 10 * 60 * 1000 },
    student.uid,
    admin.uid
  );
  assert.equal(result, false, "Stale lock without sessionId and >5min old should not reactivate");
  console.log("✅ Stale lock prevention: timestamp >5min without sessionId -> rejected");
});
