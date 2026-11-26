import { copyFileSync, mkdirSync, existsSync, unlinkSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { STOCKFISH_PACKAGE_ASSETS } from "../src/engine/stockfish/assetConfig.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const destDir = resolve(root, "public/engine");
mkdirSync(destDir, { recursive: true });
const legacyEngine = resolve(destDir, "stockfish-17.1-asm-341ff22.js");
if (existsSync(legacyEngine)) unlinkSync(legacyEngine);

for (const asset of STOCKFISH_PACKAGE_ASSETS) {
  const packagePath = resolve(root, "node_modules/stockfish", asset.packagePath);
  const dest = resolve(destDir, asset.fileName);
  if (!existsSync(packagePath)) {
    throw new Error(`Stockfish 19 package file is missing: ${packagePath}`);
  }
  copyFileSync(packagePath, dest);
}

console.log(`Copied Stockfish 19 single-thread assets to ${destDir}`);
