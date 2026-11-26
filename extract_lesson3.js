const fs = require('fs');
const txt = fs.readFileSync('src/lessons/lesson3_therook.jsx', 'utf8');
const m = txt.match(/teaching:\s*\[([\s\S]*?)\],\s*assessment:/m);
if (!m) { console.error('no match'); process.exit(1); }
const p = m[1];
const regex = /\{\s*id:\s*([^,]+),\s*title:\s*"([^\"]+)",\s*content:\s*"([\s\S]*?)",\s*fen:\s*"([^\"]+)\"/gm;
let a; const out = [];
while ((a = regex.exec(p))) {
  out.push({ id: parseInt(a[1], 10), title: a[2], content: a[3].replace(/\\n/g, ' ').replace(/\\\"/g, '"').trim(), fen: a[4] });
}
console.log(JSON.stringify(out.filter(i => i.id >= 4), null, 2));
