import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook } from "./helpers.js";

// Helper: compute pixel center of a square (e.g. "e4") within the board element.
async function squareCenter(page, board, name) {
  const box = await board.boundingBox();
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const file = name[0];
  const rank = Number(name[1]);
  const fileIndex = files.indexOf(file);
  const rankIndex = rank - 1; // 0 = rank1
  // White POV: column = fileIndex, row = 7 - rankIndex (row 0 at top = rank8)
  const col = fileIndex;
  const row = 7 - rankIndex;
  const sq = box.width / 8;
  return {
    x: box.x + (col + 0.5) * sq,
    y: box.y + (row + 0.5) * sq,
  };
}

async function clickSquare(page, board, name) {
  const c = await squareCenter(page, board, name);
  await page.mouse.click(c.x, c.y);
}

async function hasLastMove(page, board, sqs) {
  return await board.evaluate((el, squares) => {
    const found = [];
    el.querySelectorAll("square").forEach((s) => {
      if (s.className && s.className.includes("last-move")) {
         found.push(s.cgKey || s.className);
      }
    });
    return found;
  }, sqs);
}

test.describe("Play Page - last move highlight", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    // Board is 420px tall and renders below the top of the page; the default
    // 1280x720 viewport puts rank-1 squares (y ~706-758) below the fold, so
    // page.mouse.click() coordinates land off-screen. Use a tall viewport so
    // the whole board stays inside the viewport.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto(`${BASE_URL}/#/play`);
    await page.waitForSelector(".cg-wrap", { timeout: 20000 });
    await page.waitForTimeout(800);
  });

  test("local moves highlight origin + destination", async ({ page }) => {
    const board = page.locator("cg-board").first();
    const moves = [
      ["e2", "e4"],
      ["e7", "e5"],
      ["g1", "f3"],
      ["b8", "c6"],
      ["f1", "b5"],
    ];
    for (let i = 0; i < moves.length; i++) {
      const [from, to] = moves[i];
      await clickSquare(page, board, from);
      await page.waitForTimeout(150);
      await clickSquare(page, board, to);
      await page.waitForTimeout(400);
      const highlighted = await board.evaluate((el) => {
        const out = [];
          el.querySelectorAll("square.last-move").forEach((s) => out.push(s.cgKey));
        return out;
      });
      console.log(`move ${i + 1} (${from}->${to}) last-move squares:`, JSON.stringify(highlighted));
      expect(highlighted).toContain(from);
      expect(highlighted).toContain(to);
    }
  });
});
