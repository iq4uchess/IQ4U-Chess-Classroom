const fs = require('fs');
const { Chess } = require('chess.js');
const content = fs.readFileSync('src/lessons/lesson3_therook.jsx', 'utf8');
const match = content.match(/assessment:\s*\[([\s\S]*)\]\n\};/m);
if (!match) { console.error('assessment block not found'); process.exit(1); }
const block = match[1];
const itemRe = /\{[^}]*?id:\s*"([^"]+)"[\s\S]*?fen:\s*"([^"]+)"[\s\S]*?\}/gm;
const items = [];
let m;
while ((m = itemRe.exec(block))) { items.push({ id: m[1], fen: m[2] }); }
function normalizeDigits(rank) {
  return rank.replace(/([1-8])\1+/g, '$1');
}
function fenToSquares(rank) {
  const squares = [];
  for (let ch of rank) {
    if (/\d/.test(ch)) {
      squares.push(...Array(Number(ch)).fill('.'));
    } else {
      squares.push(ch);
    }
  }
  return squares;
}
function squaresToRank(squares) {
  let rank = '';
  let empties = 0;
  for (const sq of squares) {
    if (sq === '.') empties += 1;
    else {
      if (empties) { rank += empties; empties = 0; }
      rank += sq;
    }
  }
  if (empties) rank += empties;
  return rank;
}
for (const item of items) {
  let [pos, side, castling, ep, half, full] = item.fen.split(' ');
  const ranks = pos.split('/').map(normalizeDigits);
  const corrected = ranks.map((rank) => rank);
  const joined = corrected.join('/');
  const hasWhiteKing = /K/.test(joined);
  const hasBlackKing = /k/.test(joined);
  let addNote = '';
  if (!hasWhiteKing || !hasBlackKing) {
    let inserted = false;
    for (let i = 0; i < corrected.length; i++) {
      if (corrected[i] === '8') {
        corrected[i] = '6K1k';
        inserted = true;
        break;
      }
      const squares = fenToSquares(corrected[i]);
      const emptyCount = squares.filter((s) => s === '.').length;
      if (!inserted && emptyCount >= 2 && !squares.includes('K') && !squares.includes('k')) {
        let idx = squares.lastIndexOf('.');
        squares[idx] = 'k';
        idx = squares.lastIndexOf('.');
        squares[idx] = 'K';
        corrected[i] = squaresToRank(squares);
        inserted = true;
        break;
      }
    }
    if (inserted) addNote = 'added kings'; else addNote = 'no empty rank for kings';
  }
  const candidate = corrected.join('/') + ' ' + side + ' ' + castling + ' ' + ep + ' ' + half + ' ' + full;
  try {
    const c = new Chess();
    c.load(candidate);
  } catch (err) {
    console.log('INVALID', item.id, item.fen, '->', candidate, err.message);
  }
}
console.log('done');
