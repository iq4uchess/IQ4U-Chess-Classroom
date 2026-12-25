import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { setTeacherWatch, setTeacherAssignment } from "../src/assignments.js";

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
let actorSequence = 0;
const seededAuthUids = [];
const testOrSkip = (name, options, fn) => test(name, { ...options, skip: !enabled }, fn);

const pairPath = (teacherUid, studentUid) => `authorization/teacherStudentPairs/${teacherUid}/${studentUid}`;
const authzPath = (uid) => `authorization/users/${uid}`;

function makeRequest(callerUid, studentUid, operationId, token = {}, dataExtra = {}) {
  return {
    auth: { uid: callerUid, token },
    data: { studentUid, operationId, ...dataExtra }
  };
}

async function createAuthUser(uid, email, disabled = false) {
  const user = await auth.createUser({ uid, email, password: "synthetic-only-123", disabled });
  seededAuthUids.push(user.uid);
  return user;
}

async function setAuthz(uid, roles, accountStatus = "active") {
  await db.ref(authzPath(uid)).set({ accountStatus, roles, accountLifecycleVersion: 0, revokedAfterAuthTimeSeconds: 0 });
}

async function setPair(teacherUid, studentUid, override = {}) {
  await db.ref(pairPath(teacherUid, studentUid)).set({
    assignment: { active: true, generation: 1 },
    watch: { enabled: true, leaseUntil: Date.now() + 86400000, watchGeneration: 1 },
    ...override
  });
}

before(async () => {
  if (!enabled) return;
  app = initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${DATABASE_NAMESPACE}`
  }, `authz-consistency-fixtures-${Date.now()}`);
  auth = getAuth(app);
  db = getDatabase(app);
  suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
});

after(async () => {
  if (!enabled) return;
  await Promise.all(seededAuthUids.map((uid) => auth.deleteUser(uid).catch(() => {})));
  if (app) await deleteApp(app);
});

// ---------------------------------------------------------------------------
// C1: Implicit student (no explicit roles.student row) can be watched
// ---------------------------------------------------------------------------

testOrSkip("setTeacherWatch accepts an implicit student with no authorization/users roles.student row", async () => {
  const teacher = await createAuthUser(`teaImp_${suffix}`, `teaImp_${suffix}@example.test`);
  const implicitStudent = await createAuthUser(`impS_${suffix}`, `impS_${suffix}@example.test`);

  await setAuthz(teacher.uid, { teacher: true });
  // NOTE: NO authorization/users row for implicitStudent at all — getActiveAccount
  // must resolve it as { student: true } via Firebase Auth.

  // Before fix: 400 "Student account must be active." (roles.student !== true on raw row)
  // After fix: succeeds via getActiveAccount implicit-student resolution
  const result = await setTeacherWatch(makeRequest(teacher.uid, implicitStudent.uid, `op-watch-imp-${suffix}`, {}, { enabled: true }));
  assert.equal(result.enabled, true);

  const pair = await db.ref(pairPath(teacher.uid, implicitStudent.uid)).get();
  assert.equal(pair.val().watch.enabled, true);
  assert.ok(Number(pair.val().watch.leaseUntil) > Date.now());
});

testOrSkip("setTeacherWatch accepts an explicit student with roles.student === true", async () => {
  const teacher = await createAuthUser(`teaExp_${suffix}`, `teaExp_${suffix}@example.test`);
  const explicitStudent = await createAuthUser(`expS_${suffix}`, `expS_${suffix}@example.test`);

  await setAuthz(teacher.uid, { teacher: true });
  await setAuthz(explicitStudent.uid, { student: true });

  const result = await setTeacherWatch(makeRequest(teacher.uid, explicitStudent.uid, `op-watch-exp-${suffix}`, {}, { enabled: true }));
  assert.equal(result.enabled, true);
});

testOrSkip("setTeacherWatch rejects a disabled student account", async () => {
  const teacher = await createAuthUser(`teaDis_${suffix}`, `teaDis_${suffix}@example.test`);
  const disabledStudent = await createAuthUser(`disS_${suffix}`, `disS_${suffix}@example.test`, true);

  await setAuthz(teacher.uid, { teacher: true });
  await setAuthz(disabledStudent.uid, { student: true }, "disabled");

  await assert.rejects(
    () => setTeacherWatch(makeRequest(teacher.uid, disabledStudent.uid, `op-watch-dis-${suffix}`, {}, { enabled: true })),
    (err) => err.code === "permission-denied" || err.code === "failed-precondition"
  );
});

testOrSkip("setTeacherWatch rejects a teacher account as the student target", async () => {
  const teacher = await createAuthUser(`teaT_${suffix}`, `teaT_${suffix}@example.test`);
  const targetTeacher = await createAuthUser(`tgtT_${suffix}`, `tgtT_${suffix}@example.test`);

  await setAuthz(teacher.uid, { teacher: true });
  await setAuthz(targetTeacher.uid, { teacher: true });

  await assert.rejects(
    () => setTeacherWatch(makeRequest(teacher.uid, targetTeacher.uid, `op-watch-tgt-${suffix}`, {}, { enabled: true })),
    (err) => err.code === "failed-precondition"
  );
});

testOrSkip("setTeacherWatch rejects unauthorized caller (guest, no role)", async () => {
  const guest = await createAuthUser(`guest_${suffix}`, `guest_${suffix}@example.test`);
  const student = await createAuthUser(`stuG_${suffix}`, `stuG_${suffix}@example.test`);

  await setAuthz(guest.uid, {});
  await setAuthz(student.uid, { student: true });

  await assert.rejects(
    () => setTeacherWatch(makeRequest(guest.uid, student.uid, `op-watch-guest-${suffix}`, {}, { enabled: true })),
    (err) => err.code === "permission-denied"
  );
});

testOrSkip("setTeacherAssignment accepts implicit student for assign action", async () => {
  const teacher = await createAuthUser(`teaAss_${suffix}`, `teaAss_${suffix}@example.test`);
  const implicitStudent = await createAuthUser(`impA_${suffix}`, `impA_${suffix}@example.test`);

  await setAuthz(teacher.uid, { teacher: true });
  // NO authorization/users row for implicitStudent

  const result = await setTeacherAssignment({
    auth: { uid: teacher.uid, token: {} },
    data: { teacherUid: teacher.uid, studentUid: implicitStudent.uid, active: true, operationId: `op-assign-imp-${suffix}` }
  });
  assert.equal(result.assignment.active, true);

  const pair = await db.ref(pairPath(teacher.uid, implicitStudent.uid)).get();
  assert.equal(pair.val().assignment.active, true);
});

// ---------------------------------------------------------------------------
// C1: Platform Admin authorization via RTDB (no custom claim) in setTeacherControl
// ---------------------------------------------------------------------------

testOrSkip("setTeacherControl board enable for platformAdmin uses RTDB role, not custom claim", async () => {
  const platformAdmin = await createAuthUser(`paCtrl_${suffix}`, `paCtrl_${suffix}@example.test`);
  const student = await createAuthUser(`stuPc_${suffix}`, `stuPc_${suffix}@example.test`);

  await setAuthz(platformAdmin.uid, { platformAdmin: true });
  await setAuthz(student.uid, { student: true });
  await setPair(platformAdmin.uid, student.uid);
  // Set up active session
  await db.ref(`studentTeachingControl/${student.uid}`).set({
    status: "active",
    activeSessionId: `sess-${suffix}`,
    generation: 1,
    primaryTeacherUid: platformAdmin.uid
  });

  // No platformAdmin claim in token
  const result = await setTeacherControl({
    auth: { uid: platformAdmin.uid, token: {} },
    data: {
      studentUid: student.uid,
      control: "board",
      enabled: true,
      operationId: `op-ctrl-pa-${suffix}`
    }
  });
  assert.equal(result.control, "board");
  assert.equal(result.enabled, true);

  const lock = await db.ref(`boardControlsLocks/${student.uid}`).get();
  assert.equal(lock.val().enabled, true);
  assert.equal(lock.val().adminUid, platformAdmin.uid);
});
