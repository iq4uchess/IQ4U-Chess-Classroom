Module: Tests
Document: Permanent Regression Registry
Version: 1.5
Last Updated: 2026-12-30
Last Verified: 2026-12-30 (Node v22.23.4 full combined Phase 6 run phase6-2026-12-30T11-36-39.800Z-2616 — 11 groups green, 0 failed, 0 skipped; 15/15 pillars green; final pre-deploy suite rtdbManualCleanupFinal.emulator.test.js 3/3 (actual deletion 100=1.79s, 500=3.49s, 1000=3.77s, 5000=11.74s, 10000=22.60s, missing/dup queue, live mid-flight emergency switch); manual-cleanup-concurrency-e2e.spec.js 1/1 (11.3s))
Verified Against: Phase 6 runner, authenticated browser E2E, isolated Auth/RTDB/Functions emulators, and current tests
Lifecycle: Current
Priority: 1
Related Documents: OVERVIEW.md, PLAYWRIGHT.md, ../AI/PHASE6-REGRESSION-GUARDRAILS.md, ../AI/AI-WORKFLOW.md, ../firebase/SCHEMA.md
Owner: Shared AI Workflow

# Permanent Regression Registry

The one full regression command is `npm run test:regressions:phase6`. It runs on
Node 22 and never targets production. A file listed here must remain discoverable
by the command or be explicitly reported **SKIPPED** with the reason.

## Fifteen acceptance pillars

| # | Acceptance area | Primary tests | Required runtime |
|---:|---|---|---|
| 1 | Shared client/server schema consistency | `tests/adminWatchIndex-parity.test.js`, Functions `adminWatchIndex.test.js`, retention schema tests | Node 22 |
| 2 | Admin Watch Index projection parity and saved-game review selection | `tests/adminWatchIndex-parity.test.js`, Functions `adminWatchIndex.test.js`, no-refresh finished-game selector, delayed/mismatched summary FEN, rapid saved-game switching (no cross-game contamination), LEFT boundary browser E2E, live Tactics `puzzleStats` isolation, and Admin Tactics reader boundary | Node 22 + isolated emulator/browser |
| 3 | Teacher View field preservation | `functions/test/teacherViews.emulator.test.js`, Admin browser projection assertions | Node 22 + isolated emulator |
| 4 | Teaching session ownership and recovery | `teachingSessions.emulator.test.js`, `localGameSessions.emulator.test.js`, `takeoverLifecycleFaults.emulator.test.js`, `play-lifecycle-takeover-fix.spec.js`, `mobile-takeover-e2e.spec.js`, `takeover-30-cycles.spec.js`, authorization consistency suite | Node 22 + Auth/RTDB/Functions emulator + browser |
| 5 | Board Lock default/automatic release | `tests/board-controls-lock.regression.test.js`, `boardControlsLock.emulator.test.js`, emulator E2E Board Lock test | Node 22 + isolated emulator/browser |
| 6 | Bidirectional annotation synchronization | `tests/board-annotation-sync.test.js`, `board-annotation-authz.regression.test.js`, `draw-sync-e2e.spec.js`, Rules test | Node 22 + isolated emulator/browser |
| 7 | Candidate publication/removal | `emulator-e2e.spec.js` candidate test (30 add/remove operations) | Auth/RTDB/Functions emulator + browser |
| 8 | Opportunity Detection ON/OFF isolation | candidate and online-room tests in `emulator-e2e.spec.js` | Auth/RTDB/Functions emulator + browser |
| 9 | Student Decision and notation score alignment | exact-best, Black perspective, Be3â†’h3, Finished/LEFT E2E; score annotation/unit tests | Node 22 + browser emulator |
| 10 | Local/online scoring consistency | local exact-best and online-room score E2E; score mirror/decision unit tests | Node 22 + browser emulator |
| 11 | History persistence through 100 plies | `emulator-e2e.spec.js` history test covers 12,13,14,15,29,30,31,54,100 and refresh/reconnect/resume; browser LEFT lifecycle repeats every requested threshold | Auth/RTDB/Functions emulator + browser |
| 12 | Retention lifecycle/deletion safeguards | all `rtdbRetention`, `rtdbManagement`, `rtdbManualCleanup`, `localGameSessions`, and `retentionRedesign` emulator tests; `functions/test/rtdbManualCleanup.test.js`; `tests/manual-cleanup-e2e.spec.js`; browser LEFT at 12/13/14/15/29/30/31/54/100 with canonical record, index, fence, ownership and expiry-queue checks; resign/draw room results; >25-owner finished-review, orphan queue, emergency switch, concurrent admin lease, interruption/resume, 6 age thresholds (1/5/12/24/48/72h), and 100–10,000-record perf workloads | Node 22 + Auth/RTDB/Functions emulator + authenticated browser |
| 13 | Authorization and RTDB Rules | authorization, authorization consistency, lesson permission, Board Lock, room, annotation and `.rules` emulator tests | Node 22 + Auth/RTDB/Functions emulator |
| 14 | Release candidate/source integrity | `scripts/check-phase6-integrity.mjs`; temporary production build | Node 22; clean pinned candidate required for release |
| 15 | Cross-feature dependency/change-impact checks | registry contract test, full Phase 6 runner, architecture/schema maps | Node 22 |

## Phase 1 plan pillar crosswalk

| Phase 1 prevention pillar | Phase 6 enforcement |
|---|---|
| 1 Feature Dependency Map | `docs/ARCHITECTURE.md` dependency map and change-impact matrix |
| 2 RTDB Path Ownership Registry | `docs/firebase/SCHEMA.md` owner/reader/writer/cleanup table |
| 3 Reader/Writer/Cleanup Matrix | `docs/firebase/SCHEMA.md` dual-writer and lifecycle matrix |
| 4 Live Session vs Historical Review Separation | score mirror/retention tests plus protected-feature entry |
| 5 Shared Projection Field Allowlist | client/server parity and Teacher View tests |
| 6 Retention Eligibility/Protected Active Session Fields | Wave 4 + retention races + local-session tests |
| 7 Callable and Rules Compatibility | authenticated authorization/Rules emulator cases |
| 8 Cross-Module Regression Tests | single runner and unit/emulator/browser groups |
| 9 Authenticated Browser E2E | isolated Student/Admin, Board Lock, annotations, Training and history specs |
| 10 Release Candidate Integrity | source-SHA/clean-tree readiness gate; dirty source blocks release |
| 11 Pre-Deployment Compatibility | callable/region/config/integrity checks plus build |
| 12 Post-Deployment Runtime Verification | defined as Phase 7 read-only gate; **SKIPPED** in Phase 6 (no deployment) |
| 13 Missing Function/Asset Detection | local export/build contract now; deployed Functions/Hosting comparison **SKIPPED** to Phase 7 |
| 14 Git Tracking/Source-of-Truth | source cleanliness and release pinning gate; candidate byte comparison requires a clean pinned artifact |
| 15 Silently Rejected Operations | static empty-catch guard on protected mutation files plus visible E2E sync assertions |

## Runner groups and status meaning

The runner has seven command groups:

1. Client and Functions unit regressions.
2. Auth, RTDB, and Functions emulator suites. Production retention deletion is
   disabled; legacy deletion fixtures are limited to the demo emulator.
3. Authenticated Student/Admin Training, scoring, and history E2E on isolated emulators.
4. Authenticated Student/Admin annotation synchronization E2E on a fresh isolated emulator.
5. Authenticated bidirectional annotation clearing E2E on its own fresh emulator.
6. Source/callable/region/release-readiness integrity gate.
7. Vite production build to an isolated ignored directory on the workspace volume.

**PASS** means the mapped suite exited zero and its assertions ran. **FAIL** means
an assertion, build, or gate failed. **SKIPPED** means the test intentionally did
not run due to a documented phase/environment boundary; the runner never converts
a failed command into SKIPPED. The source gate may pass by correctly reporting
release readiness blocked; that does not authorize deployment.

Admin Reset BUG-06 is RESOLVED — Owner-verified in production; permanent automated regression test added (tests/admin-reset-bug06.spec.js).
The production Firebase Bugs suite is never included.
Mobile Take Over (`tests/mobile-takeover-e2e.spec.js`) verifies Android Chrome (`Pixel 5`) Playwright emulation; physical Android device testing remains separate.
Case C (existing server-generated `review-only-game-id` fence on an otherwise active local game) remains intentionally blocked by the authoritative deletion fence (`functions/test/takeoverLifecycleFaults.emulator.test.js`).

## Related Documents

- OVERVIEW.md
- PLAYWRIGHT.md
- ../AI/PHASE6-REGRESSION-GUARDRAILS.md
- ../AI/AI-WORKFLOW.md
- ../firebase/SCHEMA.md
