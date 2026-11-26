import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  STUDENT_EMAIL,
  STUDENT_PASSWORD,
  FIREBASE_CONFIG,
  installBugHooks,
  loginUi,
  dragMove,
  domFen,
} from "./helpers.js";
import { initializeApp } from "firebase/app";
import { signInWithEmailAndPassword } from "firebase/auth";
import { getDatabase, ref, get, remove } from "firebase/database";
import { writeFileSync, mkdirSync } from "fs";
import { resolve } from "path";

const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";
const roomId = "state-move-" + Date.now().toString(36);

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function readRoomBoard(rid, db) {
  const s = await get(ref(db, `rooms/${rid}/board`));
  return s.exists() ? s.val() : null;
}

async function resolveStudentUidByEmail(db, email) {
  const snap = await get(ref(db, "presence"));
  if (!snap.exists()) return null;
  const val = snap.val() || {};
  for (const [uid, p] of Object.entries(val)) {
    const e = typeof p === "object" ? p.email : p;
    if (e === email) return uid;
  }
  return null;
}

test.describe.serial("state.events.move instrumentation (no source modification)", () => {
  let studentPage;

  test.afterAll(async () => {
    try {
      const app = initializeApp(FIREBASE_CONFIG, "cleanup-" + Math.random());
      const db = getDatabase(app);
      await remove(ref(db, `rooms/${roomId}`));
    } catch {}
    if (studentPage) await studentPage.close();
  });

  test("compare e4 drag vs post-undo g1f3 drag via instrumented state.events.move", async ({ page }) => {
    studentPage = page;

    await page.addInitScript(() => {
      window.__STATE_MOVE_LOG = [];
      window.__POINTER_EVENTS = [];
      window.__NEXT_FN_LOG = [];
      window.__DOM_MOVE_LOG = [];
      window.__ORIG_EVENTS_MOVE = null;
      window.__CG_DRAG_LOG = [];
      window.__CG_END_LOG = [];
    });

    let cgUrl = null;
    page.on("response", async (resp) => {
      const url = resp.url();
      if (/chessground\.js(\?v=[^&]+)?$/.test(url) && !cgUrl) {
        cgUrl = url;
      }
    });

    await page.goto(`${BASE_URL}/`);
    await page.waitForSelector("button:has-text('Login')", { timeout: 15000 });

    if (!cgUrl) {
      await page.locator("button:has-text('Login')").first().click();
      await page.waitForSelector('input[type="email"]', { timeout: 5000 });
      await page.fill('input[type="email"]', STUDENT_EMAIL);
      await page.fill('input[type="password"]', STUDENT_PASSWORD);
      await page.click("button:has-text('Login')");
      await page.waitForSelector("text=Logout", { timeout: 20000 });
    }

    console.log("Detected chessground module URL:", cgUrl);

    const chessgroundPattern = cgUrl
      ? new RegExp("^" + cgUrl.replace(/[.+?^${}()|[\]\\]/g, "\\$&") + "$")
      : /node_modules\/\.vite\/deps\/chessground\.js(\?v=[^&]+)?$/;

    await page.route(chessgroundPattern, async (route) => {
      const response = await route.fetch();
      const body = await response.text();

      const patched = body
        .replace(
          /function callUserFunction\(f, \.\.\.args\) \{\n  if \(f\)\n    setTimeout\(\(\) => f\(\.\.args\), 1\);\n\}/,
          `function callUserFunction(f, ...args) {
  if (!f) return;
  const __isMove = f === state.events.move;
  const __fnName = f === state.events.move ? 'state.events.move' :
                   f === state.events.change ? 'state.events.change' :
                   f === state.movable.events.after ? 'state.movable.events.after' :
                   f === state.premovable.events.set ? 'state.premovable.events.set' :
                   f === state.premovable.events.unset ? 'state.premovable.events.unset' :
                   f === state.events.dropNewPiece ? 'state.events.dropNewPiece' :
                   'other(' + (f.name || 'anon') + ')';
  window.__STATE_MOVE_LOG.push({
    event: 'scheduled',
    fnName: __fnName,
    args: args.length > 0 ? args.slice(0, 4).map(a => typeof a === 'object' ? JSON.parse(JSON.stringify(a)) : a) : [],
    ts: Date.now(),
    stack: (new Error().stack || '').split('\\n').slice(0, 12).join('\\n')
  });
  if (__isMove) {
    const __orig = f;
    const __scheduledArgs = args;
    window.__ORIG_EVENTS_MOVE = __orig;
    setTimeout(() => {
      window.__STATE_MOVE_LOG.push({
        event: 'executing',
        fnName: 'state.events.move',
        args: __scheduledArgs.slice(0, 4).map(a => typeof a === 'object' ? JSON.parse(JSON.stringify(a)) : a),
        ts: Date.now(),
        stack: (new Error().stack || '').split('\\n').slice(0, 10).join('\\n')
      });
      const __start = Date.now();
      const __result = __orig(...__scheduledArgs);
      window.__STATE_MOVE_LOG.push({
        event: 'completed',
        fnName: 'state.events.move',
        duration: Date.now() - __start,
        ts: Date.now(),
        stack: (new Error().stack || '').split('\\n').slice(0, 8).join('\\n')
      });
      return __result;
    }, 1);
    return;
  }
  setTimeout(() => f(...args), 1);
}`
        )
        .replace(
          /function start2\(s, e\)/,
          `function start2(s, e) { window.__CG_DRAG_LOG.push({ fn: 'start2', ts: Date.now() });`
        )
        .replace(
          /function move2\(s, e\)/,
          `function move2(s, e) { window.__CG_DRAG_LOG.push({ fn: 'move2', ts: Date.now() });`
        )
        .replace(
          /function end2\(s, e\)/,
          `function end2(s, e) { window.__CG_END_LOG.push({ fn: 'end2', ts: Date.now(), cur: !!s.draggable && !!s.draggable.current });`
        );

      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: patched,
      });
    });

    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("text=Logout", { timeout: 15000 });

    await page.goto(`${BASE_URL}/#/play?room=${roomId}&join=1`);
    await page.waitForSelector(".cg-wrap", { timeout: 20000 });
    await page.waitForTimeout(3000);

    // Reset logs before e4
    await page.evaluate(() => {
      window.__STATE_MOVE_LOG = [];
      window.__POINTER_EVENTS = [];
      window.__NEXT_FN_LOG = [];
      window.__DOM_MOVE_LOG = [];
      window.__CG_DRAG_LOG = [];
      window.__CG_END_LOG = [];
    });

    const chessgroundSelector = ".cg-wrap";

    // --- E4 drag ---
    await dragMove(page, chessgroundSelector, "e2", "e4", "white");
    await page.waitForTimeout(1500);

    const e4Logs = await page.evaluate(() => ({
      stateMove: window.__STATE_MOVE_LOG,
      pointerEvents: window.__POINTER_EVENTS,
      nextFns: window.__NEXT_FN_LOG,
      cgDrag: window.__CG_DRAG_LOG,
      cgEnd: window.__CG_END_LOG,
    }));
    const e4DomFen = await domFen(page);

    console.log("=== E4 DRAG ===");
    console.log("stateMoveLog count:", e4Logs.stateMove.length);
    for (const e of e4Logs.stateMove) {
      console.log(JSON.stringify(e));
    }
    console.log("cgDrag count:", e4Logs.cgDrag.length);
    for (const e of e4Logs.cgDrag) {
      console.log(JSON.stringify(e));
    }
    console.log("cgEnd count:", e4Logs.cgEnd.length);
    for (const e of e4Logs.cgEnd) {
      console.log(JSON.stringify(e));
    }
    console.log("domFen:", e4DomFen);

    // --- Undo ---
    await page.locator("button:has-text('Undo')").first().click();
    await page.waitForTimeout(2000);

    // Reset logs before g1f3
    await page.evaluate(() => {
      window.__STATE_MOVE_LOG = [];
      window.__POINTER_EVENTS = [];
      window.__NEXT_FN_LOG = [];
      window.__DOM_MOVE_LOG = [];
      window.__CG_DRAG_LOG = [];
      window.__CG_END_LOG = [];
    });

    // --- g1->f3 drag ---
    await dragMove(page, chessgroundSelector, "g1", "f3", "white");
    await page.waitForTimeout(1500);

    const nf3Logs = await page.evaluate(() => ({
      stateMove: window.__STATE_MOVE_LOG,
      pointerEvents: window.__POINTER_EVENTS,
      nextFns: window.__NEXT_FN_LOG,
      cgDrag: window.__CG_DRAG_LOG,
      cgEnd: window.__CG_END_LOG,
    }));
    const nf3DomFen = await domFen(page);

    console.log("=== G1->F3 DRAG (POST-UNDO) ===");
    console.log("stateMoveLog count:", nf3Logs.stateMove.length);
    for (const e of nf3Logs.stateMove) {
      console.log(JSON.stringify(e));
    }
    console.log("cgDrag count:", nf3Logs.cgDrag.length);
    for (const e of nf3Logs.cgDrag) {
      console.log(JSON.stringify(e));
    }
    console.log("cgEnd count:", nf3Logs.cgEnd.length);
    for (const e of nf3Logs.cgEnd) {
      console.log(JSON.stringify(e));
    }
    console.log("domFen:", nf3DomFen);

    const evidence = {
      e4: {
        domFen: e4DomFen,
        stateMoveLog: e4Logs.stateMove,
        pointerEvents: e4Logs.pointerEvents,
        nextFns: e4Logs.nextFns,
        cgDrag: e4Logs.cgDrag,
        cgEnd: e4Logs.cgEnd,
      },
      nf3: {
        domFen: nf3DomFen,
        stateMoveLog: nf3Logs.stateMove,
        pointerEvents: nf3Logs.pointerEvents,
        nextFns: nf3Logs.nextFns,
        cgDrag: nf3Logs.cgDrag,
        cgEnd: nf3Logs.cgEnd,
      },
    };

    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(
      resolve(OUT_DIR, `state-move-${roomId}.json`),
      JSON.stringify(evidence, null, 2)
    );

    console.log("Wrote evidence to", resolve(OUT_DIR, `state-move-${roomId}.json`));
  });
});
