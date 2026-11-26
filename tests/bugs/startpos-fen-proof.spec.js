// PROOF-OF-ROOT-CAUSE test for the "Undo -> next move does not sync" bug.
//
// Hypothesis under test: the bug is caused by the production room model
// storing `fen: "startpos"` (see src/services/firebase.js createRoom) instead
// of the full FEN string. chess.load("startpos") THROWS ("Invalid FEN"), which
// breaks applyRemoteBoardState (src/pages/play.jsx) -- most visibly right after
// Undo, when `board.fen` reverts to the `h0` history entry ("startpos") and the
// local board can no longer be reset, desyncing the next move.
//
// This test does NOT touch any source file. Instead it:
//   1. Spawns the observer so the room is created with `fen: "startpos"`
//      (mirroring the real production createRoom path).
//   2. MONKEY-PATCHES the room data inside the test only: rewrites every
//      "startpos" in rooms/{roomId}/board and history/* to the full FEN.
//   3. After Undo, when the board reverts, patches again so "startpos" can
//      never reach a client.
//   4. Repeats: Move -> Undo -> Move and verifies the full sync pipeline.
//
// If the bug disappears under the valid FEN, "startpos" is the root cause.
//
// NOTE: chessground 9.2.1 does not expose `.cg` on the DOM element, so the
// board state is read by parsing the rendered <piece> layout from the DOM.
// The Admin's reception is verified via its live-rendered board.
//
// Evidence written to %TEMP%/kilo/startpos-proof-<room>.json
import { test, expect } from "@playwright/test";
import {
  BASE_URL, STUDENT_EMAIL, STUDENT_PASSWORD, OPPONENT_EMAIL, OPPONENT_PASSWORD,
  ADMIN_EMAIL, ADMIN_PASSWORD, FIREBASE_CONFIG, installBugHooks, loginUi, dragMove, spawnObserver,
  squarePoint, domFen,
} from "./helpers.js";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getDatabase, ref, get, update, remove, set } from "firebase/database";
import { writeFileSync, readFileSync } from "fs";
import { resolve } from "path";

const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";
const roomId = "startpos-proof-" + Date.now().toString(36);
let observer;

function wait(ms){return new Promise(r=>setTimeout(r,ms));}

async function readRoomBoard(rid, db){
  const s = await get(ref(db,`rooms/${rid}/board`));
  return s.exists()? s.val(): null;
}
async function resolveStudentUidByEmail(db, email){
  const snap = await get(ref(db, "presence"));
  if(!snap.exists()) return null;
  const val = snap.val() || {};
  for (const [uid, p] of Object.entries(val)) {
    const e = typeof p === "object" ? p.email : p;
    if (e === email) return uid;
  }
  return null;
}

async function waitForStudentLocalPlacement(page, place, timeoutMs=15000){
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const f = await domFen(page);
    if (f === place) return true;
    await wait(250);
  }
  return false;
}

// ===== THE MONKEY-PATCH (test-only) =====
// Rewrites every "startpos" in the room's board + history to the full FEN so
// that no client ever receives an unloadable FEN. This is the proposed fix,
// applied purely inside the test harness.
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const START_PLACE = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const E4_FEN   = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const E4_PLACE   = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR";
const D4_FEN  = "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1";
const D4_PLACE  = "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR";

async function patchStartposToFullFen(db, rid){
  const boardSnap = await get(ref(db, `rooms/${rid}/board`));
  if (boardSnap.exists() && boardSnap.val().fen === "startpos") {
    await update(ref(db, `rooms/${rid}/board`), { fen: START_FEN });
  }
  const histSnap = await get(ref(db, `rooms/${rid}/history`));
  if (histSnap.exists()) {
    const hist = histSnap.val() || {};
    for (const [k, v] of Object.entries(hist)) {
      if (v && v.fen === "startpos") {
        await update(ref(db, `rooms/${rid}/history/${k}`), { fen: START_FEN });
      }
    }
  }
}

test.describe.serial("PROOF: replacing startpos with a valid FEN fixes the undo->next-move bug", () => {
  const logPath = OUT_DIR + "\\startpos-proof-" + roomId + ".jsonl";

  test.beforeAll(async () => {
    writeFileSync(logPath, "");
    // Create the room with `fen: "startpos"` to mirror the production path.
    observer = spawnObserver(
      resolve("./tests/bugs/observer.mjs"),
      logPath,
      JSON.stringify({
        roomId,
        studentUid: STUDENT_EMAIL,
        opponentEmail: OPPONENT_EMAIL,
        opponentPassword: OPPONENT_PASSWORD,
        firebaseConfig: FIREBASE_CONFIG,
        fen: "startpos",
      })
    );
    for (let i = 0; i < 60; i++) {
      try { const t = readFileSync(logPath,"utf8").split("\n").filter(Boolean); if (t.some(l=>l.includes("room-created"))) break; } catch {}
      await wait(300);
    }
  });

  test.afterAll(async () => {
    if (observer) observer.kill("SIGKILL");
    try {
      const app = initializeApp(FIREBASE_CONFIG, "cleanup-" + Math.random());
      const auth = getAuth(app);
      await signInWithEmailAndPassword(auth, OPPONENT_EMAIL, OPPONENT_PASSWORD);
      const db = getDatabase(app);
      await remove(ref(db, `rooms/${roomId}`));
    } catch {}
  });

  test("after Undo, the next move syncs to the Admin once startpos is replaced with a valid FEN", async ({}) => {
    const browserS = await (await import("playwright")).chromium.launch({ headless: true });
    const student = await (await browserS.newContext()).newPage();
    await installBugHooks(student, "student");

    const browserA = await (await import("playwright")).chromium.launch({ headless: true });
    const admin = await (await browserA.newContext()).newPage();
    await installBugHooks(admin, "admin");

    // Writer DB (opponent creds => a room participant, allowed to patch).
    const writerApp = initializeApp(FIREBASE_CONFIG, "writer-" + Math.random());
    const writerAuth = getAuth(writerApp);
    await signInWithEmailAndPassword(writerAuth, OPPONENT_EMAIL, OPPONENT_PASSWORD);
    const writerDb = getDatabase(writerApp);

    // --- Student connects and joins the room (created with startpos) ---
    await loginUi(student, STUDENT_EMAIL, STUDENT_PASSWORD);
    await student.goto(`${BASE_URL}/#/play?room=${roomId}&join=1`);
    await student.waitForSelector(".cg-wrap", { timeout: 20000 });
    await student.waitForTimeout(3000);

    // Capture the RAW room board BEFORE patching: it must be "startpos"
    // (proving we are truly exercising the production bug condition).
    const rawBoardBeforePatch = await readRoomBoard(roomId, writerDb);
    console.log("RAW room board.fen before patch =", rawBoardBeforePatch && rawBoardBeforePatch.fen);

    const suid = await resolveStudentUidByEmail(writerDb, STUDENT_EMAIL);

    // --- Admin connects and WATCHES THE STUDENT (real connect flow) ---
    await loginUi(admin, ADMIN_EMAIL, ADMIN_PASSWORD);
    await admin.goto(`${BASE_URL}/#/admin`);
    await admin.waitForSelector("text=Admin - Teacher Panel", { timeout: 20000 });
    await admin.waitForTimeout(2000);
    await admin.getByTestId("watch-select").selectOption(`student:${suid}`, { timeout: 15000 });
    await admin.waitForTimeout(3000);

    // Reset any stale liveBoard left by a previous run (same Firebase account)
    // so the admin-receive signal we read later is fresh.
    try { await set(ref(writerDb, `liveBoards/${suid}`), null); } catch {}

    const sel = ".cg-wrap";

    // ---------- MONKEY-PATCH #1: startpos -> full FEN ----------
    await patchStartposToFullFen(writerDb, roomId);
    const patchedBoard = await readRoomBoard(roomId, writerDb);
    console.log("room board.fen after patch #1 =", patchedBoard && patchedBoard.fen);

    // chess.load succeeds: the student's LOCAL board reflects the valid FEN.
    const studentPatchedLocal = await waitForStudentLocalPlacement(student, START_PLACE);
    console.log("student local == START after patch #1?", studentPatchedLocal, "fen=", await domFen(student));

    // ---------- MOVE 1 (e2 -> e4) ----------
    // A legal drop completing through chessground proves movable.dests was
    // computed for the loaded position (drops are only accepted onto dests).
    await dragMove(student, sel, "e2", "e4", "white");
    await student.waitForTimeout(3000);
    const m1 = await readRoomBoard(roomId, writerDb);
    const studentM1Local = await domFen(student);
    const adminM1Local = await domFen(admin);

    // ---------- UNDO ----------
    await student.locator("button:has-text('Undo')").first().click();
    let undo = null;
    for (let i = 0; i < 50; i++) {
      const v = await readRoomBoard(roomId, writerDb);
      if (v && v.fen === START_FEN) { undo = v; break; }
      await wait(300);
    }
    await admin.waitForTimeout(2000);

    // ---------- MONKEY-PATCH #2: ensure the post-undo board has no startpos ----------
    await patchStartposToFullFen(writerDb, roomId);
    const patchedUndoBoard = await readRoomBoard(roomId, writerDb);
    console.log("room board.fen after patch #2 (post-undo) =", patchedUndoBoard && patchedUndoBoard.fen);
    if (!undo) {
      const v = await readRoomBoard(roomId, writerDb);
      if (v && v.fen === START_FEN) undo = v;
    }

    // chess.load succeeds post-undo: student local board resets to START.
    const studentUndoLocal = await waitForStudentLocalPlacement(student, START_PLACE);
    console.log("student local == START after undo?", studentUndoLocal, "fen=", await domFen(student));

    // ---------- MOVE 2 (d2 -> d4, a DIFFERENT move than the undone e2-e4) ----------
    await dragMove(student, sel, "d2", "d4", "white");
    await student.waitForTimeout(5000);
    const m2 = await readRoomBoard(roomId, writerDb);
    const studentM2Local = await domFen(student);
    const adminM2Local = await domFen(admin);

    const evidence = {
      rawBoardBeforePatch: rawBoardBeforePatch ? rawBoardBeforePatch.fen : null,
      suid,
      patchedBoard: patchedBoard ? patchedBoard.fen : null,
      studentPatchedLocal,
      m1: m1 ? { fen: m1.fen, rev: m1.rev, lastActionBy: m1.lastActionBy } : null,
      studentM1Local,
      adminM1Local,
      undo: undo ? { fen: undo.fen, rev: undo.rev, lastActionBy: undo.lastActionBy } : null,
      patchedUndoBoard: patchedUndoBoard ? patchedUndoBoard.fen : null,
      studentUndoLocal,
      m2: m2 ? { fen: m2.fen, rev: m2.rev, lastActionBy: m2.lastActionBy } : null,
      studentM2Local,
      adminM2Local,
    };
    writeFileSync(OUT_DIR + "\\startpos-proof-" + roomId + ".json", JSON.stringify(evidence, null, 2));

    console.log("=== EVIDENCE ===");
    console.log("rawBoardBeforePatch =", evidence.rawBoardBeforePatch);
    console.log("studentPatchedLocal =", studentPatchedLocal);
    console.log("m1        =", JSON.stringify(m1 && { fen: m1.fen, rev: m1.rev, by: m1.lastActionBy }));
    console.log("studentM1Local =", studentM1Local, " adminM1Local =", adminM1Local);
    console.log("undo      =", JSON.stringify(undo && { fen: undo.fen, rev: undo.rev, by: undo.lastActionBy }));
    console.log("studentUndoLocal =", studentUndoLocal);
    console.log("m2        =", JSON.stringify(m2 && { fen: m2.fen, rev: m2.rev, by: m2.lastActionBy }));
    console.log("studentM2Local =", studentM2Local, " adminM2Local =", adminM2Local);

    // --- Assertions ---
    // (a) The room truly started in the buggy "startpos" state.
    expect(evidence.rawBoardBeforePatch).toBe("startpos");
    // (b) chess.load succeeds: after patching, the student's local board shows
    //     the valid start position (load did not throw).
    expect(studentPatchedLocal).toBe(true);
    // (c) movable.dests updates: the e2->e4 drop completed, which chessground
    //     only permits when the target square is in movable.dests for the
    //     freshly loaded position.
    expect(m1?.fen).toBe(E4_FEN);
    // (d) handlePlayerMove + applyRoomMove executed and synced Move 1.
    expect(studentM1Local).toBe(E4_PLACE);
    expect(adminM1Local).toBe(E4_PLACE);
    // (e) Undo reverted the board to the valid start position.
    expect(undo).not.toBeNull();
    expect(undo?.fen).toBe(START_FEN);
    expect(studentUndoLocal).toBe(true); // chess.load succeeded post-undo
    // (f) THE REPORTED FAILING MOVE: boardVersion advanced and Move 2 syncs
    //     to the room board AND renders on the watching Admin board.
    expect(m2?.fen).toBe(D4_FEN);                  // Firebase room board updated (applyRoomMove)
    expect(m2?.rev).toBeGreaterThan(undo?.rev ?? 0); // board.rev incremented
    expect(studentM2Local).toBe(D4_PLACE);         // student's local board applied it
    expect(adminM2Local).toBe(D4_PLACE);           // Admin board rendered Move 2 (chess.load ok)

    await browserS.close();
    await browserA.close();
  });
});
