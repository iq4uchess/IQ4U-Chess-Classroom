import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ACTIVE_STOCKFISH_PROFILE as profile } from "../src/engine/stockfish/assetConfig.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const destDir = resolve(root, "public/engine");
const packageRoot = resolve(root, "node_modules", profile.packageName);
const sourceRoot = resolve(root, profile.projectAssetRoot);

mkdirSync(destDir, { recursive: true });

const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex").toUpperCase();
const destinationFor = (fileName) => {
  const path = resolve(destDir, fileName);
  if (dirname(path) !== destDir) throw new Error(`Stockfish asset must be a direct engine file: ${fileName}`);
  return path;
};
const copyAndVerify = ({ sourcePath, destinationPath, expectedSha256, label }) => {
  if (!existsSync(sourcePath)) throw new Error(`Missing ${label}: ${sourcePath}`);
  const actualHash = sha256(sourcePath);
  if (expectedSha256 && actualHash !== expectedSha256) {
    throw new Error(`${label} SHA-256 mismatch: expected ${expectedSha256}, got ${actualHash}`);
  }
  copyFileSync(sourcePath, destinationPath);
};

const packageMetaPath = resolve(packageRoot, "package.json");
if (!existsSync(packageMetaPath)) throw new Error(`Stockfish package metadata is missing: ${packageMetaPath}`);
const packageMeta = JSON.parse(readFileSync(packageMetaPath, "utf8"));
if (packageMeta.version !== profile.packageVersion) {
  throw new Error(`Stockfish package version mismatch: expected ${profile.packageVersion}, got ${packageMeta.version}`);
}

for (const asset of profile.packageAssets) {
  copyAndVerify({
    sourcePath: resolve(packageRoot, asset.packagePath),
    destinationPath: destinationFor(asset.fileName),
    expectedSha256: asset.sha256,
    label: `Stockfish package asset ${asset.packagePath}`,
  });
}

for (const asset of profile.projectAssets) {
  copyAndVerify({
    sourcePath: resolve(sourceRoot, asset.projectPath),
    destinationPath: destinationFor(asset.fileName),
    expectedSha256: asset.sha256,
    label: `Stockfish source asset ${asset.projectPath}`,
  });
}

const networkPath = resolve(root, profile.networkProjectPath);
if (!existsSync(networkPath) || sha256(networkPath) !== profile.networkSha256) {
  throw new Error(`The matching Lite NNUE is missing or has the wrong SHA-256: ${networkPath}`);
}

const sourceText = [
  `Stockfish.js ${profile.version} Lite Single-Thread Corresponding Source`,
  "",
  `Complete Corresponding Source archive: ${profile.sourceArchiveUrl}`,
  `Local source archive: ./${profile.sourceArchiveFile}`,
  `Clickable source page: ./${profile.sourcePageFile}`,
  `GPL license: ./${profile.licenseFile}`,
  `Authors and attributions: ./${profile.authorsFile}`,
  "",
  `Upstream source: ${profile.upstreamSourceUrl}`,
  `Upstream release commit: ${profile.upstreamSourceCommit}`,
  `Build command: ${profile.buildCommand}`,
  `Emscripten version: ${profile.emscriptenVersion}`,
  `Lite NNUE: ./${profile.networkFile}`,
  `Lite NNUE SHA-256: ${profile.networkSha256}`,
  "",
  "The archive contains the complete upstream Stockfish.js source/build tree, the matching Lite network, GPL license, AUTHORS, and build instructions.",
  "Stockfish.js and Stockfish are distributed under GPL-3.0-or-later. The source archive is served next to the engine assets and is not loaded by the application.",
  "",
].join("\n");
writeFileSync(destinationFor(profile.sourceTextFile), sourceText, "utf8");

for (const obsoleteFile of profile.obsoleteFullFiles) {
  const obsoletePath = destinationFor(obsoleteFile);
  if (existsSync(obsoletePath)) unlinkSync(obsoletePath);
}

const manifestFiles = [
  ...profile.packageAssets.map(({ fileName }) => fileName),
  ...profile.projectAssets.map(({ fileName }) => fileName),
  profile.sourceTextFile,
];
const manifest = [
  ...manifestFiles.map((fileName) => `${sha256(destinationFor(fileName))}  ${fileName}`),
  "",
].join("\n");
writeFileSync(destinationFor(profile.sha256File), manifest, "utf8");

console.log(`Copied verified ${profile.id} assets and corresponding GPL source materials to ${destDir}`);
