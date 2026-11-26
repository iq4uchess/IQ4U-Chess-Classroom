import fs from "fs";

const body = fs.readFileSync("C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\chessground-bundle.js", "utf8");

const regex1 = /function callUserFunction\(f, \.\.\.args\) \{\n  if \(f\)\n    setTimeout\(\(\) => f\(\.\.args\), 1\);\n\}/;
console.log("regex1 matches:", regex1.test(body));

const regex2 = /function callUserFunction\(f, \.\.\.args\)\s*\{[\s\S]*?setTimeout\(\(\) => f\(\.\.args\), 1\);\s*\}/;
console.log("regex2 matches:", regex2.test(body));

const exactIndex = body.indexOf("function callUserFunction(f, ...args) {");
console.log("exactIndex:", exactIndex);
if (exactIndex >= 0) {
  console.log("found substring:", JSON.stringify(body.substring(exactIndex, exactIndex + 100)));
}

// Check line endings
const idx = body.indexOf("function callUserFunction");
const snippet = body.substring(idx - 5, idx + 120);
console.log("raw snippet:", Buffer.from(snippet).toString("hex"));
