import { expect, test } from "@playwright/test";

test("Match Lab settings render and the document fits common viewport widths", async ({ page }) => {
  await page.goto("/#/games");
  await expect(page.getByRole("heading", { name: "AI Match Lab" })).toBeVisible();
  await expect(page.getByLabel("White")).toHaveValue("stockfish-lite");
  await expect(page.getByLabel("Black")).toHaveValue("maia2");
  await expect(page.getByText(/Maia-2 Rapid FP32/).first()).toBeVisible();
  await page.getByText("Hash · 16–1024 MB safety range", { exact: true }).waitFor({ timeout: 30000 });

  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(100);
    const metrics = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      board: document.querySelector(".match-lab-board")?.getBoundingClientRect().width,
    }));
    expect(metrics.document, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(metrics.viewport);
    expect(metrics.board).toBeLessThanOrEqual(width);
  }
});

test("Stockfish and Maia play a legal local game and Stop saves a local record", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/#/games");
  await expect(page.getByRole("heading", { name: "AI Match Lab" })).toBeVisible();
  await page.getByLabel("Search limit").selectOption("time");
  await page.getByLabel("Time per move (ms)").fill("150");
  await page.getByRole("button", { name: "Start match" }).click();
  await page.waitForFunction(() => document.querySelector(".match-lab-moves")?.innerText.trim().length > 0, null, { timeout: 60000 });
  await expect(page.getByRole("button", { name: "Stop match" })).toBeVisible();
  await page.getByRole("button", { name: "Stop match" }).click();
  await expect(page.getByRole("button", { name: "Start match" })).toBeVisible();
  await expect(page.locator(".match-lab-history-item")).toHaveCount(1);
  expect(pageErrors).toEqual([]);
  const stored = await page.evaluate(() => localStorage.getItem("iq4u.match-lab.v1"));
  expect(stored).toContain('"status":"aborted"');
  expect(stored).not.toContain("access_token");
});

test("OAuth callback returns a verified Bot identity to Games without persisting the token", async ({ page }) => {
  await page.route("https://lichess.org/api/token", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "mock-secret-token" }) }));
  await page.route("https://lichess.org/api/account", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "testbot", username: "iq4u-test-bot", title: "BOT" }) }));
  await page.goto("/");
  await page.evaluate(() => sessionStorage.setItem("iq4u.match-lab.lichess-pkce", JSON.stringify({ verifier: "test-verifier", state: "test-state", redirectUri: `${location.origin}/`, clientId: "test-client" })));
  await page.goto("/?code=mock-code&state=test-state");
  await expect(page.getByRole("heading", { name: "AI Match Lab" })).toBeVisible({ timeout: 30000 });
  await page.getByLabel("White").selectOption("lichess-ai");
  await expect(page.getByText("Connected as iq4u-test-bot · Bot account")).toBeVisible();
  const persisted = await page.evaluate(() => `${localStorage.getItem("iq4u.match-lab.v1") || ""}${sessionStorage.getItem("iq4u.match-lab.lichess-pkce") || ""}`);
  expect(persisted).not.toContain("mock-secret-token");
  expect(persisted).not.toContain("access_token");
});

test("Lichess mode streams an AI game and submits the selected local engine move", async ({ page }) => {
  const moveRequests = [];
  let challengeForm = null;
  await page.route("https://lichess.org/api/token", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "mock-secret-token" }) }));
  await page.route("https://lichess.org/api/account", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "testbot", username: "iq4u-test-bot", title: "BOT" }) }));
  await page.goto("/");
  await page.evaluate(() => sessionStorage.setItem("iq4u.match-lab.lichess-pkce", JSON.stringify({ verifier: "test-verifier", state: "match-state", redirectUri: `${location.origin}/`, clientId: "test-client" })));
  await page.goto("/?code=match-code&state=match-state");
  await expect(page.getByRole("heading", { name: "AI Match Lab" })).toBeVisible({ timeout: 30000 });
  await page.getByLabel("White").selectOption("lichess-ai");
  await page.getByLabel("Black").selectOption("stockfish-lite");
  await page.getByText("Hash · 16–1024 MB safety range", { exact: true }).waitFor({ timeout: 30000 });
  await page.getByLabel("Search limit").selectOption("depth");
  await page.getByLabel("Depth limit (1–30)").fill("1");

  const localMove = await page.evaluate(async () => {
    const { createStockfishMatchAdapter } = await import("/src/engine/matchLab/stockfishMatchAdapter.js");
    const adapter = createStockfishMatchAdapter();
    try {
      const { options } = await adapter.initialize();
      const optionValues = Object.fromEntries([...options.values()].filter((option) => option.type !== "button").map((option) => [option.name, option.defaultValue]));
      optionValues.Threads = 1;
      optionValues.Hash = 128;
      optionValues.MultiPV = 1;
      optionValues["Skill Level"] = 20;
      optionValues["Move Overhead"] = 10;
      optionValues.nodestime = 0;
      optionValues.UCI_Chess960 = false;
      optionValues.UCI_LimitStrength = false;
      optionValues.UCI_Elo = 1320;
      optionValues.UCI_ShowWDL = false;
      const position = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
      return await adapter.requestBestMove(position, { searchMode: "depth", depth: 1, moveTimeMs: 3000, options: optionValues });
    } finally { adapter.dispose(); }
  });
  expect(localMove).toMatch(/^[a-h][1-8][a-h][1-8][qrbn]?$/);

  await page.route("https://lichess.org/api/challenge/ai", async (route) => {
    challengeForm = new URLSearchParams(route.request().postData() || "");
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "matchlab01" }) });
  });
  await page.route("https://lichess.org/api/bot/game/stream/matchlab01", (route) => route.fulfill({
    status: 200,
    contentType: "application/x-ndjson",
    body: `${JSON.stringify({ type: "gameFull", state: { moves: "e2e4", status: "started" } })}\n${JSON.stringify({ type: "gameState", moves: `e2e4 ${localMove}`, status: "resign", winner: "black" })}\n`,
  }));
  await page.route(/https:\/\/lichess\.org\/api\/bot\/game\/matchlab01\/move\/.+/, async (route) => {
    moveRequests.push(route.request().url());
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  await page.getByLabel("AI level (1–8)").selectOption("6");
  await page.getByRole("button", { name: "Start match" }).click();
  await expect(page.locator(".match-lab-history-item")).toHaveCount(1, { timeout: 30000 });
  expect(challengeForm?.get("level")).toBe("6");
  expect(challengeForm?.get("color")).toBe("black");
  expect(challengeForm?.get("clock.limit")).toBe("300");
  expect(moveRequests).toHaveLength(1);
  expect(moveRequests[0]).toContain(`/move/${localMove}`);
  await expect(page.locator(".match-lab-status").first()).toContainText("Lichess match complete");
  await expect(page.locator(".match-lab-moves")).toContainText("e4");
  await expect(page.locator(".match-lab-moves")).toContainText(localMove.slice(2, 4));
});
