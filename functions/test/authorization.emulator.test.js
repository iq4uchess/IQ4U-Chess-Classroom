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
const controlPath = (uid) => `studentTeachingControl/${uid}`;
async function transactionAgainstCurrent(ref, update) {
  const observed = (await ref.once("value")).val();
  return ref.transaction((current) => update(current ?? observed), undefined, false);
}

before(async () => {
  if (!enabled) return;
  app = initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${DATABASE_NAMESPACE}`
  }, `authorization-fixtures-${Date.now()}`);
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

function isPlatformAdmin(account) { return account?.accountStatus === "active" && account.roles?.platformAdmin === true; }
function isActiveTeacher(account) { return account?.accountStatus === "active" && account.roles?.teacher === true; }
function sessionTeacherCanRead(control, teacherUid, sessionGeneration, viewGeneration) {
  const member = control?.members?.[teacherUid];
  return control?.status === "active"
    && Number(control.generation) === Number(sessionGeneration)
    && member?.status === "active"
    && Number(member.viewGeneration) === Number(viewGeneration)
    && control.activeSessionId === member.sessionId;
}

testOrSkip("synthetic actor fixtures define Student, Teacher, dual-role Super Admin and Guest identities", {}, async () => {
  const users = await seedActors();
  assert.deepEqual(users.student.roles, { student: true });
  assert.deepEqual(users.teacher.roles, { teacher: true });
  assert.deepEqual(users.superAdmin.roles, { platformAdmin: true, teacher: true });
  assert.equal(users.guest.accountType, "anonymousGuest");
  const authUsers = await Promise.all(Object.values(users).map((a) => auth.getUser(a.uid)));
  assert.equal(authUsers.length, 4);
  assert.ok(authUsers.filter((u) => u.email).every((u) => u.email.endsWith("@example.test")));
  assert.equal(authUsers.find((u) => u.uid === users.guest.uid).providerData.length, 0);
  const guestClaims = JSON.parse(Buffer.from(users.guest.idToken.split(".")[1], "base64url").toString("utf8"));
  assert.equal(guestClaims.firebase.sign_in_provider, "anonymous");
});

testOrSkip("Platform Admin global authority is independent of session membership and disabled Admin is denied", {}, async () => {
  const users = await seedActors();
  const admin = (await db.ref(`authorization/users/${users.superAdmin.uid}`).get()).val();
  assert.equal(isPlatformAdmin(admin), true);
  assert.equal(sessionTeacherCanRead(null, users.superAdmin.uid, 0, 0), false); // app authority does not depend on a session
  await db.ref(`authorization/users/${users.superAdmin.uid}/accountStatus`).set("disabled");
  assert.equal(isPlatformAdmin((await db.ref(`authorization/users/${users.superAdmin.uid}`).get()).val()), false);
});

testOrSkip("one Student canonical control admits exactly one primary claim; concurrent second claim observes Busy", {}, async () => {
  const users = await seedActors();
  const path = controlPath(users.student.uid);
  const claim = (uid) => db.ref(path).transaction((current) => {
    const value = current || makeSessionControl();
    if (value.status === "active") return;
    const generation = Number(value.generation || 0) + 1;
    const sessionId = `session_${uid}_${suffix}`;
    return {
      ...value,
      status: "active",
      generation,
      activeSessionId: sessionId,
      primaryTeacherUid: uid,
      members: { [uid]: { status: "active", role: "primary", sessionId, viewGeneration: 1 } },
      teacherViews: { [uid]: { [generation]: { 1: { data: { studentUid: users.student.uid, displayName: "Synthetic Student" } } } } }
    };
  }, undefined, false);
  const outcomes = await Promise.all([claim(users.teacher.uid), claim(users.superAdmin.uid)]);
  assert.equal(outcomes.filter((result) => result.committed).length, 1);
  const control = (await db.ref(path).get()).val();
  assert.equal(control.status, "active");
  assert.ok(control.primaryTeacherUid === users.teacher.uid || control.primaryTeacherUid === users.superAdmin.uid);
  assert.equal(Object.values(control.members).filter((member) => member.role === "primary" && member.status === "active").length, 1);
});

testOrSkip("approved co-teacher shares the same session; unapproved Teacher is denied", {}, async () => {
  const users = await seedActors();
  const path = controlPath(users.student.uid);
  const sessionId = `session_primary_${suffix}`;
  const initial = makeSessionControl({
    status: "active", generation: 1, activeSessionId: sessionId,
    primaryTeacherUid: users.teacher.uid,
    members: {
      [users.teacher.uid]: { status: "active", role: "primary", sessionId, viewGeneration: 1 },
      [users.superAdmin.uid]: { status: "requested", role: "coTeacher", sessionId, viewGeneration: 0 }
    },
    teacherViews: { [users.teacher.uid]: { 1: { 1: { data: { studentUid: users.student.uid } } } } }
  });
  await db.ref(path).set(initial);
  const decision = await transactionAgainstCurrent(db.ref(path), (current) => {
    if (current?.primaryTeacherUid !== users.teacher.uid || current.members?.[users.superAdmin.uid]?.status !== "requested") return;
    const member = { ...current.members[users.superAdmin.uid], status: "active", viewGeneration: 1 };
    return {
      ...current,
      members: { ...current.members, [users.superAdmin.uid]: member },
      teacherViews: { ...current.teacherViews, [users.superAdmin.uid]: { [current.generation]: { 1: { data: { studentUid: users.student.uid } } } } }
    };
  }, undefined, false);
  assert.equal(decision.committed, true);
  const control = (await db.ref(path).get()).val();
  assert.equal(control.activeSessionId, sessionId);
  assert.equal(control.primaryTeacherUid, users.teacher.uid);
  assert.equal(sessionTeacherCanRead(control, users.superAdmin.uid, 1, 1), true);
  assert.equal(sessionTeacherCanRead(control, `outsider_${suffix}`, 1, 1), false);
});

testOrSkip("ending a session revokes all member views and a new session cannot read the old generation", {}, async () => {
  const users = await seedActors();
  const path = controlPath(users.student.uid);
  const oldSession = `old_${suffix}`;
  await db.ref(path).set(makeSessionControl({
    status: "active", generation: 7, activeSessionId: oldSession, primaryTeacherUid: users.teacher.uid,
    members: { [users.teacher.uid]: { status: "active", role: "primary", sessionId: oldSession, viewGeneration: 2 } },
    teacherViews: { [users.teacher.uid]: { 7: { 2: { data: { studentUid: users.student.uid } } } } }
  }));
  await transactionAgainstCurrent(db.ref(path), (current) => ({
    ...current, status: "ended", generation: current.generation + 1, activeSessionId: null,
    primaryTeacherUid: null, members: {}, teacherViews: {}
  }), undefined, false);
  const ended = (await db.ref(path).get()).val();
  assert.equal(sessionTeacherCanRead(ended, users.teacher.uid, 7, 2), false);
  // RTDB removes empty objects during serialization, so a cleared map reads
  // back as undefined rather than {}.
  assert.deepEqual(ended.teacherViews ?? {}, {});
  await transactionAgainstCurrent(db.ref(path), (current) => ({
    ...current, status: "active", generation: current.generation + 1, activeSessionId: `new_${suffix}`,
    primaryTeacherUid: users.superAdmin.uid,
    members: { [users.superAdmin.uid]: { status: "active", role: "primary", sessionId: `new_${suffix}`, viewGeneration: 1 } },
    teacherViews: { [users.superAdmin.uid]: { [current.generation + 1]: { 1: { data: { studentUid: users.student.uid } } } } }
  }), undefined, false);
  const next = (await db.ref(path).get()).val();
  assert.equal(sessionTeacherCanRead(next, users.teacher.uid, 7, 2), false);
  assert.equal(sessionTeacherCanRead(next, users.superAdmin.uid, next.generation, 1), true);
});

testOrSkip("revoking one co-teacher fences only that view; other active members remain authorized", {}, async () => {
  const users = await seedActors();
  const path = controlPath(users.student.uid);
  const sessionId = `shared_${suffix}`;
  await db.ref(path).set(makeSessionControl({
    status: "active", generation: 4, activeSessionId: sessionId, primaryTeacherUid: users.teacher.uid,
    members: {
      [users.teacher.uid]: { status: "active", role: "primary", sessionId, viewGeneration: 1 },
      [users.superAdmin.uid]: { status: "active", role: "coTeacher", sessionId, viewGeneration: 5 }
    },
    teacherViews: {
      [users.teacher.uid]: { 4: { 1: { data: { studentUid: users.student.uid } } } },
      [users.superAdmin.uid]: { 4: { 5: { data: { studentUid: users.student.uid } } } }
    }
  }));
  await transactionAgainstCurrent(db.ref(path), (current) => {
    const members = { ...current.members, [users.superAdmin.uid]: { ...current.members[users.superAdmin.uid], status: "revoked", viewGeneration: 6 } };
    const teacherViews = { ...current.teacherViews };
    delete teacherViews[users.superAdmin.uid];
    return { ...current, members, teacherViews };
  }, undefined, false);
  const control = (await db.ref(path).get()).val();
  assert.equal(sessionTeacherCanRead(control, users.superAdmin.uid, 4, 5), false);
  assert.equal(sessionTeacherCanRead(control, users.teacher.uid, 4, 1), true);
});

testOrSkip("delayed old-generation publisher cannot commit after session revocation", {}, async () => {
  const users = await seedActors();
  const path = controlPath(users.student.uid);
  const oldSession = `old_${suffix}`;
  await db.ref(path).set(makeSessionControl({
    status: "active", generation: 9, activeSessionId: oldSession, primaryTeacherUid: users.teacher.uid,
    members: { [users.teacher.uid]: { status: "active", role: "primary", sessionId: oldSession, viewGeneration: 3 } },
    teacherViews: {}
  }));
  await transactionAgainstCurrent(db.ref(path), (current) => ({ ...current, status: "ended", generation: 10, activeSessionId: null, members: {}, teacherViews: {} }));
  const stalePublish = await transactionAgainstCurrent(db.ref(path), (current) => {
    if (!sessionTeacherCanRead(current, users.teacher.uid, 9, 3)) return;
    return { ...current, teacherViews: { ...current.teacherViews, [users.teacher.uid]: { 9: { 3: { data: { stale: true } } } } } };
  }, undefined, false);
  assert.equal(stalePublish.committed, false);
  assert.deepEqual((await db.ref(path).child("teacherViews").get()).val() ?? {}, {});
});

testOrSkip("Platform Admin may inspect canonical session state through an Admin operation model without membership", {}, async () => {
  const users = await seedActors();
  const path = controlPath(users.student.uid);
  const control = makeSessionControl({ status: "active", generation: 2, activeSessionId: `active_${suffix}`, primaryTeacherUid: users.teacher.uid });
  await db.ref(path).set(control);
  const account = (await db.ref(`authorization/users/${users.superAdmin.uid}`).get()).val();
  assert.equal(isPlatformAdmin(account), true);
  assert.notEqual(account.uid, control.primaryTeacherUid);
  assert.equal((await db.ref(path).get()).val().activeSessionId, control.activeSessionId);
});

testOrSkip("fixture paths are canonical and contain no assignment authorization records", {}, async () => {
  const users = await seedActors();
  const control = makeSessionControl();
  await db.ref(controlPath(users.student.uid)).set(control);
  assert.ok((await db.ref(controlPath(users.student.uid)).get()).exists());
  assert.equal((await db.ref(`authorization/teacherStudentPairs/${users.teacher.uid}/${users.student.uid}`).get()).exists(), false);
});
