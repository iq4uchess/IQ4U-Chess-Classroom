---
title: Maia-2 Rapid INT8-FP16 Migration
status: IN PROGRESS
last_updated: 2026-11-29
---

# Maia-2 Rapid INT8-FP16 Migration

## Objective

Replace Play with AI's current Maia-2 Rapid FP32 ONNX asset with the verified
`maia2-rapid.int8-fp16.onnx` artifact. Preserve the current Play flow, level
mapping, settings, UI, Firebase behavior, and Stockfish opening/fallback behavior.

This document is the durable execution contract for every AI or engineer who
resumes this work. Do not rely on chat history. Do not ask for intermediate
approval; the user approved autonomous phase completion and safe local fixes.
Do not deploy, modify production Firebase, or commit.

## Mandatory resume procedure

1. Read `AGENTS.md`, `docs/AI/AI-RULES.md`, `docs/README.md`,
   `docs/AI/AI-WORKFLOW.md`, the Play README/Architecture/File Map/Wiring/
   Debug Guide, this plan, and `docs/modules/play/MAIA-INTEGRATION-PLAN.md`.
2. Inspect `git status --short` and the current diffs for Maia files. Preserve all
   pre-existing dirty and untracked files. Never reset, stash, clean, or broadly
   delete files.
3. Inspect this phase ledger and the exact evidence paths. Reconcile each status
   with the current source/artifacts; continue at the first incomplete phase.
   Rerun a completed phase only when its evidence is missing or invalidated.
4. At each phase boundary, record commands, changed paths, output/evidence paths,
   results, failures, status, and a specific next action below.
5. If a step fails, diagnose it and implement the safest compatible alternative,
   then rerun that phase. Do not silently lower the acceptance criteria. Continue
   independent work while documenting blockers; never claim completion while a
   required gate is unresolved.

## Invariants

- Play levels 0-2 use Maia from the first AI move.
- Levels 3-10 try the dedicated Stockfish Lite worker for the AI's first five
  moves; Maia handles later moves. Stockfish failure falls back to Maia and
  suppresses repeated failed opening attempts for that AI session.
- Preserve Maia self/opponent Elo mapping, updated temperature schedule
  `[10.0, 8.0, 5.0, 1.3, 0.6, 1.5, 1.0, 0.8, 0.5, 0.25, 0.0]`, minimum
  probability, first-move rook-pawn rule, legal move filtering, cancellation,
  stale-result suppression, adapter and worker message contracts.
- No changes to Play settings/UI, Firebase reads/writes/rules/data, Stockfish
  assets/consumers, or unrelated model assets.
- Keep Maia-2 MIT notices and attribution. Do not distribute the new model
  without the applicable notices and verified source provenance.
- Preserve the old FP32 model until the new artifact passes every required gate.
  Cleanup may remove only the old Rapid FP32 public model and its matching
  checksum file after validation. Keep the old SHA/size and test evidence here.

## Repository facts established at start

- Current runtime model URL is built in
  `src/engine/maia/worker/maiaWorkerCore.js` as
  `${BASE_URL}models/maia2-rapid.onnx`.
- `src/engine/maia/runtime/maiaRuntime.js` loads bytes through Cache API key
  `iq4u-maia2-models-v1`, then creates an ONNX Runtime Web WASM session with one
  thread. Model cache behavior is runtime-only and independent of Firebase.
- Current asset: `public/models/maia2-rapid.onnx`, 93,238,685 bytes,
  SHA-256 `7b46936e13ae0adb8758805f983b2161e7de9ee48c4eb63c626e3cb682b0b655`.
  Its existing checksum attributes it to
  `ChessWaveIO/maia2-uci` commit
  `05d51ac73ca3ad006882f8956c848fe2411ce718`.
- Installed encoder/decoder: `@indiefoundry/maia2-onnx@0.1.0`; current model
  license/attribution notice is `public/licenses/maia2-onnx-NOTICE.txt`.
- That package's README documents a 27,391,018-byte Rapid `int8-fp16` export,
  with per-channel dynamic INT8 for MatMul/Gemm and FP16 convolution-weight
  storage. It reports 99.2% Rapid top-1 agreement against FP32 on its own 360
  prediction set. The repository's current FP32 file is 93,238,685 bytes while
  that README lists an 84,958,999-byte FP32 export. This size/provenance mismatch
  MUST be resolved before selecting or generating the target artifact.
- Model runtime entry points and Play flow were inspected; no production source
  has yet been changed for this migration.

## Phase ledger

| Phase | Status | Exit condition |
|---|---|---|
| 0. Baseline and scope | COMPLETE | Current asset/hash, runtime/cache, flow, dependency versions, and test files inventoried. |
| 1. Target/source/license | IN PROGRESS | Local source is absent; network fetch is required to obtain converter/checkpoint and target artifact. |
| 2. Browser compatibility/parity | PENDING | Actual browser Worker/WASM loads and runs target; parity and lifecycle evidence recorded. |
| 3. Play model switch | PENDING | Only model URL/cache version changed; protected Play behavior and cache verified. |
| 4. Regression/build/cleanup | PENDING | Relevant tests and isolated production preview pass; exact old public FP32 files safely removed. |

### Phase 0 — Baseline and scope

Record `git status --short` to the progress log without trying to clean it. Hash
and size the current model/checksum/notice. Inspect current package lock versions,
worker and cache code, Play AI flow, existing Maia tests and test scripts. Capture
the exact model SHA and runtime behavior before edits.

**Current evidence:** Initial inspection confirms the repository facts above.
`src/hooks/play/usePlayAiEngine.js` owns the five-move Stockfish opening route;
`src/engine/maia/consumers/playWithAiAdapter.js` keeps Elo and move-sampling
behavior; the Maia runtime has no Firebase dependency. Full working-tree status
contains extensive pre-existing dirty/untracked files, including `dist`,
`package.json`, Play components/docs, engine files, models, and test artifacts;
preserve them.

**Phase 0 result:** baseline file size/hash and model URL/cache are recorded
above. Installed dependencies are `@indiefoundry/maia2-onnx@0.1.0` and
`onnxruntime-web@1.30.0`; Python 3.12.10 and Torch are installed, while `onnx`,
`onnxscript`, and `maia2` are absent. Relevant existing tests are
`tests/maia-preload.test.js` and `tests/maia-play.spec.js`; package scripts are
recorded in `package.json`. Current model source is the ChessWaveIO commit above.
Phase 0 complete.

**Phase 1 current blocker:** direct `git ls-remote` to GitHub failed because this
environment cannot connect to github.com:443. The npm exporter docs report a
different FP32 artifact size (84,958,999 bytes) from the currently shipped
ChessWaveIO model (93,238,685 bytes). Do not pick an unverified target. Next,
obtain and inspect the pinned exporter source/checkpoint/target artifact through
an approved network-capable path; resolve lineage before browser tests.

### Phase 1 — Target/source/license verification

Use the pinned exporter package/repository and its documented conversion scripts.
Establish the exact Rapid checkpoint shared by the current shipped model and
target; resolve the size/source discrepancy above through model metadata, source
hashes, exporter provenance, or independently reproducible inference. Do not
assume same filename means same weights. Record upstream URL plus commit/tag,
tool versions, conversion command, input/output hashes and byte sizes. Preserve
the Maia-2 MIT notice and the encoder/decoder package notice. Do not use Blitz,
per-tensor INT8, experimental W8, or a third-party model with unverified lineage.

**Exit evidence:** target file hash matches recorded generation/download,
checkpoint lineage is demonstrated, and notices are present.

### Phase 2 — Browser compatibility and parity, before production switch

Use an isolated browser page/Worker with the project's installed
`onnxruntime-web` WASM path and the real model client/runtime. Leave production
model selection unchanged. Test preload, inference, Cache API miss/hit,
cancellation, disposal and error propagation. Compare FP32 and target on a
deterministic set spanning openings/middlegames/endgames, White/Black, castling,
en-passant, promotion, and Elo buckets 0-10. Record legal-move success,
top-1/top-3 agreement, probability deltas, changed-move examples, load/inference
latency, browser/runtime versions and raw JSON outputs. Do not interpret 99.2%
exporter parity as project test evidence. If wasm operator support fails, test
the least invasive compatible export/runtime fix while preserving the specified
artifact intent and all flow contracts.

**Exit evidence:** target loads in browser WASM, all tested results are legal,
lifecycle/cache checks pass, parity data is written and reviewed.

### Phase 3 — Play model switch

Only after Phase 2 passes, update the shared model URL to the verified
`maia2-rapid.int8-fp16.onnx` filename and bump the Maia Cache API name/version so
stale FP32 cached responses cannot be served under the new key. Do not change
adapter messages, worker protocol, level/Elo/temperature mapping, move sampling,
Play UI/settings, Firebase, or Stockfish opening route. Keep FP32 asset in place.
Test actual browser requests and a second preload/cache hit; verify Play’s first
five opening attempts and fallback behavior remain unchanged via tests or
instrumented offline browser checks.

**Exit evidence:** browser fetches/infer uses new verified bytes; behavior and
cache checks pass; no protected source area changed.

### Phase 4 — Regression, isolated build, and cleanup

Run relevant Maia runtime/preload/Play tests, Playwright tests, relevant app
tests, and a production build to a new temporary output directory. Never build
over dirty `dist`. Inspect preview network/model MIME/status/hash, actual model
inference, and output asset inventory. Verify no Firebase/production request is
made. Only after all gates pass, remove exactly
`public/models/maia2-rapid.onnx` and `public/models/maia2-rapid.onnx.sha256`;
retain Maia notices, licenses, other models, and the baseline hash/evidence in
this plan. If validation fails, keep FP32 in place and do not claim migration
complete.

**Exit evidence:** relevant tests/build/preview pass, only those two old public
files are removed, and new artifact plus notices are present in isolated output.

## Progress log

| Date | Phase | Status | Evidence | Next action |
|---|---:|---|---|---|
| 2026-11-29 | 0 | COMPLETE | Current URL/cache/runtime, Play flow, tests, dependency versions inspected; FP32 is 93,238,685 bytes, SHA above; dirty worktree preserved. | Obtain pinned exporter/checkpoint/target and resolve model provenance mismatch. |
| 2026-11-29 | 1 | IN PROGRESS | Local converter/checkpoint/target absent; direct GitHub access blocked; pinned npm documentation identifies exporter repository and required toolchain. | Fetch verifiable source/artifact over network-capable path. |

## Final report requirements

Report the old/new model sizes and hashes; conversion provenance and license;
browser compatibility/parity results; model load/inference and cache behavior;
tests/build/preview commands and outcomes; exact files removed; any remaining
limitations. State explicitly that settings/UI/Firebase/Stockfish flow were not
changed and whether deployment/commit occurred (expected: neither).
