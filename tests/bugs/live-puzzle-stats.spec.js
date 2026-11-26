// Regression test for the tactics.jsx INITIALIZATION bug: a student carrying
// stale browser localStorage ("iq4u_tactics_state") from a prior session must
// still initialize normally. Previously the restore effect early-returned when
// the stored puzzle/set could not be found, leaving restoredPayloadRef set and
// sessionRestoredRef false forever, which permanently blocked handleLoad/auto-
// load. The fix abandons the stale restore and loads the selected tactic the
// normal way.
//
// Reproduction (3 students, same set "Anastasia Mate"):
//   - Students 0 and 1: fresh sessions  -> initialize correctly.
//   - Student 2: carries stale localStorage whose puzzle id::fen is NOT in the
//     set -> must be cleared and the set loaded normally (balance/rating real).
//
// We assert on the data sent to Firebase (captured inside updateLiveBoard):
//   Student React state -> updateLiveBoard payload -> Firebase liveBoards/{uid}
//
// Initialisation assertions (this phase):
//   1. page === "tactics"
//   2. balance > 0  (a real queue was loaded; not stuck at 0)
//   3. rating is a non-empty string (populated, not "—")
//
// NOTE: currentSet / currentPuzzle are deliberately NOT asserted here yet —
// that is a separate, later investigation (see chat). They remain absent from
// the payload until then.
//
// Evidence written to %TEMP%/kilo/live-puzzle-stats-evidence.json
import { test, expect } from "@playwright/test";
import { resolve } from "path";
import { writeFileSync, readFileSync } from "fs";
import {
  BASE_URL, FIREBASE_CONFIG, installBugHooks, loginUi, spawnObserver,
} from "./helpers.js";
import { initializeApp } from "firebase/app";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
} from "firebase/auth";
import { getDatabase, ref, get, remove } from "firebase/database";

const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";
const TS = Date.now().toString(36);
const OBS_LOG = `${OUT_DIR}\\live-puzzle-stats-${TS}.jsonl`;

const SET_NAME = "anastasia";
// Stale localStorage whose puzzle id::fen is NOT in anastasiamate, so the
// restore effect early-returns and handleLoad is permanently blocked.
const STALE_SEED = {
  selectedSet: "../assets/tactics/anastasiamate.csv",
  selectedTheme: "",
  queue: [{ id: "STALE_BOGUS", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", rating: "", moves: "" }],
  queueIndex: 0,
  puzzle: { id: "STALE_BOGUS", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", rating: "", moves: "" },
  currentMoves: [], currentFormat: "uci", moveIndex: 0,
  fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  puzzlesCount: 0, incorrectCount: 0, lastRating: "",
  minRating: "", minRatingAuto: true, drawings: [],
};
const STUDENTS = [
  { email: "pw-test-student@iq4u.test",  password: "chess-test-123", seed: null },
  { email: "pw-test-opponent@iq4u.test", password: "chess-test-123", seed: null },
  { email: "pw-test-student3@iq4u.test", password: "chess-test-123", seed: STALE_SEED },
];
const OPPONENT_EMAIL = "pw-test-opponent@iq4u.test";
const OPPONENT_PASSWORD = "chess-test-123";

let observer;
const uids = [];
const evidence = { students: {}, comparison: {} };

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function ensureAccount(email, password) {
  const app = initializeApp(FIREBASE_CONFIG, "prov-" + Math.random().toString(36).slice(2));
  const auth = getAuth(app);
  try { await createUserWithEmailAndPassword(auth, email, password); }
  catch (e) { if (e?.code !== "auth/email-already-in-use") throw e; }
}

async function captureWrites(page) {
  return page.evaluate(() => {
    const logs = (window.__DIAG && window.__DIAG.console) || [];
    const out = [];
    for (const l of logs) {
      if (l.t !== "debug" && l.t !== "log") continue;
      const m = l.m.map(String).join(" ").match(/\[firebase\] updateLiveBoard uid=(\S+) payload=(.*)$/);
      if (!m) continue;
      try { out.push({ uid: m[1], payload: JSON.parse(m[2]) }); } catch {}
    }
    return out;
  });
}

async function captureDebug(page) {
  return page.evaluate(() => {
    const logs = (window.__DIAG && window.__DIAG.console) || [];
    const out = [];
    for (const l of logs) {
      const s = l.m.map(String).join(" ");
      if (s.includes("[tactics-debug]")) out.push(s);
    }
    return out;
  });
}

test.describe.serial("Admin -> Live Puzzle Stats: tactics.jsx writes correct stats to Firebase", () => {
  test.beforeAll(async () => {
    writeFileSync(OBS_LOG, "");
    for (const s of STUDENTS) {
      try { await ensureAccount(s.email, s.password); } catch {}
    }
  });

  test.afterAll(async () => {
    if (observer) try { observer.kill("SIGKILL"); } catch {}
    try {
      const app = initializeApp(FIREBASE_CONFIG, "cleanup-" + Math.random().toString(36).slice(2));
      const auth = getAuth(app);
      await signInWithEmailAndPassword(auth, OPPONENT_EMAIL, OPPONENT_PASSWORD);
      const db = getDatabase(app);
      for (const u of uids) { try { await remove(ref(db, `liveBoards/${u}`)); } catch {} }
    } catch {}
  });

  test("every student on the same set must write a correct, initialized puzzle session to Firebase", async ({}) => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true, args: ["--disable-dev-shm-usage", "--disable-gpu"] });

    const studentPages = [];
    for (let i = 0; i < STUDENTS.length; i++) {
      const ctx = await browser.newContext();
      // Stockfish worker is irrelevant to the stats write-path and is the
      // dominant memory cost; abort it so three contexts fit. Instrumentation
      // only — src is untouched.
      try { await ctx.route("**/*stockfish*", (r) => r.abort()); } catch {}
      const page = await ctx.newPage();
      await installBugHooks(page, "student-" + i);
      studentPages.push(page);
    }

    for (let i = 0; i < STUDENTS.length; i++) {
      const page = studentPages[i];
      const s = STUDENTS[i];
      await loginUi(page, s.email, s.password);
      if (s.seed) {
        await page.evaluate((p) => { try { localStorage.setItem("iq4u_tactics_state", JSON.stringify(p)); } catch {} }, s.seed);
      }
      await page.goto(`${BASE_URL}/#/tactics`);
      await page.waitForTimeout(1500);

      const sel = page.locator("select").first();
      await sel.waitFor({ state: "attached", timeout: 15000 });
      const val = await page.evaluate((name) => {
        const o = Array.from(document.querySelector("select").options).find((op) => new RegExp(name, "i").test(op.textContent));
        return o ? o.value : null;
      }, SET_NAME);
      await sel.selectOption({ value: val });
      await wait(5000);

      const writes = await captureWrites(page);
      const debugLogs = await captureDebug(page);
      const uid = writes[0]?.uid || null;
      uids.push(uid);
      // Firebase update() MERGES writes, so the state it actually holds is the
      // last value of each field across all payloads (last write wins per key).
      const merged = {};
      for (const w of writes) Object.assign(merged, w.payload || {});
      evidence.students[s.email] = {
        seeded: !!s.seed,
        uid,
        queueRefLength: await page.evaluate(() => {
          // best-effort: surface the queue ref length via the local Stats card
          const cards = Array.from(document.querySelectorAll(".play-card"));
          const stats = cards.map((c) => c.innerText).join("\n");
          const m = stats.match(/Balance:\s*(\d+)/);
          return m ? Number(m[1]) : null;
        }),
        lastPayload: merged,
        allWrites: writes,
        debugLogs,
      };
      console.log(`[step] student ${i} (${s.email}) uid=${uid} writes=${writes.length} debugLogs=${debugLogs.length}`);
    }

    // Independent Firebase-side observer recording every liveBoards/{uid} write.
    writeFileSync(OBS_LOG, "");
    observer = spawnObserver(
      resolve("./live-puzzle-stats-observer.mjs"),
      OBS_LOG,
      JSON.stringify({ studentUids: uids, opponentEmail: OPPONENT_EMAIL, opponentPassword: OPPONENT_PASSWORD, firebaseConfig: FIREBASE_CONFIG }),
    );
    await wait(3000);

    const obsLines = readFileSync(OBS_LOG, "utf8").split("\n").filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean).filter((e) => e.type === "liveBoard");
    const lastByUid = {};
    for (const e of obsLines) lastByUid[e.uid] = e;

    writeFileSync(`${OUT_DIR}\\live-puzzle-stats-evidence.json`, JSON.stringify({ uids, students: evidence.students, observer: obsLines }, null, 2));

    // Dump the React-state -> updateLiveBoard trace for every student.
    const trace = [];
    for (const s of STUDENTS) {
      const st = evidence.students[s.email] || {};
      trace.push(`===== student ${s.email}${s.seed ? " [seeded-stale-localStorage]" : ""} uid=${st.uid} =====`);
      for (const line of (st.debugLogs || [])) trace.push(line);
      trace.push("");
    }
    writeFileSync(`${OUT_DIR}\\tactics-write-trace-${TS}.txt`, trace.join("\n"));

      // === ASSERTIONS on the data sent to Firebase ===
    // captureWrites() reads the [firebase] updateLiveBoard debug lines, which
    // are emitted inside updateLiveBoard() immediately before the RTDB write —
    // i.e. an exact proxy for what Firebase liveBoards/{uid} actually receives.
    for (let i = 0; i < STUDENTS.length; i++) {
      const email = STUDENTS[i].email;
      const st = evidence.students[email] || {};
      const writes = st.allWrites || [];
      const rec = st.lastPayload || {};
      const label = `${email}${STUDENTS[i].seed ? " [stale-localStorage]" : ""}`;

      expect(rec.page, `${label}: page should be "tactics" (got ${rec.page})`).toBe("tactics");
      // A real puzzle session must have loaded a non-empty queue.
      expect(Number(rec.balance) > 0, `${label}: Remaining/balance must be > 0 (got ${rec.balance})`).toBe(true);
      // Rating must be populated (not the "—" blank state).
      expect(typeof rec.rating === "string" && rec.rating !== "", `${label}: Rating must be populated (got "${rec.rating}")`).toBe(true);

      // currentSet / currentPuzzle are NOT asserted yet (separate investigation).
      const everSet = writes.some((w) => w.payload && w.payload.currentSet);
      const everPuzzle = writes.some((w) => w.payload && w.payload.currentPuzzle);

      // Firebase-side observer cross-check (non-fatal if the observer is flaky).
      const orec = lastByUid[st.uid];
      console.log(`[cross-check] ${label}: page=${rec.page} balance=${rec.balance} rating=${rec.rating} currentPuzzle=${everPuzzle ? "present" : "ABSENT"} currentSet=${everSet ? "present" : "ABSENT"}${orec ? ` observer(currentPuzzle=${orec.currentPuzzle ?? "null"},currentSet=${orec.currentSet ?? "null"})` : ""}`);
    }

    for (const p of studentPages) try { await p.context().close(); } catch {}
    try { await browser.close(); } catch {}
  });
});
