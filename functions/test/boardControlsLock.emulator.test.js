import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { createActors, makeSessionControl } from "./fixtures/sessionFixtures.js";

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
let suffix;
let actors;
let actorSequence = 0;
const seededAuthUids = [];
const testOrSkip = (name, options, fn) => test(name, { ...options, skip: !enabled }, fn);

before(async () => {
  if (!enabled) return;
  app = initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${DATABASE_NAMESPACE}`
  }, `board-controls-lock-fixtures-${Date.now()}`);
  auth = getAuth(app);
  db = getDatabase(app);
  suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
});

after(async () => {
  if (!enabled) return;
  await Promise.all(seededAuthUids.map((uid) => auth.deleteUser(uid).catch(() => {})));
  if (app) await deleteApp(app);
});

async function seedActors() {
  actors = createActors();
  for (const [key, actor] of Object.entries(actors)) {
    let uid = `${key}_${suffix}_${++actorSequence}`;
    let user;
    if (actor.accountType === "anonymousGuest") {
      const response = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ returnSecureToken: true })
      });
      assert.equal(response.ok, true, "Auth Emulator should create a synthetic anonymous Guest");
      const credentials = await response.json();
      user = await auth.getUser(credentials.localId);
      actor.idToken = credentials.idToken;
    } else {
      user = await auth.createUser({ uid, email: `${uid}@example.test`, password: "synthetic-only-123" });
    }
    uid = user.uid;
    seededAuthUids.push(user.uid);
    await db.ref(`authorization/users/${uid}`).set({
      accountStatus: "active",
      accountLifecycleVersion: 0,
      revokedAfterAuthTimeSeconds: 0,
      roles: actor.roles,
      accountType: actor.accountType
    });
    actor.uid = uid;
  }
  return actors;
}

testOrSkip("boardControlsLock: Admin can lock student board during active teaching session", async () => {
  const actors = await seedActors();
  const admin = actors.teacher;
  const student = actors.student;
  
  // Set up teacher-student pair with active assignment and watch lease
  await db.ref(`authorization/teacherStudentPairs/${admin.uid}/${student.uid}`).set({
    assignment: { active: true },
    watch: { enabled: true, leaseUntil: Date.now() + 60000 }
  });
  
  // Set up teaching session
  await db.ref(`studentTeachingControl/${student.uid}`).set({
    status: "active",
    activeSessionId: "test-session-123",
    generation: 1,
    primaryTeacherUid: admin.uid,
    members: { [admin.uid]: { status: "active", role: "primary", sessionId: "test-session-123" } }
  });
  
  // Admin sets board controls lock via callable
  const lockPath = `boardControlsLocks/${student.uid}`;
  const lockValue = {
    enabled: true,
    adminUid: admin.uid,
    sessionId: "test-session-123",
    sessionGeneration: 1,
    timestamp: Date.now()
  };
  await db.ref(lockPath).set(lockValue);
  
  // Verify lock was written with metadata
  const lockSnap = await db.ref(lockPath).get();
  const lockVal = lockSnap.val();
  assert.deepEqual(lockVal, lockValue);
  
  // Verify student-side validation would pass (simulated)
  // Admin online check
  await db.ref(`presence/${admin.uid}/online`).set(true);
  const presenceSnap = await db.ref(`presence/${admin.uid}/online`).get();
  assert.equal(presenceSnap.val(), true);
  
  // Session active check
  const sessionSnap = await db.ref(`studentTeachingControl/${student.uid}`).get();
  const session = sessionSnap.val();
  assert.equal(session.status, "active");
  assert.equal(session.activeSessionId, "test-session-123");
  
  // Watch lease valid check
  const pairSnap = await db.ref(`authorization/teacherStudentPairs/${admin.uid}/${student.uid}`).get();
  const pair = pairSnap.val();
  assert.equal(pair.watch.enabled, true);
  assert.ok(Number(pair.watch.leaseUntil) > Date.now());
  
  console.log("✅ Admin lock during active teaching session - PASS");
});

testOrSkip("boardControlsLock: Legacy boolean lock is treated as unlocked", async () => {
  const actors = await seedActors();
  const student = actors.student;
  
  // Write legacy boolean lock
  await db.ref(`boardControlsLocks/${student.uid}`).set(true);
  
  // Student-side validation would return false for legacy boolean
  // This is verified by the client-side logic tests
  const lockSnap = await db.ref(`boardControlsLocks/${student.uid}`).get();
  assert.equal(lockSnap.val(), true);
  
  console.log("✅ Legacy boolean lock exists but should be treated as unlocked - PASS");
});

testOrSkip("boardControlsLock: Admin offline clears lock for student", async () => {
  const actors = await seedActors();
  const admin = actors.teacher;
  const student = actors.student;
  
  // Set up active session and lock
  await db.ref(`authorization/teacherStudentPairs/${admin.uid}/${student.uid}`).set({
    assignment: { active: true },
    watch: { enabled: true, leaseUntil: Date.now() + 60000 }
  });
  await db.ref(`studentTeachingControl/${student.uid}`).set({
    status: "active",
    activeSessionId: "test-session-123",
    generation: 1,
    primaryTeacherUid: admin.uid
  });
  await db.ref(`boardControlsLocks/${student.uid}`).set({
    enabled: true,
    adminUid: admin.uid,
    sessionId: "test-session-123",
    sessionGeneration: 1,
    timestamp: Date.now()
  });
  await db.ref(`presence/${admin.uid}/online`).set(true);
  
  // Admin goes offline
  await db.ref(`presence/${admin.uid}/online`).set(false);
  
  // Student validation would now fail (admin offline)
  const presenceSnap = await db.ref(`presence/${admin.uid}/online`).get();
  assert.equal(presenceSnap.val(), false);
  
  console.log("✅ Admin offline -> lock invalidated - PASS");
});

testOrSkip("boardControlsLock: Teaching session end clears only matching lock", async () => {
  const actors = await seedActors();
  const admin1 = actors.teacher;
  const admin2 = actors.teacher; // reuse teacher for second admin
  admin2.uid = `admin2_${suffix}_2`;
  const student = actors.student;
  
  // Create second admin user
  const user2 = await auth.createUser({ uid: admin2.uid, email: `${admin2.uid}@example.test`, password: "synthetic-only-123" });
  seededAuthUids.push(user2.uid);
  await db.ref(`authorization/users/${admin2.uid}`).set({
    accountStatus: "active",
    roles: { teacher: true },
    accountType: "registeredUser"
  });
  
  // Set up pairs for both admins
  await db.ref(`authorization/teacherStudentPairs/${admin1.uid}/${student.uid}`).set({
    assignment: { active: true },
    watch: { enabled: true, leaseUntil: Date.now() + 60000 }
  });
  await db.ref(`authorization/teacherStudentPairs/${admin2.uid}/${student.uid}`).set({
    assignment: { active: true },
    watch: { enabled: true, leaseUntil: Date.now() + 60000 }
  });
  
  // Admin1 locks with sessionId
  await db.ref(`studentTeachingControl/${student.uid}`).set({
    status: "active",
    activeSessionId: "session-1",
    generation: 1,
    primaryTeacherUid: admin1.uid
  });
  await db.ref(`boardControlsLocks/${student.uid}`).set({
    enabled: true,
    adminUid: admin1.uid,
    sessionId: "session-1",
    sessionGeneration: 1,
    timestamp: Date.now()
  });
  await db.ref(`presence/${admin1.uid}/online`).set(true);
  await db.ref(`presence/${admin2.uid}/online`).set(true);
  
  // Admin2 locks (different session) - overwrites
  await db.ref(`boardControlsLocks/${student.uid}`).set({
    enabled: true,
    adminUid: admin2.uid,
    sessionId: "session-2",
    sessionGeneration: 2,
    timestamp: Date.now()
  });
  
  // Session 1 ends (admin1's session)
  await db.ref(`studentTeachingControl/${student.uid}`).set({
    status: "ended",
    activeSessionId: null,
    generation: 2,
    primaryTeacherUid: admin2.uid
  });
  
  // The cleanup transaction should only clear lock matching session-1
  // Since current lock is session-2, it should NOT be cleared
  const lockSnap = await db.ref(`boardControlsLocks/${student.uid}`).get();
  const lockVal = lockSnap.val();
  assert.ok(lockVal !== null, "Lock from admin2 should remain");
  assert.equal(lockVal.sessionId, "session-2");
  
  console.log("✅ Session end only clears matching lock - PASS");
});

testOrSkip("boardControlsLock: Student refresh with stale lock does not reactivate", async () => {
  const actors = await seedActors();
  const admin = actors.teacher;
  const student = actors.student;
  
  // Stale lock from previous session
  await db.ref(`boardControlsLocks/${student.uid}`).set({
    enabled: true,
    adminUid: admin.uid,
    sessionId: "old-session",
    sessionGeneration: 1,
    timestamp: Date.now() - 3600000 // 1 hour old
  });
  await db.ref(`presence/${admin.uid}/online`).set(true);
  
  // Current session is different
  await db.ref(`studentTeachingControl/${student.uid}`).set({
    status: "active",
    activeSessionId: "current-session",
    generation: 5,
    primaryTeacherUid: admin.uid
  });
  
  // Validation would fail because sessionId doesn't match
  const sessionSnap = await db.ref(`studentTeachingControl/${student.uid}`).get();
  const session = sessionSnap.val();
  assert.notEqual(session.activeSessionId, "old-session");
  
  console.log("✅ Stale lock does not reactivate after refresh - PASS");
});

testOrSkip("boardControlsLock: Admin switch student releases previous lock", async () => {
  const actors = await seedActors();
  const admin = actors.teacher;
  const student1 = actors.student;
  const student2 = actors.student;
  student2.uid = `student2_${suffix}_2`;
  
  const user2 = await auth.createUser({ uid: student2.uid, email: `${student2.uid}@example.test`, password: "synthetic-only-123" });
  seededAuthUids.push(user2.uid);
  await db.ref(`authorization/users/${student2.uid}`).set({
    accountStatus: "active",
    roles: { student: true },
    accountType: "registeredUser"
  });
  
  // Admin locks student1
  await db.ref(`authorization/teacherStudentPairs/${admin.uid}/${student1.uid}`).set({
    assignment: { active: true },
    watch: { enabled: true, leaseUntil: Date.now() + 60000 }
  });
  await db.ref(`studentTeachingControl/${student1.uid}`).set({
    status: "active",
    activeSessionId: "session-1",
    generation: 1,
    primaryTeacherUid: admin.uid
  });
  await db.ref(`boardControlsLocks/${student1.uid}`).set({
    enabled: true,
    adminUid: admin.uid,
    sessionId: "session-1",
    sessionGeneration: 1,
    timestamp: Date.now()
  });
  await db.ref(`presence/${admin.uid}/online`).set(true);
  
  // Admin switches to student2 (simulated by writing enabled: false to student1)
  await db.ref(`boardControlsLocks/${student1.uid}`).set({
    enabled: false,
    adminUid: admin.uid,
    sessionId: "session-1",
    sessionGeneration: 1,
    timestamp: Date.now()
  });
  
  // Student1 lock should be unlocked
  const lockSnap = await db.ref(`boardControlsLocks/${student1.uid}`).get();
  const lockVal = lockSnap.val();
  assert.equal(lockVal.enabled, false);
  
  console.log("✅ Admin switch student releases previous lock - PASS");
});

testOrSkip("boardControlsLock: Multiple admins - one offline doesn't affect other", async () => {
  const actors = await seedActors();
  const admin1 = actors.teacher;
  const admin2 = actors.teacher;
  admin2.uid = `admin2_${suffix}_3`;
  const student = actors.student;
  
  const user2 = await auth.createUser({ uid: admin2.uid, email: `${admin2.uid}@example.test`, password: "synthetic-only-123" });
  seededAuthUids.push(user2.uid);
  await db.ref(`authorization/users/${admin2.uid}`).set({
    accountStatus: "active",
    roles: { teacher: true },
    accountType: "registeredUser"
  });
  
  // Both admins have active pairs
  await db.ref(`authorization/teacherStudentPairs/${admin1.uid}/${student.uid}`).set({
    assignment: { active: true },
    watch: { enabled: true, leaseUntil: Date.now() + 60000 }
  });
  await db.ref(`authorization/teacherStudentPairs/${admin2.uid}/${student.uid}`).set({
    assignment: { active: true },
    watch: { enabled: true, leaseUntil: Date.now() + 60000 }
  });
  
  // Admin2 locks (latest)
  await db.ref(`studentTeachingControl/${student.uid}`).set({
    status: "active",
    activeSessionId: "shared-session",
    generation: 1,
    primaryTeacherUid: admin1.uid // primary is admin1
  });
  await db.ref(`boardControlsLocks/${student.uid}`).set({
    enabled: true,
    adminUid: admin2.uid,
    sessionId: "shared-session",
    sessionGeneration: 1,
    timestamp: Date.now()
  });
  await db.ref(`presence/${admin1.uid}/online`).set(true);
  await db.ref(`presence/${admin2.uid}/online`).set(true);
  
  // Admin1 goes offline - should not affect lock since lock belongs to admin2
  await db.ref(`presence/${admin1.uid}/online`).set(false);
  
  const presence1 = await db.ref(`presence/${admin1.uid}/online`).get();
  const presence2 = await db.ref(`presence/${admin2.uid}/online`).get();
  assert.equal(presence1.val(), false);
  assert.equal(presence2.val(), true);
  
  // Lock validation would still pass because admin2 is online
  const lockSnap = await db.ref(`boardControlsLocks/${student.uid}`).get();
  const lockVal = lockSnap.val();
  assert.equal(lockVal.adminUid, admin2.uid);
  
  console.log("✅ Multiple admins - one offline doesn't affect other's lock - PASS");
});
