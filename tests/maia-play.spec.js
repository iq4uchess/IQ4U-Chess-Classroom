import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  installAuthHook,
  getAiColorSelect,
  getAiLevelSelect,
  getAiStartButton,
  getAiStopButton,
  getBoardResetButton
} from "./helpers.js";

test.describe("Maia worker (Play with AI)", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await page.goto(`${BASE_URL}/#/play`);
  });

  const startAiAsBlack = async (page) => {
    await getAiColorSelect(page).selectOption("black");
    await getAiLevelSelect(page).selectOption("0");
    await getAiStartButton(page).click();
  };

  const waitForMaiaMove = async (page, humanColor = "black") => {
    await expect(page.getByText(`Your turn (${humanColor})`)).toBeVisible({ timeout: 30000 });
    await expect(page.locator(".board-wrapper button[title='Available after game end']").first())
      .toBeVisible({ timeout: 10000 });
  };

  test("starts Maia and plays a move without invoking Stockfish", async ({ page }) => {
    await startAiAsBlack(page);
    await waitForMaiaMove(page);

    const workerCount = await page.evaluate(() => window.__WORKER_COUNT || 0);
    const stockfishLogs = await page.evaluate(() => window.__engineLogs || []);
    expect(workerCount).toBeGreaterThan(0);
    expect(stockfishLogs).toHaveLength(0);
  });

  test("starts model preload on AI selection and keeps the board playable while loading", async ({ page }) => {
    let releaseModel;
    let signalModelRequest;
    let modelRequests = 0;
    const modelGate = new Promise((resolve) => { releaseModel = resolve; });
    const requestSeen = new Promise((resolve) => { signalModelRequest = resolve; });
    await page.context().route("**/models/maia2-rapid.onnx", async (route) => {
      modelRequests += 1;
      signalModelRequest();
      await modelGate;
      await route.continue();
    });

    await getAiColorSelect(page).selectOption("white");
    await getAiLevelSelect(page).selectOption("0");
    await getAiStartButton(page).click();
    try {
      await requestSeen;
      expect(modelRequests).toBe(1);
      await expect(page.getByText("Your turn (white)")).toBeVisible();

      const board = page.locator(".cg-wrap");
      const box = await board.boundingBox();
      const orientation = await board.evaluate((element) => element.classList.contains("orientation-black") ? "black" : "white");
      const squarePoint = (file, rank) => {
        const fileIndex = file.charCodeAt(0) - 97;
        const xIndex = orientation === "black" ? 7 - fileIndex : fileIndex;
        const yIndex = orientation === "black" ? rank - 1 : 8 - rank;
        return { x: box.x + ((xIndex + 0.5) * box.width) / 8, y: box.y + ((yIndex + 0.5) * box.height) / 8 };
      };
      const from = squarePoint("e", 2);
      const to = squarePoint("e", 4);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 4 });
      await page.mouse.up();
      await expect(page.getByText("AI turn (black)")).toBeVisible();
    } finally {
      releaseModel();
    }

    await waitForMaiaMove(page, "white");
    await expect(page.getByText(/AI ready/)).toBeVisible();
    expect(modelRequests).toBe(1);
    const metrics = await page.evaluate(() => window.__MAIA_METRICS__ || []);
    expect(metrics.some((event) => event.name === "preload-start")).toBe(true);
    expect(metrics.some((event) => event.name === "preload-ready" && ["cache", "network"].includes(event.modelSource))).toBe(true);
    expect(metrics.some((event) => event.name === "first-maia-move" && Number.isFinite(event.selectionToMoveMs))).toBe(true);
    expect(metrics.some((event) => event.name === "cache-hit-rate" && Number.isFinite(event.cacheHitRate))).toBe(true);
  });

  test("switching AI off aborts the model request and marks preload cancelled", async ({ page }) => {
    let releaseModel;
    let signalModelRequest;
    let modelRequestFailed = false;
    const modelGate = new Promise((resolve) => { releaseModel = resolve; });
    const requestSeen = new Promise((resolve) => { signalModelRequest = resolve; });
    page.on("requestfailed", (request) => {
      if (request.url().includes("/models/maia2-rapid.onnx")) modelRequestFailed = true;
    });
    await page.context().route("**/models/maia2-rapid.onnx", async (route) => {
      signalModelRequest();
      await modelGate;
      await route.continue().catch(() => {});
    });

    await getAiColorSelect(page).selectOption("white");
    await getAiLevelSelect(page).selectOption("0");
    await getAiStartButton(page).click();
    try {
      await requestSeen;
      await expect(page.getByText("AI warming up…")).toBeVisible();
      await getAiStopButton(page).click();
      await expect(page.getByText("AI loading cancelled")).toBeVisible();
      await expect.poll(() => page.evaluate(
        () => (window.__WORKER_MESSAGES || []).some((message) => message.dir === "terminate")
      )).toBe(true);
      await expect.poll(() => modelRequestFailed).toBe(true);
      const metrics = await page.evaluate(() => window.__MAIA_METRICS__ || []);
      expect(metrics.some((event) => event.name === "preload-cancelled" && ["ai-mode-off", "worker-disposed"].includes(event.reason))).toBe(true);
    } finally {
      releaseModel();
    }
  });

  test("preload error is visible and retry reaches ready", async ({ page }) => {
    let modelRequests = 0;
    await page.context().route("**/models/maia2-rapid.onnx", async (route) => {
      modelRequests += 1;
      if (modelRequests === 1) await route.abort("failed");
      else await route.continue();
    });
    await getAiColorSelect(page).selectOption("black");
    await getAiLevelSelect(page).selectOption("0");
    await getAiStartButton(page).click();
    await expect(page.getByText(/AI failed to load/)).toBeVisible();
    await page.getByRole("button", { name: "retry" }).click();
    await expect(page.getByText(/AI ready/)).toBeVisible({ timeout: 30000 });
    expect(modelRequests).toBe(2);
  });

  test("a later AI visit loads the model from Cache API without another network fetch", async ({ page }) => {
    let modelRequests = 0;
    await page.context().route("**/models/maia2-rapid.onnx", async (route) => {
      modelRequests += 1;
      await route.continue();
    });
    await startAiAsBlack(page);
    await waitForMaiaMove(page);
    await expect(page.getByText(/AI ready/)).toBeVisible();
    expect(modelRequests).toBe(1);

    await getAiStopButton(page).click();
    await getAiStartButton(page).click();
    await expect(page.getByText(/AI ready/)).toBeVisible();
    expect(modelRequests).toBe(1);
    const sources = await page.evaluate(() => (window.__MAIA_METRICS__ || [])
      .filter((event) => event.name === "preload-ready")
      .map((event) => event.modelSource));
    expect(sources).toContain("network");
    expect(sources).toContain("cache");
  });

  test("stopping Play with AI terminates the Maia worker", async ({ page }) => {
    await startAiAsBlack(page);
    await waitForMaiaMove(page);
    await getAiStopButton(page).click();

    await expect.poll(() => page.evaluate(
      () => (window.__WORKER_MESSAGES || []).some((message) => message.dir === "terminate")
    )).toBe(true);
  });

  test("shows Maia level and Elo labels", async ({ page }) => {
    const levelSelect = getAiLevelSelect(page);
    await expect(levelSelect.locator("option")).toHaveCount(11);
    await expect(levelSelect.locator("option[value='0']")).toHaveText("Level 0 – 1100");
    await expect(levelSelect.locator("option[value='10']")).toHaveText("Level 10 – 2100");
    await levelSelect.selectOption("10");
    await expect(levelSelect).toHaveValue("10");
  });

  test("restarts Maia after Reset without stale move application", async ({ page }) => {
    await startAiAsBlack(page);
    await waitForMaiaMove(page);
    await getBoardResetButton(page).click();
    await startAiAsBlack(page);
    await waitForMaiaMove(page);
  });

  test("rapid Start and Stop does not emit uncaught errors", async ({ page }) => {
    for (let i = 0; i < 3; i++) {
      await getAiStartButton(page).click();
      await page.waitForTimeout(350);
      await getAiStopButton(page).click();
    }
    const errors = await page.evaluate(() => window.__CONSOLE_MESSAGES || []);
    expect(errors.filter((message) => message.type === "error")).toHaveLength(0);
  });
});
