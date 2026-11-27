import { test, expect } from "@playwright/test";
import { installAuthHook } from "./helpers.js";

const fixtureUrl = "http://localhost:5173/tests/fixtures/lazy-training-panel.html";
const panelModule = /\/src\/components\/play\/TrainingPanel\.jsx/;

test.describe("Play TrainingPanel lazy loading", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("does not request the panel while initially closed, then requests it on first open", async ({ page }) => {
    const panelRequests = [];
    page.on("request", (request) => { if (panelModule.test(request.url())) panelRequests.push(request); });
    await page.goto(fixtureUrl);
    await expect(page.getByRole("button", { name: "Open panel" })).toBeVisible();
    expect(panelRequests).toHaveLength(0);

    await page.getByRole("button", { name: "Open panel" }).click();
    await expect(page.getByText("Opportunity Training", { exact: true })).toBeVisible();
    expect(panelRequests).toHaveLength(1);
  });

  test("board remains interactive while the panel chunk is loading", async ({ page }) => {
    let releasePanel;
    const panelGate = new Promise((resolve) => { releasePanel = resolve; });
    await page.route(panelModule, async (route) => {
      await panelGate;
      await route.continue();
    });
    await page.goto(fixtureUrl);
    await page.getByRole("button", { name: "Open panel" }).click();
    await expect(page.getByText("Loading training panel…")).toBeVisible();
    await page.getByTestId("board-move").click();
    await expect(page.getByTestId("board-move")).toContainText("1");
    releasePanel();
    await expect(page.getByText("Opportunity Training", { exact: true })).toBeVisible();
  });

  test("the Play page chessboard remains interactive during the panel chunk request", async ({ page }) => {
    let releasePanel;
    let panelRequestCount = 0;
    const panelGate = new Promise((resolve) => { releasePanel = resolve; });
    page.on("request", (request) => { if (panelModule.test(request.url())) panelRequestCount += 1; });
    await page.route(panelModule, async (route) => {
      await panelGate;
      await route.continue();
    });
    await installAuthHook(page);
    await page.goto("http://localhost:5173/#/play");
    await expect(page.locator(".cg-wrap").first()).toBeVisible({ timeout: 20000 });
    expect(panelRequestCount).toBe(0);
    await page.getByTestId("training-open-panel").click();
    await expect.poll(() => panelRequestCount).toBe(1);
    await expect(page.getByText("Loading training panel…")).toBeVisible();

    const board = page.locator(".cg-wrap").first();
    const bounds = await board.boundingBox();
    const square = bounds.width / 8;
    await page.mouse.move(bounds.x + square * 4.5, bounds.y + square * 6.5);
    await page.mouse.down();
    await page.mouse.move(bounds.x + square * 4.5, bounds.y + square * 4.5);
    await page.mouse.up();
    await expect(page.getByText("e4", { exact: true })).toBeVisible();
    releasePanel();
    await expect(page.getByTestId("training-panel")).toBeVisible();
  });

  test("closing and reopening preserves panel state without another module request", async ({ page }) => {
    let requestCount = 0;
    page.on("request", (request) => { if (panelModule.test(request.url())) requestCount += 1; });
    await page.goto(fixtureUrl);
    await page.getByRole("button", { name: "Open panel" }).click();
    await page.getByRole("button", { name: "Minimize panel" }).click();
    await expect(page.getByTestId("training-panel-minimized")).toBeVisible();
    await page.getByRole("button", { name: "Close panel" }).click();
    await page.getByRole("button", { name: "Open panel" }).click();
    await expect(page.getByTestId("training-panel-minimized")).toBeVisible();
    expect(requestCount).toBe(1);
  });

  test("initially open restored state loads immediately", async ({ page }) => {
    const panelRequest = page.waitForRequest((request) => panelModule.test(request.url()));
    await page.goto(`${fixtureUrl}?open`);
    await panelRequest;
    await expect(page.getByText("Opportunity Training", { exact: true })).toBeVisible();
  });

  test("a panel chunk error is contained and leaves the rest of the page usable", async ({ page }) => {
    await page.route(panelModule, (route) => route.abort());
    await page.goto(fixtureUrl);
    await page.getByRole("button", { name: "Open panel" }).click();
    await expect(page.getByRole("alert")).toContainText("could not be loaded");
    await page.getByTestId("board-move").click();
    await expect(page.getByTestId("board-move")).toContainText("1");
  });
});
