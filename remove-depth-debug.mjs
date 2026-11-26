import { readFileSync, writeFileSync } from "fs";
import { join } from "path";

const file = join(process.cwd(), "src", "pages", "admin.jsx");
const source = readFileSync(file, "utf8").replace(/\r\n/g, "\n");

const blocks = [
  `  // DIAGNOSTIC: initialize depth tracking\n  if (typeof window !== "undefined") {\n    if (!window.__DEPTH_DEBUG__) {\n      window.__DEPTH_DEBUG__ = { engineDepth: 0, refDepth: 0, stateDepth: 0 };\n    }\n    window.__DEPTH_DEBUG__.engineDepth = engineDepth;\n  }`,
  `\n             // DIAGNOSTIC: update refDepth when Stockfish reports info depth\n             if (typeof window !== "undefined" && window.__DEPTH_DEBUG__ && side === "primary" && idx === 1) {\n               window.__DEPTH_DEBUG__.refDepth = targetRef.current[boardIndex]?.[1]?.depth;\n             }`,
  `\n              // DIAGNOSTIC: update stateDepth when multiPvPrimaryState changes\n              if (typeof window !== "undefined" && window.__DEPTH_DEBUG__ && side === "primary" && boardIndex === 0 && idx === 1) {\n                window.__DEPTH_DEBUG__.stateDepth = next[0]?.[1]?.depth;\n              }`
];

let removed = 0;
let cleaned = source;
for (const block of blocks) {
  if (cleaned.includes(block)) {
    cleaned = cleaned.replace(block, "");
    removed += 1;
  }
}

if (removed > 0) {
  writeFileSync(file, cleaned);
  console.log(`Removed ${removed} diagnostic blocks from admin.jsx`);
} else {
  console.log("No diagnostic blocks found. Diagnostics are still in place.");
}
