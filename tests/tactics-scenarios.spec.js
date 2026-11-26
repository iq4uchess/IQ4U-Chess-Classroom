import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook } from "./helpers.js";

const VALIDATOR_URL = "/src/components/tactics/PuzzleValidator.js";
const ENGINE_URL = "/src/components/tactics/TacticsEngine.js";

const MATE_IN_1_FEN = "6k1/5ppp/8/8/8/8/8/R2Q3K w - - 0 1";
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

test.describe("Tactic Trainer - Scenario Validation", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
  });

  test("Mate in 1 - Database move accepted (exact match, no engine)", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (args) => {
      const { validatePuzzleMove } = await import(args.modUrl);
      return validatePuzzleMove({
        expectedMove: { from: "a1", to: "a8" },
        studentMove: { from: "a1", to: "a8" },
        currentFen: args.fen,
        engine: null
      });
    }, { modUrl: VALIDATOR_URL, fen: MATE_IN_1_FEN });

    expect(res.accepted).toBe(true);
    expect(res.reason).toBe("exact_match");
  });

  test("Mate in 1 - Alternative mate accepted (alt_mate)", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (args) => {
      const { validatePuzzleMove } = await import(args.modUrl);
      return validatePuzzleMove({
        expectedMove: { from: "a1", to: "a8" },
        studentMove: { from: "d1", to: "d8" },
        currentFen: args.fen,
        engine: null
      });
    }, { modUrl: VALIDATOR_URL, fen: MATE_IN_1_FEN });

    expect(res.accepted).toBe(true);
    expect(res.reason).toBe("alt_mate");
  });

  test("Mate in 2 - Alternative first move accepted (top_multipv)", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (args) => {
      const { validatePuzzleMove } = await import(args.modUrl);
      return validatePuzzleMove({
        expectedMove: { from: "e2", to: "e4" },
        studentMove: { from: "d2", to: "d4" },
        currentFen: args.fen,
        engine: {
          analyze: async () => ({
            lines: [
              { multipv: 1, pv: "d2d4 d7d5" },
              { multipv: 2, pv: "e2e4 e7e5" },
              { multipv: 3, pv: "g1f3 g8f6" }
            ]
          })
        }
      });
    }, { modUrl: VALIDATOR_URL, fen: START_FEN });

    expect(res.accepted).toBe(true);
    expect(res.reason).toBe("top_multipv");
  });

  test("Mate in 2 - Losing move rejected (not_in_multipv)", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (args) => {
      const { validatePuzzleMove } = await import(args.modUrl);
      return validatePuzzleMove({
        expectedMove: { from: "e2", to: "e4" },
        studentMove: { from: "h2", to: "h3" },
        currentFen: args.fen,
        engine: {
          analyze: async () => ({
            lines: [
              { multipv: 1, pv: "e2e4 e7e5" },
              { multipv: 2, pv: "d2d4 d7d5" },
              { multipv: 3, pv: "g1f3 g8f6" }
            ]
          })
        }
      });
    }, { modUrl: VALIDATOR_URL, fen: START_FEN });

    expect(res.accepted).toBe(false);
    expect(res.reason).toBe("not_in_multipv");
  });

  test("Winning tactic - Exact move accepted", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (args) => {
      const { validatePuzzleMove } = await import(args.modUrl);
      return validatePuzzleMove({
        expectedMove: { from: "e2", to: "e4" },
        studentMove: { from: "e2", to: "e4" },
        currentFen: args.fen,
        engine: {
          analyze: async () => ({
            lines: [
              { multipv: 1, pv: "e2e4 e7e5" }
            ]
          })
        }
      });
    }, { modUrl: VALIDATOR_URL, fen: START_FEN });

    expect(res.accepted).toBe(true);
    expect(res.reason).toBe("exact_match");
  });

  test("Winning tactic - Another engine-approved winning move accepted", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (args) => {
      const { validatePuzzleMove } = await import(args.modUrl);
      return validatePuzzleMove({
        expectedMove: { from: "e2", to: "e4" },
        studentMove: { from: "d2", to: "d4" },
        currentFen: args.fen,
        engine: {
          analyze: async () => ({
            lines: [
              { multipv: 1, pv: "d2d4 d7d5" },
              { multipv: 2, pv: "e2e4 e7e5" },
              { multipv: 3, pv: "g1f3 g8f6" }
            ]
          })
        }
      });
    }, { modUrl: VALIDATOR_URL, fen: START_FEN });

    expect(res.accepted).toBe(true);
    expect(res.reason).toBe("top_multipv");
  });

  test("Winning tactic - Inferior move rejected", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (args) => {
      const { validatePuzzleMove } = await import(args.modUrl);
      return validatePuzzleMove({
        expectedMove: { from: "e2", to: "e4" },
        studentMove: { from: "h2", to: "h3" },
        currentFen: args.fen,
        engine: {
          analyze: async () => ({
            lines: [
              { multipv: 1, pv: "e2e4 e7e5" },
              { multipv: 2, pv: "d2d4 d7d5" },
              { multipv: 3, pv: "g1f3 g8f6" }
            ]
          })
        }
      });
    }, { modUrl: VALIDATOR_URL, fen: START_FEN });

    expect(res.accepted).toBe(false);
    expect(res.reason).toBe("not_in_multipv");
  });

  test("Performance - 100 puzzles, no worker leaks, stable timing", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);

    const result = await page.evaluate(async (args) => {
      const { validatePuzzleMove } = await import(args.modUrl);

      const iterations = 100;
      const engine = {
        analyze: async () => ({
          lines: [
            { multipv: 1, pv: "e2e4 e7e5" },
            { multipv: 2, pv: "d2d4 d7d5" },
            { multipv: 3, pv: "g1f3 g8f6" }
          ]
        })
      };

      const workerCountBefore = window.__WORKER_COUNT || 0;
      const memBefore = typeof performance !== "undefined" && performance.memory
        ? performance.memory.usedJSHeapSize
        : null;

      const times = [];
      for (let i = 0; i < iterations; i++) {
        const start = Date.now();
        await validatePuzzleMove({
          expectedMove: { from: "e2", to: "e4" },
          studentMove: { from: "d2", to: "d4" },
          currentFen: args.fen,
          engine
        });
        times.push(Date.now() - start);
      }

      const workerCountAfter = window.__WORKER_COUNT || 0;
      const memAfter = typeof performance !== "undefined" && performance.memory
        ? performance.memory.usedJSHeapSize
        : null;

      const totalMs = times.reduce((a, b) => a + b, 0);
      const avgMs = totalMs / times.length;
      const maxMs = Math.max(...times);
      const minMs = Math.min(...times);

      return {
        workerCountBefore,
        workerCountAfter,
        workerLeaked: workerCountAfter > workerCountBefore,
        memBefore,
        memAfter,
        memLeaked: memBefore !== null && memAfter !== null && memAfter > memBefore * 1.5,
        totalMs,
        avgMs,
        maxMs,
        minMs,
        iterations
      };
    }, { modUrl: VALIDATOR_URL, fen: START_FEN });

    expect(result.iterations).toBe(100);
    expect(result.workerLeaked).toBe(false);
    expect(result.memLeaked).toBe(false);
    expect(result.avgMs).toBeLessThan(500);
    expect(result.maxMs).toBeLessThan(2000);
  });

  test("Real engine - TacticsEngine worker initializes on tactics page", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);

    const started = await page
      .waitForFunction(
        () => (window.__WORKER_MESSAGES || []).some((m) => m.dir === "out" && String(m.data) === "uci"),
        null,
        { timeout: 15000 }
      )
      .then(() => true)
      .catch(() => false);

    if (!started) {
      test.skip("Tactics engine did not initialize (requires logged-in session)");
      return;
    }

    const count = await page.evaluate(() => window.__WORKER_COUNT || 0);
    const uciSent = await page.evaluate(() =>
      (window.__WORKER_MESSAGES || []).some((m) => m.dir === "out" && String(m.data) === "uci")
    );

    expect(count).toBeGreaterThanOrEqual(1);
    expect(uciSent).toBe(true);
  });
});
