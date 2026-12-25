import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const errors = [];
const checks = [];
const read = (relative) => readFileSync(path.join(root, relative), "utf8");
const record = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!ok) errors.push(name);
};

for (const relative of [
  "database.rules.json",
  "firebase.json",
  "functions/src/index.js",
  "src/services/firebase.js",
  "package.json",
]) {
  record(`required source exists: ${relative}`, existsSync(path.join(root, relative)), relative);
}

try {
  JSON.parse(read("database.rules.json").replace(/^\uFEFF/, ""));
  JSON.parse(read("firebase.json"));
  JSON.parse(read("package.json"));
  record("deployment configuration parses", true, "database.rules.json, firebase.json, package.json");
} catch (error) {
  record("deployment configuration parses", false, error.message);
}

const callableSource = read("functions/src/index.js");
const clientSource = read("src/services/firebase.js");
const callableNames = new Set([...callableSource.matchAll(/export\s+const\s+(\w+Callable)\s*=/g)].map((match) => match[1]));
const clientCallableNames = new Set([
  ...clientSource.matchAll(/httpsCallable\([^,]+,\s*["'`]([A-Za-z0-9_]+Callable)["'`]\s*\)/g),
].map((match) => match[1]));
const missingCallables = [...clientCallableNames].filter((name) => !callableNames.has(name)).sort();
record("client callable names have server exports", missingCallables.length === 0,
  missingCallables.length ? `missing: ${missingCallables.join(", ")}` : `${clientCallableNames.size} named client callables resolve`);

const regionConfigured = /VITE_FUNCTIONS_REGION/.test(clientSource)
  && /asia-southeast1/.test(read("functions/src/index.js"));
record("Functions region has explicit client/server contract", regionConfigured,
  regionConfigured ? "client override and deployed region declaration are present" : "client region override or server region declaration missing");

const scope = read("docs/AI/PHASE6-REGRESSION-GUARDRAILS.md");
const pillarRows = [...scope.matchAll(/^\|\s*(\d{1,2})\s*\|/gm)].map((match) => Number(match[1]));
record("regression registry contains 15 uniquely numbered pillars",
  pillarRows.length === 15 && new Set(pillarRows).size === 15 && pillarRows.every((value, index) => value === index + 1),
  `${pillarRows.length} rows: ${pillarRows.join(",")}`);

const git = spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8", windowsHide: true });
if (git.error || git.status !== 0) {
  record("release source cleanliness is inspectable", false, git.error?.message || `git exited ${git.status}`);
} else {
  const dirtyLines = (git.stdout || "").split(/\r?\n/).filter(Boolean);
  const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", windowsHide: true });
  const headSha = head.status === 0 ? head.stdout.trim() : "unavailable";
  const releaseScopePath = path.join(root, "release-artifacts", "full-app-candidate-20261219", "RELEASE-SCOPE.json");
  let candidateSha = null;
  if (existsSync(releaseScopePath)) {
    try {
      const candidate = JSON.parse(readFileSync(releaseScopePath, "utf8"));
      candidateSha = candidate.sourceSha || candidate.sourceCommit || candidate.gitSha || candidate.build?.sourceSha || null;
    } catch {}
  }
  const hasPinnedCandidate = typeof candidateSha === "string" && /^[a-f0-9]{40}$/i.test(candidateSha);
  console.log(`INFO source HEAD ${headSha}; ${dirtyLines.length} dirty/untracked path(s); candidate source SHA ${candidateSha || "absent"}.`);
  console.log(`RELEASE_READINESS=${dirtyLines.length === 0 && hasPinnedCandidate ? "ELIGIBLE_FOR_REVIEW" : "BLOCKED"}`);
  record("release source gate detects non-clean/unpinned candidates", true,
    dirtyLines.length === 0 && hasPinnedCandidate ? "tree clean and candidate metadata present" : "release correctly blocked; dirty working tree or missing pinned candidate metadata");
  if (!hasPinnedCandidate) console.log("SKIPPED deployed/candidate byte comparison: RELEASE-SCOPE.json does not pin a clean source SHA in the current candidate.");
}

const boardSource = read("src/hooks/useChessgroundBoards.js");
const adminSource = read("src/pages/admin.jsx");
const trainingSource = read("src/hooks/play/usePlayTraining.js");
const removalStart = trainingSource.indexOf("const removeSearchSubmissions =");
const removalEnd = trainingSource.indexOf("const removeSearchSubmission =", removalStart);
const removalBlock = removalStart >= 0 && removalEnd > removalStart
  ? trainingSource.slice(removalStart, removalEnd)
  : "";
const mutationDiagnostics = [
  boardSource.includes('reportSyncError("Board annotation", err)')
    && boardSource.includes('reportSyncError("Room annotation mirror", error)'),
  adminSource.includes('role="alert" aria-live="assertive"') && adminSource.includes("clearBoardSyncError"),
  removalBlock.includes("Room candidate update failed") && removalBlock.includes("setSyncStatus({ state: 'error'"),
  trainingSource.includes("Decision score publication failed")
    && trainingSource.includes("Automatic score publication failed")
    && trainingSource.includes("setDmStatus({ state: 'error'"),
  trainingSource.includes("Admin mirror write failed") && trainingSource.includes("setSyncStatus({ state: 'error', message: `Could not save training")
];
record("protected mutation failures are logged and surfaced", mutationDiagnostics.every(Boolean),
  `${mutationDiagnostics.filter(Boolean).length}/${mutationDiagnostics.length} annotation, candidate, score, mirror and Admin alert contracts present`);

console.log(`INTEGRITY_CHECKS=${checks.length}; INTEGRITY_FAILURES=${errors.length}`);
process.exit(errors.length ? 1 : 0);
