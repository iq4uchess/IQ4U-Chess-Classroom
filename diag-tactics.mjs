// Runtime investigation of tactics.jsx write path (NO src modifications).
// Reproduces a "failing student" via stale localStorage (the realistic
// "one of three students" case in a classroom) and captures, per student:
//   - React hook state (queueRef.current.length, queueIndexRef.current,
//     currentPuzzle, lastRating, puzzlesCount, incorrectCount) via fiber walk
//   - every payload sent to updateLiveBoard() (from the page console.debug)
//   - the actual Firebase liveBoards/{uid} (via the independent observer)
// Then compares:  Student React state -> updateLiveBoard payload -> Firebase
import { chromium } from "playwright";
import { spawn } from "child_process";
import { resolve } from "path";
import { writeFileSync, readFileSync } from "fs";
import { BASE_URL, FIREBASE_CONFIG, installBugHooks, loginUi, spawnObserver } from "./tests/bugs/helpers.js";

const OPP = "pw-test-opponent@iq4u.test";
const OPP_PW = "chess-test-123";
const STUDENTS = [
  { email: "pw-test-student@iq4u.test",  pw: "chess-test-123", seed: null },
  { email: "pw-test-opponent@iq4u.test", pw: "chess-test-123", seed: null },
  // Student 2: stale localStorage whose puzzle id::fen is NOT in anastasiamate
  // -> restore effect (tactics.jsx:1001-1006) returns early and NEVER clears
  //    restoredPayloadRef, so handleLoad's guard (:541) permanently skips init.
  {
    email: "pw-test-student3@iq4u.test", pw: "chess-test-123",
    seed: {
      selectedSet: "../assets/tactics/anastasiamate.csv",
      selectedTheme: "",
      queue: [{ id: "STALE_BOGUS", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", rating: 100, moves: "e2e4", sourceSet: "../assets/tactics/anastasiamate.csv" }],
      queueIndex: 0,
      puzzle: { id: "STALE_BOGUS", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", rating: 100, moves: "e2e4" },
      currentMoves: ["e2e4"], currentFormat: "uci", moveIndex: 0,
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      puzzlesCount: 5, incorrectCount: 2, lastRating: "1200",
      minRating: "100", minRatingAuto: true, drawings: [],
    },
  },
];
const SET = "anastasia";
const OBS_LOG = `${process.env.TEMP}\\kilo\\diag-tactics-obs.jsonl`;

const t0 = Date.now();
const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function readTacticsHooks(page) {
  return page.evaluate(() => {
    const root = document.getElementById("root");
    if (!root) return { error: "no root" };
    let fiber = null;
    const ck = Object.keys(root).find((k) => k.startsWith("__reactContainer$"));
    if (ck) fiber = root[ck];
    if (!fiber) {
      const all = document.querySelectorAll("*");
      for (const n of all) {
        const k = Object.keys(n).find((kk) => kk.startsWith("__reactFiber$"));
        if (k) { fiber = n[k]; break; }
      }
    }
    if (!fiber) return { error: "no fiber" };
    function walk(f) {
      if (!f) return null;
      const name = f.type?.name || f.type?.displayName || f.elementType?.name;
      if (name === "Tactics") return f;
      let c = f.child;
      while (c) { const r = walk(c); if (r) return r; c = c.sibling; }
      return null;
    }
    const tac = walk(fiber);
    if (!tac) return { error: "Tactics fiber not found" };
    const out = {};
    let h = tac.memoizedState, i = 0;
    while (h) {
      const v = h.memoizedState;
      if (v && typeof v === "object" && v.current !== undefined) {
        if (Array.isArray(v.current)) out[`ref#${i}_arrayLen`] = v.current.length;
        else if (v.current && typeof v.current === "object" && v.current.moves) out[`ref#${i}_puzzle`] = { id: v.current.id, rating: v.current.rating };
        else out[`ref#${i}`] = typeof v.current;
      } else if (v && typeof v === "object" && v.moves) {
        out[`state#${i}_puzzle`] = { id: v.id, rating: v.rating, fen: (v.fen || "").slice(0, 14) };
      } else if (typeof v === "number") out[`num#${i}`] = v;
      else if (typeof v === "string") out[`str#${i}`] = v.slice(0, 20);
      h = h.next; i++;
    }
    return out;
  });
}

async function captureWrites(page) {
  return page.evaluate(() => {
    const logs = (window.__DIAG && window.__DIAG.console) || [];
    const out = [];
    for (const l of logs) {
      if (l.t !== "debug" && l.t !== "log") continue;
      const line = l.m.map(String).join(" ");
      const m = line.match(/\[firebase\] updateLiveBoard uid=(\S+) payload=(.*)$/);
      if (!m) continue;
      try { out.push({ uid: m[1], payload: JSON.parse(m[2]) }); } catch {}
    }
    return out;
  });
}

const browser = await chromium.launch({ headless: true, args: ["--disable-dev-shm-usage", "--disable-gpu"] });
const uids = [];
const report = [];
for (let i = 0; i < STUDENTS.length; i++) {
  const s = STUDENTS[i];
  const ctx = await browser.newContext();
  try { await ctx.route("**/*stockfish*", (r) => r.abort()); } catch {}
  const page = await ctx.newPage();
  await installBugHooks(page, "student-" + i);

  await loginUi(page, s.email, s.pw);
  if (s.seed) {
    await page.evaluate((p) => { try { localStorage.setItem("iq4u_tactics_state", JSON.stringify(p)); } catch (e) {} }, s.seed);
  }
  await page.goto(`${BASE_URL}/#/tactics`);
  await page.waitForTimeout(1500);

  const sel = page.locator("select").first();
  await sel.waitFor({ state: "attached", timeout: 15000 });
  const val = await page.evaluate((name) => {
    const o = Array.from(document.querySelector("select").options).find((op) => new RegExp(name, "i").test(op.textContent));
    return o ? o.value : null;
  }, SET);
  await sel.selectOption({ value: val });
  await wait(6000);

  const hooks = await readTacticsHooks(page);
  const writes = await captureWrites(page);
  const uid = writes[0]?.uid || null;
  uids.push(uid);

  report.push({ email: s.email, seeded: !!s.seed, uid, hooks, lastPayload: writes[writes.length - 1]?.payload || null, writeCount: writes.length });
  log(`student ${i} (${s.email}) uid=${uid} writes=${writes.length} lastRating=${writes[writes.length-1]?.payload?.rating} balance=${writes[writes.length-1]?.payload?.balance}`);
  await ctx.close();
}

// Independent Firebase-side observer for liveBoards/{uid}.
writeFileSync(OBS_LOG, "");
const obs = spawnObserver(resolve("./tests/bugs/live-puzzle-stats-observer.mjs"), OBS_LOG,
  JSON.stringify({ studentUids: uids, opponentEmail: OPP, opponentPassword: OPP_PW, firebaseConfig: FIREBASE_CONFIG }));
await wait(2500);
const obsLines = readFileSync(OBS_LOG, "utf8").split("\n").filter(Boolean)
  .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).filter((e) => e.type === "liveBoard");

for (const r of report) {
  const fb = (obsLines.filter((e) => e.uid === r.uid).pop()) || null;
  console.log("\n================ " + r.email + (r.seeded ? "  [SEEDED STALE LOCALSTORAGE]" : "  [fresh]") + " ================");
  console.log("uid:", r.uid, " writeCount:", r.writeCount);
  console.log("React hooks:", JSON.stringify(r.hooks));
  console.log("last updateLiveBoard payload:", JSON.stringify(r.lastPayload));
  console.log("Firebase liveBoards:", JSON.stringify({
    page: fb?.page, puzzlesCount: fb?.puzzlesCount, incorrectCount: fb?.incorrectCount,
    rating: fb?.rating, balance: fb?.balance, currentSet: fb?.currentSet, currentPuzzle: fb?.currentPuzzle,
  }));
}

if (obs) try { obs.kill("SIGKILL"); } catch {}
await browser.close();
log("done");
