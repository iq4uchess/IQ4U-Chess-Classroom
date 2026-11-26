// Regression test for the ORIGINAL bug report (no refresh / no reconnect):
//
//   "Student and Admin are connected. Student makes moves normally.
//    Student presses Undo (syncs correctly). Student makes the next move.
//    That move does NOT synchronize to Admin."
//
// Focus window (ONLY this period):
//   Undo completed  ->  next student move  ->  Admin stops receiving updates
//
// This test reproduces the EXACT real-world connect flow:
//   - A Node observer creates the room and joins as a participant so the
//     paired room-undo path (performUndo) runs and auto-approves the undo.
//   - The STUDENT joins the room and moves normally.
//   - The ADMIN connects and WATCHES THE STUDENT (subscribeToStudent), which
//     auto-switches the admin board to the room (subscribeToRoom). This is the
//     normal teacher workflow ("Student and Admin are connected").
//
// At every step we capture, from a separate reader DB:
//   - rooms/{roomId}/board  -> fen, rev (boardVersion), lastActionBy
//   - The Admin board's RENDERED fen (chessground state)
//
// The discriminating assertion is:
//   adminBoardFenAfterMove2 === roomBoardFenAfterMove2
// i.e. after Undo, the next move must reach the Admin board.
//
// Evidence written to %TEMP%/kilo/undo-next-move-<room>.json
import { test, expect } from "@playwright/test";
import {
  BASE_URL, STUDENT_EMAIL, STUDENT_PASSWORD, OPPONENT_EMAIL, OPPONENT_PASSWORD,
  ADMIN_EMAIL, ADMIN_PASSWORD, FIREBASE_CONFIG, installBugHooks, loginUi, dragMove, spawnObserver,
  squarePoint, domFen,
} from "./helpers.js";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getDatabase, ref, get, remove } from "firebase/database";
import { writeFileSync, readFileSync } from "fs";
import { resolve } from "path";

const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";
const roomId = "undonext-" + Date.now().toString(36);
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
// Poll until the student's LOCAL board equals an expected placement (so we know the
// remote undo has been applied locally before we issue the next move).
async function waitForStudentLocalPlacement(student, place, timeoutMs=15000){
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const f = await domFen(student);
    if (f === place) return true;
    await wait(250);
  }
  return false;
}

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const E4_FEN   = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const NF3_FEN  = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPN/R1BQKBNR b KQkq - 1 1";

const START_PLACE = START_FEN.split(" ")[0];
const E4_PLACE   = E4_FEN.split(" ")[0];
const NF3_PLACE  = NF3_FEN.split(" ")[0];

test.describe.serial("ORIGINAL BUG: undo -> next move must still sync to the watching Admin", () => {
  const logPath = OUT_DIR + "\\undo-next-move-" + roomId + ".jsonl";

  test.beforeAll(async () => {
    writeFileSync(logPath, "");
    observer = spawnObserver(
      resolve("./tests/bugs/observer.mjs"),
      logPath,
      JSON.stringify({
        roomId,
        studentUid: STUDENT_EMAIL,
        opponentEmail: OPPONENT_EMAIL,
        opponentPassword: OPPONENT_PASSWORD,
        firebaseConfig: FIREBASE_CONFIG,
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
      const db = getDatabase(app);
      await remove(ref(db, `rooms/${roomId}`));
    } catch {}
  });

  test("after Undo, the next (different) student move still syncs to the Admin board", async ({}) => {
    const browserS = await (await import("playwright")).chromium.launch({ headless: true });
    const student = await (await browserS.newContext()).newPage();
    await installBugHooks(student, "student");
    student.on("console", (msg) => {
      const text = msg.text();
      if (
        /updateGround|handlePlayerMove|movable\.events\.after|events\.move|syncRoomBoard/.test(
          text
        )
      ) {
        console.log("[TRACE]", text);
      }
    });

    const browserA = await (await import("playwright")).chromium.launch({ headless: true });
    const admin = await (await browserA.newContext()).newPage();
    await installBugHooks(admin, "admin");
    admin.on("console", (msg) => {
      const text = msg.text();
      if (
        /updateGround|handlePlayerMove|movable\.events\.after|events\.move|syncRoomBoard/.test(
          text
        )
      ) {
        console.log("[TRACE]", text);
      }
    });

    // --- Reader DB (separate auth) for authoritative RTDB reads ---
    const readerApp = initializeApp(FIREBASE_CONFIG, "reader-" + Math.random());
    const readerAuth = getAuth(readerApp);
    await signInWithEmailAndPassword(readerAuth, OPPONENT_EMAIL, OPPONENT_PASSWORD);
    const readerDb = getDatabase(readerApp);

    // --- Student connects and joins the room ---
    await loginUi(student, STUDENT_EMAIL, STUDENT_PASSWORD);
    await student.goto(`${BASE_URL}/#/play?room=${roomId}&join=1`);
    await student.waitForSelector(".cg-wrap", { timeout: 20000 });
    await student.waitForTimeout(3000);

    const suid = await resolveStudentUidByEmail(readerDb, STUDENT_EMAIL);

    // --- Admin connects and WATCHES THE STUDENT (real connect flow) ---
    await loginUi(admin, ADMIN_EMAIL, ADMIN_PASSWORD);
    await admin.goto(`${BASE_URL}/#/admin`);
    await admin.waitForSelector("text=Admin - Teacher Panel", { timeout: 20000 });
    await admin.waitForTimeout(2000);
    // select the student in board 0's watch dropdown (option value = student:<uid>)
    await admin.getByTestId("watch-select").selectOption(`student:${suid}`, { timeout: 15000 });
    await admin.waitForTimeout(3000);

    const sel = ".cg-wrap";

    // ---------- MOVE 1 ----------
    await dragMove(student, sel, "e2", "e4", "white");
    await student.waitForTimeout(3000);
    const m1 = await readRoomBoard(roomId, readerDb);
    const adminM1 = await domFen(admin);

    // ---------- UNDO ----------
    await student.locator("button:has-text('Undo')").first().click();
    let undo = null;
    for (let i = 0; i < 50; i++) {
      const v = await readRoomBoard(roomId, readerDb);
      if (v && v.fen === START_FEN) { undo = v; break; }
      await wait(300);
    }
    await admin.waitForTimeout(2000);
    const adminUndo = await domFen(admin);

    // ---------- MOVE 2 (DIFFERENT from the undone move) ----------
    // Wait until the student's LOCAL board reflects the undo (START) so the
    // next move is issued against the correct position (not a stale one).
    const studentUndoLocal = await waitForStudentLocalPlacement(student, START_PLACE);
    console.log("student local board == START after undo?", studentUndoLocal, "fen=", await domFen(student));

    await dragMove(student, sel, "g1", "f3", "white");
    await student.waitForTimeout(5000);
    const m2 = await readRoomBoard(roomId, readerDb);
    const adminM2 = await domFen(admin);
    const studentM2Local = await domFen(student);

    const evidence = {
      suid,
      m1: m1 ? { fen: m1.fen, rev: m1.rev, lastActionBy: m1.lastActionBy } : null,
      adminM1,
      undo: undo ? { fen: undo.fen, rev: undo.rev, lastActionBy: undo.lastActionBy } : null,
      adminUndo,
      studentUndoLocal,
      m2: m2 ? { fen: m2.fen, rev: m2.rev, lastActionBy: m2.lastActionBy } : null,
      adminM2,
      studentM2Local,
    };
    writeFileSync(OUT_DIR + "\\undo-next-move-" + roomId + ".json", JSON.stringify(evidence, null, 2));

    console.log("=== EVIDENCE ===");
    console.log("m1        =", JSON.stringify(m1 && {fen:m1.fen, rev:m1.rev, by:m1.lastActionBy}));
    console.log("adminM1   =", adminM1);
    console.log("undo      =", JSON.stringify(undo && {fen:undo.fen, rev:undo.rev, by:undo.lastActionBy}));
    console.log("adminUndo =", adminUndo);
    console.log("studentM2Local =", studentM2Local);
    console.log("m2        =", JSON.stringify(m2 && {fen:m2.fen, rev:m2.rev, by:m2.lastActionBy}));
    console.log("adminM2   =", adminM2);

    // --- Assertions: the sync pipeline must NOT break after undo ---
    expect(m1?.fen).toBe(E4_FEN);                 // move 1 reaches room board
    expect(adminM1).toBe(E4_PLACE);               // admin (via student auto-switch) received move 1
    expect(undo).not.toBeNull();                  // undo reached room board
    expect(undo?.fen).toBe(START_FEN);            // undo reverted the board
    expect(adminUndo).toBe(START_PLACE);          // admin received the undo
    expect(studentM2Local).toBe(NF3_PLACE);       // student's local board applied the next move
    expect(m2?.fen).toBe(NF3_FEN);                // <-- next move reaches room board
    expect(m2?.rev).toBeGreaterThan(undo?.rev ?? 0); // boardVersion advanced after undo
    expect(adminM2).toBe(NF3_PLACE);              // <-- THE REPORTED FAILING MOVE: admin must receive it

    await browserS.close();
    await browserA.close();
  });
});
