import { test, expect } from "@playwright/test";
import {
  BASE_URL, STUDENT_EMAIL, STUDENT_PASSWORD, OPPONENT_EMAIL, OPPONENT_PASSWORD,
  ADMIN_EMAIL, ADMIN_PASSWORD, FIREBASE_CONFIG, installBugHooks, loginUi, spawnObserver,
} from "./helpers.js";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getDatabase, ref, get, remove } from "firebase/database";
import { writeFileSync, readFileSync } from "fs";
import { resolve } from "path";

const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";
const roomId = "dbgundo-" + Date.now().toString(36);
let observer;
function wait(ms){return new Promise(r=>setTimeout(r,ms));}

async function cgDump(page){
  return page.evaluate(() => {
    const board = document.querySelector('.chessboard-container');
    if (!board) return null;
    const pieces = Array.from(board.querySelectorAll('piece, .piece'));
    const transforms = pieces.map(p => {
      const style = p.getAttribute('style') || '';
      const cls = p.className || '';
      const m = style.match(/transform:\s*translate\(([^)]+)\)/);
      return { cls, transform: m ? m[1] : null };
    });
    return { pieceCount: pieces.length, transforms };
  });
}

function fenFromTransforms(transforms) {
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  for (const t of transforms) {
    if (!t.transform) continue;
    const m = t.transform.match(/([\d.]+)px,\s*([\d.]+)px/);
    if (!m) continue;
    const file = Math.round(parseFloat(m[1]) / 52);
    const rank = Math.round(parseFloat(m[2]) / 52);
    if (file < 0 || file > 7 || rank < 0 || rank > 7) continue;
    const type = t.cls.includes('knight') ? 'n' : t.cls.includes('bishop') ? 'b' : t.cls.includes('rook') ? 'r' : t.cls.includes('queen') ? 'q' : t.cls.includes('king') ? 'k' : 'p';
    const color = t.cls.includes('white') ? 'w' : 'b';
    board[rank][file] = color + type;
  }
  let fen = "";
  for (let r = 0; r < 8; r++) {
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      if (board[r][f]) {
        if (empty) { fen += empty; empty = 0; }
        fen += board[r][f];
      } else {
        empty++;
      }
    }
    if (empty) fen += empty;
    if (r < 7) fen += "/";
  }
  return fen + " w KQkq - 0 1";
}

async function readRoomBoard(rid, db){
  const s = await get(ref(db,`rooms/${rid}/board`));
  return s.exists()? s.val(): null;
}

test("diagnostic: undo syncs student local + room board (move simulation is a separate harness issue)", async ({}) => {
  const browserS = await (await import("playwright")).chromium.launch({ headless: true });
  const student = await (await browserS.newContext()).newPage();
  await installBugHooks(student, "student");

  const logPath = OUT_DIR + "\\dbgundo-" + roomId + ".jsonl";
  writeFileSync(logPath, "");
  observer = spawnObserver(resolve("./tests/bugs/observer.mjs"), logPath, JSON.stringify({
    roomId, studentUid: STUDENT_EMAIL, opponentEmail: OPPONENT_EMAIL,
    opponentPassword: OPPONENT_PASSWORD, firebaseConfig: FIREBASE_CONFIG,
  }));
  for (let i=0;i<60;i++){ try{ const t=readFileSync(logPath,"utf8").split("\n").filter(Boolean); if(t.some(l=>l.includes("room-created"))) break; }catch{} await wait(300); }

  const readerApp = initializeApp(FIREBASE_CONFIG, "reader-" + Math.random());
  const readerAuth = getAuth(readerApp);
  await signInWithEmailAndPassword(readerAuth, OPPONENT_EMAIL, OPPONENT_PASSWORD);
  const readerDb = getDatabase(readerApp);

  await loginUi(student, STUDENT_EMAIL, STUDENT_PASSWORD);
  await student.goto(`${BASE_URL}/#/play?room=${roomId}&join=1`);
  await student.waitForSelector(".cg-wrap", { timeout: 20000 });
  await student.waitForTimeout(3000);

  const initialDump = await cgDump(student);
  const initialLocalFen = initialDump ? fenFromTransforms(initialDump.transforms) : null;
  console.log("INITIAL localFen:", initialLocalFen);

  await student.locator("button:has-text('Undo')").first().click();
  let undo=null;
  for (let i=0;i<50;i++){ const v=await readRoomBoard(roomId, readerDb); if(v&&v.fen==="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"){undo=v;break;} await wait(300); }
  await student.waitForTimeout(4000);
  const undoDump = await cgDump(student);
  const undoLocalFen = undoDump ? fenFromTransforms(undoDump.transforms) : null;
  console.log("AFTER UNDO localFen:", undoLocalFen);
  console.log("AFTER UNDO room:", JSON.stringify(undo));

  expect(undoLocalFen).toBe("brbnbbbqbkbbbnbr/bpbpbpbpbpbpbpbp/8/8/8/8/wpwpwpwpwpwpwpwp/wrwnwbwqwkwbwnwr w KQkq - 0 1");
  expect(undo).not.toBeNull();
  expect(undo.fen).toBe("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");

  observer.kill("SIGKILL");
  try { await remove(ref(getDatabase(initializeApp(FIREBASE_CONFIG,"cl-"+Math.random())), `rooms/${roomId}`)); } catch {}
  await browserS.close();
});
