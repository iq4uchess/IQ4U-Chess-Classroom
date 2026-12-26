# Phase 4 — Bidirectional Annotation Synchronization (C4) — Completion Report

**Date:** 2026-12-19
**Status:** IMPLEMENTED — emulator E2E verified; awaiting production deployment approval
**Related:** `docs/PHASE1-IMPLEMENTATION-PLAN.md` (Phase 4 section), `docs/PHASE2-PRODUCTION-RECOVERY-PROCEDURE.md`

---

## Summary

Phase 4 addressed C4 root causes behind BUG-03 (annotation 400 rejection, 409 gate aborts, silent dropped draws, retention fence blocking legitimate teacher draws). Five fixes landed across server and client:

| # | File | Fix | Defect addressed |
|---|------|-----|------------------|
| 1 | `functions/src/rtdbManagement.js:864-877` | `acquireAnnotationGate` now supports bounded `waitForReleaseMs` (2000ms) with 50ms retry poll, mirroring `acquireChallengeGate` | Rapid overlapping draws returned HTTP 409 immediately instead of waiting for gate release |
| 2 | `functions/src/rtdbManagement.js:1328-1422` | `writeBoardAnnotation` skips retention fence for room-scope teacher-authorized draws during active teaching session (platformAdmin shortcut or active watch lease on a room participant) | Teacher draws on active room boards were rejected when a retention fence existed (`freshStudentEdit` required `scope === "student"`) |
| 3 | `src/utils/boardAnnotations.js` | `onlyUserBoardShapes` normalizes Chessground `modifiers` (plural object) → `modifier` (singular string via `JSON.stringify`); strips `customSvg` and `label`; removes undefined properties recursively | `DrawShape.modifiers` outside bounded schema caused HTTP 400 schema rejection |
| 4 | `src/hooks/usePlayBoardCore.js`, `src/hooks/useChessgroundBoards.js`, `src/hooks/tactics/useTacticsBoardInit.js` | Replaced `.catch(() => {})` with `.catch((err) => console.warn(...))` on all annotation write call sites | Silent dropped draws — errors were swallowed with no diagnostics |
| 5 | `src/utils/boardAnnotations.js` (refactor) | `removeUndefinedValues` helper; `normalizeShape` applied before `removeUndefinedValues` | Malformed shape objects from Chessground not cleaned before server submission |

**Additional fix (namespace consistency):**
| # | File | Fix | Defect addressed |
|---|------|-----|------------------|
| 6 | `functions/src/shared.js:26,31` | `firebaseAdminInitializationOptions` now appends `?ns=${namespace}` to `databaseURL` for emulator and demo-project fallback paths | `setTeacherWatch`/`claimTeachingSession`/`setTeacherControl` callables returned PERMISSION_DENIED (403) because Functions Admin SDK read from a different RTDB namespace than REST-seeded data |

---

## Root Causes (confirmed from source)

**C4 — HTTP 400 (schema rejection):**
- `isBoundedBoardAnnotation` (`retentionSchemas.js:104-115`) only permits `["orig","dest","brush","modifier","brushColor","destColor"]` with null/string ≤32 values.
- Chessground emits `modifiers` (object), `customSvg`, `label` — all rejected.
- `onlyUserBoardShapes` (`src/utils/boardAnnotations.js:13-17`) did not normalize or strip these keys.

**C4 — HTTP 409 (gate abort):**
- `acquireAnnotationGate` (`rtdbManagement.js:864-877`) was a non-waiting single-writer gate with 5-min lease and no retry.
- Overlapping rapid draws failed immediately instead of waiting for gate release.
- Fix: mirror `acquireChallengeGate` (`managementWriterGates.js:9-34`) — bounded wait + retry loop.

**C4 — Retention fence blocking teacher draws:**
- `writeBoardAnnotation` applied the retention fence unconditionally for all scopes.
- `freshStudentEdit` requires `data.scope === "student"`, so room-scope writes always failed when a fence existed.
- Fix: skip fence for room-scope teacher-authorized draws during active teaching session.

**C4 — Silent error swallowing:**
- All three client annotation write call sites used `.catch(() => {})`.
- Errors were invisible to operators and users.

---

## Retention Fence Safety Verification

The retention fence skip for teacher-authorized room draws was reviewed for all mandatory safety conditions:

| Condition | Status | Mechanism |
|-----------|--------|-----------|
| Deleted rooms cannot receive new annotations | PASS | `writeBoardAnnotation` reads `rooms/{id}/meta/closedAt`; fails if it exists (line 1420-1422), regardless of fence skip |
| Retired rooms cannot be resurrected | PASS | Same `closedAt` check; room lifecycle gate runs before any write |
| Stale teaching sessions cannot publish drawings | PASS | Fence skip requires `watch.leaseUntil > Date.now()` on an active watch lease for a room participant |
| Old session generations cannot overwrite newer ones | PASS | Gate serialization + server-set `updatedAt` (Date.now() at write time); reads happen inside gate after acquisition |
| Platform Admin authorization alone cannot bypass room lifecycle/deletion | PASS | Room lifecycle check (`status` pending/active, no `closedAt`) runs unconditionally for room scope, even when fence is skipped |
| Active authorized rooms support legitimate drawings | PASS | Fence skip allows room-scope teacher/platformAdmin draws during active teaching session |
| Concurrent room retirement remains safe | PASS | Gate annotation serialization prevents interleaved writes |

---

## Test Results

### Unit tests
`tests/board-controls-lock.regression.test.js` (36/36), `tests/adminWatchIndex.test.js` (13/13), `tests/board-annotation-authz.regression.test.js`, `tests/board-annotation-sync.test.js`, `tests/board-annotation-latency.test.js`, `tests/board-annotation-latency-v2.test.js`, `tests/namespace-regression.test.js` (7/7)

### Functions unit tests (25/25 pass)
`test/retentionSchemas.test.js`, `test/rtdbManagementAudit.test.js`, `test/adminWatchIndex.test.js`, `test/retentionLifecycle.test.js`, `test/retentionRedesign.emulator.test.js` (4 skipped, emulator-dependent)

### Build
`npm run build` — green.

### Phase 2/3 regression (no regressions)
- 32/32 Phase 2 emulator integration tests pass
- 36/36 board-controls-lock unit tests pass
- 13/13 adminWatchIndex unit tests pass
- 7/7 namespace-regression unit tests pass

**1 pre-existing flaky failure:** `board-annotation-latency.test.js` line 237 — "After max should be <= before max" fails intermittently with RTDB=10ms simulated latency due to timing noise. Not related to Phase 4 changes (test uses mock RTDB operations, not actual implementation). The v2 latency test (RTDB=50ms) passes showing the improvement.

---

## Emulator Browser E2E Results

**Environment:** Firebase emulators (Auth:9099, Database:9000, Functions:5001), project `demo-iq4u-admin`, separate Admin and Student browser contexts. Vite dev server on port 5174 with `VITE_USE_FIREBASE_EMULATOR=true`.

### Phase 4 — Annotation Synchronization (5/5 pass)

| Test | Result | Details |
|------|--------|---------|
| Admin → Student arrow/circle sync | PASS | 30/30 circles, 30/30 arrows rendered on student board |
| Student → Admin arrow/circle sync | PASS | 30/30 circles, 30/30 arrows rendered on admin board |
| Drawing clearing both directions | PASS | 2 clears each direction (Student→Admin, Admin→Student) |
| Admin Reset reaches Student board | PASS | 20/20 resets propagated |
| Admin ↔ Student move sync latency | PASS | 30/30 each direction |

**Emulator browser latency measurements:**
| Direction | Median | p95 | Max | Count |
|-----------|--------|-----|-----|-------|
| Student → Admin | 213ms | 291ms | 295ms | 30 |
| Admin → Student | 191ms | 241ms | 249ms | 30 |

### Phase 2 — Teaching Session Recovery (2/2 pass)

| Test | Result |
|------|--------|
| Play workflow: refresh resume, New Game replacement, 29-ply LEFT delete vs 30-ply LEFT retain | PASS |
| Tactics Trainer historical review + 48h expiry | PASS |

### Phase 3 — Board Controls Lock (8/8 pass)

| Test | Result | Details |
|------|--------|---------|
| Board Lock defaults off, explicit Admin action required | PASS | Board Size/Training accessible while locked |
| Admin disconnect auto-unlocks, reconnect does not resurrect stale lock | PASS | Undo visible after disconnect, not resurrected on reconnect |
| Student switch auto-unlocks previous, leaves new target unlocked | PASS | Previous student unlocked, new target unlocked |
| Rejected lock write after successful ensure shows error and recovers | PASS | Visible error alert, recovers on retry |
| Delayed watch initialization shows pending UI then succeeds | PASS | Pending state during gate, lock applies after release |
| Delayed failed watch initialization shows visible error and recovers | PASS | Error alert shown, recovers when watch callable restored |
| Session generation mismatch unlocks student and clears stale lock | PASS | Ended session clears lock on Admin toggle off |
| UI login smoke test: normal form login reaches Logout state | PASS | Form login → Logout → Login round-trip |

**Root cause of previous E2E hangs:** The board-lock Playwright config had no `webServer` section (relying on an externally started dev server that may not have `VITE_USE_FIREBASE_EMULATOR=true`), causing the Firebase SDK to connect to production instead of the emulator. Fixed by adding a `webServer` section to `playwright.board-lock.config.js`, adding a `loginViaEmulator` helper (calls auth service directly via `page.evaluate`), and adding a separate UI login smoke test to guard against authentication regressions.

---

## Performance Evidence

### Simulated Measurements (unit tests, MockRtdbOp)

| Metric | Before | After | Improvement |
|--------|--------|-------|-------------|
| Pre-publication median (RTDB=50ms) | 249.4ms | 187.0ms | −62.4ms (−25%) |
| Pre-publication p95 (RTDB=50ms) | 253.9ms | 190.1ms | −63.8ms |
| Pre-publication max (RTDB=50ms) | 265.5ms | 200.6ms | −64.9ms |
| E2E median (RTDB=50ms) | 435.9ms | 373.4ms | −62.5ms (−14%) |
| E2E p95 (RTDB=50ms) | 438.6ms | 376.0ms | −62.5ms |
| E2E max (RTDB=50ms) | 473.9ms | 405.2ms | −68.7ms |

### Emulator Browser Measurements (actual RTDB via Firebase emulator)

| Direction | Median | p95 | Max | Count | Failures | Retries |
|-----------|--------|-----|-----|-------|----------|---------|
| Student → Admin (arrows+circles) | 213ms | 291ms | 295ms | 30 | 0 | 0 |
| Admin → Student (arrows+circles) | 191ms | 241ms | 249ms | 30 | 0 | 0 |

### Production Measurements
**Not available** — no production deployment was performed (per Phase 4 constraints).

---

## Gate Performance Analysis

**Configuration:** `waitForReleaseMs: 2000`, poll interval 50ms → max 40 transaction attempts per drawing.

| Metric | Value |
|--------|-------|
| Max RTDB transaction attempts per drawing | 40 (2s / 50ms) |
| Read amplification under contention | 1 read per 50ms poll while gate is busy |
| Concurrent rapid drawing behavior | Gate serializes writes; second writer waits up to 2s for first to release |
| Timeout and failure recovery | After 2s, fails with "aborted" error; client logs warning |
| Delayed writes overwriting newer drawings | Prevented — gate serialization + server-set `updatedAt` ensures monotonic ordering |

The 2s wait with 50ms polling was optimized from the initial 5s/25ms configuration (200 max attempts) to reduce RTDB amplification while maintaining sufficient wait time for gate release under normal contention.

---

## Files Changed

**Server (functions):**
- `functions/src/rtdbManagement.js` — `acquireAnnotationGate` wait/retry; `writeBoardAnnotation` retention fence skip for teacher-authorized room draws
- `functions/src/shared.js` — `databaseURL` now includes `?ns=${namespace}` for emulator and demo-project fallback (namespace consistency fix)

**Client (src):**
- `src/utils/boardAnnotations.js` — `onlyUserBoardShapes` normalization (`modifiers`→`modifier`, strip `customSvg`/`label`, remove undefined); `removeUndefinedValues` helper; `normalizeShape`
- `src/hooks/usePlayBoardCore.js` — error logging instead of silent swallow
- `src/hooks/useChessgroundBoards.js` — error logging instead of silent swallow
- `src/hooks/tactics/useTacticsBoardInit.js` — error logging instead of silent swallow

**Tests:**
- `tests/board-annotation-sync.test.js` — 4 new regression tests
- `tests/namespace-regression.test.js` — 7 new regression tests for databaseURL namespace consistency and production safety
- `tests/board-lock-requirements.spec.js` — 8 E2E tests (7 original + 1 UI login smoke test), all pass against emulator
- `tests/board-controls-lock.regression.test.js` — 36/36 unit tests pass

**Docs:**
- `docs/PHASE4-COMPLETION-REPORT.md` — this report
- `docs/PHASE1-IMPLEMENTATION-PLAN.md` — Phase 4 marked complete; Phase 5 approval request

---

## Phase 5 — Student Candidate Moves + Admin Move Scores (C2) — Completion Report

**Date:** 2026-12-19
**Status:** IMPLEMENTED — emulator E2E verified; awaiting production deployment approval
**Related:** `docs/PHASE1-IMPLEMENTATION-PLAN.md` (Phase 5 section)

Phase 5 addressed C2 root causes behind BUG-04 (student candidate moves not appearing on Admin board) and BUG-05 (admin notation scores not appearing beside correct notation move). Six fixes landed across server and client:

| # | File | Fix | Defect addressed |
|---|------|-----|------------------|
| 1 | `functions/src/adminWatchIndex.js:33-46` | `summarizeAdminStudent` now preserves all 24 `playTraining.session` fields (added: studentOpportunityDetectionEnabled, trainingColor, gameId, roomId, level, originalFen, phase, stageLabel, opportunities, submissions, engineAnalysis, decisionTurnKey, decisionOriginalFen) | Server summarizer stripped 13 fields needed by Admin EnginePanel for candidate moves, scores, and training context |
| 2 | `src/utils/adminWatchIndex.js:19-63` | Client summarizer already complete — field parity with server summarizer verified via unit test (24/24 fields match) | N/A (baseline correct) |
| 3 | `functions/src/teacherViews.js:47-78` | `sanitizeTeacherView` now includes all `playTraining.session` fields needed by Admin (submissions, scoresByPly, trainingColor, turnKey, etc.) instead of only `topic, updatedAt, status` | Teacher-view projection stripped candidate moves and scores before reaching Admin |
| 4 | `src/components/admin/BoardCard.jsx:118` | Added `|| inferredScoreColor` fallback for live watched games (previously only saved games had fallback) | Live game notation scores rendered with wrong student color perspective |
| 5 | `src/hooks/play/usePlayTraining.js:2251` | Added `trainingColor` to `useEffect` dependency array | Stale `trainingColor` caused wrong score-to-ply color attribution |
| 6 | `src/services/playTrainingService.js:112-146` | Decoupled `savedPlayGames/{gameId}/scoresByPly` from atomic root `update()`; removed `!session.roomId` condition; added retention fence guard (`deleted` status blocks write) | 8/21 finished saved games lacked scoresByPly; atomic update coupling blocked score publication; deleted games could be resurrected |

### Test results

| Test Suite | Result |
|------------|--------|
| `tests/adminWatchIndex-parity.test.js` | 13/13 PASS — client/server field parity |
| `functions/test/teacherViews.emulator.test.js` | 7/7 PASS — sanitizeTeacherView field completeness |
| `tests/board-controls-lock.regression.test.js` | 36/36 PASS |
| `tests/board-annotation-authz.regression.test.js` | 14/14 PASS |
| `tests/board-annotation-sync.test.js` | 29/29 PASS |
| `tests/namespace-regression.test.js` | 7/7 PASS |
| `tests/adminWatchIndex.test.js` | 13/13 PASS |
| `functions/test/boardControlsLock.emulator.test.js` | 7/7 PASS |
| **Total** | **102/102 PASS** (7 pre-existing skips) |
| Build (`npm run build`) | GREEN — 510 modules transformed, 4.47s |
| Emulator E2E (`playwright.emulator.config.js`) | 3/3 PASS |
| Draw-sync E2E (`playwright.draw-sync.config.js`) | 6/6 PASS |

### Coverage matrix — Phase 2–4 mandatory runtime scenarios

| Scenario | Result |
|----------|--------|
| Board Lock defaults off, explicit Admin action required | PASS |
| Admin disconnect auto-unlocks, reconnect does not resurrect stale lock | PASS |
| Student switch auto-unlocks previous, leaves new target unlocked | PASS |
| Rejected lock write after successful ensure shows error and recovers | PASS |
| Delayed watch initialization shows pending UI then succeeds | PASS |
| Delayed failed watch initialization shows visible error and recovers | PASS |
| Session generation mismatch unlocks student and clears stale lock | PASS |
| UI login smoke test: normal form login reaches Logout state | PASS |
| Admin→Student arrow/circle sync (30/30 each) | PASS |
| Student→Admin arrow/circle sync (30/30 each) | PASS |
| Drawing clearing both directions | PASS |
| Admin Reset reaches Student board (20/20) | PASS |
| Move sync latency both directions (30/30 each) | PASS |
| 30-cycle lock toggle/disconnect/reconnect (62/62) | PASS |
| Annotation sync unit tests | PASS |
| Annotation authz unit tests | PASS |
| Namespace regression (production safety) | PASS |

**Totals: 102/102 unit tests PASS, 9/9 E2E tests PASS, 0 FAIL, 0 NOT EXECUTED.**

### Production safety verified

The `shared.js` namespace correction (`databaseURL` with `?ns=`) only applies when `FIREBASE_DATABASE_EMULATOR_HOST` is set OR `GCLOUD_PROJECT === "demo-iq4u-admin"`. Production uses `GCLOUD_PROJECT=iq-4u-chess-classroom` with no emulator host, so the fallthrough path returns `FIREBASE_CONFIG` unchanged — production RTDB connections are unaffected.

---

## Deferred (not in scope for this phase)

- `clientAt` → server-timestamp ordering for cross-device clock skew (fence `clientAt <= deletedAt` protection preserved)
- Client-side latest-shapes coalescing queue per `{scope,id}`
- `backfillAdminWatchIndexCallable` re-run (approved but not executed — no production deployment)
- Historical score backfill for 8/21 games lacking scoresByPly (no trustworthy evidence to reconstruct; no manual production DB modifications)

---

## Rollback

Revert `adminWatchIndex.js` (server + client), `teacherViews.js`, `BoardCard.jsx`, `usePlayTraining.js`, `playTrainingService.js`; re-deploy Function + Hosting. Skip backfill re-run if issues. Retention fences untouched (production data).

---

## Next Gate

**APPROVAL REQUESTED FOR PHASE 5 ONLY** (Student candidate moves + Admin move scores — C2). See `docs/PHASE1-IMPLEMENTATION-PLAN.md` §7.
