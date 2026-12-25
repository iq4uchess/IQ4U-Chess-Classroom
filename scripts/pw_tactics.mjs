import { chromium } from "playwright";
import { Chess } from "chess.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CSV = path.join(ROOT, "src/assets/tactics/matein1.csv");
const BASE = "http://localhost:5173";
const DEBUG_DIR = path.resolve(__dirname, "debug");
fs.mkdirSync(DEBUG_DIR, { recursive: true });

// ---- parse matein1 queue exactly like the app (sorted by rating asc) ----
function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field.trim()); field = ""; }
    else if (ch === "\n") { row.push(field.trim()); if (row.some((c) => c.length)) rows.push(row); row = []; field = ""; }
    else if (ch !== "\r") field += ch;
  }
  if (field.length || row.length) { row.push(field.trim()); if (row.some((c) => c.length)) rows.push(row); }
  return rows;
}
const raw = fs.readFileSync(CSV, "utf8");
const rows = parseCsv(raw);
const headers = rows[0];
const fenIdx = headers.findIndex((h) => h.toLowerCase().trim() === "fen");
const movesIdx = headers.findIndex((h) => ["moves", "line", "solution"].includes(h.toLowerCase().trim()));
const ratingIdx = headers.findIndex((h) => ["rating", "elo"].includes(h.toLowerCase().trim()));
const nameIdx = headers.findIndex((h) => ["name", "title", "id", "puzzle"].includes(h.toLowerCase().trim()));
let data = rows.slice(1).map((r, i) => ({
  id: r[nameIdx] || `${i + 1}`,
  fen: r[fenIdx], moves: r[movesIdx],
  rating: Number(r[ratingIdx]),
})).filter((p) => p.fen && p.moves);
const ratings = data.map((p) => p.rating).filter((n) => !Number.isNaN(n));
const minRating = Math.min(...ratings);
let queue = data.filter((p) => Number.isNaN(p.rating) || p.rating >= minRating).sort((a, b) => a.rating - b.rating);
console.log(`matein1 queue length: ${queue.length}, minRating=${minRating}`);

// ---- in-page board reader (returns raw pieces + orientation + last-move markers) ----
function buildReader() {
  return async (page) => page.evaluate(() => {
    const wrap = document.querySelector(".cg-wrap");
    if (!wrap) return { error: "no cg-wrap", pieces: {}, orientation: null, bw: 0, cell: 0, lastMoveSquares: [], pieceCount: 0 };
    const orientation = wrap.classList.contains("orientation-black") ? "black" : "white";
    const board = wrap.querySelector("cg-board");
    if (!board) return { error: "no cg-board", pieces: {}, orientation, bw: 0, cell: 0, lastMoveSquares: [], pieceCount: 0 };
    const bw = board.getBoundingClientRect().width;
    const cell = bw / 8;
    const pieces = {};
    const squareEls = board.querySelectorAll("square");
    const lmSet = [];
    squareEls.forEach((sq) => { if (sq.classList.contains("last-move")) lmSet.push(sq.className); });
    let pieceCount = 0;
    board.querySelectorAll("piece").forEach((el) => {
      const cls = el.className.split(" ");
      const color = cls.includes("white") ? "w" : cls.includes("black") ? "b" : null;
      const role = ["pawn", "knight", "bishop", "rook", "queen", "king"].find((r) => cls.includes(r));
      const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(el.style.transform);
      if (!m || !color || !role) return;
      const x = parseFloat(m[1]), y = parseFloat(m[2]);
      let f, rk;
      if (orientation === "white") {
        f = Math.round(x / cell); rk = 7 - Math.round(y / cell);
      } else {
        f = 7 - Math.round(x / cell); rk = Math.round(y / cell);
      }
      const key = String.fromCharCode(97 + f) + (rk + 1);
      pieces[key] = { color, role };
      pieceCount += 1;
    });
    return { orientation, bw, cell, pieces, lastMoveSquares: lmSet, pieceCount };
  });
}

function piecesToFen(pieces) {
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const ranks = [8, 7, 6, 5, 4, 3, 2, 1];
  let fen = "";
  for (const r of ranks) {
    let empty = 0;
    for (const f of files) {
      const p = pieces[`${f}${r}`];
      if (!p) { empty += 1; continue; }
      if (empty) { fen += empty; empty = 0; }
      const sym = { pawn: "p", knight: "n", bishop: "b", rook: "r", queen: "q", king: "k" }[p.role];
      fen += p.color === "w" ? sym.toUpperCase() : sym;
    }
    if (empty) fen += empty;
    if (r > 1) fen += "/";
  }
  return fen;
}

function squareCenter(orientation, key, bw) {
  const cell = bw / 8;
  const f = key.charCodeAt(0) - 97;
  const r = key.charCodeAt(1) - 49; // 0..7 (rank1=0)
  let pos0, pos1;
  if (orientation === "white") { pos0 = f; pos1 = 7 - r; }
  else { pos0 = 7 - f; pos1 = r; }
  const x = pos0 * cell + cell / 2;
  const y = pos1 * cell + cell / 2;
  return { x, y };
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const consoleMsgs = [];
  const errors = [];
  page.on("console", (m) => consoleMsgs.push(`[${m.type()}] ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`PAGEERROR: ${e.message}`));

  await page.goto(`${BASE}/#/tactics`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const hasBoard = await page.locator(".cg-wrap").count();
  console.log("board present:", hasBoard);

  // select matein1 set
  const sel = page.locator("select").first();
  const optCount = await sel.locator("option").count();
  let chose = null;
  for (let i = 0; i < optCount; i += 1) {
    const t = await sel.locator("option").nth(i).textContent();
    if (t && t.toLowerCase().includes("matein1")) { await sel.selectOption({ index: i }); chose = t; break; }
  }
  console.log("selected set:", chose);
  await page.waitForTimeout(1500); // allow puzzles to load + auto load puzzle 0

  const read = buildReader();
  const LIMIT = 12;
  const report = [];

  // reader self-check: reconstruct the current (pre-puzzle) board and show it
  const selfCheck = await read(page);
  console.log("READER SELF-CHECK before puzzle loop:",
    "orientation=", selfCheck.orientation,
    "pieceCount=", selfCheck.pieceCount,
    "reconstructedFen=", selfCheck.pieces ? piecesToFen(selfCheck.pieces) : "n/a");

  async function waitForBoardAt(expectedFen, timeout = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const b = await read(page);
      if (b.pieces && Object.keys(b.pieces).length) {
        const fen = piecesToFen(b.pieces);
        if (fen === expectedFen) return { board: b, waited: Date.now() - start };
      }
      await page.waitForTimeout(150);
    }
    return { board: null, waited: Date.now() - start };
  }

  for (let i = 0; i < LIMIT; i += 1) {
    const puzzle = queue[i];
    // compute expected position after move 0 (auto-played opponent move) and player move (move 1)
    const chess = new Chess();
    let fenTurn = null, move0Legal = true, post0Fen = null, playerMove = null, playerMoveOk = false;
    let preMoveFen = null;
    try {
      chess.load(puzzle.fen);
      preMoveFen = chess.fen().split(" ")[0];
      fenTurn = chess.turn();
      const m0 = puzzle.moves.split(" ")[0];
      const mv0 = chess.move({ from: m0.slice(0, 2), to: m0.slice(2, 4), promotion: m0.length >= 5 ? m0[4] : undefined });
      if (!mv0) move0Legal = false; else { post0Fen = chess.fen(); }
      const m1 = puzzle.moves.split(" ")[1];
      if (m1) {
        const cand = chess.move({ from: m1.slice(0, 2), to: m1.slice(2, 4), promotion: m1.length >= 5 ? m1[4] : undefined });
        if (cand) { playerMoveOk = true; playerMove = m1; }
      }
    } catch (e) { move0Legal = false; }

    const expectedPost0 = post0Fen ? post0Fen.split(" ")[0] : null;

    const timeoutStart = Date.now();
    const res = expectedPost0 ? await waitForBoardAt(expectedPost0) : { board: await read(page), waited: 0 };
    const waited = Date.now() - timeoutStart;

    let before = res.board;
    let timedOut = !before;
    if (timedOut) {
      // read board once for diagnostics (do NOT crash)
      before = await read(page);
      const actualFen = before.pieces ? piecesToFen(before.pieces) : "EMPTY";
      const diag = {
        idx: i,
        id: puzzle.id,
        rating: puzzle.rating,
        fenTurn,
        move0Legal,
        preMoveFen,
        expectedPost0,
        actualReconstructedFen: actualFen,
        orientation: before.orientation,
        pieceCount: before.pieceCount,
        lastMoveSquares: before.lastMoveSquares,
        waitedMs: waited,
        note: "waitForBoardAt timed out",
      };
      console.log(`  !! TIMEOUT Puzzle #${i} (id=${puzzle.id})`);
      console.log(`     Expected post-move FEN : ${expectedPost0}`);
      console.log(`     Actual reconstructed   : ${actualFen}`);
      console.log(`     Orientation            : ${before.orientation}`);
      console.log(`     Piece count           : ${before.pieceCount}`);
      console.log(`     Last-move markers     : ${JSON.stringify(before.lastMoveSquares)}`);
      console.log(`     Time waited (ms)      : ${waited}`);
      // save debug artifacts
      const tag = `puzzle${i}_id${puzzle.id}`;
      await page.screenshot({ path: path.join(DEBUG_DIR, `${tag}.png`), fullPage: false }).catch(() => {});
      fs.writeFileSync(path.join(DEBUG_DIR, `${tag}.json`), JSON.stringify({ diag, rawBoard: before, puzzle }, null, 2));
      fs.writeFileSync(path.join(DEBUG_DIR, `${tag}.fen`), `${actualFen}\n`);
      report.push({ ...diag, applied: null, boardMatchesExpected: false });
      console.log(`#${i} id=${puzzle.id} TIMEOUT (see debug/${tag}.*) move=${playerMove} pieceCount=${before.pieceCount}`);
      // NOTE: matein1 puzzles auto-advance after the player move (finishPuzzle -> loadNextPuzzle).
      // We do NOT click Next here; the app advances itself. Wait for it in the next iteration.
      continue;
    }

    const beforeFen = before && before.pieces ? piecesToFen(before.pieces) : null;
    const boardMatchesExpected = expectedPost0 && beforeFen === expectedPost0;

    let applied = null, afterFen = null, note = "";
    if (playerMove && playerMoveOk && before.orientation) {
      const box = await page.locator("cg-board").boundingBox();
      const fromC = squareCenter(before.orientation, playerMove.slice(0, 2), before.bw);
      const toC = squareCenter(before.orientation, playerMove.slice(2, 4), before.bw);
      const fromX = box.x + fromC.x, fromY = box.y + fromC.y;
      const toX = box.x + toC.x, toY = box.y + toC.y;
      try {
        await page.mouse.move(fromX, fromY);
        await page.mouse.down();
        await page.mouse.move((fromX + toX) / 2, (fromY + toY) / 2, { steps: 5 });
        await page.mouse.move(toX, toY, { steps: 5 });
        await page.mouse.up();
      } catch (e) { note = "drag-error:" + e.message; }
      await page.waitForTimeout(400);
      const after = await read(page);
      afterFen = after.pieces ? piecesToFen(after.pieces) : null;
      // expected after player move
      const chess2 = new Chess();
      try {
        chess2.load(post0Fen);
        chess2.move({ from: playerMove.slice(0, 2), to: playerMove.slice(2, 4), promotion: playerMove.length >= 5 ? playerMove[4] : undefined });
      } catch {}
      const expectedAfter = chess2.fen().split(" ")[0];
      applied = afterFen === expectedAfter;
      if (!applied) note = note || `rejected (board=${afterFen} expected=${expectedAfter})`;
    } else {
      note = "no-player-move-candidate";
      applied = null;
    }

    report.push({
      idx: i, id: puzzle.id, rating: puzzle.rating, fenTurn,
      orientation: before.orientation,
      boardMatchesExpected, beforeFen, expectedPost0,
      playerMove, applied, afterFen, note,
    });
    console.log(`#${i} id=${puzzle.id} rating=${puzzle.rating} turn=${fenTurn} orient=${before.orientation} boardMatch=${boardMatchesExpected} move=${playerMove} applied=${applied} ${note}`);

    // NOTE: matein1 puzzles auto-advance after the player move (finishPuzzle -> loadNextPuzzle).
    // We do NOT click Next; the app advances itself.
  }

  const broken = report.filter((r) => r.playerMove && r.applied === false);
  console.log(`\n=== SUMMARY ===`);
  console.log(`Tested: ${report.length}, timed-out: ${report.filter((r) => r.note === "waitForBoardAt timed out").length}, player-move rejected (broken): ${broken.length}`);
  console.log("Broken ids:", broken.map((b) => `${b.id}(${b.fenTurn})`).join(", ") || "none");
  console.log("Page errors:", errors.length ? errors.slice(0, 10) : "none");
  console.log("Console errors:", consoleMsgs.filter((c) => c.startsWith("[error]")).slice(0, 10));

  fs.writeFileSync(path.resolve(__dirname, "pw_report_matein1.json"), JSON.stringify({ report, broken, errors, consoleErrors: consoleMsgs.filter((c) => c.startsWith("[error]")) }, null, 2));
  await page.screenshot({ path: path.resolve(__dirname, "pw_matein1.png"), fullPage: false });
  await browser.close();
})();
