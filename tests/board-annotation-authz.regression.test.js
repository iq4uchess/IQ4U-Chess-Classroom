import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const readRoot = (rel) => readFileSync(join(rootDir, rel), "utf8");

// ---------------------------------------------------------------------------
// Regression: Admin -> Student board annotations never reached the student.
//
// Root cause (production-confirmed): writeBoardAnnotation rejected every
// student-scope write whose caller was not the student
// (callerUid !== data.id), with no teacher exception. Admin drawing on a
// watched student's board sends scope:"student", id:<studentUid>
// (src/hooks/useChessgroundBoards.js) whenever the student is not in a play
// room, so the callable returned permission-denied before the annotation
// gate/publication and nothing was ever written to
// boardAnnotations/students/{studentUid}. Student -> Admin worked because
// the student writes their own id. Fix: teaching-session exception in the
// existing handler (platformAdmin, or teacher with active assignment pair +
// live watch lease -- mirrors rooms.js board-reset authorization).
// ---------------------------------------------------------------------------

test("wiring: handler imports requireAnyRole and gatekeeps non-owner student writes", () => {
  const mgmt = readRoot("functions/src/rtdbManagement.js");
  assert.match(mgmt, /import \{ db, requireAnyRole, requireCaller, requireRole, sha256, RETENTION_MS \} from "\.\/shared\.js";/);
  assert.match(mgmt, /if \(data\.scope === "student" && callerUid !== data\.id\) \{/);
  assert.match(mgmt, /await requireAnyRole\(callerUid, \["teacher", "platformAdmin"\], request[.]auth\?[.]token\)/);
});

test("wiring: platformAdmin shortcut, teacher pair + live watch lease required", () => {
  const mgmt = readRoot("functions/src/rtdbManagement.js");
  assert.match(mgmt, /if \(callerAccount\?\.[r]oles\?\.[p]latformAdmin !== true\) \{/);
  assert.match(mgmt, /authorization\/teacherStudentPairs\/\$\{callerUid\}\/\$\{data\.id\}/);
  assert.match(mgmt, /pair\.assignment\?\.active === true && pair\.watch\?\.enabled === true/);
  assert.match(mgmt, /Number\(pair\.watch\?\.leaseUntil \|\| 0\) > Date\.now\(\)/);
  assert.match(mgmt, /authorized teaching session with that student/);
});

test("wiring: old blanket student-ownership rejection is gone", () => {
  const mgmt = readRoot("functions/src/rtdbManagement.js");
  assert.doesNotMatch(mgmt, /callerUid !== data\.id\) fail\("permission-denied", "A student may write only their own annotations\."\)/);
});

test("preservation: auth runs before gate; publication, parallel reads, awaited retention intact", () => {
  const mgmt = readRoot("functions/src/rtdbManagement.js");
  const authIdx = mgmt.indexOf("requireAnyRole(callerUid");
  const gateIdx = mgmt.indexOf("acquireAnnotationGate(data.scope, data.id");
  assert.ok(authIdx > -1 && gateIdx > authIdx, "authorization must precede gate acquisition");
  assert.match(mgmt, /const readOps = \[retentionFenceRef\.get\(\), db\(\)\.ref\(path\)\.get\(\)\]/);
  assert.match(mgmt, /await Promise\.all\(readOps\)/);
  assert.match(mgmt, /\[path\]: record/);
  assert.match(mgmt, /await refreshBoardAnnotationExpiryQueue\(data\.scope, data\.id, record, db\(\)\)/);
  const index = readRoot("functions/src/index.js");
  assert.match(index, /export const writeBoardAnnotationCallable\s*=\s*onCall\(/);
});

// ---------------------------------------------------------------------------
// Faithful replica of the authorization decision in writeBoardAnnotation
// (non-owner student-scope branch) + requireAnyRole role semantics.
// ---------------------------------------------------------------------------
function authorizeAnnotationWrite({ scope, id, callerUid, account, pair, now }) {
  if (scope === "student" && callerUid !== id) {
    const roles = account?.roles || {};
    if (roles.teacher !== true && roles.platformAdmin !== true) {
      throw new Error("permission-denied: An active Student, Teacher, or Platform Admin role is required.");
    }
    if (roles.platformAdmin !== true) {
      const p = pair || {};
      const inTeachingSession = p.assignment?.active === true && p.watch?.enabled === true
        && Number(p.watch?.leaseUntil || 0) > now;
      if (!inTeachingSession) throw new Error("permission-denied: teaching session required");
    }
  }
  return true;
}

const STUDENT = "student-uid-1";
const TEACHER = "teacher-uid-1";
const ADMIN = "platform-admin-1";
const OTHER_STUDENT = "student-uid-2";
const NOW = 1_700_000_000_000;
const livePair = { assignment: { active: true }, watch: { enabled: true, leaseUntil: NOW + 60_000 } };
const teacherAccount = { roles: { teacher: true } };
const adminAccount = { roles: { platformAdmin: true } };
const studentAccount = { roles: { student: true } };

test("authz: student writing own annotations allowed (Student -> Admin preserved)", () => {
  assert.equal(authorizeAnnotationWrite({ scope: "student", id: STUDENT, callerUid: STUDENT, account: studentAccount, pair: null, now: NOW }), true);
});

test("authz: teacher in teaching session allowed (Admin -> Student fixed)", () => {
  assert.equal(authorizeAnnotationWrite({ scope: "student", id: STUDENT, callerUid: TEACHER, account: teacherAccount, pair: livePair, now: NOW }), true);
});

test("authz: platformAdmin allowed without pair", () => {
  assert.equal(authorizeAnnotationWrite({ scope: "student", id: STUDENT, callerUid: ADMIN, account: adminAccount, pair: null, now: NOW }), true);
});

test("authz: teacher without assignment pair denied", () => {
  assert.throws(() => authorizeAnnotationWrite({ scope: "student", id: STUDENT, callerUid: TEACHER, account: teacherAccount, pair: null, now: NOW }), /permission-denied/);
});

test("authz: teacher with inactive assignment denied", () => {
  const pair = { assignment: { active: false }, watch: { enabled: true, leaseUntil: NOW + 60_000 } };
  assert.throws(() => authorizeAnnotationWrite({ scope: "student", id: STUDENT, callerUid: TEACHER, account: teacherAccount, pair, now: NOW }), /permission-denied/);
});

test("authz: teacher with watch disabled denied", () => {
  const pair = { assignment: { active: true }, watch: { enabled: false, leaseUntil: NOW + 60_000 } };
  assert.throws(() => authorizeAnnotationWrite({ scope: "student", id: STUDENT, callerUid: TEACHER, account: teacherAccount, pair, now: NOW }), /permission-denied/);
});

test("authz: teacher with expired watch lease denied", () => {
  const pair = { assignment: { active: true }, watch: { enabled: true, leaseUntil: NOW - 1 } };
  assert.throws(() => authorizeAnnotationWrite({ scope: "student", id: STUDENT, callerUid: TEACHER, account: teacherAccount, pair, now: NOW }), /permission-denied/);
});

test("authz: another student cannot write a student's annotations", () => {
  assert.throws(() => authorizeAnnotationWrite({ scope: "student", id: STUDENT, callerUid: OTHER_STUDENT, account: studentAccount, pair: livePair, now: NOW }), /permission-denied/);
});

test("authz: teacher pair is scoped to the assigned student only", () => {
  // Pair exists for STUDENT; writing to OTHER_STUDENT uses a different pair key (absent).
  assert.throws(() => authorizeAnnotationWrite({ scope: "student", id: OTHER_STUDENT, callerUid: TEACHER, account: teacherAccount, pair: null, now: NOW }), /permission-denied/);
});

test("authz: room scope unchanged (no caller-ownership restriction at this layer)", () => {
  assert.equal(authorizeAnnotationWrite({ scope: "room", id: "room-1", callerUid: TEACHER, account: teacherAccount, pair: null, now: NOW }), true);
  assert.equal(authorizeAnnotationWrite({ scope: "room", id: "room-1", callerUid: STUDENT, account: studentAccount, pair: null, now: NOW }), true);
});

// ---------------------------------------------------------------------------
// Bidirectional publication simulation: authorized writes publish to
// boardAnnotations/students/{id}; opposite-side listeners observe arrows,
// circles, single removal and clear-all. Unauthorized writes publish nothing.
// ---------------------------------------------------------------------------
test("bidirectional: arrows/circles/removal/clear sync both directions; unauthorized write publishes nothing", () => {
  const store = new Map();
  const accounts = { [STUDENT]: studentAccount, [TEACHER]: teacherAccount, [ADMIN]: adminAccount, [OTHER_STUDENT]: studentAccount };
  const pairs = { [`${TEACHER}/${STUDENT}`]: livePair };
  let tick = NOW;
  const seenByStudent = [];
  const seenByAdmin = [];

  function write(callerUid, shapes) {
    authorizeAnnotationWrite({
      scope: "student", id: STUDENT, callerUid,
      account: accounts[callerUid], pair: pairs[`${callerUid}/${STUDENT}`] || null, now: tick,
    });
    tick += 1;
    const record = { shapes, updatedBy: callerUid, updatedAt: tick };
    store.set(`boardAnnotations/students/${STUDENT}`, record);
    seenByStudent.push(record);
    seenByAdmin.push(record);
    return record;
  }

  const arrow = { orig: "e2", dest: "e4", brush: "green" };
  const circle = { orig: "e4", brush: "red" };

  // Student draws arrow -> Admin sees it (pre-existing working direction).
  let rec = write(STUDENT, [arrow]);
  assert.equal(rec.updatedBy, STUDENT);
  assert.deepEqual(seenByAdmin.at(-1).shapes, [arrow]);

  // Teacher (teaching session) draws circle -> Student sees it (fixed direction).
  rec = write(TEACHER, [arrow, circle]);
  assert.equal(rec.updatedBy, TEACHER);
  assert.deepEqual(seenByStudent.at(-1).shapes, [arrow, circle]);
  assert.ok(seenByStudent.at(-1).updatedAt > seenByAdmin.at(-2).updatedAt);

  // Platform admin removes the circle -> Student sees single arrow.
  rec = write(ADMIN, [arrow]);
  assert.deepEqual(seenByStudent.at(-1).shapes, [arrow]);

  // Student clear-all -> Admin sees empty.
  rec = write(STUDENT, []);
  assert.deepEqual(seenByAdmin.at(-1).shapes, []);

  // Unauthorized: other student attempts write -> denied, record untouched.
  const before = store.get(`boardAnnotations/students/${STUDENT}`);
  assert.throws(() => write(OTHER_STUDENT, [circle]), /permission-denied/);
  assert.equal(store.get(`boardAnnotations/students/${STUDENT}`), before);
  assert.equal(seenByStudent.length, 4);
  assert.equal(seenByAdmin.length, 4);
});
