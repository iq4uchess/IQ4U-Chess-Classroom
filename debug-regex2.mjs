import fs from "fs";

const body = fs.readFileSync("C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\chessground-bundle.js", "utf8");

const regex3 = /function callUserFunction\(f, \.\.\.args\)\{\n  if \(f\)\n    setTimeout\(\(\) => f\(\.\.\.args\), 1\);\n\}/;
console.log("regex3 matches:", regex3.test(body));

const regex4 = /function callUserFunction\(f, \.\.\.args\)\s*\{[\s\S]*?setTimeout\([^)]*=>[^}]*\}\);/;
console.log("regex4 matches:", regex4.test(body));

const replaced = body.replace(regex4, "REPLACED");
console.log("replaced contains REPLACED:", replaced.includes("REPLACED"));
