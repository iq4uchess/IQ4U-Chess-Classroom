import { Chess } from "chess.js";

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field.trim());
      field = "";
    } else if (char === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length)) rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field.length || row.length) {
    row.push(field.trim());
    if (row.some((cell) => cell.length)) rows.push(row);
  }
  return rows;
}

export function findColumnIndex(headers, names) {
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const name of names) {
    const idx = lower.indexOf(name);
    if (idx !== -1) return idx;
  }
  return -1;
}

export function parseMoves(raw) {
  if (!raw) return { moves: [], format: "san" };
  const tokens = raw
    .replace(/\d+\.(\.\.)?/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((t) => t.length)
    .filter((t) => !["1-0", "0-1", "1/2-1/2", "*"].includes(t));
  const isUci = tokens.every((t) => /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(t));
  return { moves: tokens, format: isUci ? "uci" : "san" };
}

export function getMoveHintAtIndex(fen, moveTokens, format, targetIndex) {
  const chess = new Chess();
  try {
    chess.load(fen);
  } catch {
    return null;
  }

  for (let i = 0; i < moveTokens.length; i += 1) {
    const token = moveTokens[i];
    let move = null;
    if (format === "uci") {
      const from = token.slice(0, 2);
      const to = token.slice(2, 4);
      const promotion = token.length >= 5 ? token[4] : undefined;
      move = chess.move({ from, to, promotion });
    } else {
      move = chess.move(token);
    }
    if (!move) return null;
    if (i === targetIndex) {
      return {
        san: move.san,
        shape: { orig: move.from, dest: move.to, brush: "green" }
      };
    }
  }

  return null;
}

export function normalizeFenForMatch(fen) {
  if (!fen) return "";
  const parts = String(fen).trim().split(/\s+/);
  return parts.slice(0, 4).join(" ");
}

export function getLineIndexForFen(startFen, moveTokens, format, targetFen) {
  const chess = new Chess();
  try {
    chess.load(startFen);
  } catch {
    return -1;
  }

  const target = normalizeFenForMatch(targetFen);
  if (!target) return -1;
  if (normalizeFenForMatch(chess.fen()) === target) return 0;

  for (let i = 0; i < moveTokens.length; i += 1) {
    const token = moveTokens[i];
    let move = null;
    if (format === "uci") {
      const from = token.slice(0, 2);
      const to = token.slice(2, 4);
      const promotion = token.length >= 5 ? token[4] : undefined;
      move = chess.move({ from, to, promotion });
    } else {
      move = chess.move(token);
    }
    if (!move) return -1;
    if (normalizeFenForMatch(chess.fen()) === target) {
      return i + 1;
    }
  }

  return -1;
}

export function getDests(chess) {
  const dests = new Map();
  if (!chess) return dests;
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const ranks = ["1", "2", "3", "4", "5", "6", "7", "8"];
  const squares =
    chess.SQUARES ||
    Chess.SQUARES ||
    files.flatMap((f) => ranks.map((r) => `${f}${r}`));
  squares.forEach((s) => dests.set(s, []));
  squares.forEach((s) => {
    const moves = chess.moves({ square: s, verbose: true });
    if (moves.length) dests.set(s, moves.map((m) => m.to));
  });
  return dests;
}
