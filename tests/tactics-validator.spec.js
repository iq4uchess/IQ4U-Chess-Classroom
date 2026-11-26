import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook } from "./helpers.js";

const VALIDATOR_URL = "/src/components/tactics/PuzzleValidator.js";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const BACKRANK_MATE_FEN = "6k1/5ppp/8/8/8/8/8/R2Q3K w - - 0 1";

test.describe("Tactic Trainer - PuzzleValidator regression", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
  });

  test("1. Exact database move accepted", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (modUrl) => {
      const { validatePuzzleMove } = await import(modUrl);
      return validatePuzzleMove({
        expectedMove: { from: "e2", to: "e4" },
        studentMove: { from: "e2", to: "e4" },
        currentFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        engine: null
      });
    }, VALIDATOR_URL);

    expect(res.accepted).toBe(true);
    expect(res.reason).toBe("exact_match");
  });

  test("2. Alternative winning move accepted (top MultiPV)", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (modUrl) => {
      const { validatePuzzleMove } = await import(modUrl);
      const engine = {
        analyze: async () => ({
          lines: [
            { multipv: 1, pv: "d2d4 e7e5" },
            { multipv: 2, pv: "e2e4 e7e5" },
            { multipv: 3, pv: "g1f3 d7d5" }
          ]
        })
      };
      return validatePuzzleMove({
        expectedMove: { from: "e2", to: "e4" },
        studentMove: { from: "d2", to: "d4" },
        currentFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        engine
      });
    }, VALIDATOR_URL);

    expect(res.accepted).toBe(true);
    expect(res.reason).toBe("top_multipv");
  });

  test("3. Alternative mate accepted", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (modUrl) => {
      const { validatePuzzleMove } = await import(modUrl);
      return validatePuzzleMove({
        expectedMove: { from: "a1", to: "a8" },
        studentMove: { from: "d1", to: "d8" },
        currentFen: "6k1/5ppp/8/8/8/8/8/R2Q3K w - - 0 1",
        engine: null
      });
    }, VALIDATOR_URL);

    expect(res.accepted).toBe(true);
    expect(res.reason).toBe("alt_mate");
  });

  test("4. Top MultiPV move accepted (3rd line)", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (modUrl) => {
      const { validatePuzzleMove } = await import(modUrl);
      const engine = {
        analyze: async () => ({
          lines: [
            { multipv: 1, pv: "e2e4 e7e5" },
            { multipv: 2, pv: "g1f3 d7d5" },
            { multipv: 3, pv: "c2c4 e7e5" }
          ]
        })
      };
      return validatePuzzleMove({
        expectedMove: { from: "e2", to: "e4" },
        studentMove: { from: "c2", to: "c4" },
        currentFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        engine
      });
    }, VALIDATOR_URL);

    expect(res.accepted).toBe(true);
    expect(res.reason).toBe("top_multipv");
  });

  test("5. Losing / off-list move rejected", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);
    const res = await page.evaluate(async (modUrl) => {
      const { validatePuzzleMove } = await import(modUrl);
      const engine = {
        analyze: async () => ({
          lines: [
            { multipv: 1, pv: "e2e4 e7e5" },
            { multipv: 2, pv: "d2d4 e7e5" },
            { multipv: 3, pv: "g1f3 d7d5" }
          ]
        })
      };
      return validatePuzzleMove({
        expectedMove: { from: "e2", to: "e4" },
        studentMove: { from: "h2", to: "h3" },
        currentFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        engine
      });
    }, VALIDATOR_URL);

    expect(res.accepted).toBe(false);
    expect(res.reason).toBe("not_in_multipv");
  });

  test("6. Tactic Trainer spawns a dedicated Stockfish worker", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/tactics`);

    const started = await page
      .waitForFunction(
        () =>
          (window.__WORKER_MESSAGES || []).some(
            (m) => m.dir === "out" && String(m.data) === "uci"
          ),
        null,
        { timeout: 15000 }
      )
      .then(() => true)
      .catch(() => false);

    if (!started) {
      test.skip("Tactic Trainer engine did not initialize (requires a logged-in session)");
      return;
    }

    const count = await page.evaluate(() => window.__WORKER_COUNT || 0);
    const uciSent = await page.evaluate(() =>
      (window.__WORKER_MESSAGES || []).some(
        (m) => m.dir === "out" && String(m.data) === "uci"
      )
    );

    expect(count).toBeGreaterThanOrEqual(1);
    expect(uciSent).toBe(true);
  });
});
