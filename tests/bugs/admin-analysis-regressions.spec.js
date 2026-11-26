import { test, expect } from "@playwright/test";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getDatabase, get, ref, remove } from "firebase/database";
import {
  BASE_URL,
  STUDENT_EMAIL,
  STUDENT_PASSWORD,
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  FIREBASE_CONFIG,
  installBugHooks,
  loginUi,
  dragMove,
  spawnObserver,
} from "./helpers.js";
import { readFileSync, writeFileSync } from "fs";
import { resolve } from "path";

const OUT_DIR = "C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const E4_FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

const wait = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

async function readRoomBoard(db, roomId) {
  const snap = await get(ref(db, `rooms/${roomId}/board`));
  return snap.exists() ? snap.val() : null;
}

async function readLiveBoard(db, uid) {
  const snap = await get(ref(db, `liveBoards/${uid}`));
  return snap.exists() ? snap.val() : null;
}

async function waitForBoardValue(readValue, predicate, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await readValue();
    if (predicate(value)) return value;
    await wait(250);
  }
  return readValue();
}

async function resolveUid(db, email) {
  const snap = await get(ref(db, "presence"));
  if (!snap.exists()) return null;
  for (const [uid, value] of Object.entries(snap.val() || {})) {
    const foundEmail = typeof value === "object" ? value.email : value;
    if (foundEmail === email) return uid;
  }
  return null;
}

async function readArrowLines(page) {
  return page.evaluate(() => {
    const wrap = document.querySelector(".cg-wrap");
    if (!wrap) return [];
    return [...wrap.querySelectorAll("svg.cg-shapes line")].map((line) => {
      const group = line.parentElement;
      return {
        stroke: line.getAttribute("stroke"),
        opacity: Number(line.getAttribute("opacity")),
        width: Number(line.getAttribute("stroke-width")),
        hash: group?.getAttribute("cgHash") || "",
      };
    });
  });
}

async function lastMoveSquares(page, boardIndex = 0) {
  return page.locator(".cg-wrap").nth(boardIndex).locator("cg-board square.last-move").evaluateAll((squares) =>
    squares.map((square) => square.cgKey || square.getAttribute("cgKey")).filter(Boolean).sort()
  );
}

test.describe("Admin analysis regression coverage", () => {
  test("MultiPV arrows are rank-ordered red/orange with mobile readability", async ({ page }) => {
    await installBugHooks(page, "admin-arrows");
    await page.setViewportSize({ width: 1280, height: 1000 });
    await loginUi(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await page.goto(`${BASE_URL}/#/admin`);
    await page.waitForSelector(".admin-page .cg-wrap", { timeout: 30000 });

    const engine = page.locator("button:has-text('Engine OFF')").first();
    await engine.click();
    await page.waitForFunction(() => document.querySelectorAll(".cg-wrap svg.cg-shapes line").length >= 3, { timeout: 45000 });

      const desktopLines = await readArrowLines(page);
    console.log("ARROW DOM EVIDENCE", JSON.stringify(desktopLines));
    const engineLines = desktopLines.filter((line) => line.hash.includes("engine") || line.hash.includes("opponent"));
    expect(engineLines.length).toBeGreaterThanOrEqual(3);

    const red = engineLines.filter((line) => line.stroke === "#ef4444" || line.stroke === "#dc2626" || line.stroke === "red");
    const orange = engineLines.filter((line) => line.stroke === "#f97316" || line.stroke === "#fb923c" || line.stroke === "orange");
    expect(red, "PV1 must be the only red arrow").toHaveLength(1);
    expect(orange.length, "PV2+ must all be orange").toBe(engineLines.length - 1);
    expect(engineLines[0].stroke, "PV rank must control render order").toBe(red[0].stroke);
    for (let i = 1; i < engineLines.length; i += 1) {
      expect(engineLines[i].width).toBeLessThan(engineLines[i - 1].width);
      expect(engineLines[i].opacity).toBeLessThan(engineLines[i - 1].opacity);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const mobile = await page.evaluate(() => {
      const wrap = document.querySelector(".cg-wrap");
      const board = wrap?.querySelector("cg-board");
      const rect = board?.getBoundingClientRect();
      const lines = [...(wrap?.querySelectorAll("svg.cg-shapes line") || [])];
      return {
        board: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        arrows: lines.map((line) => {
          const r = line.getBoundingClientRect();
          return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, opacity: Number(line.getAttribute("opacity")) };
        }),
      };
    });
    expect(mobile.board).not.toBeNull();
    expect(mobile.board.width).toBeGreaterThan(300);
    expect(mobile.arrows.length).toBeGreaterThanOrEqual(3);
    expect(mobile.arrows.every((arrow) => arrow.opacity > 0 && arrow.right >= mobile.board.x && arrow.x <= mobile.board.x + mobile.board.width && arrow.bottom >= mobile.board.y && arrow.y <= mobile.board.y + mobile.board.height)).toBe(true);
  });

  test("Admin last-move highlight follows Firebase room and live-board state across move, undo, redo, reset, and refresh", async ({}) => {
    const roomId = `admin-lastmove-${Date.now().toString(36)}`;
    const logPath = `${OUT_DIR}\\admin-lastmove-${roomId}.jsonl`;
    writeFileSync(logPath, "");
    const observer = spawnObserver(
      resolve("./tests/bugs/observer.mjs"),
      logPath,
      JSON.stringify({
        roomId,
        roomFen: START_FEN,
        studentUid: STUDENT_EMAIL,
        opponentEmail: "pw-test-opponent@iq4u.test",
        opponentPassword: "chess-test-123",
        firebaseConfig: FIREBASE_CONFIG,
      })
    );

    const browserStudent = await chromium.launch({ headless: true });
    const browserAdmin = await chromium.launch({ headless: true });
    const student = await browserStudent.newPage({ viewport: { width: 1000, height: 1000 } });
    const admin = await browserAdmin.newPage({ viewport: { width: 1280, height: 1000 } });
    const readerApp = initializeApp(FIREBASE_CONFIG, `admin-lastmove-reader-${Date.now()}`);
    const readerAuth = getAuth(readerApp);
    await signInWithEmailAndPassword(readerAuth, "pw-test-opponent@iq4u.test", "chess-test-123");
    const readerDb = getDatabase(readerApp);

    try {
      for (let i = 0; i < 60; i += 1) {
        try {
          if (readFileSync(logPath, "utf8").includes("room-created")) break;
        } catch {}
        await wait(250);
      }

      await installBugHooks(student, "student-lastmove");
      await installBugHooks(admin, "admin-lastmove");
      await loginUi(student, STUDENT_EMAIL, STUDENT_PASSWORD);
      await student.goto(`${BASE_URL}/#/play?room=${roomId}&join=1`);
      await student.waitForSelector(".cg-wrap", { timeout: 30000 });
      await student.waitForTimeout(2500);

      const studentUid = await resolveUid(readerDb, STUDENT_EMAIL);
      await loginUi(admin, ADMIN_EMAIL, ADMIN_PASSWORD);
      await admin.goto(`${BASE_URL}/#/admin`);
      await admin.waitForSelector(".admin-page .cg-wrap", { timeout: 30000 });
      await admin.getByTestId("watch-select").selectOption(`student:${studentUid}`, { timeout: 20000 });
      await admin.waitForTimeout(2500);

      await dragMove(student, ".cg-wrap", "e2", "e4", "white");
      const roomAfterMove = await waitForBoardValue(() => readRoomBoard(readerDb, roomId), (value) => value?.fen === E4_FEN);
      const liveAfterMove = await waitForBoardValue(() => readLiveBoard(readerDb, studentUid), (value) => value?.fen === E4_FEN && JSON.stringify(value?.lastMove) === JSON.stringify(["e2", "e4"]));
      await admin.waitForTimeout(1200);
      const adminAfterMove = await lastMoveSquares(admin);
      const adminRuntimeBeforeRefresh = await admin.evaluate(() => ({
        squares: [...document.querySelectorAll(".admin-page .cg-wrap")].slice(0, 1).flatMap((wrap) => [...wrap.querySelectorAll("cg-board square")].map((square) => ({ key: square.getAttribute("cgKey"), className: square.getAttribute("class") })).filter((square) => square.className?.includes("last-move"))),
        cgState: document.querySelector(".admin-page .cg-wrap")?.cg?.state ? {
          lastMove: document.querySelector(".admin-page .cg-wrap").cg.state.lastMove,
          fen: document.querySelector(".admin-page .cg-wrap").cg.state.fen,
        } : null,
        svg: document.querySelector(".admin-page .cg-wrap svg.cg-shapes")?.outerHTML?.slice(0, 1200) || null,
        console: (window.__DIAG?.console || []).filter((entry) => entry.m.some((value) => /admin\.|lastMove|set\(\{fen/.test(value))).slice(-30),
      }));

      await student.locator("button:has-text('Undo')").first().click();
      const roomAfterUndo = await waitForBoardValue(() => readRoomBoard(readerDb, roomId), (value) => value?.fen === START_FEN);
      const liveAfterUndo = await waitForBoardValue(() => readLiveBoard(readerDb, studentUid), (value) => value?.fen === START_FEN && !value?.lastMove);
      await admin.waitForTimeout(1200);
      const adminAfterUndo = await lastMoveSquares(admin);

      await student.locator("button:has-text('Redo')").first().click();
      const roomAfterRedo = await waitForBoardValue(() => readRoomBoard(readerDb, roomId), (value) => value?.fen === E4_FEN);
      const liveAfterRedo = await waitForBoardValue(() => readLiveBoard(readerDb, studentUid), (value) => value?.fen === E4_FEN && JSON.stringify(value?.lastMove) === JSON.stringify(["e2", "e4"]));
      await admin.waitForTimeout(1200);
      const adminAfterRedo = await lastMoveSquares(admin);

      await admin.reload();
      await admin.waitForSelector(".admin-page .cg-wrap", { timeout: 30000 });
      await expect.poll(() => lastMoveSquares(admin), { timeout: 15000 }).toEqual(["e2", "e4"]);
      const adminAfterRefresh = await lastMoveSquares(admin);
      await admin.getByRole("button", { name: "Reset", exact: true }).first().click();
      await admin.waitForTimeout(1200);
      const roomAfterReset = await readRoomBoard(readerDb, roomId);
      const liveAfterReset = await readLiveBoard(readerDb, studentUid);
      const adminAfterReset = await lastMoveSquares(admin);

      const evidence = {
        roomAfterMove: roomAfterMove ? { fen: roomAfterMove.fen, lastMove: roomAfterMove.lastMove ?? null, rev: roomAfterMove.rev } : null,
        liveAfterMove: liveAfterMove ? { fen: liveAfterMove.fen, lastMove: liveAfterMove.lastMove ?? null, source: liveAfterMove.source } : null,
        adminAfterMove,
        roomAfterUndo: roomAfterUndo ? { fen: roomAfterUndo.fen, lastMove: roomAfterUndo.lastMove ?? null, rev: roomAfterUndo.rev } : null,
        liveAfterUndo: liveAfterUndo ? { fen: liveAfterUndo.fen, lastMove: liveAfterUndo.lastMove ?? null, source: liveAfterUndo.source } : null,
        adminAfterUndo,
        roomAfterRedo: roomAfterRedo ? { fen: roomAfterRedo.fen, lastMove: roomAfterRedo.lastMove ?? null, rev: roomAfterRedo.rev } : null,
        liveAfterRedo: liveAfterRedo ? { fen: liveAfterRedo.fen, lastMove: liveAfterRedo.lastMove ?? null, source: liveAfterRedo.source } : null,
        adminAfterRedo,
        adminAfterRefresh,
        roomAfterReset: roomAfterReset ? { fen: roomAfterReset.fen, lastMove: roomAfterReset.lastMove ?? null, rev: roomAfterReset.rev } : null,
        liveAfterReset: liveAfterReset ? { fen: liveAfterReset.fen, lastMove: liveAfterReset.lastMove ?? null, source: liveAfterReset.source } : null,
        adminAfterReset,
        adminRuntimeBeforeRefresh,
      };
      writeFileSync(`${OUT_DIR}\\admin-lastmove-${roomId}.json`, JSON.stringify(evidence, null, 2));
      console.log("ADMIN LAST-MOVE EVIDENCE", JSON.stringify(evidence));

      expect.soft(roomAfterMove?.fen).toBe(E4_FEN);
      expect.soft(roomAfterMove?.lastMove).toEqual(["e2", "e4"]);
      expect.soft(liveAfterMove?.lastMove).toEqual(["e2", "e4"]);
      expect.soft(adminAfterMove).toEqual(["e2", "e4"]);
      expect.soft(roomAfterUndo?.fen).toBe(START_FEN);
      expect.soft(roomAfterUndo?.lastMove ?? null).toBeNull();
      expect.soft(liveAfterUndo?.lastMove ?? null).toBeNull();
      expect.soft(adminAfterUndo).toEqual([]);
      expect.soft(roomAfterRedo?.fen).toBe(E4_FEN);
      expect.soft(roomAfterRedo?.lastMove).toEqual(["e2", "e4"]);
      expect.soft(liveAfterRedo?.lastMove).toEqual(["e2", "e4"]);
      expect.soft(adminAfterRedo).toEqual(["e2", "e4"]);
      expect.soft(adminAfterRefresh).toEqual(["e2", "e4"]);
      expect.soft(roomAfterReset?.fen).toBe(START_FEN);
      expect.soft(roomAfterReset?.lastMove ?? null).toBeNull();
      expect.soft(liveAfterReset?.lastMove ?? null).toBeNull();
      expect.soft(adminAfterReset).toEqual([]);
    } finally {
      await browserStudent.close();
      await browserAdmin.close();
      observer.kill("SIGKILL");
      await remove(ref(readerDb, `rooms/${roomId}`)).catch(() => {});
    }
  });
});
