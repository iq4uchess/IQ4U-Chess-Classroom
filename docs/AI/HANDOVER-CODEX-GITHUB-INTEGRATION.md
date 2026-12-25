# Codex GitHub Integration Handover

Last updated: 2026-12-25

## Authoritative source and branch

- Verified application source: `codex/consolidated-phase6-20261225` at
  `960abafb846c73f7731e90949440abc1aca1b897`.
- Final integration branch: `codex/github-integration-phase6-20261225`.
- Integration workspace: `F:\VS Code\IQ4U-GitHub-Integration-20261225`.
- Merge commit `fcf75ff50fbc3a4e02f1489f045cbfd6c0416bc0` has both
  `origin/main` (`90b9de1...`) and verified application (`960abafb...`) as
  parents. The verified tree takes precedence for overlapping source paths.

Useful remote-only project guidance (AGENTS.md, LICENSE, migration plans,
safe environment template) and compatible pure scoring/board-state tests were
retained. The remote Pages workflow only deploys GitHub Pages; it has no
Firebase deployment step or Firebase credentials.

## Preserved safety and exclusions

The checked-in Playwright auth state was removed from the index; the local
file remains on disk and is ignored. The default Playwright config no longer
depends on it. Tracked RTDB-style exports, generated benchmark output, old
Stockfish binaries, one-off admin and backfill scripts, Python bytecode, and
investigation artifacts are excluded from the integration index. No files
were physically deleted. Candidate `.env.production` and Functions env files
contain only non-secret runtime setting names and values; `.env.example`
contains placeholders, not credentials.

Dependency lockfiles are preserved. Audit findings were reviewed without
blind upgrades. Root audit: 16 advisories (1 low, 3 moderate, 9 high, 3
critical), including direct `react-router-dom` and `vite`. Functions audit:
9 (8 moderate, 1 high); its suggested `firebase-admin` upgrade to 14.7.0 is a
major change. Npm install also warned that root `@firebase/util`, `esbuild`,
`protobufjs`, and Functions `@firebase/util`, `protobufjs` lifecycle scripts
were not allowlisted; clean install and build succeeded without allowing
them.

## Verification

Fresh `npm ci` passed in the root (214 packages) and `functions/` (253
packages) from the tracked lockfiles. Node 22 production build produced 242
`dist` files.

The final `npm run test:regressions:phase6` run passed on Node 22.24.0 using
isolated Auth, RTDB, and Functions emulators:

- Emulator suites: 143/143 across 13 suites.
- Training and history browser E2E: 12/12.
- Annotation browser E2E: 4/4; bidirectional clear E2E: 1/1.
- Integrity checks: 11/11; production build passed; Phase 6 pillars: 15/15.
- Admin Reset BUG-06 remains OPEN/DEFERRED. No production deployment or
  database writes were run.

The first integration run revealed a stale regression-contract assertion for
the old nested `npx` command and an exact-best browser timeout in the combined
suite. The contract now verifies the direct npm script plus the unchanged
Node 22 guard. Exact-best passed in isolation (10.1s) and in the passing full
rerun. No application assertion or timeout was weakened.

## Firebase Hosting asset comparison

Live version `07e2ffc3ecc1a4e0` reports 244 files and 109,930,892 bytes. The
read-only version file list contains two Firebase-generated entries:
`/__/firebase/init.js` and `/__/firebase/init.json`; this exactly explains the
difference from the local 242-file build. All 242 local paths are present in
the live list. Firebase's API hashes are SHA-256 of gzip-compressed bytes;
235 matched the local build exactly. Six text files differed only in CRLF/LF
working-tree line endings. The seventh is
`stockfish-19.0.1-lite-single-SHA256SUMS.txt`: the local manifest was refreshed
and verified against all eight local engine asset hashes, while the deployed
manifest is older. No production change was made. Old
`stockfish-19-single.js`/`.wasm` URLs return the 1,069-byte SPA fallback, not
engine binaries.

## Remaining action

The local integration branch is ready for review. Ask for approval before a
normal non-force GitHub push. GitHub synchronization must not deploy Firebase.
Shared AI Memory and Admin Reset BUG-06 remain deferred.
