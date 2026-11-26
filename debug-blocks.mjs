import fs from "fs";

const body = fs.readFileSync("C:\\Users\\Arjun\\AppData\\Local\\Temp\\kilo\\chessground-bundle.js", "utf8");

function findBlock(startMarker, endMarker) {
  const start = body.indexOf(startMarker);
  if (start < 0) return -1;
  const end = body.indexOf(endMarker, start + startMarker.length);
  if (end < 0) return -1;
  return [start, end + endMarker.length];
}

const callUserBlock = findBlock(
  "function callUserFunction(f, ...args) {\n  if (f)\n    setTimeout(() => f(...args), 1);\n}",
  "\nfunction toggleOrientation"
);
console.log("callUserBlock:", callUserBlock);

const baseMoveBlock = findBlock(
  "function baseMove(state, orig, dest) {",
  "\nfunction baseNewPiece"
);
console.log("baseMoveBlock:", baseMoveBlock);

const start2Block = findBlock(
  "function start2(s, e) {",
  "\nfunction pieceCloseTo"
);
console.log("start2Block:", start2Block);

const move2Block = findBlock(
  "function move2(s, e) {",
  "\nfunction end2"
);
console.log("move2Block:", move2Block);

const end2Block = findBlock(
  "function end2(s, e) {",
  "\nfunction cancel2"
);
console.log("end2Block:", end2Block);

// Verify
if (start2Block) {
  const content = body.substring(start2Block[0], start2Block[1]);
  console.log("start2 content length:", content.length);
  console.log("start2 ends with cancel?", content.endsWith("cancel2"));
}
