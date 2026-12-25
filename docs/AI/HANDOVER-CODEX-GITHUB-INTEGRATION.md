# Codex GitHub Integration Handover

Last updated: 2026-12-25

## Authoritative application source

- Verified application source branch: `codex/consolidated-phase6-20261225`
- Verified source commit: `960abafb846c73f7731e90949440abc1aca1b897`
- Final integration branch: `codex/github-integration-phase6-20261225`
- Integration workspace: `F:\VS Code\IQ4U-GitHub-Integration-20261225`
- The integration branch preserves `origin/main` and the verified source as
  separate parents. The verified source tree takes precedence for paths that
  overlap. Useful remote-only project guidance (AGENTS.md, LICENSE, migration
  plans, safe environment template) and compatible pure scoring/board-state
  tests are retained.

## Safeguards and review notes

- The remote Pages workflow builds and deploys GitHub Pages only. It has no
  Firebase deployment step or Firebase credentials.
- The former checked-in Playwright storage state was removed from the index;
  the local file remains on disk and is ignored. The default Playwright config
  no longer depends on that authentication state.
- Tracked Playwright authentication state, RTDB-style exports, generated
  benchmark output, old Stockfish binaries, one-off administrative scripts,
  Python bytecode, and investigation artifacts are excluded from the integration index. Files
  present in the source worktree were left on disk.
- `playwright.config.js` no longer requires a checked-in storage-state file;
  authenticated tests must obtain credentials through local environment
  configuration.
- Candidate source and lockfiles are the dependency authority. Review npm
  audit findings before any dependency change; do not apply blind upgrades.
- Do not treat remote-only module documentation as current implementation
  evidence without checking the authoritative source.

## Verification and remaining limitations

The clean local build contains 242 files. Firebase Hosting metadata reports
244 files for live version `07e2ffc3ecc1a4e0` (109,930,892 bytes). The main JS,
CSS, and Training JS live hashes were matched to the verified local source
build. The old `stockfish-19-single.js` and `.wasm` URL paths return the
1,069-byte SPA `index.html` fallback, so those paths do not account for two
deployed binary files. The Hosting version file-list API returned 403 because
the available ADC has no quota project; the two unlisted files therefore
remain unidentified. Do not claim the count discrepancy is resolved or add
obsolete engine files to compensate.

Fresh `npm ci` completed from both root and Functions lockfiles on this
integration branch. npm reported blocked lifecycle scripts: root
`@firebase/util`, `esbuild`, `protobufjs`; Functions `@firebase/util`,
`protobufjs`. Those warnings did not prevent the previous build/test evidence.

Current root audit reports 16 advisories: 1 low, 3 moderate, 9 high, 3
critical. Direct vulnerable packages include `react-router-dom` and `vite`;
other findings include `protobufjs`, `websocket-driver`, and transitive build
tools. Fixes are available, but no package was upgraded because that requires
compatibility and regression review beyond this source-consolidation scope.
Functions audit reports 9: 8 moderate and 1 high. Its suggested `firebase-admin`
fix is a major upgrade to 14.7.0, so it was not applied blindly.

The first full integration Phase 6 run reached all gates but failed two
groups: a stale contract test expected the old nested `npx` script, and the
exact-best browser test timed out at 60 seconds in the combined E2E sequence.
The contract now checks the direct command plus the unchanged Node 22 guard.
The exact-best browser scenario passed in isolation (10.1 seconds) with the
same authenticated emulator workflows and assertions, so no application
assertion or timeout was changed. Re-run the full Phase 6 runner after these
regression-test updates. Put Node 22 first on `PATH`; the package script
invokes the guarded runner directly. Before GitHub synchronization, request
approval for a normal non-force push of this branch.
Firebase deployment is not part of synchronization. Shared AI Memory and
Admin Reset BUG-06 remain deferred.

