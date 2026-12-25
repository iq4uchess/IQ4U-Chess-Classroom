const fs = require('fs');
const path = require('path');
const { Chess } = require('chess.js');

const lessonFiles = [
  'src/lessons/lesson2_thepawn.jsx',
  'src/lessons/lesson5_thequeen.jsx',
  'src/lessons/lesson14_checkmate.jsx',
  'src/lessons/lesson22_development.jsx',
  'src/lessons/lesson28_pawnstructure.jsx',
  'src/lessons/lesson45_beginner_test.jsx',
  'src/lessons/lesson51_attack1.jsx'
];

function convertUciToSan(fen, move) {
  const chess = new Chess(fen);
  const parsed = String(move).trim();
  if (!parsed) return '';

  const match = parsed.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i);
  if (match) {
    const result = chess.move({
      from: match[1].toLowerCase(),
      to: match[2].toLowerCase(),
      promotion: match[3]?.toLowerCase()
    });
    return result?.san || parsed;
  }

  try {
    const result = chess.move(parsed);
    return result?.san || parsed;
  } catch {
    return parsed;
  }
}

for (const relativePath of lessonFiles) {
  const fullPath = path.join(process.cwd(), relativePath);
  let content = fs.readFileSync(fullPath, 'utf8');
  const pattern = /type:\s*"pgn"([\s\S]*?)fen:\s*"([^"]+)"([\s\S]*?)correctMoves:\s*\[([^\]]*)\]/g;
  let changed = false;
  let match;

  while ((match = pattern.exec(content)) !== null) {
    const [, beforeFen, fen, afterFen, movesBlock] = match;
    const values = [...movesBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    if (!values.length) continue;
    const sanValues = values.map((value) => convertUciToSan(fen, value));
    const replacement = `correctMoves: [${sanValues.map((value) => JSON.stringify(value)).join(', ')}]`;
    const oldSegment = `type:"pgn"${beforeFen}fen:"${fen}"${afterFen}correctMoves:[${movesBlock}]`;
    const newSegment = `type:"pgn"${beforeFen}fen:"${fen}"${afterFen}${replacement}`;
    content = content.replace(oldSegment, newSegment);
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(fullPath, content);
    console.log(`Updated ${relativePath}`);
  }
}
