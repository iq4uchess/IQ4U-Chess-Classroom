import { test, expect } from "@playwright/test";
import { BASE_URL, installAuthHook } from "./helpers.js";

const FILES = ['a','b','c','d','e','f','g','h'];
const RANKS = ['8','7','6','5','4','3','2','1'];

function fileToX(file, boardRect) {
  const idx = FILES.indexOf(file);
  return boardRect.left + (idx + 0.5) * (boardRect.width / 8);
}

function rankToY(rank, boardRect) {
  const idx = RANKS.indexOf(rank);
  return boardRect.top + (idx + 0.5) * (boardRect.height / 8);
}

function squareCenter(sq, boardRect) {
  const file = sq[0];
  const rank = sq[1];
  return {
    x: fileToX(file, boardRect),
    y: rankToY(rank, boardRect),
  };
}

test.describe("Pointer Delivery Investigation", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  test("e2->e4 and g1->f3 after undo - runtime evidence", async ({ page }) => {
    await page.goto(`${BASE_URL}/#/play`);
    await page.waitForTimeout(2000);

    // --- PRE-CHECKS ---
    const preChecks = await page.evaluate(() => {
      const boardEl = document.querySelector('cg-board');
      const boardContainer = boardEl ? boardEl.closest('.cg-wrap') : null;
      const boardRect = boardEl ? boardEl.getBoundingClientRect() : null;
      const containerEl = boardContainer ? boardContainer.querySelector('cg-container') : null;
      const containerRect = containerEl ? containerEl.getBoundingClientRect() : null;

      const overlays = [];
      if (boardContainer) {
        const bgChildren = Array.from(boardContainer.children);
        for (const child of bgChildren) {
          if (child === containerEl || child === boardEl) continue;
          const r = child.getBoundingClientRect();
          const style = window.getComputedStyle(child);
          if (r.width > 0 && r.height > 0 && style.pointerEvents !== 'none' && style.position !== 'static') {
            overlays.push({
              tag: child.tagName,
              cls: child.className,
              rect: { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
              pointerEvents: style.pointerEvents,
              position: style.position,
              zIndex: style.zIndex,
            });
          }
        }
      }

      const pieceEl = boardEl ? boardEl.querySelector('piece') : null;
      const coordEl = boardContainer ? boardContainer.querySelector('coords') : null;

      const boardComputed = boardEl ? window.getComputedStyle(boardEl) : null;

      return {
        boardRect: boardRect ? { left: Math.round(boardRect.left), top: Math.round(boardRect.top), width: Math.round(boardRect.width), height: Math.round(boardRect.height) } : null,
        containerRect: containerRect ? { left: Math.round(containerRect.left), top: Math.round(containerRect.top), width: Math.round(containerRect.width), height: Math.round(containerRect.height) } : null,
        overlays,
        piecePointerEvents: pieceEl ? window.getComputedStyle(pieceEl).pointerEvents : null,
        coordsPointerEvents: coordEl ? window.getComputedStyle(coordEl).pointerEvents : null,
        boardPointerEvents: boardEl ? window.getComputedStyle(boardEl).pointerEvents : null,
        squareCount: boardEl ? boardEl.querySelectorAll('square').length : 0,
        pieceCount: boardEl ? boardEl.querySelectorAll('piece').length : 0,
        cgContainerPointerEvents: containerEl ? window.getComputedStyle(containerEl).pointerEvents : null,
        boardTransition: boardComputed ? boardComputed.transition : null,
        boardInlineTransition: boardEl ? boardEl.style.transition : null,
      };
    });

    console.log("PRE-CHECKS:", JSON.stringify(preChecks, null, 2));

    // Get board rect once
    const boardRect = await page.$eval('cg-board', el => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });

    const e2 = squareCenter('e2', boardRect);
    const e4 = squareCenter('e4', boardRect);
    const g1 = squareCenter('g1', boardRect);
    const f3 = squareCenter('f3', boardRect);

    // --- DRAG 1: e2 -> e4 ---
    await page.mouse.move(e2.x, e2.y);
    await page.waitForTimeout(100);

    const down1 = { x: Math.round(e2.x), y: Math.round(e2.y) };
    const elDown1 = await page.evaluate((pt) => {
      const el = document.elementFromPoint(pt.x, pt.y);
      if (!el) return null;
      const s = window.getComputedStyle(el);
      const boardEl = el.closest('cg-board');
      return {
        tag: el.tagName,
        cls: el.className,
        id: el.id,
        cgKey: el.cgKey || null,
        pointerEvents: s.pointerEvents,
        isInsideBoard: !!boardEl,
        rect: (() => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; })(),
      };
    }, down1);
    console.log("DRAG1 DOWN elementFromPoint:", JSON.stringify(elDown1, null, 2));

    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.move(e4.x, e4.y, { steps: 5 });
    await page.waitForTimeout(50);

    const up1 = { x: Math.round(e4.x), y: Math.round(e4.y) };
    const elUp1 = await page.evaluate((pt) => {
      const el = document.elementFromPoint(pt.x, pt.y);
      if (!el) return null;
      const s = window.getComputedStyle(el);
      const boardEl = el.closest('cg-board');
      return {
        tag: el.tagName,
        cls: el.className,
        cgKey: el.cgKey || null,
        pointerEvents: s.pointerEvents,
        isInsideBoard: !!boardEl,
        rect: (() => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; })(),
      };
    }, up1);
    console.log("DRAG1 UP elementFromPoint:", JSON.stringify(elUp1, null, 2));

    await page.mouse.up();
    await page.waitForTimeout(600);

    const move1Status = await page.evaluate(() => {
      const boardEl = document.querySelector('cg-board');
      if (!boardEl) return 'no-board';
      const pieces = Array.from(boardEl.querySelectorAll('piece'));
      const e2 = pieces.find(p => p.cgKey === 'e2');
      const e4 = pieces.find(p => p.cgKey === 'e4');
      return {
        e4Piece: e4 ? e4.cgPiece : null,
        e2Piece: e2 ? e2.cgPiece : null,
      };
    });
    console.log("DRAG1 STATUS:", JSON.stringify(move1Status, null, 2));

    // --- BEFORE UNDO ---
    const beforeUndo = await page.evaluate(() => {
      const boardEl = document.querySelector('cg-board');
      const rect = boardEl ? boardEl.getBoundingClientRect() : null;
      const anims = document.querySelectorAll('piece.anim').length;
      const drags = document.querySelectorAll('piece.dragging').length;
      return {
        boardRect: rect ? { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) } : null,
        anims,
        drags,
      };
    });
    console.log("BEFORE UNDO:", JSON.stringify(beforeUndo, null, 2));

    const undoBtn = page.locator('button:has-text("Undo")').last();
    await undoBtn.click();

    // Snapshot animation state rapidly after undo
    const undoSnapshots = [];
    for (let t = 0; t <= 350; t += 50) {
      await page.waitForTimeout(50);
      const snap = await page.evaluate(() => {
        const boardEl = document.querySelector('cg-board');
        const rect = boardEl ? boardEl.getBoundingClientRect() : null;
        const anims = document.querySelectorAll('piece.anim').length;
        const drags = document.querySelectorAll('piece.dragging').length;
        const pieceTransforms = Array.from(document.querySelectorAll('piece')).slice(0,4).map(p => ({
          key: p.cgKey,
          cls: p.className,
          transform: window.getComputedStyle(p).transform,
        }));
        return {
          t: Date.now(),
          boardRect: rect ? { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) } : null,
          anims,
          drags,
          boardComputedTransition: boardEl ? window.getComputedStyle(boardEl).transition : null,
          pieceTransforms,
        };
      });
      undoSnapshots.push(snap);
    }
    console.log("UNDO SNAPSHOTS:", JSON.stringify(undoSnapshots, null, 2));

    const afterUndoSettled = await page.evaluate(() => {
      const boardEl = document.querySelector('cg-board');
      const rect = boardEl ? boardEl.getBoundingClientRect() : null;
      const anims = document.querySelectorAll('piece.anim').length;
      const transforms = Array.from(document.querySelectorAll('piece')).slice(0, 6).map(p => ({
        key: p.cgKey,
        transform: window.getComputedStyle(p).transform,
        cls: p.className,
      }));
      return {
        boardRect: rect ? { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) } : null,
        anims,
        boardTransform: boardEl ? window.getComputedStyle(boardEl).transform : null,
        boardComputedTransform: boardEl ? window.getComputedStyle(boardEl).transform : null,
        transitions: boardEl ? window.getComputedStyle(boardEl).transition : null,
        transforms,
      };
    });
    console.log("AFTER UNDO SETTLED:", JSON.stringify(afterUndoSettled, null, 2));

    // --- DRAG 2: g1 -> f3 ---
    await page.mouse.move(g1.x, g1.y);
    await page.waitForTimeout(100);

    const down2 = { x: Math.round(g1.x), y: Math.round(g1.y) };
    const elDown2 = await page.evaluate((pt) => {
      const el = document.elementFromPoint(pt.x, pt.y);
      if (!el) return null;
      const s = window.getComputedStyle(el);
      const boardEl = el.closest('cg-board');
      return {
        tag: el.tagName,
        cls: el.className,
        cgKey: el.cgKey || null,
        pointerEvents: s.pointerEvents,
        isInsideBoard: !!boardEl,
        rect: (() => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; })(),
      };
    }, down2);
    console.log("DRAG2 DOWN elementFromPoint:", JSON.stringify(elDown2, null, 2));

    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.move(f3.x, f3.y, { steps: 5 });
    await page.waitForTimeout(50);

    const up2 = { x: Math.round(f3.x), y: Math.round(f3.y) };
    const elUp2 = await page.evaluate((pt) => {
      const el = document.elementFromPoint(pt.x, pt.y);
      if (!el) return null;
      const s = window.getComputedStyle(el);
      const boardEl = el.closest('cg-board');
      return {
        tag: el.tagName,
        cls: el.className,
        cgKey: el.cgKey || null,
        pointerEvents: s.pointerEvents,
        isInsideBoard: !!boardEl,
        rect: (() => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; })(),
      };
    }, up2);
    console.log("DRAG2 UP elementFromPoint:", JSON.stringify(elUp2, null, 2));

    await page.mouse.up();
    await page.waitForTimeout(600);

    const move2Status = await page.evaluate(() => {
      const boardEl = document.querySelector('cg-board');
      if (!boardEl) return 'no-board';
      const g1 = Array.from(boardEl.querySelectorAll('piece')).find(p => p.cgKey === 'g1');
      const f3 = Array.from(boardEl.querySelectorAll('piece')).find(p => p.cgKey === 'f3');
      return {
        f3Piece: f3 ? f3.cgPiece : null,
        g1Piece: g1 ? g1.cgPiece : null,
      };
    });
    console.log("DRAG2 STATUS:", JSON.stringify(move2Status, null, 2));

    // --- OVERLAY CHECK: elements from board center ---
    const overlayCheck = await page.evaluate(() => {
      const boardEl = document.querySelector('cg-board');
      const rect = boardEl ? boardEl.getBoundingClientRect() : null;
      if (!rect) return null;
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);
      return document.elementsFromPoint(x, y).map(el => ({
        tag: el.tagName,
        cls: el.className,
        cgKey: el.cgKey || null,
        pointerEvents: window.getComputedStyle(el).pointerEvents,
        zIndex: window.getComputedStyle(el).zIndex,
        rect: (() => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; })(),
      }));
    });
    console.log("OVERLAY CHECK:", JSON.stringify(overlayCheck, null, 2));

    expect(true).toBe(true);
  });
});
