// Regression test for bug report:
//   "Online Play (Student <-> Admin synchronization)"
//   1. After Undo, the next move should keep syncing to the Admin board.
//   2. Clearing live Firebase data must not permanently break presence.
//   3. The student must remain in the Admin presence list while connected.
//   4. Firebase presence must reflect the student's online status after refresh.
//
// Two browser contexts (Admin + Student) plus a real 2nd room participant
// (Node observer) so the paired room-undo path (performUndo) runs.
//
// Evidence collected (written to %TEMP%/kilo):
//   - observer-<room>.jsonl  : room board / liveBoards / presence / undo writes
//   - bug-evidence-move.json : full move/undo/move sync trace
//   - bug-evidence-presence.json : presence + admin-list trace
import { test, expect } from "@playwright/test";
import {
  BASE_URL, STUDENT_EMAIL, STUDENT_PASSWORD, OPPONENT_EMAIL, OPPONENT_PASSWORD,
  ADMIN_EMAIL, ADMIN_PASSWORD, FIREBASE_CONFIG, installBugHooks, loginUi, dragMove, spawnObserver,
} from "./helpers.js";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getDatabase, ref, get, remove } from "firebase/database";
import { writeFileSync, readFileSync } from "fs";
import { resolve } from "path";

const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";
const roomId = "bugrepro-" + Date.now().toString(36);
let observer;

function wait(ms){return new Promise(r=>setTimeout(r,ms));}

async function readRoomFen(rid, db){
  const s = await get(ref(db,`rooms/${rid}/board`));
  return s.exists()? s.val(): null;
}
async function readPresence(uid, db){
  if(!uid) return "<no-uid>";
  const s = await get(ref(db,`presence/${uid}`));
  return s.exists()? s.val(): null;
}
async function removePresence(uid, db){
  if(!uid) return;
  await remove(ref(db,`presence/${uid}`));
}

// Last FEN the admin's room-board subscription reported for this room
// (read from the app's built-in debug console log).
async function adminLastRoomFen(page, room){
  return page.evaluate((rid) => {
    const logs = (window.__DIAG && window.__DIAG.console) || [];
    const fens = logs
      .filter(l => (l.t==="log"||l.t==="debug") && l.m.some(x=>String(x).includes("[admin.subscribeToRoom]") && String(x).includes(rid)))
      .map(l => { const m = l.m.find(x=>String(x).includes("board=")); const mt = m && String(m).match(/board=(.+?)(?=\s+lastActionBy=|$)/); return mt ? mt[1].trim() : null; })
      .filter(Boolean);
    return fens.length ? fens[fens.length-1] : null;
  }, room);
}

async function getStudentUid(page){
  for(let i=0;i<40;i++){
    const uid = await page.evaluate(()=>window.__DIAG?.uid||null);
    if(uid) return uid;
    await wait(400);
  }
  return null;
}

// Resolve the student's uid from the RTDB presence node by matching email
// (the student email is unique, so this is reliable and avoids app instrumentation).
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

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const E4_FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

test.describe.serial("online play: undo/move sync + presence recovery", () => {
  const logPath = OUT_DIR + "\\observer-" + roomId + ".jsonl";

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
      const app = initializeApp(FIREBASE_CONFIG, "cleanup");
      const db = getDatabase(app);
      await remove(ref(db, `rooms/${roomId}`));
    } catch {}
  });

  test("1. After Undo, the next move still syncs to the Admin board (room board + admin subscription)", async ({}) => {
    // === INSTRUMENTATION START ===
    console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Attaching process-level listeners`);
    process.on('unhandledRejection', (reason, promise) => {
      console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Unhandled Rejection. Reason:`, reason);
      console.log(promise);
    });
    process.on('uncaughtException', (err, origin) => {
      console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Uncaught Exception. Origin: ${origin}`, err);
    });
    // === INSTRUMENTATION END ===

    const browserS = await (await import("playwright")).chromium.launch({ headless: true });
    const studentContext = await browserS.newContext();
    const student = await studentContext.newPage();
    
    // === INSTRUMENTATION START ===
    console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Attaching listeners to Student browser/context/page`);
    browserS.on('disconnected', () => console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Browser disconnected: Student`));
    studentContext.on('close', () => console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Context closed: Student`));
    student.on('crash', () => console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Page crashed: Student`));
    student.on('pageerror', (e) => console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Page error: Student`, e));
    // === INSTRUMENTATION END ===

    student.on("console", (message) => console.log(`[ROOM DEBUG] STUDENT CONSOLE ${message.type()}: ${message.text()}`));
    await installBugHooks(student, "student");

    const browserA = await (await import("playwright")).chromium.launch({ headless: true });
    const adminContext = await browserA.newContext();
    const admin = await adminContext.newPage();

    // === INSTRUMENTATION START ===
    console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Attaching listeners to Admin browser/context/page`);
    browserA.on('disconnected', () => console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Browser disconnected: Admin`));
    adminContext.on('close', () => console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Context closed: Admin`));
    admin.on('crash', () => console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Page crashed: Admin`));
    admin.on('pageerror', (e) => console.log(`[INSTRUMENTATION][${new Date().toISOString()}] Page error: Admin`, e));
    // === INSTRUMENTATION END ===

    admin.on("console", (message) => console.log(`[ROOM DEBUG] ADMIN CONSOLE ${message.type()}: ${message.text()}`));
    await installBugHooks(admin, "admin");

    await loginUi(student, STUDENT_EMAIL, STUDENT_PASSWORD);
    let suid = null; // resolved via presence after reader DB is ready

    await student.goto(`${BASE_URL}/#/play?room=${roomId}&join=1`);
    await student.waitForTimeout(2500);

    await loginUi(admin, ADMIN_EMAIL, ADMIN_PASSWORD);
    await admin.goto(`${BASE_URL}/#/admin`);
    await admin.waitForSelector("text=Admin - Teacher Panel", { timeout: 20000 });
    await admin.waitForTimeout(2000);
    const firstBoardWatch = admin.getByTestId("watch-select");
    await expect(firstBoardWatch.locator(`option[value="room:${roomId}"]`)).toHaveCount(1, { timeout: 20000 });
    await firstBoardWatch.selectOption(`room:${roomId}`);
    await admin.waitForTimeout(3000);

    const sel = ".cg-wrap";

    // authenticate a reader DB for RTDB reads
    const readerApp = initializeApp(FIREBASE_CONFIG, "reader-" + Math.random());
    const readerAuth = getAuth(readerApp);
    await signInWithEmailAndPassword(readerAuth, OPPONENT_EMAIL, OPPONENT_PASSWORD);
    const readerDb = getDatabase(readerApp);
    if (!suid) suid = await resolveStudentUidByEmail(readerDb, STUDENT_EMAIL);

    // MOVE 1
    await dragMove(student, sel, "e2", "e4", "white");
    await student.waitForTimeout(3000);
    const m1 = await readRoomFen(roomId, readerDb);
    const adminM1 = await adminLastRoomFen(admin, roomId);

    // UNDO (observer auto-approves)
    await student.locator("button:has-text('Undo')").first().click();
    let undone = false;
    for (let i = 0; i < 50; i++) {
      const v = await readRoomFen(roomId, readerDb);
      if (v && v.fen === START_FEN) { undone = true; break; }
      await wait(300);
    }
    const adminUndo = await adminLastRoomFen(admin, roomId);

    // MOVE 2 (after undo)
    await dragMove(student, sel, "e2", "e4", "white");
    await student.waitForTimeout(4000);
    const m2 = await readRoomFen(roomId, readerDb);
    const adminM2 = await adminLastRoomFen(admin, roomId);

    const evBoard = readFileSync(logPath,"utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean).filter(e=>e.type==="roomBoard");
    writeFileSync(OUT_DIR + "\\bug-evidence-move.json", JSON.stringify({
      suid, m1, m2, adminM1, adminUndo, adminM2, undone, roomBoardLog: evBoard,
    }, null, 2));

    console.log("m1=", m1?.fen, "adminM1=", adminM1);
    console.log("undo roomFen=", (await readRoomFen(roomId, readerDb))?.fen, "adminUndo=", adminUndo);
    console.log("m2=", m2?.fen, "adminM2=", adminM2);

    // ASSERTIONS — these verify the SYNC PIPELINE does not break after undo.
    expect(m1?.fen).toBe(E4_FEN);                                   // move 1 reaches room board
    expect(undone).toBe(true);                                      // undo reaches room board
    expect(m2?.fen).toBe(E4_FEN);                                   // <-- the reported failing move
    expect(adminM2).toBe(E4_FEN);                                    // admin subscription received post-undo move
    expect(adminUndo).toBe(START_FEN);                              // admin received undo

    await student.close();
    await admin.close();
    await browserS.close();
    await browserA.close();
  });

  test("2. Presence recovers after deleting live data + refresh", async ({}) => {
    const browserS = await (await import("playwright")).chromium.launch({ headless: true });
    const student = await (await browserS.newContext()).newPage();
    await installBugHooks(student, "student");
    const browserA = await (await import("playwright")).chromium.launch({ headless: true });
    const admin = await (await browserA.newContext()).newPage();
    await installBugHooks(admin, "admin");

    const readerApp = initializeApp(FIREBASE_CONFIG, "reader-" + Math.random());
    const readerAuth = getAuth(readerApp);
    await signInWithEmailAndPassword(readerAuth, OPPONENT_EMAIL, OPPONENT_PASSWORD);
    const readerDb = getDatabase(readerApp);

    await loginUi(student, STUDENT_EMAIL, STUDENT_PASSWORD);
    const suid = await resolveStudentUidByEmail(readerDb, STUDENT_EMAIL);
    const presLogin = await readPresence(suid, readerDb);
    console.log("presence after login:", JSON.stringify(presLogin));

    await loginUi(admin, ADMIN_EMAIL, ADMIN_PASSWORD);
    await admin.goto(`${BASE_URL}/#/admin`);
    await admin.waitForSelector("text=Admin - Teacher Panel", { timeout: 20000 });
    await admin.waitForTimeout(2000);
    const studentListedBefore = (await admin.locator("option", { hasText: STUDENT_EMAIL.split("@")[0] }).count()) > 0;
    console.log("studentListedBefore=", studentListedBefore);

    // Delete live presence while student stays connected
    await removePresence(suid, readerDb);
    await wait(2000);
    const presAfterDelete = await readPresence(suid, readerDb);
    console.log("presence after delete:", JSON.stringify(presAfterDelete));

    // Wait past the 15s presence heartbeat
    await wait(16000);
    const presAfterHeartbeat = await readPresence(suid, readerDb);
    console.log("presence after heartbeat:", JSON.stringify(presAfterHeartbeat));

    // Refresh the student and re-check
    await student.reload();
    await student.waitForTimeout(3000);
    const presAfterRefresh = await readPresence(suid, readerDb);
    const firebaseSeesOnline = !!(presAfterRefresh && presAfterRefresh.online === true);
    console.log("presence after refresh:", JSON.stringify(presAfterRefresh), "firebaseSeesOnline=", firebaseSeesOnline);

    await admin.waitForTimeout(2000);
    const studentListedAfterRefresh = (await admin.locator("option", { hasText: STUDENT_EMAIL.split("@")[0] }).count()) > 0;
    console.log("studentListedAfterRefresh=", studentListedAfterRefresh);

    writeFileSync(OUT_DIR + "\\bug-evidence-presence.json", JSON.stringify({
      suid, presLogin, presAfterDelete, presAfterHeartbeat, presAfterRefresh, firebaseSeesOnline,
      studentListedBefore, studentListedAfterRefresh,
    }, null, 2));

    expect(firebaseSeesOnline).toBe(true);
    expect(studentListedAfterRefresh).toBe(true);

    await browserS.close();
    await browserA.close();
  });
});
