import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "@playwright/test";
import { writeFileSync, mkdirSync } from "node:fs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_URL = "http://127.0.0.1:5174";
const BENCHMARK_DIR = path.resolve(ROOT, "benchmarks");

function parseArgs() {
  const args = process.argv.slice(2);
  return {
    offline: args.includes("--offline"),
    runs: (() => {
      const idx = args.indexOf("--runs");
      if (idx === -1 || idx + 1 >= args.length) return 5;
      const n = Number(args[idx + 1]);
      return Number.isInteger(n) && n > 0 ? n : 5;
    })()
  };
}

async function waitForServer(url, processRef) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (processRef.exitCode != null) throw new Error(`Vite exited with code ${processRef.exitCode}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await delay(500);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function installBrowserCounters() {
  const counters = {
    workersCreated: 0,
    workersTerminated: 0,
    workerMessagesIn: 0,
    workerMessagesOut: 0,
    workerMessageBytes: 0,
    workerErrors: 0,
    stockfishInstancesCreated: 0,
    stockfishErrors: 0,
    socketMessagesIn: 0,
    socketMessagesOut: 0,
    socketMessageBytes: 0,
    longTaskCount: 0,
    longTaskDurationMs: 0,
    pageErrors: 0,
    unhandledRejections: 0
  };
  window.__ADMIN_BROWSER_METRICS = counters;
  const byteLength = (value) => {
    if (typeof value === "string") return new TextEncoder().encode(value).byteLength;
    if (value instanceof ArrayBuffer) return value.byteLength;
    if (ArrayBuffer.isView(value)) return value.byteLength;
    if (typeof Blob !== "undefined" && value instanceof Blob) return value.size;
    return 0;
  };

  if (typeof Worker === "function") {
    const NativeWorker = Worker;
    function CountedWorker(...args) {
      const worker = new NativeWorker(...args);
      counters.workersCreated += 1;
      const postMessage = worker.postMessage.bind(worker);
      worker.postMessage = (message, ...rest) => {
        counters.workerMessagesOut += 1;
        counters.workerMessageBytes += byteLength(message);
        return postMessage(message, ...rest);
      };
      worker.addEventListener("message", (event) => {
        counters.workerMessagesIn += 1;
        counters.workerMessageBytes += byteLength(event.data);
      });
      worker.addEventListener("error", () => { counters.workerErrors += 1; });
      const terminate = worker.terminate.bind(worker);
      let terminated = false;
      worker.terminate = () => {
        if (!terminated) counters.workersTerminated += 1;
        terminated = true;
        return terminate();
      };
      return worker;
    }
    CountedWorker.prototype = NativeWorker.prototype;
    Object.setPrototypeOf(CountedWorker, NativeWorker);
    window.Worker = CountedWorker;
  }

  if (typeof Stockfish === "function") {
    const NativeStockfish = Stockfish;
    function CountedStockfish(...args) {
      const engine = NativeStockfish(...args);
      counters.stockfishInstancesCreated += 1;
      const originalPostMessage = engine.postMessage ? engine.postMessage.bind(engine) : null;
      if (originalPostMessage) {
        engine.postMessage = (message, ...rest) => {
          counters.workerMessagesOut += 1;
          counters.workerMessageBytes += byteLength(message);
          return originalPostMessage(message, ...rest);
        };
      }
      const originalAddEventListener = engine.addEventListener ? engine.addEventListener.bind(engine) : null;
      if (originalAddEventListener) {
        engine.addEventListener("message", (event) => {
          counters.workerMessagesIn += 1;
          counters.workerMessageBytes += byteLength(event.data);
        });
        engine.addEventListener("error", () => { counters.stockfishErrors += 1; });
      }
      const originalTerminate = engine.terminate ? engine.terminate.bind(engine) : null;
      if (originalTerminate) {
        engine.terminate = () => {
          counters.workersTerminated += 1;
          return originalTerminate();
        };
      }
      return engine;
    }
    CountedStockfish.prototype = NativeStockfish.prototype;
    Object.setPrototypeOf(CountedStockfish, NativeStockfish);
    window.Stockfish = CountedStockfish;
  }

  if (typeof WebSocket === "function") {
    const NativeWebSocket = WebSocket;
    function CountedWebSocket(...args) {
      const socket = new NativeWebSocket(...args);
      socket.addEventListener("message", (event) => {
        counters.socketMessagesIn += 1;
        counters.socketMessageBytes += byteLength(event.data);
      });
      const send = socket.send.bind(socket);
      socket.send = (data) => {
        counters.socketMessagesOut += 1;
        counters.socketMessageBytes += byteLength(data);
        return send(data);
      };
      return socket;
    }
    CountedWebSocket.prototype = NativeWebSocket.prototype;
    Object.setPrototypeOf(CountedWebSocket, NativeWebSocket);
    window.WebSocket = CountedWebSocket;
  }

  if (typeof PerformanceObserver === "function") {
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          counters.longTaskCount += 1;
          counters.longTaskDurationMs += entry.duration;
        }
      });
      observer.observe({ type: "longtask", buffered: true });
    } catch {}
  }
  window.addEventListener("error", () => { counters.pageErrors += 1; });
  window.addEventListener("unhandledrejection", () => { counters.unhandledRejections += 1; });
}

async function runOnlineMode({ runs }) {
  const { initializeApp, deleteApp } = await import("firebase/app");
  const {
    connectAuthEmulator,
    createUserWithEmailAndPassword,
    getAuth,
    initializeAuth,
    inMemoryPersistence,
    signInWithEmailAndPassword,
    signOut
  } = await import("firebase/auth");
  const {
    connectDatabaseEmulator,
    getDatabase,
    ref,
    set
  } = await import("firebase/database");

  const PROJECT_ID = "demo-iq4u-admin";
  const AUTH_URL = "http://127.0.0.1:9099";
  const DATABASE_HOST = "127.0.0.1";
  const DATABASE_PORT = 9000;
  const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const NEXT_FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

  function firebaseConfig() {
    return {
      apiKey: "demo-api-key",
      authDomain: `${PROJECT_ID}.firebaseapp.com`,
      databaseURL: `https://${PROJECT_ID}-default-rtdb.firebaseio.com`,
      projectId: PROJECT_ID,
      appId: "1:1:web:admin-performance-baseline"
    };
  }

  async function createUser(auth, email, password, profile) {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    const user = credential.user;
    const now = Date.now();
    await Promise.all([
      set(ref(getDatabase(auth.app), `profiles/${user.uid}`), {
        email,
        role: profile.role,
        createdAt: now,
        updatedAt: now,
        puzzleStats: { solved: 0, incorrect: 0, rating: 1200, balance: 0 }
      }),
      profile.role === "student"
        ? set(ref(getDatabase(auth.app), `presence/${user.uid}`), { email, online: true, lastActive: now })
        : Promise.resolve()
    ]);
    return user;
  }

  async function seedSyntheticData() {
    const app = initializeApp(firebaseConfig(), `admin-perf-seed-${Date.now()}`);
    const auth = initializeAuth(app, { persistence: inMemoryPersistence });
    const db = getDatabase(app);
    connectAuthEmulator(auth, AUTH_URL, { disableWarnings: true });
    connectDatabaseEmulator(db, DATABASE_HOST, DATABASE_PORT);

    try {
      const { randomBytes } = await import("node:crypto");
      const unique = randomBytes(6).toString("hex");
      const password = randomBytes(24).toString("base64url");
      const adminEmail = `admin-${unique}@iq4u.invalid`;
      const roomId = `synthetic-room-${unique}`;
      const admin = await createUser(auth, adminEmail, password, { role: "teacher" });
      const students = [];

      for (let index = 0; index < 12; index += 1) {
        await signOut(auth);
        const studentPassword = randomBytes(24).toString("base64url");
        const email = `student-${String(index + 1).padStart(2, "0")}-${unique}@iq4u.invalid`;
        const student = await createUser(auth, email, studentPassword, { role: "student" });
        const moveHistory = Array.from({ length: 40 }, (_, moveIndex) => ({
          fen: moveIndex % 2 ? NEXT_FEN : START_FEN,
          ts: Date.now() - ((40 - moveIndex) * 1000),
          by: student.uid,
          san: moveIndex % 2 ? "e4" : null,
          uci: moveIndex % 2 ? "e2e4" : null
        }));
        const liveBoard = {
          fen: index === 0 ? NEXT_FEN : START_FEN,
          page: "play",
          source: "synthetic-baseline",
          email,
          updatedAt: Date.now(),
          lastMove: index === 0 ? ["e2", "e4"] : null,
          moveHistory,
          savedPlay: {
            fen: NEXT_FEN,
            updatedAt: Date.now(),
            moveHistory
          }
        };
        if (index < 2) liveBoard.roomId = roomId;
        await set(ref(db, `liveBoards/${student.uid}`), liveBoard);
        students.push({ uid: student.uid, email });
      }

      await signOut(auth);
      await signInWithEmailAndPassword(auth, adminEmail, password);
      await set(ref(db, `rooms/${roomId}`), {
        status: "active",
        meta: { createdBy: admin.uid },
        participants: { [students[0].uid]: true, [students[1].uid]: true },
        board: { fen: NEXT_FEN, lastMove: ["e2", "e4"], updatedAt: Date.now() },
        history: Object.fromEntries(Array.from({ length: 40 }, (_, index) => [
          `baseline-${String(index).padStart(3, "0")}`,
          { fen: index % 2 ? NEXT_FEN : START_FEN, ts: Date.now() - ((40 - index) * 1000), by: students[index % 2].uid }
        ]))
      });

      return { adminEmail, password, students, roomId };
    } finally {
      await signOut(auth).catch(() => {});
      await deleteApp(app);
    }
  }

  const synthetic = await seedSyntheticData();
  const vite = spawn(process.execPath, [
    path.join(ROOT, "node_modules/vite/bin/vite.js"),
    "--host", "127.0.0.1", "--port", "5174", "--strictPort"
  ], {
    cwd: ROOT,
    env: {
      ...process.env,
      VITE_USE_FIREBASE_EMULATOR: "true",
      VITE_ADMIN_PERF_METRICS: "true"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let viteOutput = "";
  vite.stdout.on("data", (chunk) => { viteOutput += chunk.toString(); });
  vite.stderr.on("data", (chunk) => { viteOutput += chunk.toString(); });

  let browser;
  try {
    await waitForServer(APP_URL, vite);
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(installBrowserCounters);
    await page.goto(`${APP_URL}/#/`);
    await page.evaluate(async ({ email, password: userPassword }) => {
      const { login } = await import("/src/auth/authService.js");
      await login(email, userPassword);
    }, { email: synthetic.adminEmail, password: synthetic.password });
    await page.waitForFunction(() => !!document.querySelector("button") && document.body.innerText.includes("Logout"), null, { timeout: 20000 });
    await page.evaluate(() => {
      localStorage.setItem("iq4u_engine_settings", JSON.stringify({ mode: "time", searchTime: 500, depthLimit: 18, multiPV: 1, threads: 1, hash: 16 }));
      localStorage.setItem("admin_board_count_v2", "1");
      window.__ADMIN_PERF_METRICS = { counters: {}, components: {}, firebase: {} };
      for (const key of Object.keys(window.__ADMIN_BROWSER_METRICS || {})) window.__ADMIN_BROWSER_METRICS[key] = 0;
    });
    await page.goto(`${APP_URL}/#/admin`);
    await page.waitForFunction(() => document.body.innerText.includes("Admin - Teacher Panel"), null, { timeout: 20000 });
    await page.waitForSelector(".cg-wrap", { timeout: 15000 });

    return { page, browser, vite, synthetic };
  } catch (error) {
    await browser?.close();
    vite.kill();
    throw error;
  }
}

async function runOfflineMode({ runs }) {
  const vite = spawn(process.execPath, [
    path.join(ROOT, "node_modules/vite/bin/vite.js"),
    "--host", "127.0.0.1", "--port", "5174", "--strictPort"
  ], {
    cwd: ROOT,
    env: {
      ...process.env,
      VITE_ADMIN_OFFLINE_PROFILING: "true",
      VITE_ADMIN_PERF_METRICS: "true"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let viteOutput = "";
  vite.stdout.on("data", (chunk) => { viteOutput += chunk.toString(); });
  vite.stderr.on("data", (chunk) => { viteOutput += chunk.toString(); });

  let browser;
  let pageErrors = [];
  let pageConsole = [];
  try {
    await waitForServer(APP_URL, vite);
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on("pageerror", (err) => { pageErrors.push(err.message); });
    page.on("console", (msg) => { if (msg.type() === "error") pageConsole.push(msg.text()); });
    await page.addInitScript(installBrowserCounters);
    await page.goto(`${APP_URL}/#/admin`);
    await page.waitForFunction(() => document.body.innerText.includes("Admin - Teacher Panel"), null, { timeout: 20000 });
    await delay(500);
    try {
      await page.waitForSelector(".cg-wrap", { timeout: 15000 });
    } catch (cgErr) {
      const bodyText = await page.evaluate(() => document.body.innerText);
      const cardCount = await page.evaluate(() => document.querySelectorAll(".compact-card").length);
      const cgCount = await page.evaluate(() => document.querySelectorAll(".cg-wrap").length);
      const errors = [...pageErrors, ...pageConsole];
      throw new Error(`Chessground board not rendered: cards=${cardCount}, cgWrap=${cgCount}, bodyText="${bodyText.substring(0, 200)}", errors=${JSON.stringify(errors.slice(0, 10))}`);
    }
    await page.evaluate(() => {
      localStorage.setItem("iq4u_engine_settings", JSON.stringify({ mode: "time", searchTime: 500, depthLimit: 18, multiPV: 1, threads: 1, hash: 16 }));
      localStorage.setItem("admin_board_count_v2", "1");
      window.__ADMIN_PERF_METRICS = { counters: {}, components: {}, firebase: {} };
      for (const key of Object.keys(window.__ADMIN_BROWSER_METRICS || {})) window.__ADMIN_BROWSER_METRICS[key] = 0;
    });
    const synthetic = await page.evaluate(async () => {
      const { students, ROOM_ID, roomData, liveBoards } = await import("/src/test/adminOfflineAdminRealtime.js");
      return { students, roomId: ROOM_ID, roomData, liveBoards };
    });
    return { page, browser, vite, synthetic };
  } catch (error) {
    await browser?.close();
    vite.kill();
    throw error;
  }
}

const SCENARIOS = [
  { label: "boards-1-engines-off", boardCount: 1, engineOn: false, multiPv: 1, settleMs: 1200 },
  { label: "boards-4-engines-off", boardCount: 4, engineOn: false, multiPv: 1, settleMs: 1200 },
  { label: "boards-8-engines-off", boardCount: 8, engineOn: false, multiPv: 1, settleMs: 1200 },
  { label: "boards-12-engines-off", boardCount: 12, engineOn: false, multiPv: 1, settleMs: 1200 },
  { label: "student-watch", boardCount: 1, engineOn: false, multiPv: 1, watch: "student", settleMs: 1800 },
  { label: "room-watch", boardCount: 1, engineOn: false, multiPv: 1, watch: "room", settleMs: 1800 },
  { label: "engine-on-multipv-1", boardCount: 1, engineOn: true, multiPv: 1, settleMs: 2500 },
  { label: "engine-on-multipv-3", boardCount: 1, engineOn: true, multiPv: 3, settleMs: 2500 },
  { label: "engine-on-multipv-5", boardCount: 1, engineOn: true, multiPv: 5, settleMs: 2500 },
  { label: "boards-4-engines-on", boardCount: 4, engineOn: true, multiPv: 1, settleMs: 2500 },
  { label: "boards-12-engines-on", boardCount: 12, engineOn: true, multiPv: 1, settleMs: 2500 },
  { label: "mobile-375-boards-1", boardCount: 1, engineOn: false, multiPv: 1, viewport: { width: 375, height: 812 }, settleMs: 1200 },
  { label: "tablet-768-boards-1", boardCount: 1, engineOn: false, multiPv: 1, viewport: { width: 768, height: 1024 }, settleMs: 1200 }
];

async function runBaseline({ page, synthetic, runs }) {
  const resetMetrics = async () => {
    const evalPromise = page.evaluate(async () => {
      const { resetAdminPerformanceMetrics } = await import("/src/utils/adminPerformanceMetrics.js");
      resetAdminPerformanceMetrics();
      for (const key of Object.keys(window.__ADMIN_BROWSER_METRICS || {})) window.__ADMIN_BROWSER_METRICS[key] = 0;
    });
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error("resetMetrics timeout")), 10000)
    );
    try {
      return await Promise.race([evalPromise, timeoutPromise]);
    } catch {
      // Page busy; metrics may not have been reset but we continue.
      return undefined;
    }
  };

  const capture = async (settleMs = 1200) => {
    await delay(settleMs);
    const evalPromise = page.evaluate(() => ({
      app: window.__ADMIN_PERF_METRICS || {},
      browser: { ...(window.__ADMIN_BROWSER_METRICS || {}) },
      boardCount: document.querySelectorAll(".compact-card").length,
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      heapUsedBytes: performance.memory?.usedJSHeapSize ?? null
    }));
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error("page.evaluate timeout")), 15000)
    );
    try {
      return await Promise.race([evalPromise, timeoutPromise]);
    } catch {
      // Page overwhelmed (e.g. 12 concurrent Stockfish workers). Return partial data.
      return {
        app: { counters: {}, components: {}, firebase: {} },
        browser: { pageErrors: null, unhandledRejections: null, longTaskCount: null, longTaskDurationMs: null, workersCreated: null, workersTerminated: null, workerMessagesIn: null, workerMessagesOut: null, workerMessageBytes: null, workerErrors: null, socketMessagesIn: null, socketMessagesOut: null, socketMessageBytes: null },
        boardCount: null,
        viewportWidth: null,
        documentWidth: null,
        heapUsedBytes: null,
        _captureTimeout: true
      };
    }
  };

  const setBoardCount = async (count) => {
    const input = page.getByTestId("admin-board-count");
    await input.fill(String(count));
    await page.keyboard.press("Enter");
    await page.waitForFunction((expected) => document.querySelectorAll(".compact-card").length === expected, count, { timeout: 15000 });
  };

  const setMultiPvIndex = async (index) => {
    const sliders = page.locator('input[type="range"]');
    await sliders.nth(1).fill("0");
    await sliders.nth(2).fill(String(index));
  };

  const toggleEngine = async (boardIndex, on) => {
    await page.evaluate(({bi, on}) => {
      const cards = document.querySelectorAll(".compact-card");
      const card = cards[bi];
      if (!card) return;
      const buttonName = on ? "Engine OFF" : "Engine ON";
      const btn = Array.from(card.querySelectorAll("button")).find(b => 
        b.textContent?.trim() === buttonName || b.getAttribute("aria-label") === buttonName || b.getAttribute("title") === buttonName
      );
      if (btn) {
        btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      }
    }, { boardIndex, on });
  };

  const setWatchStudent = async (uid) => {
    await page.evaluate((u) => {
      const select = document.querySelector('select[data-testid="watch-select"]');
      select.value = `student:${u}`;
      const event = new Event("change", { bubbles: true });
      Object.defineProperty(event, "target", { value: select, writable: false });
      select.dispatchEvent(event);
    }, uid);
  };

  const setWatchRoom = async (roomId) => {
    await page.evaluate((rid) => {
      const select = document.querySelector('select[data-testid="watch-select"]');
      select.value = `room:${rid}`;
      const event = new Event("change", { bubbles: true });
      Object.defineProperty(event, "target", { value: select, writable: false });
      select.dispatchEvent(event);
    }, roomId);
  };

  // Execute one full scenario sequence and return raw snapshots.
  const runScenarioSequence = async () => {
    const sequence = [];

    // Initial load
    sequence.push({ label: "initial-load-boards-1", settleMs: 1200, fn: () => capture(1200) });

    // Board count scaling, engines off
    for (const count of [1, 4, 8, 12]) {
      sequence.push({
        label: `boards-${count}-engines-off`,
        settleMs: 1200,
        fn: async () => { await resetMetrics(); await setBoardCount(count); return await capture(1200); }
      });
    }

    // Watch scenarios
    if (synthetic) {
      sequence.push({
        label: "student-watch",
        settleMs: 1800,
        fn: async () => { await resetMetrics(); await setBoardCount(1); await setWatchStudent(synthetic.students[2].uid); return await capture(1800); }
      });
      sequence.push({
        label: "room-watch",
        settleMs: 1800,
        fn: async () => { await resetMetrics(); await setWatchRoom(synthetic.roomId); return await capture(1800); }
      });
    }

    // Engine scenarios (1 board each)
    for (const multiPv of [1, 3, 5]) {
      sequence.push({
        label: `boards-1-engine-on-multipv-${multiPv}`,
        settleMs: 2500,
        fn: async () => { await resetMetrics(); await setBoardCount(1); await setMultiPvIndex(multiPv - 1); await toggleEngine(0, true); return await capture(2500); }
      });
      await toggleEngine(0, false);
      await delay(300);
    }

    // Multi-board engine scenario: 4 boards
    sequence.push({
      label: "boards-4-engines-on",
      settleMs: 2500,
      fn: async () => { 
        await resetMetrics(); 
        await setBoardCount(4); 
        await page.waitForFunction((expected) => document.querySelectorAll(".cg-wrap").length === expected, 4, { timeout: 15000 });
        for (let i = 0; i < 4; i += 1) await toggleEngine(i, true); 
        return await capture(2500); 
      }
    });
    for (let i = 0; i < 4; i += 1) await toggleEngine(i, false);
    await delay(500);

    // Mobile/tablet viewports (run before the most intensive scenario)
    sequence.push({
      label: "mobile-375-boards-1-engines-off",
      settleMs: 1200,
      fn: async () => { 
        await resetMetrics(); 
        await page.setViewportSize({ width: 375, height: 812 }); 
        await setBoardCount(1); 
        return await capture(1200); 
      }
    });
    sequence.push({
      label: "tablet-768-boards-1-engines-off",
      settleMs: 1200,
      fn: async () => { 
        await resetMetrics(); 
        await page.setViewportSize({ width: 768, height: 1024 }); 
        return await capture(1200); 
      }
    });

    // Most intensive scenario LAST — may crash browser under 12 concurrent Stockfish workers
    sequence.push({
      label: "boards-12-engines-on",
      settleMs: 2500,
      fn: async () => { 
        await resetMetrics(); 
        await setBoardCount(12); 
        await page.waitForFunction((expected) => document.querySelectorAll(".cg-wrap").length === expected, 12, { timeout: 15000 });
        for (let i = 0; i < 12; i += 1) await toggleEngine(i, true); 
        return await capture(2500); 
      }
    });
    // Cleanup: turn off all 12 engines and let workers terminate
    for (let i = 0; i < 12; i += 1) await toggleEngine(i, false);
    await delay(3000);

    const results = [];
    for (const step of sequence) {
      let raw;
      try {
        raw = await step.fn();
      } catch (err) {
        raw = {
          app: { counters: {}, components: {}, firebase: {} },
        browser: { pageErrors: null, unhandledRejections: null, longTaskCount: null, longTaskDurationMs: null, workersCreated: null, workersTerminated: null, workerMessagesIn: null, workerMessagesOut: null, workerMessageBytes: null, workerErrors: null, stockfishInstancesCreated: null, stockfishErrors: null, socketMessagesIn: null, socketMessagesOut: null, socketMessageBytes: null },
          boardCount: null,
          viewportWidth: null,
          documentWidth: null,
          heapUsedBytes: null,
          _scenarioError: err.message
        };
      }
      results.push({ label: step.label, settleMs: step.settleMs, ...raw });
    }
    return results;
  };

  // Warm-up run (discard results).
  await runScenarioSequence();

  // Measured runs: each scenario executed `runs` times.
  const allRuns = [];
  for (let runIndex = 0; runIndex < runs; runIndex += 1) {
    if (runIndex > 0) await delay(5000);
    const runResult = await runScenarioSequence();
    allRuns.push(runResult);
  }

  // Aggregate by scenario label across runs.
  const labels = allRuns[0].map((r) => r.label);
  const aggregated = labels.map((label) => {
    const runValues = allRuns.map((run) => run.find((r) => r.label === label));
    const first = runValues[0];
    const base = {
      label,
      boardCount: runValues.map((v) => v.boardCount),
      viewportWidth: runValues.map((v) => v.viewportWidth),
      documentWidth: runValues.map((v) => v.documentWidth),
      heapUsedBytes: runValues.map((v) => v.heapUsedBytes),
      runCount: runs,
      raw: runValues
    };

    // Numeric stats helpers.
    const median = (arr) => {
      const s = [...arr].filter((v) => v != null).sort((a, b) => a - b);
      if (s.length === 0) return null;
      const mid = Math.floor(s.length / 2);
      return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
    };
    const p95 = (arr) => {
      const s = [...arr].filter((v) => v != null).sort((a, b) => a - b);
      if (s.length === 0) return null;
      const idx = Math.ceil(s.length * 0.95) - 1;
      return s[Math.max(0, idx)];
    };

    // Aggregate browser metrics.
    const browserKeys = Object.keys(runValues[0].browser || {});
    const browserStats = {};
    for (const key of browserKeys) {
      const vals = runValues.map((v) => (v.browser && v.browser[key] != null ? v.browser[key] : null));
      browserStats[key] = { median: median(vals), p95: p95(vals), raw: vals };
    }

    // Aggregate heap.
    base.heapUsedBytes = { median: median(base.heapUsedBytes), p95: p95(base.heapUsedBytes), raw: base.heapUsedBytes };
    base.boardCount = { median: median(base.boardCount), p95: p95(base.boardCount), raw: base.boardCount };
    base.viewportWidth = { median: median(base.viewportWidth), p95: p95(base.viewportWidth), raw: base.viewportWidth };
    base.documentWidth = { median: median(base.documentWidth), p95: p95(base.documentWidth), raw: base.documentWidth };
    base.browser = browserStats;

    // Aggregate React profiler renders.
    const renderNames = Object.keys((first.app && first.app.components) || {});
    const renders = {};
    for (const name of renderNames) {
      const mounts = runValues.map((v) => (v.app && v.app.components && v.app.components[name] ? v.app.components[name].mounts : null));
      const updates = runValues.map((v) => (v.app && v.app.components && v.app.components[name] ? v.app.components[name].updates : null));
      const totalDur = runValues.map((v) => (v.app && v.app.components && v.app.components[name] ? v.app.components[name].totalActualDurationMs : null));
      const maxDur = runValues.map((v) => (v.app && v.app.components && v.app.components[name] ? v.app.components[name].maxActualDurationMs : null));
      renders[name] = {
        mounts: { median: median(mounts), p95: p95(mounts), raw: mounts },
        updates: { median: median(updates), p95: p95(updates), raw: updates },
        totalActualDurationMs: { median: median(totalDur), p95: p95(totalDur), raw: totalDur },
        maxActualDurationMs: { median: median(maxDur), p95: p95(maxDur), raw: maxDur }
      };
    }
    base.renders = renders;

    // Aggregate app counters.
    const counterKeys = Object.keys((first.app && first.app.counters) || {});
    const counters = {};
    for (const key of counterKeys) {
      const vals = runValues.map((v) => (v.app && v.app.counters && v.app.counters[key] != null ? v.app.counters[key] : null));
      counters[key] = { median: median(vals), p95: p95(vals), raw: vals };
    }
    base.counters = counters;

    // Aggregate Firebase metrics.
    const fbKeys = Object.keys((first.app && first.app.firebase) || {});
    const firebase = {};
    for (const key of fbKeys) {
      const entry = {};
      const subKeys = Object.keys((first.app && first.app.firebase && first.app.firebase[key]) || {});
      for (const sk of subKeys) {
        const vals = runValues.map((v) => (v.app && v.app.firebase && v.app.firebase[key] && v.app.firebase[key][sk] != null ? v.app.firebase[key][sk] : null));
        entry[sk] = { median: median(vals), p95: p95(vals), raw: vals };
      }
      firebase[key] = entry;
    }
    base.firebase = firebase;

    return base;
  });

  return aggregated;
}

async function main() {
  const { offline, runs } = parseArgs();
  mkdirSync(BENCHMARK_DIR, { recursive: true });

  let result;
  if (offline) {
    result = await runOfflineMode({ runs });
  } else {
    result = await runOnlineMode({ runs });
  }

  const { page, browser, vite, synthetic } = result;

  try {
    await page.evaluate(() => {
      localStorage.setItem("iq4u_engine_settings", JSON.stringify({ mode: "time", searchTime: 500, depthLimit: 18, multiPV: 1, threads: 1, hash: 16 }));
      localStorage.setItem("admin_board_count_v2", "1");
      window.__ADMIN_PERF_METRICS = { counters: {}, components: {}, firebase: {} };
      for (const key of Object.keys(window.__ADMIN_BROWSER_METRICS || {})) window.__ADMIN_BROWSER_METRICS[key] = 0;
    });

    const snapshots = await runBaseline({ page, synthetic, runs });

    const environment = {
      platform: process.platform,
      nodeVersion: process.version,
      cwd: ROOT,
      offlineMode: offline,
      runCount: runs,
      timestamp: new Date().toISOString()
    };

    const output = {
      environment,
      mode: offline ? "offline" : "online",
      projectId: offline ? "synthetic-local" : "demo-iq4u-admin",
      runCount: runs,
      snapshots
    };

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const outPath = path.resolve(BENCHMARK_DIR, `admin-baseline-${offline ? "offline" : "online"}-${timestamp}.json`);
    writeFileSync(outPath, JSON.stringify(output, null, 2));
    console.log(`\nBaseline results written to ${outPath}`);
  } finally {
    await browser?.close();
    vite.kill();
    if (vite.exitCode == null) await new Promise((resolve) => vite.once("exit", resolve));
  }
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exitCode = 1;
});
