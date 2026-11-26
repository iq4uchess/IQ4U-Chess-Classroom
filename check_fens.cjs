const fs = require('fs');
const { Chess } = require('chess.js');
const content = fs.readFileSync('src/lessons/lesson3_therook.jsx', 'utf8');
const match = content.match(/assessment:\s*\[([\s\S]*)\]\n\};/m);
if (!match) {
  console.error('assessment block not found');
  process.exit(1);
}
const block = match[1];
const itemRe = /\{[^}]*?id:\s*"([^"]+)"[\s\S]*?fen:\s*"([^"]+)"[\s\S]*?\}/gm;
const items = [];
let m;
while ((m = itemRe.exec(block))) {
  items.push({ id: m[1], fen: m[2] });
}
const invalid = [];
for (const item of items) {
  try {
    const c = new Chess();
    c.load(item.fen);
  } catch (err) {
    invalid.push({ id: item.id, fen: item.fen, err: err.message });
  }
}
console.log('checked', items.length, 'items');
console.log(JSON.stringify(invalid, null, 2));
