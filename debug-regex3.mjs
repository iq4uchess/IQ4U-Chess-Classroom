import fs from "fs";

const body = fs.readFileSync("C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\chessground-bundle.js", "utf8");

const regex5 = /function callUserFunction\(f, \.\.\.args\)\s*\{\n  if \(f\)\n    setTimeout \(\() => f\(\.\.\.args\), 1\);\n\}/;
console.log("regex5 matches:", regex5.test(body));

const regex6 = /function callUserFunction\(f, \.\.\.args\) \{[\s\S]*?setTimeout \(\(\) => f\(\.\.\.args\), 1\);\}/;
console.log("regex6 matches:", regex6.test(body));

const replaced = body.replace(regex6, "REPLACED");
console.log("replaced contains REPLACED:", replaced.includes("REPLACED"));
