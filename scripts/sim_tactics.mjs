import { Chess } from "chess.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TACTICS_DIR = path.resolve(__dirname, "../src/assets/tactics");

// ---- Replicated from src/pages/tactics.jsx ----
function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') inQuotes = false;
      else field += char;
    } else if (char === '"') inQuotes = true;
    else if (char === ",") { row.push(field.trim()); field = ""; }
    else if (char === "\n") {
      row.push(field.trim());
      if (row.some((c) => c.length)) rows.push(row);
      row = []; field = "";
    } else if (char !== "\r") field += char;
  }
  if (field.length || row.length) {
    row.push(field.trim());
    if (row.some((c) => c.length)) rows.push(row);
  }
  return rows;
}
function findColumnIndex(headers, names) {
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const name of names) { const idx = lower.indexOf(name); if (idx !== -1) return idx; }
  return -1;
}
function parseMoves(raw) {
  if (!raw) return { moves: [], format: "san" };
  const tokens = raw.replace(/\d+\.(\.\.)?/g, " ").replace(/\s+/g, " ").trim()
    .split(" ").filter((t) => t.length)
    .filter((t) => !["1-0", "0-1", "1/2-1/2", "*"].includes(t));
  const isUci = tokens.every((t) => /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(t));
  return { moves: tokens, format: isUci ? "uci" : "san" };
}
function applyMoveToken(chess, format, token) {
  if (format === "uci") {
    const from = token.slice(0, 2), to = token.slice(2, 4);
    const promotion = token.length >= 5 ? token[4] : undefined;
    return chess.move({ from, to, promotion });
  }
  return chess.move(token);
}

// Faithfully replicate updateGround's movable.color decision (no dests cost).
function updateGroundMovableColor(chess, allowUserMove) {
  return allowUserMove ? (chess.turn() === "w" ? "white" : "black") : "both";
}

// Simulate the intended solution line exactly as the app drives it.
function simulatePuzzle(puzzle, orientation = "white") {
  const chess = new Chess();
  try { chess.load(puzzle.fen); }
  catch { return { ok: false, reason: "fen-load-failed" }; }

  const parsed = parseMoves(puzzle.moves);
  const moves = parsed.moves;
  const format = parsed.format;
  if (!moves.length) return { ok: false, reason: "no-moves" };

  const fenTurn = chess.turn();
  const playerColor = fenTurn === "w" ? "black" : "white"; // move0 = opponent => player opposite

  let moveIndex = 0;
  let movableColor = updateGroundMovableColor(chess, false); // loadPuzzle -> locked

  const step = () => {
    const expected = moves[moveIndex];
    if (!expected) return { done: true };
    const move = applyMoveToken(chess, format, expected);
    if (!move) return { moveFailed: true, expected, moveIndex };
    moveIndex += 1;
    if (moveIndex % 2 === 1) movableColor = updateGroundMovableColor(chess, true);
    else movableColor = updateGroundMovableColor(chess, false);
    return { done: false };
  };

  const r0 = step();
  if (r0.moveFailed) {
    return { ok: false, reason: "move0-failed", move0: moves[0] };
  }

  let cur = r0;
  while (!cur.done && !cur.moveFailed) {
    const isPlayerTurn = moveIndex % 2 === 1;
    if (isPlayerTurn) {
      // It's the player's turn: board must be enabled for the player's color.
      if (movableColor !== playerColor) {
        return { ok: false, reason: "player-color-mismatch", moveIndex, movableColor, playerColor };
      }
      // Player must have at least one legal move.
      if (chess.moves().length === 0) {
        return { ok: false, reason: "player-has-no-legal-moves", moveIndex };
      }
    }
    cur = step();
    if (cur.moveFailed) {
      return { ok: false, reason: "mid-line-move-failed", failedMove: moves[moveIndex], moveIndex };
    }
  }
  return { ok: true, fenTurn, playerColor };
}

// ---- Driver ----
const files = fs.readdirSync(TACTICS_DIR).filter((f) => f.endsWith(".csv"));
const broken = [];
let total = 0;
const byReason = {};
const turnDist = {};

for (const file of files) {
  const raw = fs.readFileSync(path.join(TACTICS_DIR, file), "utf8");
  const rows = parseCsv(raw);
  if (!rows.length) continue;
  const headers = rows[0];
  const fenIdx = findColumnIndex(headers, ["fen"]);
  const movesIdx = findColumnIndex(headers, ["moves", "line", "solution"]);
  const ratingIdx = findColumnIndex(headers, ["rating", "elo"]);
  const nameIdx = findColumnIndex(headers, ["name", "title", "id", "puzzle"]);
  const dataRows = rows.slice(1);
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = dataRows[i];
    const fen = fenIdx >= 0 ? row[fenIdx] : row[0];
    const moves = movesIdx >= 0 ? row[movesIdx] : row[1];
    if (!fen || !moves) continue;
    const puzzle = {
      id: row[nameIdx] || `${i + 1}`,
      fen, moves,
      rating: ratingIdx >= 0 ? row[ratingIdx] : "",
      sourceSet: file,
    };
    total += 1;
    const rep = simulatePuzzle(puzzle, "white");
    if (!rep.ok) {
      rep.puzzle = puzzle;
      rep.fenTurn = rep.fenTurn;
      broken.push(rep);
      byReason[rep.reason] = (byReason[rep.reason] || 0) + 1;
      turnDist[rep.fenTurn] = (turnDist[rep.fenTurn] || 0) + 1;
    }
  }
  process.stdout.write(`processed ${file}: total so far=${total}, broken so far=${broken.length}\n`);
}

console.log(`\nTotal puzzles scanned: ${total}`);
console.log(`Broken (lock-out) puzzles: ${broken.length}`);
console.log("By reason:", JSON.stringify(byReason, null, 2));
console.log("Broken fenTurn (w/b):", JSON.stringify(turnDist));

fs.writeFileSync(path.resolve(__dirname, "sim_broken.json"), JSON.stringify(broken.slice(0, 80), null, 2));
fs.writeFileSync(path.resolve(__dirname, "sim_summary.json"), JSON.stringify({ total, brokenCount: broken.length, byReason, turnDist }, null, 2));

console.log("\n--- Sample broken (first 20) ---");
for (const b of broken.slice(0, 20)) {
  console.log(JSON.stringify({ reason: b.reason, set: b.puzzle.sourceSet, id: b.puzzle.id, fen: b.fen, moves: b.moves, fenTurn: b.fenTurn, playerColor: b.playerColor, midx: b.moveIndex, failed: b.failedMove || b.move0 }));
}
