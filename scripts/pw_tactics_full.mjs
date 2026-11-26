import { chromium } from "playwright";
import { Chess } from "chess.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SET_CSV = process.env.SET_CSV || "matein2.csv";
const CSV = path.join(ROOT, "src/assets/tactics", SET_CSV);
const BASE = "http://localhost:5173";
const DEBUG_DIR = path.resolve(__dirname, "debug");
fs.mkdirSync(DEBUG_DIR, { recursive: true });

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
console.log(`${SET_CSV} queue length: ${queue.length}, minRating=${minRating}`);

// precompute the full move line + positions-before-each-player-move + positions-after-each-player-move
function planPuzzle(p) {
  const chess = new Chess();
  chess.load(p.fen);
  const tokens = p.moves.split(" ").filter(Boolean);
  // positions[i] = FEN placement AFTER applying the first i moves (positions[0] = initial FEN)
  const positions = [chess.fen().split(" ")[0]];
  for (let k = 0; k < tokens.length; k += 1) {
    chess.move({ from: tokens[k].slice(0, 2), to: tokens[k].slice(2, 4), promotion: tokens[k].length >= 5 ? tokens[k][4] : undefined });
    positions.push(chess.fen().split(" ")[0]);
  }
  // player move j (0-indexed) corresponds to token index 2j+1.
  //   position BEFORE it = after applying moves [0..2j]  -> positions[2j+1]
  //   position AFTER  it = after applying moves [0..2j+1] -> positions[2j+2]
  const playerTurnBefore = [];
  const playerMoveAfter = [];
  const playerMoves = [];
  for (let j = 0; 2 * j + 1 < tokens.length; j += 1) {
    playerTurnBefore.push(positions[2 * j + 1]);
    playerMoveAfter.push(positions[2 * j + 2]);
    playerMoves.push(tokens[2 * j + 1]);
  }
  return { playerTurnBefore, playerMoveAfter, playerMoves, tokens, positions };
}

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
      if (orientation === "white") { f = Math.round(x / cell); rk = 7 - Math.round(y / cell); }
      else { f = 7 - Math.round(x / cell); rk = Math.round(y / cell); }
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
  const r = key.charCodeAt(1) - 49;
  let pos0, pos1;
  if (orientation === "white") { pos0 = f; pos1 = 7 - r; }
  else { pos0 = 7 - f; pos1 = r; }
  return { x: pos0 * cell + cell / 2, y: pos1 * cell + cell / 2 };
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const consoleMsgs = [], errors = [];
  page.on("console", (m) => consoleMsgs.push(`[${m.type()}] ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`PAGEERROR: ${e.message}`));

  await page.goto(`${BASE}/#/tactics`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const hasBoard = await page.locator(".cg-wrap").count();
  console.log("board present:", hasBoard);

  const sel = page.locator("select").first();
  const optCount = await sel.locator("option").count();
  let chose = null;
  for (let i = 0; i < optCount; i += 1) {
    const t = await sel.locator("option").nth(i).textContent();
    if (t && t.toLowerCase().includes(SET_CSV.replace(".csv", ""))) { await sel.selectOption({ index: i }); chose = t; break; }
  }
  console.log("selected set:", chose);
  await page.waitForTimeout(1500);

  const read = buildReader();
  const LIMIT = Number(process.env.LIMIT || 10);
  const report = [];

  async function waitForBoardAt(expectedFen, timeout = 9000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const b = await read(page);
      if (b.pieces && Object.keys(b.pieces).length) {
        if (piecesToFen(b.pieces) === expectedFen) return { board: b, waited: Date.now() - start };
      }
      await page.waitForTimeout(150);
    }
    return { board: null, waited: Date.now() - start };
  }

  async function saveDiag(tag, info, before, puzzle) {
    console.log(`     ${info}`);
    const actualFen = before.pieces ? piecesToFen(before.pieces) : "EMPTY";
    await page.screenshot({ path: path.join(DEBUG_DIR, `${tag}.png`), fullPage: false }).catch(() => {});
    fs.writeFileSync(path.join(DEBUG_DIR, `${tag}.json`), JSON.stringify({ actualFen, orientation: before.orientation, pieceCount: before.pieceCount, lastMoveSquares: before.lastMoveSquares, rawBoard: before, puzzle }, null, 2));
    fs.writeFileSync(path.join(DEBUG_DIR, `${tag}.fen`), `${actualFen}\n`);
  }

  for (let i = 0; i < LIMIT; i += 1) {
    const puzzle = queue[i];
    const plan = planPuzzle(puzzle);
    const fenTurn = (() => { const c = new Chess(); c.load(puzzle.fen); return c.turn(); })();
    console.log(`\n#${i} id=${puzzle.id} rating=${puzzle.rating} turn=${fenTurn} playerMoves=${plan.playerMoves.length} (${plan.playerMoves.join(" ")})`);

    let allOk = true, firstFailStep = -1, failInfo = "";
    for (let j = 0; j < plan.playerMoves.length; j += 1) {
      const expectedBefore = plan.playerTurnBefore[j];
      const res = await waitForBoardAt(expectedBefore);
      if (!res.board) {
        const fb = await read(page);
        const actualFen = fb.pieces ? piecesToFen(fb.pieces) : "EMPTY";
        allOk = false; firstFailStep = j;
        failInfo = `player turn ${j} never reached: expected=${expectedBefore} actual=${actualFen}`;
        const tag = `p${i}_id${puzzle.id}_step${j}`;
        saveDiag(tag, `TIMEOUT ${failInfo}`, fb, puzzle);
        console.log(`  !! ${failInfo} (see debug/${tag}.*)`);
        break;
      }
      const before = res.board;
      const move = plan.playerMoves[j];
      const box = await page.locator("cg-board").boundingBox();
      const fromC = squareCenter(before.orientation, move.slice(0, 2), before.bw);
      const toC = squareCenter(before.orientation, move.slice(2, 4), before.bw);
      const fromX = box.x + fromC.x, fromY = box.y + fromC.y, toX = box.x + toC.x, toY = box.y + toC.y;
      let note = "";
      try {
        await page.mouse.move(fromX, fromY);
        await page.mouse.down();
        await page.mouse.move((fromX + toX) / 2, (fromY + toY) / 2, { steps: 5 });
        await page.mouse.move(toX, toY, { steps: 5 });
        await page.mouse.up();
      } catch (e) { note = "drag-error:" + e.message; }
      await page.waitForTimeout(450);
      const after = await read(page);
      const afterFen = after.pieces ? piecesToFen(after.pieces) : null;
      const expectedAfter = plan.playerMoveAfter[j];
      const applied = afterFen === expectedAfter;
      if (!applied) {
        allOk = false; firstFailStep = j;
        failInfo = `player move ${move} rejected at step ${j}: board=${afterFen} expected=${expectedAfter}`;
        const tag = `p${i}_id${puzzle.id}_step${j}`;
        saveDiag(tag, `REJECTED ${failInfo}`, after, puzzle);
        console.log(`  !! ${failInfo} (see debug/${tag}.*)`);
        break;
      }
      console.log(`   step ${j}: move ${move} applied OK`);
    }
    report.push({ idx: i, id: puzzle.id, rating: puzzle.rating, fenTurn, playerMoves: plan.playerMoves.length, allOk, firstFailStep, failInfo });
    console.log(`#${i} id=${puzzle.id} => ${allOk ? "OK (all player moves applied)" : "BROKEN: " + failInfo}`);
    // rely on auto-advance (puzzle completes on last move); brief settle
    await page.waitForTimeout(400);
  }

  const broken = report.filter((r) => !r.allOk);
  console.log(`\n=== SUMMARY (${SET_CSV}) ===`);
  console.log(`Tested: ${report.length}, broken: ${broken.length}`);
  console.log("Broken ids:", broken.map((b) => `${b.id}(${b.fenTurn}) step${b.firstFailStep}: ${b.failInfo}`).join(" | ") || "none");
  console.log("Page errors:", errors.length ? errors.slice(0, 10) : "none");
  console.log("Console errors:", consoleMsgs.filter((c) => c.startsWith("[error]")).slice(0, 10));
  fs.writeFileSync(path.resolve(__dirname, `pw_report_${SET_CSV.replace(".csv", "")}.json`), JSON.stringify({ report, broken, errors }, null, 2));
  await page.screenshot({ path: path.resolve(__dirname, `pw_${SET_CSV.replace(".csv", "")}.png`), fullPage: false });
  await browser.close();
})();
