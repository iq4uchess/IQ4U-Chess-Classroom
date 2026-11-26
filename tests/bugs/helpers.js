// Shared helpers for online-play bug regression tests.
// Re-uses the production firebase config so the test talks to the same RTDB.
import { spawn } from "child_process";
import { resolve } from "path";
import dotenv from "dotenv";
dotenv.config();

// `test`/`expect` are only available when run under the Playwright runner.
// When this module is imported by a plain Node script (debug harness), the
// @playwright/test import would throw, so guard it.
let test = null;
let expect = null;
try {
  const pw = await import("@playwright/test");
  test = pw.test;
  expect = pw.expect;
} catch {}

export { test, expect };

export const STUDENT_EMAIL = "pw-test-student@iq4u.test";
export const STUDENT_PASSWORD = "chess-test-123";
export const OPPONENT_EMAIL = "pw-test-opponent@iq4u.test";
export const OPPONENT_PASSWORD = "chess-test-123";
export const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL;
export const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD;

export const BASE_URL = "http://localhost:5173";

export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBCuUmL7uVgskHTBeND_p5P6dSu3PKT_tA",
  authDomain: "iq-4u-chess-classroom.firebaseapp.com",
  databaseURL:
    "https://iq-4u-chess-classroom-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "iq-4u-chess-classroom",
  storageBucket: "iq-4u-chess-classroom.firebasestorage.app",
  messagingSenderId: "1060489675743",
  appId: "1:1060489675743:web:a46bd459cad56b6508fa6a",
};

// Installs console/network/worker hooks and exposes a __DIAG object for
// runtime introspection (presence writes, FB writes, listeners).
export async function installBugHooks(page, role) {
  await page.addInitScript((role) => {
    window.__DIAG = {
      role,
      console: [],
      network: [],
      presenceWrites: [],
      fbWrites: [],
      undoEvents: [],
      listeners: {},
      reactState: {},
    };
    const origLog = console.log;
    const origWarn = console.warn;
    const origError = console.error;
    const origDebug = console.debug;
    console.log = (...a) => {
      window.__DIAG.console.push({ t: "log", m: a.map(String), ts: Date.now() });
      origLog.apply(console, a);
    };
    console.warn = (...a) => {
      window.__DIAG.console.push({ t: "warn", m: a.map(String), ts: Date.now() });
      origWarn.apply(console, a);
    };
    console.error = (...a) => {
      window.__DIAG.console.push({ t: "error", m: a.map(String), ts: Date.now() });
      origError.apply(console, a);
    };
    console.debug = (...a) => {
      window.__DIAG.console.push({ t: "debug", m: a.map(String), ts: Date.now() });
      origDebug.apply(console, a);
    };
    if (typeof window.fetch === "function") {
      const of = window.fetch;
      window.fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input?.url;
        window.__DIAG.network.push({ url: String(url), ts: Date.now(), dir: "req" });
        return of.call(window, input, init);
      };
    }
    // Capture the auth uid once firebase resolves it (WebSockets => no URL hook).
    const captureUid = () => {
      try {
        // firebase v9+ exposes getAuth(); some bundles attach to window.firebase
        const fb = window.firebase;
        const au = fb && (fb.auth || (fb.default && fb.default.auth));
        const inst = au ? au() : null;
        if (inst && inst.currentUser && inst.currentUser.uid) {
          window.__DIAG.uid = inst.currentUser.uid;
          return;
        }
      } catch {}
      // Fallback: hook onAuthStateChanged if auth module already imported.
      try {
        if (window.__firebaseAuth && window.__firebaseAuth.currentUser) {
          window.__DIAG.uid = window.__firebaseAuth.currentUser.uid;
        }
      } catch {}
    };
    const iv = setInterval(captureUid, 300);
    window.__DIAG._iv = iv;
    // Try to wrap signInWithEmailAndPassword to grab the uid immediately.
    try {
      const origSAE = window.firebase?.auth?.()?.currentUser;
    } catch {}
  }, role);
  await page.evaluate(() => undefined);
}

export async function getDiag(page) {
  return page.evaluate(() => window.__DIAG || {});
}

// Login via the app UI login form.
export async function loginUi(page, email, password) {
  await page.goto(`${BASE_URL}/`);
  await page.waitForSelector("button:has-text('Login')", { timeout: 20000 });
  await page.locator("button:has-text('Login')").first().click();
  await page.waitForSelector('input[type="email"]', { timeout: 8000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click("button:has-text('Login')");
  await page.waitForSelector("button:has-text('Logout')", { timeout: 20000 });
}

// Maps a square (e.g. "e2") to pixel coordinates inside a chessground board.
export async function squarePoint(page, boardSelector, square, orientation = "white") {
  const box = await page.locator(boardSelector).first().boundingBox();
  if (!box) throw new Error("board not visible: " + boardSelector);
  const size = Math.min(box.width, box.height);
  let sq = size / 8;
  try {
    const measured = await page.evaluate((sel) => {
      const board = document.querySelector(sel);
      if (!board) return null;
      const pieces = Array.from(board.querySelectorAll('piece, .piece'));
      if (pieces.length < 2) return null;
      const xs = pieces.map(p => {
        const m = (p.getAttribute('style') || '').match(/translate\(\s*([-\d.]+)px/);
        return m ? parseFloat(m[1]) : null;
      }).filter(v => v !== null);
      if (xs.length < 2) return null;
      const min = Math.min(...xs);
      const max = Math.max(...xs);
      const span = max - min;
      if (span <= 0) return null;
      return span / 7;
    }, boardSelector);
    if (measured && measured > 0) sq = measured;
  } catch {}
  const files = "abcdefgh";
  const fileIdx = files.indexOf(square[0]);
  const rank = Number(square[1]); // 1..8
  const rankIdx = rank - 1;
  let x, y;
  if (orientation === "white") {
    x = fileIdx * sq + sq / 2;
    y = (7 - rankIdx) * sq + sq / 2;
  } else {
    x = (7 - fileIdx) * sq + sq / 2;
    y = rankIdx * sq + sq / 2;
  }
  return { x: box.x + x, y: box.y + y };
}

export async function dragMove(page, boardSelector, from, to, orientation = "white") {
  const a = await squarePoint(page, boardSelector, from, orientation);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 5, a.y + 5, { steps: 2 });
  const b = await squarePoint(page, boardSelector, to, orientation);
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

// Read the chessground FEN by reaching into the chessground instance.
export async function boardFen(page, boardSelector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cg = el.cg;
    if (!cg || !cg.state) return null;
    return cg.state.fen || null;
  }, boardSelector);
}

// Spawn a Node observer process. `scriptPath` is the observer entry;
// `outFile` is the JSONL log path; `optsJson` is JSON of {roomId, studentUid}.
export function spawnObserver(scriptPath, outFile, optsJson) {
  return spawn(process.execPath, [scriptPath, outFile, optsJson], {
    cwd: process.cwd(),
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, ENV_PATH: resolve(".env") },
  });
}

// Read the RENDERED board placement (first FEN field) from the chessground
// <piece> layout. chessground 9.2.1 does not expose `.cg.state.fen` on the
// DOM element, so we reconstruct the position from rendered pieces.
export async function domFen(page) {
  return page.evaluate(() => {
    const wrap = document.querySelector(".cg-wrap");
    if (!wrap) return null;
    const board = wrap.querySelector("cg-board");
    if (!board) return null;
    const rect = board.getBoundingClientRect();
    const size = Math.min(rect.width, rect.height);
    if (!size) return null;
    const sq = size / 8;
    const orientation = wrap.classList.contains("orientation-black") ? "black" : "white";
    const files = "abcdefgh";
    const map = { pawn: "p", knight: "n", bishop: "b", rook: "r", queen: "q", king: "k" };
    const grid = {};
    const pieces = board.querySelectorAll(":scope > piece");
    pieces.forEach((p) => {
      const cls = p.getAttribute("class") || "";
      const color = cls.indexOf("white") >= 0 ? "w" : "b";
      let role = "p";
      for (const k of ["king", "queen", "rook", "bishop", "knight", "pawn"]) if (cls.indexOf(k) >= 0) { role = k; break; }
      const st = p.getAttribute("style") || "";
      const m = st.match(/translate(?:3d)?\(\s*([-\d.]+)px\s*,\s*([-\d.]+)px/);
      if (!m) return;
      const x = parseFloat(m[1]);
      const y = parseFloat(m[2]);
      const col = Math.round(x / sq);
      const rowFromTop = Math.round(y / sq);
      let fileIdx, rankIdx;
      if (orientation === "white") { fileIdx = col; rankIdx = 7 - rowFromTop; }
      else { fileIdx = 7 - col; rankIdx = rowFromTop; }
      if (fileIdx < 0 || fileIdx > 7 || rankIdx < 0 || rankIdx > 7) return;
      const letter = map[role];
      grid[files[fileIdx] + (rankIdx + 1)] = color === "w" ? letter.toUpperCase() : letter;
    });
    const rows = [];
    for (let r = 8; r >= 1; r--) {
      let rowStr = "";
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const pc = grid[files[f] + r];
        if (pc) {
          if (empty) { rowStr += empty; empty = 0; }
          rowStr += pc;
        } else empty++;
      }
      if (empty) rowStr += empty;
      rows.push(rowStr);
    }
    return rows.join("/");
  });
}
