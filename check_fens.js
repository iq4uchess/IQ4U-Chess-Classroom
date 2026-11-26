const fs = require('fs');
const content = fs.readFileSync('src/lessons/lesson3_therook.jsx','utf8');
const match = content.match(/assessment:\s*\[([\s\S]*)\]\n\};/m);
if(!match){ console.error('assessment block not found'); process.exit(1); }
const block = match[1];
const itemRe = /\{[^}]*?id:\s*"([^"]+)"[\s\S]*?fen:\s*"([^"]+)"[\s\S]*?\}/gm;
const items = [];
let m;
while((m = itemRe.exec(block))){ items.push({ id: m[1], fen: m[2] }); }
const invalid = [];
const { Chess } = require('chess.js');
for(const item of items){ const c = new Chess(); const ok = c.load(item.fen); if(!ok) invalid.push({ id:item.id, fen:item.fen, err:c.validationError }); }
console.log('checked', items.length, 'items');
if(invalid.length) console.log(JSON.stringify(invalid, null, 2)); else console.log('all good');
