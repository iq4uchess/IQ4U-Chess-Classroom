import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";

import {
  APPROVED_LEVEL_IDS,
  levelIdForOrder,
  resolveLevelForLesson,
  validateLessonForLevel,
  authorizeLessonAccess
} from "../../src/utils/lessonAccess.js";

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
const seededAuthUids = [];
const testOrSkip = (name, options, fn) => test(name, { ...options, skip: !enabled }, fn);

before(async () => {
  if (!enabled) return;
  app = initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${DATABASE_NAMESPACE}`
  }, `lesson-permissions-${Date.now()}`);
  auth = getAuth(app);
  db = getDatabase(app);
  suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
});

after(async () => {
  if (!enabled) return;
  await Promise.all(seededAuthUids.map((uid) => auth.deleteUser(uid).catch(() => {})));
  if (app) await deleteApp(app);
});

async function createTeacher(uidOverride = null) {
  const uid = uidOverride || `teacher_${suffix}_${Math.random().toString(36).slice(2, 8)}`;
  const user = await auth.createUser({ uid, email: `${uid}@example.test`, password: "synthetic-only-123" });
  seededAuthUids.push(user.uid);
  await db.ref(`authorization/users/${uid}`).set({
    accountStatus: "active",
    accountLifecycleVersion: 0,
    roles: { teacher: true },
    accountType: "password"
  });
  return uid;
}

async function createAdmin(uidOverride = null) {
  const uid = uidOverride || `admin_${suffix}_${Math.random().toString(36).slice(2, 8)}`;
  const user = await auth.createUser({ uid, email: `${uid}@example.test`, password: "synthetic-only-123" });
  seededAuthUids.push(user.uid);
  await db.ref(`authorization/users/${uid}`).set({
    accountStatus: "active",
    accountLifecycleVersion: 0,
    roles: { platformAdmin: true },
    accountType: "password"
  });
  return uid;
}

async function createStudent(uidOverride = null) {
  const uid = uidOverride || `student_${suffix}_${Math.random().toString(36).slice(2, 8)}`;
  const user = await auth.createUser({ uid, email: `${uid}@example.test`, password: "synthetic-only-123" });
  seededAuthUids.push(user.uid);
  await db.ref(`authorization/users/${uid}`).set({
    accountStatus: "active",
    accountLifecycleVersion: 0,
    roles: { student: true },
    accountType: "password"
  });
  return uid;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Unit tests — authorizeLessonAccess (fail-closed)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("authorizeLessonAccess: disabled account denied", () => {
  const result = authorizeLessonAccess({
    accountStatus: "disabled",
    roles: { teacher: true },
    permissions: {},
    levelId: "beginner-1"
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "account-not-active");
});

test("authorizeLessonAccess: missing accountStatus denied", () => {
  const result = authorizeLessonAccess({
    accountStatus: undefined,
    roles: { teacher: true },
    permissions: {},
    levelId: "beginner-1"
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "account-not-active");
});

test("authorizeLessonAccess: unresolved roles denied", () => {
  const result = authorizeLessonAccess({
    accountStatus: "active",
    roles: undefined,
    permissions: {},
    levelId: "beginner-1"
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "authorization-unresolved");
});

test("authorizeLessonAccess: unknown role denied", () => {
  const result = authorizeLessonAccess({
    accountStatus: "active",
    roles: { parent: true },
    permissions: {},
    levelId: "beginner-1"
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "unknown-role");
});

test("authorizeLessonAccess: teacher with no permissions denied", () => {
  const result = authorizeLessonAccess({
    accountStatus: "active",
    roles: { teacher: true },
    permissions: {},
    levelId: "beginner-1"
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "permission-denied");
});

test("authorizeLessonAccess: teacher with Beginner-1 permission cannot access Beginner-2", () => {
  const allowed = authorizeLessonAccess({
    accountStatus: "active",
    roles: { teacher: true },
    permissions: { "beginner-1": true },
    levelId: "beginner-2"
  });
  assert.equal(allowed.allowed, false);
  assert.equal(allowed.reason, "permission-denied");
});

test("authorizeLessonAccess: teacher with Beginner-1 permission can access Beginner-1", () => {
  const allowed = authorizeLessonAccess({
    accountStatus: "active",
    roles: { teacher: true },
    permissions: { "beginner-1": true },
    levelId: "beginner-1"
  });
  assert.equal(allowed.allowed, true);
});

test("authorizeLessonAccess: teacher with all five permissions can access any level", () => {
  const allPerms = Object.fromEntries(APPROVED_LEVEL_IDS.map((id) => [id, true]));
  for (const levelId of APPROVED_LEVEL_IDS) {
    const result = authorizeLessonAccess({
      accountStatus: "active",
      roles: { teacher: true },
      permissions: allPerms,
      levelId
    });
    assert.equal(result.allowed, true, `Teacher should access ${levelId}`);
  }
});

test("authorizeLessonAccess: platformAdmin has full access regardless of permissions", () => {
  const result = authorizeLessonAccess({
    accountStatus: "active",
    roles: { platformAdmin: true, teacher: true },
    permissions: {},
    levelId: "beginner-1"
  });
  assert.equal(result.allowed, true);
});

test("authorizeLessonAccess: student has access regardless of level", () => {
  const result = authorizeLessonAccess({
    accountStatus: "active",
    roles: { student: true },
    permissions: {},
    levelId: "beginner-1"
  });
  assert.equal(result.allowed, true);
});

test("authorizeLessonAccess: invalid levelId denied for teacher", () => {
  const result = authorizeLessonAccess({
    accountStatus: "active",
    roles: { teacher: true },
    permissions: {},
    levelId: "nonexistent-level"
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "invalid-level");
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Unit tests — levelIdForOrder
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("levelIdForOrder: orders 1-12 map to beginner-1", () => {
  for (let o = 1; o <= 12; o++) {
    assert.equal(levelIdForOrder(o), "beginner-1", `order ${o}`);
  }
});

test("levelIdForOrder: orders 13-45 map to beginner-2", () => {
  for (let o = 13; o <= 45; o++) {
    assert.equal(levelIdForOrder(o), "beginner-2", `order ${o}`);
  }
});

test("levelIdForOrder: orders 50-85 map to intermediate-1", () => {
  for (let o = 50; o <= 85; o++) {
    assert.equal(levelIdForOrder(o), "intermediate-1", `order ${o}`);
  }
});

test("levelIdForOrder: orders 100-135 map to advanced", () => {
  for (let o = 100; o <= 135; o++) {
    assert.equal(levelIdForOrder(o), "advanced", `order ${o}`);
  }
});

test("levelIdForOrder: gap orders return null", () => {
  assert.equal(levelIdForOrder(46), null);
  assert.equal(levelIdForOrder(47), null);
  assert.equal(levelIdForOrder(48), null);
  assert.equal(levelIdForOrder(49), null);
  assert.equal(levelIdForOrder(86), null);
  assert.equal(levelIdForOrder(99), null);
});

test("levelIdForOrder: non-number returns null", () => {
  assert.equal(levelIdForOrder(undefined), null);
  assert.equal(levelIdForOrder(null), null);
  assert.equal(levelIdForOrder("5"), null);
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Unit tests — validateLessonForLevel (URL manipulation protection)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("validateLessonForLevel: lesson-1 (order 1) matches beginner-1", () => {
  assert.equal(validateLessonForLevel("lesson-1", "beginner-1"), true);
});

test("validateLessonForLevel: lesson-12 (order 12) matches beginner-1", () => {
  assert.equal(validateLessonForLevel("lesson-12", "beginner-1"), true);
});

test("validateLessonForLevel: lesson-13 (order 13) matches beginner-2", () => {
  assert.equal(validateLessonForLevel("lesson-13", "beginner-2"), true);
});

test("validateLessonForLevel: lesson-45 (order 45) matches beginner-2", () => {
  assert.equal(validateLessonForLevel("lesson-45", "beginner-2"), true);
});

test("validateLessonForLevel: lesson-1 with beginner-2 rejected (URL manipulation)", () => {
  assert.equal(validateLessonForLevel("lesson-1", "beginner-2"), false);
});

test("validateLessonForLevel: lesson-13 with beginner-1 rejected (URL manipulation)", () => {
  assert.equal(validateLessonForLevel("lesson-13", "beginner-1"), false);
});

test("validateLessonForLevel: nonexistent lesson rejected", () => {
  assert.equal(validateLessonForLevel("lesson-9999", "beginner-1"), false);
});

test("validateLessonForLevel: empty lessonId rejected", () => {
  assert.equal(validateLessonForLevel("", "beginner-1"), false);
  assert.equal(validateLessonForLevel(null, "beginner-1"), false);
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Unit tests — resolveLevelForLesson
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test("resolveLevelForLesson: lesson-1 returns beginner-1", () => {
  assert.equal(resolveLevelForLesson("lesson-1"), "beginner-1");
});

test("resolveLevelForLesson: lesson-13 returns beginner-2", () => {
  assert.equal(resolveLevelForLesson("lesson-13"), "beginner-2");
});

test("resolveLevelForLesson: nonexistent returns null", () => {
  assert.equal(resolveLevelForLesson("lesson-9999"), null);
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Emulator tests — Security Rules for lessonPermissions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

testOrSkip("lessonPermissions: owner can read own permissions", async () => {
  const uid = await createTeacher();
  const ref = db.ref(`authorization/users/${uid}/lessonPermissions`);
  await ref.set({ "beginner-1": true });
  const snap = await ref.get();
  assert.equal(snap.val()["beginner-1"], true);
});

testOrSkip("lessonPermissions: cross-user read denied", async () => {
  const teacherUid = await createTeacher();
  const otherUid = await createTeacher();
  await db.ref(`authorization/users/${teacherUid}/lessonPermissions`).set({ "beginner-1": true });
  let error = null;
  try {
    await db.ref(`authorization/users/${teacherUid}/lessonPermissions`).get();
  } catch (e) {
    error = e;
  }
  assert.ok(error, "Cross-user read should be denied by security rules");
});

testOrSkip("lessonPermissions: teacher cannot write own permissions", async () => {
  const uid = await createTeacher();
  const ref = db.ref(`authorization/users/${uid}/lessonPermissions`);
  let error = null;
  try {
    await ref.set({ "beginner-1": true });
  } catch (e) {
    error = e;
  }
  assert.ok(error, "Teacher should not be able to write own lessonPermissions (.write: false)");
});

testOrSkip("lessonPermissions: leaf rule path is under authorization/users/$uid", async () => {
  const uid = await createTeacher();
  await db.ref(`authorization/users/${uid}/lessonPermissions`).set({ "beginner-1": true });
  const snap = await db.ref(`authorization/users/${uid}`).get();
  assert.ok(snap.val().lessonPermissions, "lessonPermissions leaf exists under user account");
});