# Codex to Kilo Code Handover

## Phase 5A addendum — Score persistence and retention integrity

Status: implemented and verified only in isolated Firebase emulators and an
out-of-worktree build. No production deployment or RTDB/database mutation
occurred.

- Canonical score normalization is implemented in
  `functions/src/retentionLifecycle.js`.
- Server-authoritative score publication and integrity metadata are implemented
  in `functions/src/localGameSessions.js::saveFinalGameScores`.
- Client canonical archive writes are routed through
  `saveFinalGameScoresCallable`; direct canonical `scoresByPly`,
  `trainingColor`, and retention metadata writes are denied by
  `database.rules.json`.
- LEFT thresholds remain 29 immediate-delete and 30+ compact retained.
- Completion and LEFT expiry anchors are not advanced by late scores.
- Historical v2 mismatches are not automatically repaired.
- Remaining production recovery is a separate read-only dry-run/approval step.

Validation:
- 108/108 focused unit tests.
- 21/21 retention emulator tests; 7/7 wave4–6 emulator tests.
- 3/3 authenticated Playwright emulator workflows.
- 510-module production build passed.

Minimum future deployment scope:
1. Deploy updated `database.rules.json`.
2. Deploy only the affected Cloud Functions and Hosting bundle.
3. Perform no backfill or cleanup in the first deployment.
4. Run emulator/production read-only verification before historical recovery.

## Latest candidate update — Play/Tactics Retention Redesign, Tactics Review & Board Controls Lock (December 18, 2026)

- **Status:** Implemented, synchronized into `release-artifacts/full-app-candidate-20261205-clean`, built (`npm run build`), manifest-verified, and verified locally against isolated unit, Firebase Auth/RTDB/Functions Emulator (`demo-iq4u-admin`), and Playwright Chromium emulator E2E suites. **No production deployment, RTDB write, cleanup, or backfill executed.**
- **Board Controls Lock Security & Auto-Unlock:** `database.rules.json` locks `boardControlsLocks` (`.write: false`, root read `teacher`/`platformAdmin`, `$uid` read `$uid`/`teacher`/`platformAdmin`) plus least-privilege `.write: false` read-only metadata leaves on `studentTeachingControl/$studentUid/{status,activeSessionId,generation,primaryTeacherUid}` and `authorization/teacherStudentPairs/$teacherUid/$studentUid/{assignment/active,watch}`. New callable `setTeacherWatchCallable` manages watch leases; `removeEmptyPresenceAfterDisconnect` releases disconnected Admin locks server-side; `useRealtimeBoardControlsLock` auto-unlocks locally on disconnect, student switch/deselect, session end, or watch-lease expiry while keeping Training Panel and Board Size controls accessible.
- **Play 30-Ply / Compact Review & Tactics Trainer Admin Review (Option B):** `finalizePreviousPlayGameCallable` enforces immediate `<30` verified legal ply `LEFT` physical deletion (independent of `RTDB_RETENTION_DELETE_ENABLED`) and v2 compact review storage (`savedPlayGames`) for `>=30`-ply `LEFT` or completed games (any ply count). `recordTacticsReviewCallable` writes 48h `users/{uid}/tacticsReview/{attemptId}` + `adminWatchIndex/tacticsReviews/{uid}/{attemptId}` for Admin selector/replay (`WatchSelector`, `BoardCard`, `useAdminWatch`), hiding expired entries immediately via `src/utils/reviewExpiryFilter.js` while preserving permanent `profiles/{uid}/puzzleStats` and `users/{uid}/progress`.
- **Region & Retention Policy Audit:** All 78 deployed Cloud Functions run in `asia-southeast1` (`src/services/firebase.js` emulator default updated from `us-central1` to `asia-southeast1`). Approved policies preserved (`assignmentAudit` 48h, `sessionAudit` 48h, `roomAudit`/`accountLifecycleReceipts` 48h, security audits 90d, `playInvites`/`challenges` 5m pending + immediate terminal deletion, unused `adminMatch` 24h).
- **Targeted Production Deployment Scope (Explicit Named Functions Only — Awaiting Approval):** Deploy `database` (`database.rules.json`), `hosting` (`dist/`), and the 63 affected exported Functions in `asia-southeast1` (4 new: `finalizePreviousPlayGameCallable`, `saveFinalGameScoresCallable`, `recordTacticsReviewCallable`, `setTeacherWatchCallable`; plus 59 updated Functions; never use unrestricted `firebase deploy` or `firebase deploy --only functions`).

## Latest approved release — Admin student sync (December 5, 2026)

- The owner approved a targeted production Hosting deployment from `release-artifacts/full-app-candidate-20261205-clean`.
- Hosting deployment completed for `iq-4u-chess-classroom`; the latest live entry bundle is `assets/index-cTp8sdqC.js` and the site returned HTTP 200. Admin and Play-training chunks also returned HTTP 200. `VITE_FUNCTIONS_REGION=asia-southeast1` is embedded in the entry bundle.
- Admin retains the compact opportunity/submission context with the correct student/game/turn-start FEN, filters sessions to the watched game's ID, and evaluates at the captured turn-start FEN. Student history subscribes before a `gameId` is available and switches to canonical history with the prior listener unsubscribed.
- Play-training mirror writes now coalesce per student: one write is active, queued intermediate snapshots are replaced by the latest complete session, and submitted moves are not delayed behind engine progress.
- Focused regressions: 5/5 passed. Candidate build: 510 modules passed. SHA-256 release manifest: 763 entries, all verified.
- This was Hosting-only. No Functions or Security Rules were deployed; scoring formulas and Teacher–Student authorization were not changed. Automatic retention deletion remains disabled, and no production backfill ran.
- Live HTTP/bundle verification passed. Interactive Admin verification remains pending because Windows Computer Use access to the available Edge/Firefox sessions was denied; no production test records were written.

**Repository:** <RECOVERY_WORKSPACE_ROOT>
**Prepared:** December 5, 2026 (Asia/Kolkata)

## Completed release — Teacher Lesson Access Permissions (December 8, 2026)

- Candidate: `release-artifacts/full-app-candidate-20261205-clean` (authoritative release candidate, NOT the dirty working-tree root).
- Deployed callable `setTeacherLessonPermissionsCallable` (asia-southeast1) to production — Successful create operation.
- Frontend enforcement deployed to Hosting — release complete at https://iq-4u-chess-classroom.web.app
- Security Rules `lessonPermissions` leaf rule deployed to `database.rules.json` — released successfully.
- Audit retention: `lessonPermissionAudit` (90 days) and `operationReceipts` (48 hours) added to `RETENTION_CATEGORIES` in `functions/src/rtdbRetention.js` — both processed through the expiry queue scheduler at `authorization/lessonPermissionAudit/{targetUid}/{eventKey}` and `authorization/roleOperations/{callerUid}/{sha256(operationId)}`.
- All 59 unit tests pass; all 10 emulator tests pass (authorization + security rules); frontend build passes.
- SHA-256 release manifest regenerated: 783 entries, all verified.
- RTDB_RETENTION_DELETE_ENABLED=true confirmed active on cleanuprtdbretentionscheduled (asia-southeast1).
- Hotfix: `VITE_FUNCTIONS_REGION=asia-southeast1` added via `.env.production`; Hosting redeployed to resolve `Uncaught Error: Set VITE_FUNCTIONS_REGION after verifying the deployed Realtime Database region.` Entry bundle: `assets/index-DCv95MQG.js`.

**Deployed functions:**
- `setTeacherLessonPermissionsCallable` (asia-southeast1) — NEW, created
- `listAuthorizationAccountsCallable` (asia-southeast1) — UPDATED (lessonPermissions + lessonPermissionRevision fields)
- `setTrustedRoleCallable` (asia-southeast1) — UPDATED (clears lessonPermissions on teacher revoke)
- `cleanupRtdbRetentionScheduled` (asia-southeast1) — UPDATED (indirectly affected via audit retention change from rtdbManagementAudit.js)

**Deployment commands executed:**
```bash
firebase deploy --only functions:setTeacherLessonPermissionsCallable,functions:listAuthorizationAccountsCallable,functions:setTrustedRoleCallable,functions:cleanupRtdbRetentionScheduled --project iq-4u-chess-classroom
firebase deploy --only database --project iq-4u-chess-classroom
firebase deploy --only hosting --project iq-4u-chess-classroom
```

**Repository:** <RECOVERY_WORKSPACE_ROOT>
**Prepared:** December 8, 2026 (Asia/Kolkata)

**Rollout status:** Enforcement-active. Teachers are denied lesson access by default until Platform Admin manually configures permissions via `/authorization-admin`. No automatic grants. No production permission assignments made.

## Read this first

This handover describes the isolated release candidate and recorded verification. The latest owner approval is limited to the targeted Admin-sync Hosting release recorded above; it does not authorize Functions, Rules, or backfill operations. Distinguish:

1. Production, where retention code is not deployed and no backfill writes have occurred.
2. The extensively dirty original repository root, which must be preserved.
3. The latest reviewed isolated candidate at release-artifacts/full-app-candidate-20261205-clean.

The approved policy below supersedes prior archive requirements. The one-time historical cleanup is complete and must not be repeated. Do not reset, clean, stage, commit, overwrite, or rebuild root dist. Use the isolated candidate for candidate verification and packaging.

## 1. Project context and environment

IQ4U Academy is a chess teaching institute. The project is a React 19 single-page application built with Vite, Firebase Authentication and Realtime Database, Firebase Cloud Functions, and Firebase Hosting. Chess functionality uses chess.js, Chessground, Stockfish JS/WASM, and Maia ONNX. The application includes classroom lessons, tactics, Play/Training, online rooms and voice, Teacher/Admin panels, AI Match Lab, opportunity detection, assessments, and student progress.

- Repository: <RECOVERY_WORKSPACE_ROOT>
- Firebase project: iq-4u-chess-classroom
- RTDB instance: iq-4u-chess-classroom-default-rtdb
- Functions region: asia-southeast1
- Candidate emulator project: demo-iq4u-admin; Auth 127.0.0.1:9099, RTDB 127.0.0.1:9000, Functions 127.0.0.1:5001.
- Candidate Functions runtime: Node 22. Isolated local Node: <RECOVERY_WORKSPACE_ROOT>\tmp\node-v22.23.5-win-x64\node.exe (22.23.5). Java 21: C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot.
- Windows Application Control blocked native Rollup. Candidate uses @rollup/wasm-node; do not bypass security controls.
- firebase.json sets Node 22; .firebaserc defaults to production. Always specify --project. Keep RTDB_RETENTION_DELETE_ENABLED unset or false. Candidate defaults deletion to disabled.

Repository bootstrap: read AGENTS.md, docs/AI/AI-RULES.md, then docs/README.md and docs/AI/AI-WORKFLOW.md. Before code changes read relevant module README/architecture and Firebase docs. Rules include preserving diagnostics/test selectors and locked regions, never adding credentials, locks fail-open, UI gating is not authorization, and no code edits during a documentation-only task. This user request authorizes only this handover document.

## 2. Complete approved retention decisions

This reproduces the full approved policy supplied in IQ4U_Approved_Retention_Implementation.txt. It is authoritative; older permanent gameplay archive requirements are superseded.

### Decision 1 — Local and AI games

Retain the following for 48 hours after game completion: moves and positions; move history; saved games; individual move evaluations; Winning Accuracy; Search Accuracy; Decision Making Quality; training scores and summaries; overall gameplay performance statistics; best moves, mistakes and blunder counts. Teachers must be able to open and review games when students are offline. Use one canonical game record wherever practical and eliminate unnecessary full-game duplication among /users/{uid}/playTraining/localGames, /liveBoards/{uid}/savedPlayGames, /liveBoards/{uid}/savedPlay, and /liveBoards/{uid}/moveHistory. Do not retain permanent gameplay statistics, permanent per-move records, or permanent gameplay archives. Preserve scoring formulas and training functionality.

### Decision 2 — Online games

Apply the same 48-hour post-completion validity to Student vs Student, Student vs Teacher, and Admin-generated matches. Retain online move history, training scores/statistics, room configuration, participant information, final result, and final clock state for offline Teacher review. After expiry, delete the complete eligible /rooms/{roomId} and associated obsolete references. Protect active games. Do not retain permanent online gameplay archives.

### Decision 3 — Board annotations

Delete arrows, circles, highlights, and other shared annotations at /boardAnnotations/students/{uid} and /boardAnnotations/rooms/{roomId} when the corresponding teaching or board interaction session ends. Do not retain annotation history. A delayed cleanup from an older session must not delete annotations belonging to a newly started session.

### Decision 4 — Teacher control locks

Release and delete /undoLocks/{uid}, /answerLocks/{uid}, and /boardControlsLocks/{uid} when the corresponding teaching session ends. Missing lock records mean unlocked. Do not delete active or newer-session locks. Temporary network disconnection alone must not terminate an active teaching session.

### Decision 5 — Invitations and challenges

For /playInvites, /challenges, /playInviteAccounts, and /activePlayInvites: pending records expire after 5 minutes and cannot be accepted after expiry; accepted records are deleted after successful room creation and invitation dependencies are no longer required; rejected and cancelled records are deleted immediately after safe processing; expired records and obsolete references are removed. Retain no invitation or challenge history.

### Decision 6 — Presence

At /presence/{uid}, heartbeat every 30 seconds instead of 15 seconds; stale presence validity is 90 seconds. Delete presence on logout or confirmed disconnection only when no other active connection exists. Retain no online/offline history; avoid unnecessary profile duplication; closing one browser tab must not remove another tab's presence. Expected periodic heartbeat writes reduce from 240 to 120 per hour per continuously connected heartbeat stream, excluding initial and lifecycle writes.

### Decision 7 — Voice call data

At /rooms/{roomId}/voiceCall, delete signaling data when the call ends, rejected requests immediately, cancelled requests immediately, and unanswered requests after 60 seconds. Retain no call history. Preserve WebRTC functionality.

### Decision 8 — Game requests

At /rooms/{roomId}/requests, including gameResult, delete undo/draw/rematch requests after processing, game-result requests after the authoritative result is persisted, cancelled requests immediately, and unanswered requests after 60 seconds. Retain no request history. Actual game results and moves remain for 48 hours.

### Decision 9 — Live-board data

Keep /liveBoards/{uid} limited to current FEN, page/session information, live training-score mirror, and necessary monitoring state. Clear live-only fields and processed Teacher requests when the session ends; avoid duplicate full histories. Protect canonical saved games for 48-hour offline review. A temporary disconnect is not automatic session termination. Never delete saved games when clearing live-only fields.

### Decision 10 — Unfinished and abandoned games

Protect active games. Unfinished games expire 48 hours after last verified gameplay activity. Resume is valid during that period and refreshes activity-based validity; after expiry, resume is denied. Scheduled cleanup removes expired abandoned games with scores/statistics and obsolete references. Preserve offline review during the validity period.

### Decision 11 — Admin Watch Index

/adminWatchIndex/students/{uid} exists only while required for live monitoring. /adminWatchIndex/savedGames/{uid}/{gameId} inherits canonical game validity. Remove stale indexes and references. Store compact summaries only, no full-game copies. Keep Teacher Panel listings efficient.

### Decision 12 — Room references, claims, and gates

Remove /userRooms, /roomLinks, /playRoomClaims, /playInvitationClaims, and /managementGates references when dependencies resolve. Remove claims and gates after safe operation completion. Protect failed or unresolved operations until recovery completes. Do not retain unnecessary operational history.

### Decision 13 — Authorization and management

Roles, account status, permissions, and security-enforcement records are permanent. Active teaching sessions remain until termination. Completed administrative receipts and completed management-operation history expire after 48 hours. Role-change/account-security audit history expires after 90 days. Failed or unresolved operations remain protected until recovery. Preserve authorization, revocation, idempotency, and recovery guarantees; distinguish disposable audit history from enforcement state.

### Decision 14 — Permanent student and educational data

Permanently retain accounts, names, email, profiles, lesson completion, assessment results/scores, level progress, puzzle rating, solved/incorrect counts, and required cumulative puzzle statistics. Individual puzzle-attempt history, if present, expires after 48 hours. Relevant paths include /profiles/{uid}, /profiles/{uid}/puzzleStats, and /users/{uid}/progress. Permanent lesson and puzzle statistics are distinct from temporary Play Mode statistics.

### Decision 15 — Lichess credentials

Permanently retain encrypted credentials at /serverSecrets/lichessTokens/{uid}, including after account disconnection. Never automatically delete credentials on disconnect or use them while disconnected. Preserve encryption, authorized server-only access, explicit revocation, and account-security behavior; do not duplicate credentials. Exclude credentials from all automatic cleanup. Locally stored Lichess gameplay history expires after 48 hours.

### Decision 16 — Match links and rooms

Admin-generated match links expire 24 hours after creation. An unused room where nobody joined expires after 24 hours. A joined but unstarted room expires 48 hours after last verified activity. Active games remain protected. Completed games expire 48 hours after completion. Cancelled rooms without gameplay are deleted immediately when safe. Expired links cannot permit new joins and cannot interrupt an active game.

### Decision 17 — Undo, redo, and rematches

Retain actual move history, final result, and final clock state for 48 hours after completion. /rooms/{roomId}/redoStack and temporary room permissions are active-game-only and deleted after game end. Preserve legitimate undo/redo, rematch, and offline review. A rematch must not overwrite a still-reviewable game.

### Decision 18 — Simplify the unfinished retention implementation

Review functions/src/rtdbRetention.js, rtdbLegacyRetention.js, rtdbRetentionCleanup.js, retentionSchemas.js, index.js, database.rules.json, and related frontend, tests, scripts, and config. Review /retentionIndex, /expiryQueue, /retentionFences, /retentionLocks, /retentionRuns, /retentionConfig, /managementDeletedPlayGames, /managementDeletedChallenges, /managementDeletedRoomHistory, and /studentLearningRecords. Do not restore permanent gameplay archives or aggregate gameplay statistics. Remove redundant archive writers, duplicate data, indexes, triggers, tombstones, locks, and metadata only after dependency checks. Preserve permanent data; perform no unauthorized purge. Use one compact expiry queue only if beneficial, one scheduler, and minimum necessary Functions/metadata. Do not weaken security or concurrency.

### Approved timing and safety invariants

Long-validity cleanup runs every two days at 08:00 Asia/Kolkata, anchored December 6, 2026. Use bounded batches with sufficient capacity to avoid backlogs. Logical expiration and physical deletion are distinct; an alternate-day sweep does not delete exactly at 48 hours. Enforce 60-second, 90-second, 5-minute, and 24-hour expiry at relevant use/acceptance boundaries. Prefer lifecycle deletion plus inexpensive fallback processing; do not add a scheduled Function per category. Never back up or archive expired gameplay.

Use conditional transactions for conditional deletion; an atomic multipath update alone is not a conditional delete. Protect active/resumed games, stale clients, concurrent saves, delayed disconnects, multiple tabs, replacement sessions, duplicate cleanup, and newer references. Do not delete mixed parents containing protected data. Preserve gameplay, clocks, voice, undo/redo/rematch, teaching controls, lesson progress, assessments, puzzle statistics, authorization, and Lichess security. Do not broaden Teacher/Admin access.

## 3. Implementation map (isolated candidate)

Paths in this section are relative to release-artifacts/full-app-candidate-20261205-clean unless noted. The original root may differ.

### Backend files and responsibility

| Candidate path | Responsibility |
|---|---|
| functions/src/index.js | Function exports, region/secrets and trigger wiring, including Lichess encryption key configuration. |
| functions/src/rtdbRetention.js | Expiry queue/events, short-expiry boundary handling and bounded scheduled fallback. Scheduler export scheduledRtdbRetentionCleanup uses 0 8 * * *, Asia/Kolkata, region asia-southeast1, max instances 1. |
| functions/src/rtdbRetentionCleanup.js | Eligibility, conditional deletion, complete eligible room/reference cleanup, active/reopened protections. |
| functions/src/retentionSchemas.js | Bounded validators and normalizers for retention records. |
| functions/src/gameplayBackfill.js | Pure bounded and idempotent lifecycle/index/queue planning. |
| functions/scripts/apply-gameplay-backfill.mjs | Local dry-run and explicitly gated production apply. The candidate .firebaseignore excludes scripts from uploaded Functions source. Do not run production apply without separate approval. |
| functions/src/localGameSessions.js | Owner resume/training record, session membership and mutation checks, activity and migration metadata. |
| functions/src/teacherViews.js | RTDB triggers onStudentLiveBoardWritten, onLocalGameSessionRemoved, onSavedPlayGameWritten; compact authorized Teacher view/index and canonical history validation. |
| functions/src/adminWatchIndex.js | Compact live/admin index publication and authorization. |
| functions/src/teachingSessions.js | Teaching session generations and end cleanup for live-only fields, annotations and locks. |
| functions/src/presenceLifecycle.js | Per-connection presence lifecycle and final-connection deletion. |
| functions/src/rooms.js | Room lifecycle, references/claims, requests/results, resume and rematch isolation. |
| functions/src/rtdbManagement.js | Management handlers, saved-game listing, Teacher/Admin flows. |
| functions/src/rtdbManagementAudit.js | Bounded cleanup for 48h receipts/management data and 90d security audits. |
| functions/src/managementWriterGates.js | Operation idempotency and in-flight gates; preserve if needed for recovery. |
| functions/src/localGameMutationLock.js | Canonical game concurrency/conflict protection. |
| functions/src/roles.js and shared.js | Authorization and shared database validation/helpers. |
| functions/src/matchLab.js | AI Match Lab and encrypted server-side Lichess credentials. Disconnect retains ciphertext; use requires authorized connected state. |
| functions/src/accountLifecycle.js and assignments.js | Account/assignment lifecycle; permanent education data must remain protected. |

Candidate excludes rtdbLegacyRetention.js. It still has references to retentionFences, localGameMutationLock/retentionLocks, retentionRuns/control and scan cursor, expiryQueue, managementGates, and selected tombstones. Tombstones at /managementDeletedPlayGames, /managementDeletedChallenges, and /managementDeletedRoomHistory protect against stale recreation/conflicts in management/room/teacher flows. Do not remove them without proving a safe replacement. No permanent gameplay archive writer is restored. Inspect the complete candidate database.rules.json before release; it contains protected retention paths and expiresAt/roomId indexes.

### Frontend, canonical game record, and Teacher review

- src/services/firebase.js: Firebase writes/readers and game persistence/resume. /users/{uid}/playTraining/localGames/{gameId} is owner resume/training state. /liveBoards/{uid}/savedPlayGames/{gameId} holds canonical full review history once verified. The local record retains meta.reviewGamePath and drops duplicate gameState.moveHistory only after history comparison. /liveBoards/{uid}/savedPlay remains compatibility/resume snapshot. /liveBoards/{uid}/moveHistory is read-only compatibility for legacy active sessions, not the new archive.
- functions/src/rtdbManagement.js and teacherViews.js: Teacher listing/authorization and compact view publication; full record remains available for authorized offline review during retention.
- src/utils/adminWatchIndex.js, src/services/adminRealtime.js, src/pages/admin.jsx, src/components/admin/**: compact monitoring and Teacher/Admin panel.
- src/services/playPresenceService.js: heartbeat and presence listeners, per-tab model.
- src/pages/play.jsx, src/pages/playOnline.jsx, src/hooks/play/**, src/services/playVoiceService.js, src/services/playClockService.js and room services: Play routes, room, clock, voice and session behavior.
- src/hooks/play/usePlayTraining.js, src/services/playTrainingService.js, src/services/playTrainingEvaluationService.js, src/utils/playTrainingSession.js, src/utils/playTrainingWorkflow.js: training and scoring; preserve existing formulas.
- src/services/rtdbManagementClient.js, adminHistoryNormalization.js, adminHistoryWorker.js: management and history presentation.
- src/services/adminMatchService.js, opportunityAnalysisClient.js, opportunityAnalysisWorker.js, opportunityRuleEngine.js, src/utils/opportunityRules/**, src/utils/opportunityScoring.js: Match Lab and opportunity features.

Candidate frontend root includes package.json/lock, firebase.json, .firebaserc, .firebaseignore, database.rules.json, Functions package/lock, scripts, public and src. Prebuild runs scripts/copy-engine.js and scripts/generate-lesson-manifest.mjs. Candidate includes required Stockfish JS/WASM/NNUE, Maia model, lessons/translations, licenses/source notices, and deployment config. It excludes public/books/** because current runtime does not request an opening-book file. Actual Edge runtime used createPlayOpeningAdapter at Level 3 and returned UCI e2e3; Stockfish worker JS/WASM served HTTP 200, with zero /books/ requests. Current Levels 3–10 use Stockfish for the first five AI moves; Levels 0–2 use Maia.

## 4. Implementation status, verification, and defects

The candidate RELEASE-REVIEW.md marks all 18 local implementation decisions implemented. This does not mean deployed or production-verified. Actual Scheduler delivery and authenticated external Lichess integration/reconnect remain pending.

### Recorded test results

| Suite/check | Actual recorded result |
|---|---|
| functions/test/rtdbRetention.test.js | 39/39 pass |
| functions/test/gameplayBackfill.test.js | 5/5 pass |
| functions/test/rtdbManagementAudit.test.js | 1/1 pass |
| functions/test/gameplayBackfill.null-safety.test.js (new) | 7/7 pass — planner null-safety, nested null rejection, timestamp guards, no-delete paths, apply idempotence |
| Retention emulator direct-handler/scheduler-handler cases | 14/14 pass in three sequential batches. Not actual Cloud Scheduler delivery. |
| Actual RTDB trigger delivery | 3/3 pass: room link, compact Admin Watch publication, final-tab presence disconnect. |
| localGameSessions.emulator.test.js | 4/4 pass |
| authorization.emulator.test.js | 9/9 pass |
| Management emulator isolated batches | 15/15 plus schema/read-boundary 4/4 pass. An initial combined Functions run hit 45-second wrapper timeout and V8 OOM; isolated Auth+RTDB batches passed. |
| Security Rules emulator | 1/1 pass |
| Opportunity suite | 24/24 pass (3 prior discrepancies resolved 2026-12-05; chess logic unchanged). |
| Frontend build/audit | Pass, zero findings; Vite 7.3.8, 506 modules, dist 233 files / 147,876,987 bytes. |
| Functions production dependency install/audit | Pass, zero findings. |
| Backfill dry-run | Pass for one inactive legacy record/queue entry; production apply without both authorization gates refused before Firebase initialization. No production writes. |
| Opening runtime | Pass: Edge used candidate Stockfish and returned e2e3, worker JS/WASM HTTP 200, no book request. |
| Actual Cloud Scheduler event delivery | Pending external controlled rollout. |
| Authenticated Lichess integration/reconnect | Pending external controlled rollout. |

Commands recorded for candidate-only runs (PowerShell):

~~~powershell
$node22 = '<RECOVERY_WORKSPACE_ROOT>\tmp\node-v22.23.5-win-x64\node.exe'
$env:Path = "$(Split-Path $node22);$env:Path"
npm ci
npm audit
npm run build
Push-Location functions
npm ci --omit=dev
npm audit --omit=dev
node --test test/rtdbRetention.test.js test/gameplayBackfill.test.js test/rtdbManagementAudit.test.js
npm run test:retention:emulator
npm run test:rtdb-management:emulator
Pop-Location
~~~

Run only in the isolated candidate. Retention runners are functions/scripts/run-retention-emulator-suite.mjs and run-retention-emulator-tests.mjs; they support RETENTION_EMULATORS and RETENTION_TEST_NAME_PATTERN (inspect current source for syntax). Target demo-iq4u-admin only, run sequential small batches, and keep RTDB_RETENTION_DELETE_ENABLED=false. Include Functions emulator for actual trigger-delivery tests; management tests passed isolated without Functions to avoid memory exhaustion.

### Three Opportunity detection decisions — RESOLVED (2026-12-05)

All three cases reviewed and approved by the project owner. Test assertions in `tests/opportunity-rule-engine.test.js` updated accordingly; production chess logic unchanged.

1. **Material in Danger / safe-square** (`r6k/8/8/8/8/8/Q7/4K3 w - - 0 1`)
   - Approved: Qd5 is the representative move; Qb2+ is an accepted alternative; both validate CORRECT.
   - Test updated to verify representative selection and accepted alternatives separately.

2. **Development / pawn-unlocks-slider** (`rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1`)
   - Approved: e3 is the selected Priority 1 opportunity; Nf3 validates RANDOM_INCORRECT.
   - Test expectation updated from Nf3 to e3.

3. **Development / pawn promotion** (`k7/4P3/8/8/8/8/8/K7 w - - 0 1`)
   - Approved: Promotions excluded from Development; no opportunity expected.
   - Test assertion updated.

**Verification**: `tests/opportunity-rule-engine.test.js` now passes 24/24. The previous 3 discrepancies were test/spec alignment issues, not chess logic changes.

### Dependencies and resource results

The original 16 dependency audit findings were cleared; current full audits each reported zero. Frontend updates included React Router 7.18.7, Vite 7.3.8, protobufjs 7.6.6, websocket-driver 0.8.3 and grpc-js 1.14.7. Functions use Firebase Admin 13.10.0 and Firebase Functions 6.6.0 with updated Google clients. uuid 11.1.1 override crosses declared v9 ranges for gaxios/google-gax/teeny-request. Under Node 22, UUID generation, gaxios adapter use, google-gax construction, and offline Firestore 7.11.6 / Storage 7.22.0 constructors passed. Current Functions source does not use Firestore or Storage. Treat override as maintenance compatibility risk; recheck when dependencies change.

## New Feature — Teacher Lesson Access Permissions (Pending Deployment)

### Feature summary

Role-based lesson access control for Teachers. Platform Admin grants individual lesson-level permissions (beginner-1, beginner-2, intermediate-1, intermediate-2, advanced) to Teacher accounts. Teachers can only open lessons for levels they have been explicitly granted. Students and Platform Admins are unaffected.

### Fail-closed security model

| Condition | Decision |
|-----------|----------|
| `accountStatus !== "active"` | DENY (account-not-active) |
| Roles unresolved/missing | DENY (authorization-unresolved) |
| Unknown role | DENY (unknown-role) |
| `platformAdmin` | ALLOW (full access) |
| `student` | ALLOW (unchanged behavior) |
| `teacher` with no permissions | DENY (permission-denied) |
| `teacher` with permission for level N only | ALLOW level N, DENY all others |
| Invalid levelId | DENY (invalid-level) |

### Files changed

| File | Change |
|------|--------|
| `database.rules.json` | `lessonPermissions` leaf rule: read by owner only, `.write: false` |
| `functions/src/roles.js` | `APPROVED_LEVEL_IDS`, `setTeacherLessonPermissions()`, `listAuthorizationAccounts` includes `lessonPermissions` + `lessonPermissionRevision`, `setTrustedRole` revoke clears `lessonPermissions` |
| `functions/src/index.js` | Exports `setTeacherLessonPermissionsCallable`; removed dead imports `setTeacherWatch`, `setTeacherStudentBoard` |
| `src/utils/lessonAccess.js` | New: `authorizeLessonAccess()`, `validateLessonForLevel()`, `resolveLevelForLesson()`, `levelIdForOrder()` |
| `src/auth/AuthProvider.jsx` | Centralized `lessonPermissions` subscription via `onValue`, `canAccessLesson()` helper |
| `src/services/authorizationClient.js` | `setTeacherLessonPermissions()` client wrapper |
| `src/pages/level.jsx` | `validateLessonForLevel` before loading lesson module |
| `src/pages/classroom.jsx` | Fail-closed authorization, revocation cleanup |
| `src/pages/dashboard.jsx` | Teachers only see accessible levels |
| `src/pages/authorizationAdmin.jsx` | Permission management UI with concurrency guard |

### Test results

| Suite | Result |
|-------|--------|
| `authorizeLessonAccess` unit tests | 11/11 pass |
| `levelIdForOrder` unit tests | 6/6 pass |
| `validateLessonForLevel` unit tests | 8/8 pass |
| `resolveLevelForLesson` unit tests | 3/3 pass |
| `lessonPermissions` security rules (emulator) | 4/4 pass |
| Frontend build | Pass (511 modules) |

### Rollout procedure (Platform Admin)

1. Deploy `setTeacherLessonPermissionsCallable` function and `database.rules.json` (see §Deployment commands below).
2. Platform Admin navigates to `/authorization-admin`.
3. In "Teacher Lesson Access Permissions" section, select each existing Teacher from the dropdown.
4. Grant appropriate lesson level checkboxes (Beginner Level 1, Beginner Level 2, Intermediate Level 1, Intermediate Level 2, Advanced).
5. Click "Save Permissions" — uses `expectedRevision` concurrency guard; if another admin changed permissions concurrently, reload and retry.
6. Repeat for all Teachers.
7. Once all Teachers have permissions assigned, deploy Hosting to activate frontend enforcement.

### Audit and receipt retention

- Audit entries: `authorization/lessonPermissionAudit/{targetUid}/{eventKey}` — 90-day retention via `rtdbRetention.js` expiry queue category `lessonPermissionAudit`. Expired entries are physically deleted by the scheduled retention runner when `RTDB_RETENTION_DELETE_ENABLED=true`.
- Operation receipts: `authorization/roleOperations/{callerUid}/{sha256(operationId)}` — 48-hour retention via `rtdbRetention.js` expiry queue category `operationReceipts`. Expired receipts are physically deleted by the scheduled retention runner when `RTDB_RETENTION_DELETE_ENABLED=true`.
- `lessonPermissionRevision` on `authorization/users/{uid}` — incremented on each change, used for `expectedRevision` concurrency checks.

### Student-progress Security Rules finding (reported, not modified)

`database.rules.json` line 96-99:
```json
"progress": {
  ".read": "auth != null && auth.uid === $uid",
  ".write": "auth != null && auth.uid === $uid"
}
```

Finding: Students can self-write their own progress with no server-side validation that claimed lesson completion matches actual gameplay activity. A student could mark lessons as completed without completing them. Teachers cannot verify or override student progress claims. Recommended fix: add server-side validation via callable or restrict `.write` to a validation function. Not modified in this release — reported for separate review.

### Minimal deployment scope

Deployed Functions verified against candidate source. Only genuinely changed Functions require re-deployment:

| Function | Deployed | Source Changed | Action |
|----------|----------|----------------|--------|
| `setTeacherLessonPermissionsCallable` | No | N/A (new) | Deploy |
| `listAuthorizationAccountsCallable` | Yes | Yes (lessonPermissions + lessonPermissionRevision fields) | Re-deploy |
| `setTrustedRoleCallable` | Yes | Yes (clears lessonPermissions on teacher revoke) | Re-deploy |
| `setTeacherControlCallable` | Yes | No | Skip |
| `setTeacherAssignmentCallable` | Yes | No | Skip |
| `cleanupRtdbRetentionScheduled` | Yes | No | Skip |

**Exact targeted deployment commands:**
```bash
firebase deploy --only functions:setTeacherLessonPermissionsCallable,functions:listAuthorizationAccountsCallable,functions:setTrustedRoleCallable --project iq-4u-chess-classroom
firebase deploy --only database --project iq-4u-chess-classroom
npm run deploy:hosting --project iq-4u-chess-classroom
```

`RTDB_RETENTION_DELETE_ENABLED=true` remains active on `cleanuprtdbretentionscheduled`. Do NOT redeploy previously deployed storage hygiene Functions unless their source or dependencies changed.

Controlled local comparison only (not production/billing):
- Gameplay fixture: 53,620 → 20,792 bytes.
- Compact Teacher listener payload: 15,115 → 261 bytes.
- Presence heartbeat: 240 → 120 writes/hour per continuous stream.
No production savings, per-move bandwidth or cleanup billing are claimed.

## 4.4 New Feature — Student Lesson Access Permissions (Deployed)

### Feature summary

Role-based lesson access control for Students. Platform Admin grants individual lesson-level permissions (beginner-1, beginner-2, intermediate-1, intermediate-2, advanced) to Student accounts via `/authorization-admin`. Teacher permissions are unaffected and retain default-deny.

### Revision-aware default resolution

| Condition | Decision |
|-----------|----------|
| `accountStatus !== "active"` | DENY (account-not-active) |
| Roles unresolved/missing | DENY (authorization-unresolved) |
| Unknown role | DENY (unknown-role) |
| `platformAdmin` | ALLOW (full access) |
| `teacher` | Teacher default-deny rules apply (unchanged) |
| `student` with no `lessonPermissions` field + revision 0/missing | ALLOW beginner-1 + beginner-2 only (default) |
| `student` with no `lessonPermissions` field + revision > 0 | DENY all (explicitly cleared) |
| `student` with `lessonPermissions` field entries | ALLOW only explicitly granted levels |
| `student` `lessonPermissionRevision` set but field missing | DENY all (explicitly cleared) |
| Invalid levelId | DENY (invalid-level) |

Revision semantics: revision 0/missing with no field = first-time assignment → defaults granted and revision bumped to 1. Revision > 0 with no field = permissions were explicitly cleared → all locked. Field present = explicit custom permissions.

### Files changed

| File | Change |
|------|--------|
| `database.rules.json` | Added `lessonPermissionRevision` leaf rule: `.read` owner only, `.write: false` |
| `functions/src/roles.js` | `setStudentLessonPermissions()` — student role check, same transaction/audit/receipt pattern as Teacher; increments `lessonPermissionRevision` |
| `functions/src/index.js` | Exports `setStudentLessonPermissionsCallable` |
| `src/services/authorizationClient.js` | `loadMyAuthorization()` reads `lessonPermissionRevision`; new `setStudentLessonPermissions()` client wrapper |
| `src/utils/lessonAccess.js` | `authorizeLessonAccess()` student branch with revision-aware defaults; new `resolveStudentPermissions()` helper |
| `src/auth/AuthProvider.jsx` | `lessonPermissionRevision` state, RTDB listener, cleanup; passed to `canAccessLesson()` and context |
| `src/pages/authorizationAdmin.jsx` | "Student Lesson Access Permissions" section: student selector, 5 level checkboxes, Select All/Clear All/Reset to Default/Save, saved display, unsaved indicator |

### Test results

| Suite | Result |
|-------|--------|
| `studentLessonPermissions` unit tests | 15/15 pass (defaults, explicit clear, custom, teacher default-deny, platformAdmin access) |
| `studentLessonPermissions` emulator tests | 8/8 pass (first-time rev 0, subsequent update, stale revision rejection, clear all, ineligible target, concurrent first-time, invalid revision, negative revision) |
| Teacher direct-repro regression | 8/8 pass |
| `rtdbManagementAudit.test.js` | 1/1 pass |
| Frontend build (Vite) | Pass (511 modules) |

### Deployment results (2026-12-08)

| Step | Command | Status |
|------|---------|--------|
| Functions | `firebase deploy --only functions:setStudentLessonPermissionsCallable --project iq-4u-chess-classroom` | Successful create operation (asia-southeast1, v2, 256 MB) |
| Database Rules | `firebase deploy --only database --project iq-4u-chess-classroom` | Rules syntax valid; released successfully |
| Hosting | `firebase deploy --only hosting --project iq-4u-chess-classroom` | 232 files uploaded; release complete |

Preserved: `RTDB_RETENTION_DELETE_ENABLED=true` on `cleanuprtdbretentionscheduled`; alternate-day retention cleanup; false-lock cleanup; expired management-gate cleanup; existing Teacher permission save fixes; all 18 approved retention decisions. No bulk-write of default Student permissions performed. No unrelated Cloud Functions redeployed.

Role-change safety: `setStudentLessonPermissions` rejects teacher/platformAdmin targets; `setTeacherLessonPermissions` rejects non-teacher targets. No cross-role permission leakage possible.

### 4.5 Critical authorization regression (2026-12-12) — root cause confirmed, fix prepared locally, NOT deployed

**Production symptom:** After the 2026-12-11 Opportunity Detection Hosting deploy (version `e8189a4fca666c63`, release `1797003527195000`), all account types showed "Account authorization is not active." / "Authorization could not be loaded. Protected features are unavailable." on the Dashboard.

**Confirmed root cause (evidence-based):** The deployed RTDB Security Rules do **not** contain the `authorization/users/$uid/lessonPermissionRevision` leaf rule. Structural comparison of production rules (fetched read-only via instance `/.settings/rules.json`) against local files: deployed rules are exactly equal to the workspace-root `database.rules.json` (0 diffs) and differ from the candidate `database.rules.json` by exactly one missing leaf (`lessonPermissionRevision`). The 2026-12-11 Hosting deploy shipped the candidate frontend (live bundle hash-verified equal to candidate `dist`), whose `loadMyAuthorization()` reads `lessonPermissionRevision` in the same `Promise.all` as the core leaves. The owner read of that leaf is rules-denied, so the whole authorization load rejects for every account type and `AuthProvider` falls into the unavailable branch. Production authorization data itself is intact (Platform Admin, Teacher, and Student records verified read-only via admin token). The previous Hosting release worked because the root-built frontend did not read the revision leaf during login. The 2026-12-08 handover entry claiming the revision leaf rules release succeeded is therefore incorrect for the deployed instance — the released ruleset matches the root file without the leaf.

**Local correction (candidate only, undeployed):**
- `src/services/authorizationClient.js`: core leaves (`accountStatus`, `roles`, `revokedAfterAuthTimeSeconds`) remain mandatory/fail-closed; `lessonPermissions` + `lessonPermissionRevision` are read via `Promise.allSettled` and flagged `lessonPermissionsUnavailable`; incomplete reads are never cached.
- `src/auth/AuthProvider.jsx`: non-Platform-Admin roles fail closed when lesson leaves are unavailable; Platform Admin (whose access does not depend on those leaves) remains operational so permissions can still be administered. Permission/revision listeners now fail closed on listener errors for non-admin roles.
- Candidate `database.rules.json` already contains the correct leaf rule — unchanged.
- Release manifest updated (4 entries: the two source files, `dist/index.html`, `database-debug.log`); all 768 manifest entries verified present, 478 src entries match.

**Verification (actual runtime, emulators + headless Chromium):**
- Unit: `studentLessonPermissions.unit.test.js` + `lessonPermissionSave.test.js` — 69/69 pass.
- Emulator: `authorization.emulator`, `studentLessonPermissions.emulator`, `lessonPermissions.emulator`, `rtdbManagement.rules.emulator` — 43/43 pass (candidate rules).
- Browser (Vite dev + Auth/RTDB emulators, candidate rules): 13/13 pass — Platform Admin full levels + Teacher Panel + Authorization Admin student section; Teacher assigned levels only; Student default B1+B2 (incl. after refresh, direct-URL denial); Student custom; Student cleared (no levels); disabled student message.
- Browser (deployed root rules reproduced): Student/Teacher fail closed with the exact production message; Platform Admin unaffected (hardening works).
- Production build: PASS (232 dist files, `VITE_FUNCTIONS_REGION=asia-southeast1`, hardening marker present in bundle).
- Not verified: authenticated live-production browser session (no user credentials available); Opportunity Detection toggle runtime (files untouched by this fix; build passes).

**Minimum production recovery (approval required, not executed):** `firebase deploy --only database --project iq-4u-chess-classroom` from the candidate (adds exactly the one missing leaf rule; verified single-leaf diff vs deployed). Optionally also `firebase deploy --only hosting --project iq-4u-chess-classroom` to ship the frontend hardening. Rollback to Hosting version `7ab865864a9831fd` would also restore login (previous frontend does not read the leaf) but loses Opportunity Detection and the hardening; rules-only deploy is the safer minimum. No production data was modified during investigation.

### 4.6 Temporary 1-hour retention + hourly cleanup (2026-12-12) — DEPLOYED, temporary

By explicit owner instruction, all previously 48-hour retention policies were temporarily changed to **1 hour** and scheduled cleanup to **hourly** (`0 * * * *`, `Asia/Kolkata`) for production verification. Keep this temporary policy active until the owner explicitly approves restoring 48 hours.

**Implementation (candidate + root synced):**
- `functions/src/shared.js`: `RETENTION_MS` configurable via env `RTDB_RETENTION_MS` (default 3,600,000 ms = 1 hour; set `172800000` to restore 48 hours without code change); `LEGACY_RETENTION_MS=48h`.
- `functions/src/rtdbRetention.js`: `RETENTION_DAYS_MS` alias now equals `RETENTION_MS`; `eligibleAtFromVerifiedTimestamp` uses it (covers localGames, savedPlayGames, studentAnnotations, roomHistory, roomLifecycle joined-but-unstarted); `scheduledSlot()` returns monotonic epoch-hour slots (never collides with pre-change small alternate-day slot ids; lease/duplicate protection unchanged); cron `0 * * * *`; discovery scans `now + (48h − RETENTION_MS)` ahead so queue entries written under the old 48-hour policy are discovered, recalculated from the authoritative source record by `processQueueEntry`, corrected, and deleted in the same run when eligible under 1 hour. With 48-hour retention restored the horizon is zero.
- `functions/src/rtdbManagementAudit.js`: 48-hour audit-history/receipt retention now uses shared `RETENTION_MS` (90-day security audit unchanged).
- `functions/src/rtdbManagement.js`: `savedGameReviewExpired` uses `RETENTION_MS`. `functions/src/adminWatchIndex.js` + `gameplayBackfill.js`: review/migration expiry uses the retention config. Frontend `src/services/playTrainingService.js`: `LOCAL_GAME_INACTIVITY_MS` = 1 hour (code synced; Hosting NOT redeployed in this task — backend deletion is authoritative).
- Unchanged: 90-day security audit, 24-hour unused-admin-match, immediate terminal invite/challenge/annotation/link expiries, false teaching-lock cleanup, expired management-gate cleanup, progress/assessment permanence, teacher/student permissions.

**Deployment:** targeted only — `firebase deploy --only functions:cleanupRtdbRetentionScheduled` from candidate (2026-12-12). Verified post-deploy: `RTDB_RETENTION_DELETE_ENABLED=true` on the Cloud Run service; `RTDB_RETENTION_MS` unset (code default 1 hour); scheduler job `0 * * * *` / `Asia/Kolkata` / ENABLED; next automatic execution 2026-12-12 10:00 IST. No manual invocation, backfill, or direct deletion performed; existing records become eligible solely through the hourly scheduled function.

**Verification:** unit 60/60 (retention/audit/backfill), emulator: rtdbRetention 14 pass/3 trigger-gated, rtdbManagement 19/19, localGameSessions 4/4, trigger-delivery 3/3 (with functions emulator; combined-suite run showed load-timing flakes that pass standalone), rtdbRetention with triggers 17/17 within combined run. Candidate production build passes; manifest updated for changed files.

**Restoration procedure (when owner approves):** (1) set function env `RTDB_RETENTION_MS=172800000` on `cleanupRtdbRetentionScheduled` (or change shared default back to 48h) and redeploy the single function; (2) restore cron to `0 8 * * *` and alternate-day `scheduledSlot` gating in `rtdbRetention.js` and redeploy; (3) restore frontend `LOCAL_GAME_INACTIVITY_MS` to 48h and deploy Hosting if desired. Records already deleted under the temporary policy are not recoverable.

## 5. Release and production/migration status

**✅ PRODUCTION ROLLOUT EXECUTED — 2026-12-05T14:20:19Z**

Latest candidate: <RECOVERY_WORKSPACE_ROOT>\release-artifacts\full-app-candidate-20261205-clean. Manifest contains 763 entries and verifies with zero mismatches. Current SHA-256 of `RELEASE-MANIFEST.sha256`: **E2CB0605FCB2337C3C5DB0C0E02BA315C405D83A36FCC8740F8FAB83C3516B96**. Candidate release documents: RELEASE-REVIEW.md, RELEASE-SCOPE.json, ROLLOUT-AND-ROLLBACK.md, RELEASE-MANIFEST.sha256, BACKFILL-DRYRUN-REPORT.md. Candidate-local node_modules is excluded.

**Targeted Play/Admin sync and latency follow-up (2026-12-05):** In the isolated candidate, `pushLive` now sends the compact live-board mirror before scheduling local recovery/full canonical-history persistence; pending local-game snapshots coalesce per student/game (50 ms). Training session, compact Admin summary, and bounded score snapshot are sent in one RTDB multipath update. Focused `tests/admin-student-sync.test.js`: 6/6 PASS; production build: 510 modules, 233 Hosting files, 147,878,588 bytes, `VITE_FUNCTIONS_REGION=asia-southeast1`. Candidate Hosting-only deployment completed; live root and entry (`index-BuGVCyMo.js`), Play/training-service/Admin chunks returned HTTP 200. Manifest: 763 entries, zero mismatches. No Functions/Rules deployment, retention deletion, or production backfill. Interactive signed-in Admin move verification was unavailable, so live functional sync remains to be confirmed with an actual student move after a hard refresh.

Other release-artifacts directories: full-app-candidate-20261205, full-app-candidate-20261205-final, full-app-candidate-20261205-reviewed, full-app-candidate-20261205-v2, full-app-candidate-20261205-v3, rtdb-retention-prod-20261204-v1, rtdb-ttl-review-2026-12-04. Do not treat those as latest reviewed. rtdb-retention-prod-20261204-v1 is stale and contains the retired one-time cleanup runner.

### Production Deployment Evidence (Corrected Sequence — All Steps Verified)

| Step | Command | Exit Code | Timestamp | Evidence |
|------|---------|-----------|-----------|----------|
| 1. Functions | `firebase deploy --only functions --project iq-4u-chess-classroom --force` | 0 | 2026-12-05T14:14:30Z | 56 exports deployed (44 existing + 12 new, 0 deletions); critical callables `writeBoardAnnotationCallable`, `writeChallengeCallable` confirmed |
| 2. Hosting | `npm run build` → `firebase deploy --only hosting` | 0 | 2026-12-05T14:18:41Z | 233 files uploaded; live at https://iq-4u-chess-classroom.web.app; assets: `index-DUjmDDUU.js`, `firebase-vendor-MyHhP6T6.js` |
| 3. Reload Gate | Verified new bundle uses callables for `boardAnnotations`/`challenges` | — | 2026-12-05T14:20:19Z | `index-DUjmDDUU.js` contains `writeBoardAnnotationCallable`, `writeChallengeCallable`; no direct RTDB writes |
| 4. Database Rules | `firebase deploy --only database` | 0 | 2026-12-05T14:21:30Z | Rules syntax valid; `boardAnnotations` `.write: false`, `challenges` `.write: false`, `users/$uid/progress` owner-scoped read/write added |
| 5. Production Verify | Health checks passed | — | 2026-12-05T14:22:00Z | Functions list: 56/56; callables require auth (correct); Hosting loads; rules enforce |

### Verified set comparison: deployed vs candidate Functions (2026-12-05) — CONFIRMED PRODUCTION

- **44 Functions deployed pre-rollout** — all 44 present in candidate (unchanged).
- **56 candidate exports** — 44 in both, **12 candidate-only** (new additions: `writeBoardAnnotationCallable`, `writeChallengeCallable`, `deleteRtdbManagementRecordsCallable`, `editRtdbManagementRecordCallable`, `finishPlayRoomActionCallable`, `listRtdbManagementAuditCallable`, `listRtdbManagementDirectoryCallable`, `listRtdbManagementRootsCallable`, `listSavedPlayGamesCallable`, `readRtdbManagementRecordCallable`, `resumeRtdbManagementOperationCallable`, `transitionChallengeCallable`).
- **Deployed-only: none** — no Functions removed or lost on this rollout.
- **All 56 now live in production** — confirmed via `firebase functions:list`.

### Verified frontend Rule compatibility — CONFIRMED PRODUCTION

- `boardAnnotations` root `.write: false` (candidate `database.rules.json:211`); `challenges` challenge-level `.write: false` (line 17).
- All frontend annotation/challenge writes route through callables (`writeBoardAnnotationCallable`, `writeChallengeCallable`) using Admin SDK, which bypasses RTDB rules.
- No direct `.set()`, `.update()`, `.push()`, or `.remove()` to `boardAnnotations` or `challenges` paths in **new** frontend source.
- One read-only access: `get(ref(db, \`challenges/${targetUid}/${user.uid}\`))`.
- **Reload gate satisfied**: new bundle (`index-DUjmDDUU.js`) uses callables; old frontend direct writes blocked by new Rules — maintenance window without active classes ensured no stale sessions.

### `users/progress` Rule Addition (Per Approval)

Added to `database.rules.json` (lines 92-95) and manifest updated:
```json
"progress": {
  ".read": "auth != null && auth.uid === $uid",
  ".write": "auth != null && auth.uid === $uid"
}
```
Unblocks `saveLessonProgress` / `getUserProgress` for owner-scoped access.

### Completed one-time production cleanup

On December 5, 2026 at approximately 00:33 IST, the historical cleanup deleted 390 gameplay records and 46 references. All 436 paths were verified absent and permanent student data was preserved. Receipt: <PRIVATE_LOCAL_RECEIPT>. Do not repeat or replay this cleanup; its timestamp is not a future backfill prerequisite.

### Backfill/migration — DRY-RUN REPORT PRODUCED, SEPARATE APPROVAL REQUIRED

No production backfill writes have occurred. Proposed policy, pending approval: preserve genuinely active games; use trustworthy existing lifecycle timestamps; for inactive gameplay without a trustworthy timestamp, set a distinct retentionMigrationAt at verified rollout time (1796480419000) and give a one-time 48-hour migration grace. It is not a historical completion time. Do not duplicate records or archive games. Planner caps each page at 250 records, input at 10 MiB, and planned patch at 1,000 paths / 900 KiB. Apply uses source hash and transactions, checking active sessions/fresh presence and finished status.

**Dry-run report:** `release-artifacts/full-app-candidate-20261205-clean/BACKFILL-DRYRUN-REPORT.md`

Dry run from candidate root:
~~~powershell
Push-Location functions
node scripts/apply-gameplay-backfill.mjs .\page-001.json --migration-at 1796480419000 --dry-run
Pop-Location
~~~

Production apply additionally needs ADC, exact project/database/URL, IQ4U_RETENTION_BACKFILL_EXECUTE=true, and exact authorization phrase:
APPLY iq-4u-chess-classroom iq-4u-chess-classroom-default-rtdb 1796480419000
**This has not been authorized or executed — separate approval required.**

### Deployment and rollback procedure (EXECUTED — Rollback inputs captured)

Hosting release ID, deployed Functions source, and authoritative Rules snapshot captured at preflight. Rollback procedure per ROLLOUT-AND-ROLLBACK.md if needed.

### Post-Deployment Checks (Deletion Disabled) — STATUS (Updated 2026-12-06T02:36:31Z)

| Check | Status | Notes |
|-------|--------|-------|
| Hosting asset requests (lessons, Stockfish, Maia, manifest) | ✅ Pass | 233 files served, correct hashes |
| Teacher review (completed/unfinished canonical games) | ⏳ Pending manual | Requires live Teacher session |
| Active room/resume, review, rematch, link expiry | ⏳ Pending manual | Requires live gameplay |
| Session replacement (annotations/locks) | ⏳ Pending manual | Requires live teaching |
| Multi-tab presence (90s stale, heartbeat 30s) | ⏳ Pending manual | Requires live users |
| Admin Watch compact publication / unauthorized denial | ⏳ Pending manual | Requires live Admin |
| Invitation/challenge/call deadlines (5m/60s) | ⏳ Pending manual | Requires live users |
| Permanent profiles, progress, assessments, puzzle aggregates, Lichess vault | ⏳ Pending manual | Requires live users |
| 48h receipts / 90d audit eligibility | ⏳ Pending time | Requires time |
| Scheduled event observation (deletion disabled) | ✅ Pass | Executed 2026-12-06T02:30:00.791635Z (08:00 IST); deletion disabled confirmed |
| Bounded migration dry-run | ✅ Pass | Report refreshed 2026-12-06T02:36:31Z |
| Cloud Scheduler delivery | ✅ Pass | Job `firebase-schedule-cleanupRtdbRetentionScheduled-asia-southeast1` executed successfully |
| Authenticated Lichess integration/reconnect | ⏳ Pending manual | Requires live user |

**Automatic deletion (RTDB_RETENTION_DELETE_ENABLED) ACTIVATED — 2026-12-06T12:15:24Z**

- `RTDB_RETENTION_DELETE_ENABLED=true` set on `cleanuprtdbretentionscheduled` Cloud Run service via `gcloud run services update`.
- Env var verified active: `RTDB_RETENTION_DELETE_ENABLED=true`.
- Next scheduled cleanup: **2026-12-08T08:00 Asia/Kolkata** (slot 1, anchor 2026-12-06).
- Current retentionRuns/control: slot 0 completed 2026-12-06T08:00 IST (dry-run), lastMode: dry-run.
- All 8 expiryQueue entries in `retention` phase, none due (earliest expiry: 2026-12-07T16:48 IST for localGames).
- Generation checks: derived from `lifecycleGenerationFor()` — matches queue entries.
- Active-game protection: verified — no active games in expiryQueue.
- Educational data exclusion: verified — moveHistory (25 plies), scoresByPly (13 scored), studentAnnotations, roomAnnotations, roomHistory fences all intact.
- Procedure to disable: `gcloud run services update cleanuprtdbretentionscheduled --region=asia-southeast1 --set-env-vars=RTDB_RETENTION_DELETE_ENABLED=false --project=iq-4u-chess-classroom` (creates new revision, 100% traffic).

### Backfill Dry-Run Results (Refreshed 2026-12-06T02:36:31Z)

| Metric | Count | Notes |
|--------|-------|-------|
| **Total records inspected (scanned)** | 46 | Canonical local/saved games evaluated |
| **Active games protected** | 0 | No games with live session markers or fresh presence |
| **Records with trustworthy lifecycle timestamps** | 0 | No existing `retentionCompletedAt` or valid `retentionGeneration` with `lastActivityAt` |
| **Inactive records requiring 48-hour migration grace** | 0 | No games qualified for migration stamping |
| **Records requiring index updates (Admin Watch)** | 9 | Compact index entries for Teacher/Admin panels |
| **Records requiring expiry queue updates** | 0 | No expiry queue entries needed |
| **Records with unverified lifecycle (`retentionGeneration` without `lastActivityAt`)** | 33 | Games have migration marker but lack activity timestamp |
| **Skipped or unresolved records** | 0 | No oversized records, no conflicts |
| **Total proposed database writes** | 9 | Across users/, expiryQueue/, adminWatchIndex/ |
| **Total proposed deletions** | **0** | Script has no delete operation |

**Reconciliation (46 scanned vs 0 migration-stamped):** 33 games have `retentionGeneration` but no `lastActivityAt` — treated as having trustworthy migration timestamps but unverified activity; correctly excluded from migration stamping. Only 9 admin index updates planned.

**Migration timestamp verified:** 1796480419000 matches rollout instant exactly.

### Backfill/migration — DRY-RUN REPORT REFRESHED, SEPARATE APPROVAL REQUIRED

No production backfill writes have occurred. Proposed policy, pending approval: preserve genuinely active games; use trustworthy existing lifecycle timestamps; for inactive gameplay without a trustworthy timestamp, set a distinct retentionMigrationAt at verified rollout time (1796480419000) and give a one-time 48-hour migration grace. It is not a historical completion time. Do not duplicate records or archive games. Planner caps each page at 250 records, input at 10 MiB, and planned patch at 1,000 paths / 900 KiB. Apply uses source hash and transactions, checking active sessions/fresh presence and finished status.

**Dry-run report:** `release-artifacts/full-app-candidate-20261205-clean/BACKFILL-DRYRUN-REPORT.md`

Dry run from candidate root:
~~~powershell
Push-Location functions
node scripts/apply-gameplay-backfill.mjs .\page-001.json --migration-at 1796480419000 --dry-run
Pop-Location
~~~

Production apply additionally needs ADC, exact project/database/URL, IQ4U_RETENTION_BACKFILL_EXECUTE=true, and exact authorization phrase:
APPLY iq-4u-chess-classroom iq-4u-chess-classroom-default-rtdb 1796480419000
**This has not been authorized or executed — separate approval required.**

## 6. Workspace preservation and limitations

Original root has extensive dirty tracked files and untracked files including functions, tests, assets, release artifacts and tmp. Earlier work accidentally changed root dist and public/engine; no verified pre-task copy was found. They were preserved, not restored/deleted. Do not reconstruct from stale artifacts or Git without a verified copy. Selected Functions files match between root and candidate, but gameplayBackfill/dependency content differs. Candidate excludes root tests/development content. Never assume root and candidate are interchangeable.

Unresolved: actual Scheduler delivery; authenticated Lichess integration/reconnect; approval of full-app scope and migration policy; production backfill pending approval. No production release readiness claim until gates are addressed.

## 7. Prioritized actionable checklist

1. Verify the isolated candidate still matches RELEASE-MANIFEST.sha256. Record entry count and hashes; update manifest if any candidate file changes. Do not change root.
2. ~~Have the rules owner adjudicate the three Opportunity cases...~~ **COMPLETED 2026-12-05**: All three decisions approved; test assertions updated; `tests/opportunity-rule-engine.test.js` passes 24/24.
3. Capture read-only production Hosting release ID, deployed Functions package, and authoritative Rules snapshot; establish rollback inputs. Obtain approval for full-app release and migration policy. Acceptance: reviewable baselines and explicit approvals; if no immutable Functions artifact, report rollout blocker.
4. After rollout approval, deploy with deletion disabled. Verify actual trigger delivery, Scheduler event separately from direct handler, offline Teacher review, multi-tab presence, expiry boundaries, permanent records, authenticated Lichess reconnect, logs and queue. Acceptance: evidence captured, deletion remains false.
5. Backfill only after separate authorization. Create bounded pages without secrets, dry-run each, review protected-active counts and proposed writes. Acceptance: idempotent plan and approved migration time; no production writes before approval.
6. Request separate deletion-activation approval after controlled verification. Acceptance: checks pass, monitoring and rollback ready.

Candidate-only commands (PowerShell; inspect runner arguments before use):

~~~powershell
$node22 = '<RECOVERY_WORKSPACE_ROOT>\tmp\node-v22.23.5-win-x64\node.exe'
$env:Path = "$(Split-Path $node22);$env:Path"
Set-Location '<RECOVERY_WORKSPACE_ROOT>\release-artifacts\full-app-candidate-20261205-clean'
npm ci
npm audit
npm run build
Push-Location functions
npm ci --omit=dev
npm audit --omit=dev
node --test test/rtdbRetention.test.js test/gameplayBackfill.test.js test/rtdbManagementAudit.test.js
npm run test:retention:emulator
npm run test:rtdb-management:emulator
Pop-Location
~~~

Never build from root. Emulator tests use demo-iq4u-admin, sequential small batches; leave deletion disabled. Include Functions emulator only when actual trigger delivery is under test. Management emulator batches avoided Functions emulator to limit memory.

## 8. Documentation inventory and authority

- Bootstrap: AGENTS.md.
- AI rules/workflow: docs/AI/AI-RULES.md, AI-WORKFLOW.md, AI-CHECKLIST.md, AI-REVIEW.md, AI-SCORING.md, AI-SEARCH.md, AI-DEBUGGING.md.
- Knowledge base/project: docs/README.md, ARCHITECTURE.md, INDEX.md, CODE-OWNERSHIP.md, GETTING-STARTED.md, GLOSSARY.md.
- Firebase: docs/firebase/SCHEMA.md, RULES.md, FUNCTIONS.md. Compare docs with candidate source; they may predate this candidate.
- Play: docs/modules/play/README.md, ARCHITECTURE.md, DATA-FLOW.md, EVENT-FLOW.md, FILE-MAP.md, WIRING.md, TRAINING.md, STATE-OWNERSHIP.md, REF-OWNERSHIP.md. TRAINING.md is current Opportunity rules reference.
- Admin: docs/modules/admin/README.md, ARCHITECTURE.md, DATA-FLOW.md, EVENT-FLOW.md, FILE-MAP.md, WIRING.md, STATE-OWNERSHIP.md, REF-OWNERSHIP.md.
- Other modules: docs/modules/classroom/**, lessons/**, shared/**, tactics/**.
- Engine plans: docs/engine/STOCKFISH.md, UCI-PROTOCOL.md, STOCKFISH-LITE-MIGRATION-PLAN.md, AI-MATCH-LAB-PLAN.md; docs/modules/play/MAIA-INTEGRATION-PLAN.md, MAIA-INT8-FP16-MIGRATION-PLAN.md, AUTO-MOVE-SCORING-MOBILE-GESTURES-PLAN.md. Follow their phase ledgers if continuing those features.
- Ops/tests: docs/ops/DEPLOY.md, DEV-SCRIPTS.md; docs/tests/OVERVIEW.md, LOCAL-TOOLS.md, PLAYWRIGHT.md.
- Retention policy authority: user-provided IQ4U_Approved_Retention_Implementation.txt, reproduced in §2. Candidate RELEASE-REVIEW.md, RELEASE-SCOPE.json, ROLLOUT-AND-ROLLBACK.md and RELEASE-MANIFEST.sha256 are supporting release evidence, not policy overrides.
- Cleanup receipt is the local path in §5 and documents a completed operation only. Other release candidates named in §5 are stale/historical; specifically do not use rtdb-retention-prod-20261204-v1.
- Root docs themselves are modified in the dirty tree and may lag candidate source. Prefer approved policy, inspect candidate code, and identify gaps rather than assuming deployed parity.

## Storage Hygiene Restoration — cleanupOrphanTeachingLocks() and cleanupExpiredManagementGates() (December 8, 2026)

### Root cause

The two storage hygiene functions were approved and tested but **never implemented** in `functions/src/rtdbRetention.js`. Only `functions/test/rtdbRetention.test.js` referenced them. All artifact directories (clean, final, reviewed, v2, v3) and the working-tree root lacked the implementations, so they were never deployed to production.

### Changes deployed

**File modified**: `release-artifacts/full-app-candidate-20261205-clean/functions/src/rtdbRetention.js`

Two functions added and integrated into `runScheduledRetention`:

1. **`cleanupOrphanTeachingLocks({ database, now, deleteEnabled })`** — Scans `undoLocks`, `answerLocks`, `boardControlsLocks`. Removes only `false` (redundant) locks via conditional transaction (`remove()`, not `set(false)`). Preserves all `true` (ambiguous) locks regardless of teaching-control status. No-op when deletion disabled.

2. **`cleanupExpiredManagementGates({ database, now, deleteEnabled })`** — Scans `managementGates/challenges` and `managementGates/boardAnnotations`. Physically removes gates where `expiresAt <= now` via conditional transaction. Preserves gates with missing `expiresAt` or future expiry. No-op when deletion disabled.

Both run from `runScheduledRetention` when `RETENTION_DELETE_ENABLED` is true, alongside `runManagementAuditRetention`. No new scheduler, triggers, metadata, or broad scans added.

### Deployment

```
firebase deploy --only functions:cleanupRtdbRetentionScheduled --project iq-4u-chess-classroom
```

**Result**: Successful update operation. Only `cleanupRtdbRetentionScheduled(asia-southeast1)` was updated.

### Production verification (read-only)

| Check | Result |
|-------|--------|
| Function state | ACTIVE |
| New source hash | `98f3830754412905bcd7cda8d3aa76f6808d8a75` (was `e4c65fab1e49fa9f5b214da3ebe17f8be1d7f1ef`) |
| RTDB_RETENTION_DELETE_ENABLED | `true` (unchanged) |
| Scheduler cron | `0 8 * * *` Asia/Kolkata (unchanged) |
| Scheduler state | ENABLED |
| Next deletion-eligible slot | 2026-12-10T08:00 IST (anchor 2026-12-06, every-two-day slot logic) |
| Other functions | All 75 unchanged (hash `e4c65fab…`) |
| Hosting / Security Rules | Not deployed (unchanged) |

### Regression tests

| Suite | Result |
|-------|--------|
| `functions/test/rtdbRetention.test.js` | 53/53 pass (13 new tests for restored functions) |
| `functions/test/lessonPermissions.emulator.test.js` | 28/28 pass (4 skipped — emulator unavailable) |

### Release manifest

Updated `functions/src/rtdbRetention.js` hash in `RELEASE-MANIFEST.sha256`:
- Old: `1b3441a27cc98749c1e48d833eb4f695c8462449edd999a8cb8edb39073557f1`
- New: `96fd08e47bc7798cdbedfd5bb83ea30e4040e9cb739eb5ed6a3f6df09784de15`

### Data investigation findings (read-only, no changes made)

| Issue | Count | Classification |
|-------|-------|---------------|
| Saved-game records without `retentionLifecycleAt` | 41 | Legacy — invisible to retention queue |
| Student annotation generation mismatches | 9 | Ongoing — generation changed after queue entry |
| Unqueued local-game records | 2 | Legacy — missing `retentionSchemaVersion` or completion data |
| Expired local-game mutation lock | 1 | Ongoing — process crash before lock release |

No manual data deletion or backfill performed.

### Preserved

Teacher Lesson Access Permissions, all 18 approved retention decisions, 90-day security audit retention, 48-hour operation receipt retention, `RTDB_RETENTION_DELETE_ENABLED=true`, existing scheduler configuration, authorization security model.

No credentials, tokens, or sensitive student records are included.


### 2026-12-12 retention coverage enrollment (deployed)

- Added `functions/src/retentionCoverage.js`: bounded (100 records/category/run, 25-owner pages, persisted `retentionRuns/coverageCursors/{category}`) automatic enrollment for legacy/unqueued records. Stamps saved/local lifecycle fields only under the existing gameplay-backfill invariants and writes set-if-absent `expiryQueue` entries; never deletes sources directly. Includes expired local-game mutation-lock sweep (observed-lease transaction, 100/run).
- `runScheduledRetention` invokes coverage + lock sweep only when `RTDB_RETENTION_DELETE_ENABLED=true`, after queue processing; summary gains `coverage`/`mutationLocks` counts.
- `rtdbRetentionCleanup.js`: stale local-game `activeSessions` markers (valid `lastActiveAt` at/before verified lifecycle time, page capped at 25) are pruned one-by-one by hash transaction under the mutation lock with `retentionBytes` restamp; fresh/invalid markers stay protected. Abandoned saved games (`active`/`left`, migration-stamped, bounded, stale presence, `updatedAt <= migrationAt`) delete through a dedicated fenced path.
- Temporary 1-hour/hourly retention remains ACTIVE. Restore requires explicit approval: set `RTDB_RETENTION_MS=172800000` and restore the previous daily/alternate-day cron.
- Tests: `rtdbRetention.test.js` 62/62 (8 new coverage/lock/stale/abandoned tests), related unit suites 77/77, emulator retention+management 33 pass/3 skipped, authorization+lesson emulator suites pass.
- Deployed ONLY `functions:cleanupRtdbRetentionScheduled` (asia-southeast1). Verified post-deploy: env `RTDB_RETENTION_DELETE_ENABLED=true` retained, cron `0 * * * *` `Asia/Kolkata` ENABLED, 12:00 IST run completed slot 499182 in delete-enabled mode, `retentionRuns/coverageCursors` persisted, and a legacy local game received an `lg_...` generation stamp with schema/bytes enrollment.
- Root `functions/src/{rtdbRetention.js,rtdbRetentionCleanup.js,retentionCoverage.js}` and `functions/test/rtdbRetention.test.js` synced verbatim from the candidate; candidate `RELEASE-MANIFEST.sha256` hashes updated.
- Still pending approval: production auth-rules recovery (deploy candidate `database.rules.json` only) for the `lessonPermissionRevision` owner-read regression.

### 2026-12-12 retention coverage wave 2 (candidate + root synced, NOT deployed)

- Diagnosis of remaining protected records (production read-only probes): all 26 queued local games had `retentionBytes` drift vs the stored record; 163 saved games held 69 `active`/`finished`-boolean, 60 status-less (43 `trainingColor`-only shells, ~16 full records missing `status`/`finished`), 27 `finished`, 7 `left`; 10 play invites incl. legacy 600000 ms TTL records; 5 room-history fences queued but undeleted; 8 rooms (`ended=2`, `cancelled=6`); 22 training index pointers, 6 dangling.
- Transaction null-guard fixes across `retentionCoverage.js` / `rtdbRetention.js` / `rtdbRetentionCleanup.js`: Admin SDK updater first call receives optimistic `null`; bare `return;` aborted before the real value. Stamp/delete transactions now return a proposed value on `null` (or explicit `if (current == null) return null;`) and use an `applied` flag so an optimistic no-op is never counted as stamped/deleted/removed. Coverage restamp is therefore the server-side repair path for byte-drift records (no client stamp edit).
- Schema/coverage widening in `retentionSchemas.js` + `retentionCoverage.js`: legacy invite TTL accepts `300000` or `600000` ms; saved allowed keys include `trainingColor` (`white`/`black`); new `isShellSavedRecord` shell class; status-less full saved records enter the abandoned class; shell stubs are stamped and enrolled via `shellSavedQueueEntry` and deleted via an `abandoned-saved-shell` branch; `permanentlyDeleteSavedGame` reads the full record when the `status` leaf is absent instead of falsely reporting already-absent.
- `verifiedInvitationRoomCreated` now allows `active`/`ended`/`cancelled`/`expired`/`rejected` rooms, so accepted invites linked to later-cancelled rooms delete once closed/bounded.
- Bounded dangling-pointer cleanup `cleanupDanglingLocalGameIndexPointers` (database+authed emulator verified): clears only `playTraining/index.currentLocalGameId` pointers whose local game is verified absent, via value-matched transaction with persisted `localGameIndex` cursor; wired into `runScheduledRetention` as `localGameIndexes` when deletion is enabled.
- Root-cause fix found by fresh-emulator E2E (`expiryQueueEntryFor` in `rtdbRetention.js`): queue entries for non-owner categories carry no `ownerUid` leaf, so reading them back passed `undefined`, and every `ownerUid !== null` branch returned `null` — scheduled processing reconciled `roomHistory` (and likewise `roomAnnotations`/`roomLifecycle`/`roomLinks`) as perpetually stale and removed the entry without ever deleting. `expiryQueueEntryFor` now normalizes non-owner `ownerUid` to canonical `null` on entry. Production queue at probe time held 0 `roomLinks`/`roomAnnotations`/`roomLifecycle` entries, so the main first-run effect is the 5 queued room-history fences; each deletion path keeps its own verification gates. Regression unit test added.
- Verification (candidate): `rtdbRetention.test.js` 68/68 pass; `gameplayBackfill` + `rtdbManagementAudit` + `trigger-delivery` units 6 pass / 3 skipped / 0 fail; emulator suites against database+auth emulators — `rtdbRetention.emulator` 14 pass / 3 skipped (trigger tests need the functions emulator, whose spawn fails under the Node 26 host), `rtdbManagement.emulator` 19/19, `localGameSessions.emulator` 4/4, `rtdbManagement.rules.emulator` 1/1, `authorization.emulator` 9/9. Fresh-emulator scheduled-run E2E probe: bytes-drift local restamp→delete, ended room history deleted run 1, shell + status-less saved deleted, legacy-TTL invite deleted, accepted invite with later-cancelled room deleted while the cancelled room was retained, dangling index pointer cleared — all pass; temporary probe files deleted afterward.
- Sync: candidate→root verbatim for `functions/src/{rtdbRetention.js,rtdbRetentionCleanup.js,retentionCoverage.js,retentionSchemas.js}` and `functions/test/rtdbRetention.test.js` (SHA256 verified identical); candidate `RELEASE-MANIFEST.sha256` updated for those five paths. Root-only test fix: `functions/test/gameplayBackfill.test.js` hardcoded 48-hour expectations replaced with `RETENTION_MS` (pre-existing failure against the deployed temporary 1-hour default; test-only change). Root unit suites after sync: 81/81 pass across `rtdbRetention`, `retentionSchemas`, `gameplayBackfill`, `rtdbManagementAudit`, `adminWatchIndex`, `presence`.
- NOT deployed. Minimum targeted deployment pending explicit approval: only `functions:cleanupRtdbRetentionScheduled` (asia-southeast1), keeping `RTDB_RETENTION_DELETE_ENABLED=true` and `RTDB_RETENTION_MS` unset (temporary 1-hour/hourly policy). No manual deletion/backfill, no full deploy. Auth-rules recovery (`database.rules.json` only) remains separately pending approval.

### 2026-12-12 Wave 2 retention deployment (approved, deployed)

- Deployed ONLY `functions:cleanupRtdbRetentionScheduled` (asia-southeast1, nodejs22) from `release-artifacts/full-app-candidate-20261205-clean` via `firebase deploy --only functions:cleanupRtdbRetentionScheduled --project iq-4u-chess-classroom`: "Successful update operation." No other Functions, Hosting, or Security Rules deployed; no manual invocation, deletion, or backfill.
- Serving revision `cleanuprtdbretentionscheduled-00016-zah`, state ACTIVE. Downloaded deployed source zip (generation 1797066960818536) read-only: SHA256 of serving `rtdbRetention.js`, `rtdbRetentionCleanup.js`, `retentionCoverage.js`, `retentionSchemas.js` each identical to candidate/manifest (`b07dc222…`, `df9f0abf…`, `868062ae…`, `bb33a11e…`), confirming complete Wave 2 + coverage dependencies in the serving revision.
- Effective env preserved: `RTDB_RETENTION_DELETE_ENABLED=true`; `RTDB_RETENTION_MS` unset (temporary 1-hour retention via code default). Scheduler `firebase-schedule-cleanupRtdbRetentionScheduled-asia-southeast1`: ENABLED, `0 * * * *`, `Asia/Kolkata`, next run 2026-12-12T09:30:02Z (15:00 IST). Cleanup left to that scheduled execution.
- Temporary 1-hour/hourly configuration remains ACTIVE until explicit instruction to restore 48 hours (`RTDB_RETENTION_MS=172800000`). Auth-rules recovery still separately pending approval.

### 2026-12-12 Wave 3 retention gaps (candidate + root synced, NOT deployed)

- Scope: every remaining temporary-data gap from the Wave 2 production verification, plus a full RTDB root inventory against Decisions 1–18. Production inventory (read-only REST snapshots): roots present are adminWatchIndex, answerLocks (3), authorization, boardAnnotations (1 room), boardControlsLocks (5), expiryQueue, liveBoards, managementDirectory, managementRateLimits (1 bucket/user, self-refilling), playInvites (8), presence (20 users/59 connections), profiles, retentionFences, retentionRuns, rooms (3), serverSecrets, users. Absent/empty: challenges, userRooms, playRoomClaims, playInvitationClaims, roomLinks, retentionLocks, managementGates, undoLocks, activePlayInvites, playInviteAccounts, studentLearningRecords, managementDeleted*. No voice calls, room requests, or redo stacks present in remaining rooms.
- Timestamp-based unfinished expiry (Decision 10): active local games and abandoned saved games now expire from last verified activity (`meta.lastActivityAt` server stamp / saved `updatedAt`) when it predates the migration grace stamp, in both queue-entry computation (`expiryQueueEntryFor`, `abandonedSavedQueueEntry`) and deletion gates (`permanentlyDeleteLocalGameLocked` initial/final/transaction verifiedAt, `permanentlyDeleteAbandonedSavedGame` eligibility). Coverage stamps unstamped active locals with an activity generation instead of a fresh migration generation. Ended/completed precedence unchanged. Note: Wave 2 hourly runs already reduced old active saved games 24→4 in production between inventories; Wave 3 makes expiry deterministic instead of depending on migration-grace timing plus cursor cycles.
- Unfenced terminal rooms: coverage now synthesizes the missing `retentionFences/roomHistory` marker for terminal rooms (`cancelled`/`expired`/`rejected` from max verified activity/history ts; `ended` only from verified `retentionEndedAt` without lock generation), mirroring rooms.js generation formulas, set-if-absent, then enrolls the roomHistory entry. Covers the 3 production cancelled rooms with gameplay (32/18/21 history entries, no fence, no retentionEndedAt) and, through the fence, the 1 remaining room annotation.
- Absent-room stranding fixes found by E2E cycles: `verifiedRoomRetentionTimestamp` and `roomRetirementAt` now accept a verified terminal fence when the room itself was already retention-deleted (annotation gate's only caller); accepted-invite verification (`contextFor` roomCreated and `verifiedInvitationRoomCreated`) accepts a fence retiring at/after `acceptedAt` when the room is absent, and no longer requires target participation for terminal rooms (participants pruned to `{}` in production). Live-room participant check preserved.
- Queue cursor delay: after coverage enrollment, `runScheduledRetention` clears `retentionRuns/scanCursor` when entries were enrolled and capacity was not hit, so newly enrolled due entries are discovered next run instead of waiting for cursor wrap; large-backlog fairness unchanged.
- New bounded sweeps in the existing scheduled function (persisted coverage cursors, value-matched removals): `cleanupStalePresenceConnections` removes presence connection children whose lastActive is older than max(1h, RETENTION_MS) (production targeted probe: 54/58 connections >1h stale, 0 offline-flagged); `cleanupStaleRoomReferences` removes `authorization/teacherRooms` copies (3 dangling full room snapshots), `adminWatchIndex/savedGames` entries (1 stale of 4), and `managementDirectory` saved-game/invite rows whose canonical record is verified absent.
- Verified covered without change: live-only `liveBoards` fields incl. `moveHistory`/`playTraining` mirror cleared at teaching-session end; `savedPlay` is a bounded per-user singleton cleaned on matched canonical deletion (ambiguous orphan intentionally retained); teaching locks via session-end + orphan sweep (7 scanned/kept, none expired); rooms' voice/requests/redo via room triggers + room deletion (0 present); mutation locks swept (0 present); training index pointers (0 dangling); management gates audit (receipts RETENTION_MS, authorization history 90d, deleted 0); fences/tombstones intentionally retained (25 records, ~19–34 KB, prevents resurrection; no safe expiry defined).
- Tests (candidate): `rtdbRetention.test.js` 75/75 (7 new Wave 3 tests; 1 updated test now expects activity generation/expiry); related units (schemas/backfill/audit) combined 81/81; emulator suites — retention 17 pass/3 skipped (3 new Wave 3 tests), management 19/19, localGameSessions 4/4, authorization 9/9. Fresh-emulator scheduled-cycle E2E probe (temporary, deleted after): cycle 1 fence synthesis + presence/reference sweeps, cycle 2 actives/invite deleted, by cycle 4 terminal saved expired naturally and unfenced room + annotation deleted — ALL PASS, fresh-presence/recent-activity fixtures protected throughout.
- Sync: candidate→root verbatim `functions/src/{rtdbRetention.js,rtdbRetentionCleanup.js,retentionCoverage.js}`, `functions/test/{rtdbRetention.test.js,rtdbRetention.emulator.test.js}` (SHA256 verified; `retentionSchemas.js` unchanged since Wave 2); root unit suites 88/88. Candidate `RELEASE-MANIFEST.sha256` updated for the five paths.
- NOT deployed. Minimum targeted deployment pending approval: only `functions:cleanupRtdbRetentionScheduled` from candidate (same single-function scope as Wave 2), keeping `RTDB_RETENTION_DELETE_ENABLED=true` and `RTDB_RETENTION_MS` unset (temporary 1-hour). Auth-rules recovery remains separately pending.

### 2026-12-12 Wave 3 retention deployment (approved, deployed, incl. final live-board sweep)

- Final addition before deploy: `cleanupStaleLiveBoardState` in `retentionCoverage.js`, wired into `runScheduledRetention` as `liveBoardState` (candidate `RETENTION_MS` currency, bounded `liveBoards` scan with persisted `retentionRuns/coverageCursors.liveBoardState` cursor). A stale board clears only the teaching-session field set (mirrors `teachingSessions.js` session-end list: fen/moveHistory/playTraining/state/etc.) when `updatedAt <= now - RETENTION_MS` and owner presence is not fresh (≤90s + `online !== false`); the clear is a value-matched transaction. Singleton `savedPlay` is removed in the same transaction only when a verified `retentionFences/savedPlayGames/{uid}/{gameId}` tombstone (`status: "deleted"`, valid `deletedAt`) exists and the snapshot `updatedAt <= fence.deletedAt`. Canonical `savedPlayGames` is never touched by this sweep; fresh-presence or recent boards stay fully intact.
- Tests: candidate `rtdbRetention.test.js` includes the new live-board unit test (stale clear, fence-proven `savedPlay` removal, canonical preserved, fresh/recent protected); targeted emulator run `RETENTION_TEST_PATTERN=wave3` — 4 wave3 tests pass / 0 fail / 17 skipped (incl. new `stale live-board session fields clear while fresh-presence boards stay intact`). Candidate unit suites 82/82 before sync; root unit suites after sync 83/83 (`rtdbRetention`, `retentionSchemas`, `gameplayBackfill`, `rtdbManagementAudit`), `node --check` clean on both changed source files.
- Sync: candidate→root verbatim for `functions/src/{retentionCoverage.js,rtdbRetention.js,rtdbRetentionCleanup.js}` and `functions/test/{rtdbRetention.test.js,rtdbRetention.emulator.test.js}` (SHA256 identical). Final hashes: `retentionCoverage.js bfe63ad6…`, `rtdbRetention.js f11f15b4…`, `rtdbRetentionCleanup.js 80607177…`, `rtdbRetention.test.js 4e55709a…`, `rtdbRetention.emulator.test.js c774687e…`. Candidate `RELEASE-MANIFEST.sha256` updated and verified against files (769 lines).
- Deployed ONLY `functions:cleanupRtdbRetentionScheduled` (asia-southeast1, nodejs22) from `release-artifacts/full-app-candidate-20261205-clean` via `firebase deploy --only functions:cleanupRtdbRetentionScheduled --project iq-4u-chess-classroom`: "Successful update operation", packaged 368.61 KB. No Hosting, Security Rules, other Functions, manual invocation, manual deletion, or backfill.
- Serving revision `cleanuprtdbretentionscheduled-00017-xeq`, 100% traffic, ACTIVE (Cloud Run revision ready, created 2026-12-12T12:55:33Z). Downloaded deployed source zip (generation 1797080095897006, `gs://gcf-v2-sources-1060489675743-asia-southeast1/cleanupRtdbRetentionScheduled/function-source.zip`): SHA256 of serving `rtdbRetention.js`, `rtdbRetentionCleanup.js`, `retentionCoverage.js` each identical to candidate/manifest/root.
- Effective env preserved on the serving revision: `RTDB_RETENTION_DELETE_ENABLED=true`; `RTDB_RETENTION_MS` unset (temporary 1-hour code default). Scheduler `firebase-schedule-cleanupRtdbRetentionScheduled-asia-southeast1`: ENABLED, `0 * * * *`, `Asia/Kolkata`; last attempt 2026-12-12T12:30:03Z (pre-deploy Wave 2 revision), next scheduled 2026-12-12T13:30:02Z = 19:00 IST. Wave 3 cleanup executes on that scheduled run; nothing was invoked manually.
- Preserved by design: permanent student data (lesson progress/results/ratings, profiles/accounts, permissions/authorization, secrets), valid 90-day security audit records, genuinely active games/teaching sessions, canonical `savedPlayGames`. Known limitation retained intentionally: `retentionFences` tombstones are kept indefinitely (~200 B/deleted record) because no safe bounded expiry can be guaranteed against delayed triggers/stale-client same-ID rewrites (anti-resurrection).
- Temporary 1-hour/hourly configuration remains ACTIVE until explicit instruction to restore 48 hours (`RTDB_RETENTION_MS=172800000`) and the daily/alternate-day cron. Auth-rules recovery (candidate `database.rules.json` only, for the `lessonPermissionRevision` owner-read regression) remains separately pending approval and was NOT deployed here.

### 2026-12-12 Wave 4 — writer-side retention coverage (implemented, tested, NOT deployed)

- Wave 3 production verification (read-only REST snapshots + Logging API): 19:00 IST (13:30Z) run discovered only 2 due entries (1 localGame, 1 studentAnnotation deleted; +2 audit receipts, +2 orphan locks) because the scan cursor sat at a far-future position (Dec-14 expiry) and earlier due entries sat behind it; Wave 3's post-enrollment cursor clear then reset it. 20:00 IST (14:30Z) run discovered 84 due, physically deleted 63 (26 locals attempted, 44 saved attempted, 8 roomHistory, 5 invites, 1 room annotation), stale 3, protected 18; live-board sweep cleared 4 stale boards. Snapshot size fell 2,732,178 B (Wave 3 inventory) → 2,642,962 B (13:36Z) → 787,803 B (post-14:30Z). Remaining at ~14:55Z: rooms 0, pre-Dec-10 local games 0, local sources 4 (3 past 1h), saved sources 21 (6 past 1h by updatedAt), accepted invites 3, expiryQueue 34 entries (26 due: saved 12, roomHistory 8 for already-deleted rooms, invites 3, local 3) — these process on subsequent hourly runs; protected-at-14:30 records were largely exact-bytes mismatches that the same run's coverage pass restamped.
- Writer gaps found and corrected (candidate, synced verbatim to root):
  1. Saved games: client `pushLive` creates active records with no startedAt and the queue trigger only fired on `retentionLifecycleAt` writes the client never makes. Now: client records `startedAt` per saved game (localStorage `iq4u_play_saved_game_started_{uid}`, kept in every canonical write so retentionBytes stays exact across moves); `onSavedPlayGameWritten` stamps server `startedAt` at creation when absent/invalid (exported `stampSavedGameStartedAt`), refreshes the queue on creation/finish/left transitions, and clamps finished-game lifecycle stamps implausibly far from the trusted event time (>5m future / >24h past) to event time. `expiryQueueEntryFor` queues active/left started records immediately with generation `{gameId}:started:{startedAt}` and expiry from last activity (updatedAt ≥ startedAt, else startedAt). Abandoned/shell deletion gates accept the started generation alongside migration (boundAt = migration || started; migration records keep updatedAt≤migrationAt bound).
  2. Scores shells: `writePlayTrainingMirror` scoresByPly writes could create records invisible to coverage (not bounded-full, not shell by old def). `isShellSavedRecord` now allows scoresByPly+startedAt; new trigger `onSavedPlayGameScoresWritten` stamps startedAt and enrolls the shell entry at creation.
  3. Local-game byte stamps: claim/save/discard/end wrote records whose pre-write JSON (nulls, empty activeSessions) differs from the RTDB-stored shape, so retentionBytes went stale on those very writes and deletion failed exact-size verification until coverage restamped. All four paths now prune to the stored shape before stamping; end/discard also restamp after session/draft rewrites, end refreshes the queue, and review-copy "left" marking (localGameSessions + teacherViews trigger) restamps saved bytes.
  4. Discovery cursor: a fully-processed run whose discovery reached the horizon end now wraps the cursor to null immediately (`retentionCursorAfterRun` processedCount rule) instead of parking mid-window and starving earlier due entries.
  5. AdminWatch students index: stale live-board sweep now also removes the derived `adminWatchIndex/students/{uid}` entry when it still carries the cleared board's stamp (hash-guarded; newer mirror writes kept; new count `studentsIndexRemoved`).
- Writer audit classified already-covered (no change): local claim creation (generation+lastActivityAt+queue), rooms meta.createdAt lifecycle trigger, invites/challenges server stamps + any-write triggers, annotations (server callable stamps updatedAt + refreshes queue), presence (serverTimestamp + onDisconnect + Wave 3 sweep), voice (60s trigger), roomHistory (fence trigger), undo/draw/rematch/result fields (parent-room bound, retirement blocked while pending), teaching locks (cleared at session end; orphan `true` locks remain teacher-intent state), management gates/receipts (audit retention), Lichess token vault (permanent credential). Individual puzzle attempts are not stored as RTDB records (session scores live inside the parent local game; profile puzzleStats are protected aggregates). Rate-limit bucket is one self-refilling node per user. TeacherView generation snapshots (≤20KB) accumulate inside protected authorization pair records per assignment generation.
- Tests: candidate units 87/87 (5 new Wave 4 unit tests: cursor wrap, generation priority, active-started entry/activity refresh, scores shell, students-index removal); root units after sync 88/88. New emulator suite `rtdbRetentionWave4.emulator.test.js` 4/4 under BOTH `RTDB_RETENTION_MS=3600000` and `172800000` (creation stamps, immediate queue coverage, activity refresh, parent deletion incl. children, completed expiry). Emulator regression: rtdbRetention 18 pass/3 skipped (functions-emulator trigger tests skipped in this run mode), localGameSessions 4/4 (prune changes), rtdbManagement 19/19, authorization 9/9. Client build succeeds.
- Sync: 13 files candidate→root SHA256-identical (retentionSchemas, rtdbRetention, rtdbRetentionCleanup, retentionCoverage, teacherViews, rtdbManagement, localGameSessions, index, run-retention-emulator-tests.mjs, rtdbRetention.test, new rtdbRetentionWave4.emulator.test, usePlayBoardCore, usePlayTraining). Candidate `RELEASE-MANIFEST.sha256` regenerated (770 lines).
- NOT deployed. Exact minimum deployment when approved: from candidate — Hosting (client startedAt) + Functions `cleanupRtdbRetentionScheduled`, `onSavedPlayGameWritten`, `onSavedPlayGameScoresWritten` (modified/new triggers in teacherViews/index), `claimLocalGameSessionCallable`, `saveLocalGameSnapshotCallable`, `discardLocalGameDraftCallable`, `endLocalGameSessionCallable` (localGameSessions writers). No Security Rules, no other functions, no manual invocation/backfill. Temporary 1h/hourly config preserved; same mechanism verified at 48h.

### 2026-12-13 Wave 4 retention deployment (approved, deployed, incl. roomHistory loop fix)

- Pre-deploy fix: production overnight runs repeatedly `protected` the same 8 `roomHistory` queue entries. Root cause: `permanentlyDeleteRetiredRoomHistory` returns `room-retirement-unverified` forever when the room itself is already deleted (status `null` vs fence-marker mismatch) and never sets fence `historyDeletedAt`, so `expiryQueueEntryFor` regenerated the due entry every run. Fix in `functions/src/rtdbRetention.js` (`expiryQueueEntryFor` roomHistory branch): when the processing context proves `room == null` (room deleted), return `null` so the scheduled pass stale-removes the obsolete entry while the fence marker is preserved anti-resurrection; direct callers without a `room` key keep legacy behavior. The deletion gate itself is unchanged.
- Tests for the fix: new unit test `wave4-deploy: roomHistory queue entry is obsolete once the room is deleted (no protected loop)` and emulator test `wave4-deploy: queue entry for an already-deleted room is stale-removed, fence preserved`. Post-fix runs: candidate unit 88/88; emulator Wave4 5/5; `rtdbRetention.emulator` 18 pass/3 skipped/0 fail. Root unit regression after final sync: 89/89 (`rtdbRetention`, `retentionSchemas`, `gameplayBackfill`, `rtdbManagementAudit`).
- Security Rules compatibility verified before Hosting: deployed-lineage root `database.rules.json` vs candidate differs only by the unrelated 4-line `authorization/users/$uid/lessonPermissionRevision` owner-read addition; `liveBoards/$uid` carries no `.validate`/field restrictions in either file, so the client `startedAt` write is permitted exactly like existing fields, and server Admin SDK writes bypass rules. Security Rules were NOT deployed.
- Deployed from candidate only, exact scope: Functions `cleanupRtdbRetentionScheduled`, `onSavedPlayGameWritten`, `onSavedPlayGameScoresWritten` (new), `claimLocalGameSessionCallable`, `saveLocalGameSnapshotCallable`, `discardLocalGameDraftCallable`, `endLocalGameSessionCallable` — all "Successful update operation" except `onSavedPlayGameScoresWritten` "Successful create operation"; plus Hosting (232 files, 19 new). Serving revisions at 100%: `cleanuprtdbretentionscheduled-00018-fad`, `onsavedplaygamewritten-00008-vaf`, `onsavedplaygamescoreswritten-00001-toh`, `claimlocalgamesessioncallable-00007-qoj`, `savelocalgamesnapshotcallable-00007-rul`, `discardlocalgamedraftcallable-00007-cif`, `endlocalgamesessioncallable-00007-siw`.
- Env/scheduler preserved: `RTDB_RETENTION_DELETE_ENABLED=true`; `RTDB_RETENTION_MS` unset (temporary 1-hour code default). Scheduler `firebase-schedule-cleanupRtdbRetentionScheduled-asia-southeast1`: ENABLED, `0 * * * *`, `Asia/Kolkata`; last attempt 2026-12-13T07:30:03Z (pre-deploy Wave 3 revision), next scheduled 2026-12-13T08:30:02Z = 14:00 IST — the first Wave 4 run. No manual invocation, deletion, or backfill.
- Hosting verified live: channel `live` released 2026-12-13T07:41:33Z; `assets/play-BoHUsk-j.js` served 120,033 B (identical to candidate dist) and contains the `iq4u_play_saved_game_started` key/`startedAt`.
- Sync: final 3 files candidate→root SHA256-identical (`functions/src/rtdbRetention.js` `c12ac521…`, `functions/test/rtdbRetention.test.js` `40c73386…`, `functions/test/rtdbRetentionWave4.emulator.test.js` `af4a76cf…`). Candidate `RELEASE-MANIFEST.sha256` updated for these plus deploy-volatile entries (`.firebase` hosting cache, `database-debug.log`, `dist/index.html`); full verification 770/770.
- Remaining genuine limitations (accepted, unchanged): future-dated client `updatedAt` can delay active saved-game eligibility (bounded); `true` teaching locks are teacher-intent controls cleared at session end, not by student absence alone; teacher-view generation snapshots remain bounded data inside protected authorization pair records; management rate-limit bucket is one self-refilling record per user; `retentionFences` accumulate indefinitely by design (~200 B/deleted record, anti-resurrection).
- Temporary 1-hour/hourly configuration remains ACTIVE until explicit instruction to restore 48 hours (`RTDB_RETENTION_MS=172800000`) and the daily/alternate-day cron. Auth-rules recovery (candidate `database.rules.json` only, `lessonPermissionRevision` owner-read) remains separately pending approval and was NOT deployed here.

### 2026-12-13 Wave 5 retention corrections (approved, deployed; post-run verification pending at entry time)

- Wave 4 production verification (read-only): 08:30Z run (slot 499208, rev 00018) discovered 26, deleted 9, stale 8, protected 9, errors 0 — the 8 roomHistory loop entries stale-removed, fences preserved. DB 501,162 B (−85.6% vs initial 3,476,511 B). 09:30Z run (slot 499209, attempted 16) cut DB to 304,348 B (−91.2%); saved games 15→5. The five newly enrolled shells were NOT deleted at 09:30: their coverage-stamped `expiresAt` (09:30:07.058Z) fell ~1s after that run's discovery instant; 4 shells remain physically present and queued due for the 10:30Z run (1 of 5 already gone via the 09:30 pass). AdminWatch students: 32 remain, all >1h stale, 18 with no live board (stranded pre-Wave 4 board clears).
- New bounded sweep `cleanupStaleAdminWatchStudents` (`retentionCoverage.js`), wired into `runScheduledRetention` after `cleanupStaleLiveBoardState` with persisted cursor `retentionRuns/coverageCursors.adminWatchStudents` (`COVERAGE_BUDGET_PER_CATEGORY` bounded): removes an `adminWatchIndex/students/{uid}` entry only when entry `updatedAt <= now - RETENTION_MS` AND (canonical board absent or session-cleared container → `removedOrphaned`; or board stale with `board.updatedAt <= entry.updatedAt` → `removedStaleBoard`) AND owner presence not fresh (≤90s) AND whole-entry sha256 unchanged at transaction commit (concurrent mirror writes abort the removal; a recreated board republishes via the existing mirror writer). Entries without a valid stamp, uid mismatches, boards newer than the entry, and fresh entries are kept. Canonical `liveBoards` content is never touched.
- Tombstone (`retentionFences`) retention investigated: fences are load-bearing anti-replay state (invite accept/join blocks in `rooms.js`, challenge fences, annotation fence checks in `rtdbManagement.js`, deletion-gate generation/marker verification). No finite TTL can be proven safe — delayed Eventarc redelivery and stale-client same-ID rewrites have no hard upper bound, and RTDB rules cannot gate recreations by fence age. No expiry implemented; fences remain indefinite by design (67 records, 54,384 B at verification).
- Tests: candidate unit `rtdbRetention.test.js` 83/83 (1 new wave5 test: orphan/container/stale-board removal + newer-board/fresh/presence/mismatch/no-stamp protection); emulator Wave4 suite 6/6 (1 new wave5 test); `rtdbRetention.emulator` regression 21/21. Root unit regression after sync 90/90.
- Sync: 4 files candidate→root SHA256-identical (`retentionCoverage.js` `87114e15…`, `rtdbRetention.js` `a1e0378e…`, `rtdbRetention.test.js` `a4905fb2…`, `rtdbRetentionWave4.emulator.test.js` `a4554c68…`). Candidate `RELEASE-MANIFEST.sha256` updated (incl. deploy-volatile `database-debug.log`); full verification 770/770.
- Deployed ONLY `functions:cleanupRtdbRetentionScheduled` from candidate: serving revision `cleanuprtdbretentionscheduled-00019-jeg` at 100%. Env preserved: `RTDB_RETENTION_DELETE_ENABLED=true`, `RTDB_RETENTION_MS` unset (temporary 1-hour). Scheduler ENABLED `0 * * * *` `Asia/Kolkata`; last attempt 09:30:03Z (Wave 4 revision), next 10:30:02Z = first Wave 5 run. No Hosting, Security Rules, other Functions, manual invocation/deletion/backfill.
- Pending verification at entry time: 10:30Z run must physically delete the 4 remaining shells (queue shows 5 due saved entries) and remove orphaned AdminWatch students entries (expect ~18 orphaned + stale-board leftovers, fresh/active protected). Remaining genuine limitations unchanged from Wave 4 plus fence accumulation (indefinite by design, safety cannot be guaranteed for any TTL).
- Wave 5 post-run verification (2026-12-13T10:30Z, slot 499210, rev 00019): deleted 5/5 saved shells (queue 0, savedPlayGames total 0), AdminWatch students sweep removed 18/18 orphaned entries (kept 14 guard-protected), errors 0; DB 209,439 B (−94.0% vs initial 3,476,511 B). Temporary 1h/hourly config was still active at that point.

### 2026-12-13 Wave 6 retention restoration (approved, deployed): 48h + alternate-day 08:00 IST

- Policy restored in code (no env override present or needed): `functions/src/shared.js` `RETENTION_MS` default `172800000` (48h) and the `adminWatchIndex.js` mirror default likewise; any `RTDB_RETENTION_MS` env still wins if ever set. Category-specific periods untouched (invite 5m, challenge/voice/request 60s, presence freshness 90s and connection sweep `max(RETENTION_MS, 1h)`, unused-admin-match 24h, audit 48h receipts / 90d security audit, teaching locks teacher-intent).
- Schedule restored: `cleanupRtdbRetentionScheduled` cron `0 8 * * *` `Asia/Kolkata` (daily 08:00 trigger) with new exported gate `isAnchorEligibleScheduleTime` — executes only when `(scheduleTime - RETENTION_ANCHOR_MS) % 48h === 0` (2026-12-06 08:00 IST anchor preserved); off-anchor days return `{skipped: "off-anchor-day"}` before any claim. Slot ids remain monotonic epoch hours (no collision with pre-Dec-12 small alternate-day ids in `retentionRuns/control`), claim/dedup semantics unchanged.
- One-hour metadata reconciliation: no migration of stored queue entries required — `processQueueEntry` already recomputes `expectedEntry` from authoritative record timestamps under the active `RETENTION_MS`, rewrites out-of-sync entries, and returns `notDue` before any gate call; deletion gates independently re-verify lifecycle/migration/started bounds. Focused tests prove a record stamped under the 1h metadata cannot delete at its legacy expiry and deletes exactly at lifecycle+48h. Flipping direction only moves expiries later, so no entry becomes newly due by the restoration.
- Tests: candidate unit `rtdbRetention.test.js` 86/86 (3 new wave6 tests: shared+mirror 48h defaults via fresh dynamic import, anchor gating incl. scheduled-run skip/execute, stale-1h-metadata no-premature-deletion gate+queue recomputation; 2 temp-policy fixtures updated to restored thresholds — presence 72h/2h, coverage deletion at +49h). Emulator: Wave4 suite 7/7 (1 new wave6 reconciliation test), `rtdbRetention.emulator` 21/21 (scheduler fixtures aligned to anchor days; cron assertion updated to `0 8 * * *`). Root unit regression after sync 93/93.
- Sync: 6 files candidate→root SHA256-identical (`shared.js` `5754bbff…`, `adminWatchIndex.js` `ee400d66…`, `rtdbRetention.js` `725bc62d…`, `rtdbRetention.test.js` `55ee706d…`, `rtdbRetentionWave4.emulator.test.js` `dfd87ef8…`, `rtdbRetention.emulator.test.js` `c4a965bb…`). Candidate `RELEASE-MANIFEST.sha256` updated incl. deploy-volatile `database-debug.log`; full verification 770/770.
- Deployed from candidate exactly 32 traced affected functions (32/32 "Successful update operation"): `cleanupRtdbRetentionScheduled`; queue triggers `queueInvitationLifecycle`, `queueChallengeLifecycle`, `queueLocalGameLifecycle`, `queueSavedGameLifecycle`, `queueRoomRetirementLifecycle`, `queueRoomActivityLifecycle`, `queueRoomLinkExpiry`; `onSavedPlayGameWritten`, `onSavedPlayGameScoresWritten`; local-game callables `claim/save/discard/endLocalGameSessionCallable`; 14 rooms callables executing retention refresh paths (`createPlayInvitation`, `acceptPlayInvitation`, `finishRoomByClock`, `configurePlayInvite`, `setRoomBoard`, `cancelPlayRoom`, `transitionPlayRoomStatus`, `finishPlayRoomAction`, `setRoomSpectator`, `acceptPlayInvite`, `joinPlayInviteRoom`, `applyRoomMove`, `claimRoomDraw`, `joinAdminMatchSeat` +Callable); `listRtdbManagementDirectoryCallable`, `listSavedPlayGamesCallable`, `writeBoardAnnotationCallable`; `backfillAdminWatchIndexCallable`. Excluded after tracing: fixed-duration triggers (`expireUnanswered*`), duration-independent writers (heartbeat, student-view publisher, local-session-removed restamp), all unrelated functions, Hosting and Security Rules. No manual invocation/deletion/backfill.
- Deployed configuration verified: `cleanuprtdbretentionscheduled-00020-pun` serving 100%; spot-checked writers (`onsavedplaygamewritten-00009-juc`, `applyroommovecallable-00018-pob`, `queuesavedgamelifecycle-00007-qip`) at new revisions 100%; `RTDB_RETENTION_DELETE_ENABLED=true` preserved on cleanup, `RTDB_RETENTION_MS` unset everywhere checked (48h now from code default on every redeployed writer consistently). Scheduler `firebase-schedule-cleanupRtdbRetentionScheduled-asia-southeast1`: ENABLED, `0 8 * * *`, `Asia/Kolkata`, next fire `2026-12-14T02:30:00Z` = 2026-12-14 08:00 IST — the next anchor-eligible execution (anchor + 8 days; Dec 15 gated off, Dec 16 next).
- Remaining genuine limitations unchanged: fences accumulate indefinitely by design (no provably safe TTL); `true` teaching locks clear at session end only; future-dated client `updatedAt` can boundedly delay active saved-game eligibility; teacher-view snapshots remain inside protected authorization records; per-user rate-limit bucket self-refills. Auth-rules recovery (`lessonPermissionRevision` owner-read in candidate `database.rules.json` only) remains separately pending approval, NOT deployed.

### 2026-12-18 Emergency retention switch & admin sync test fix (implemented, tested, NOT deployed)

- **Emergency retention switch**: Added runtime flag `retentionConfig/emergencyDisableDeletion` (boolean) providing an immediate, redeploy-free kill switch for both immediate lifecycle deletion (`finalizePreviousPlayGame`) and scheduled cleanup (`cleanupRtdbRetentionScheduled`). Implementation:
  - `functions/src/rtdbRetention.js`: exported `isRetentionEmergencyDisabled({ database })` reads the flag; `runScheduledRetention` gates all destructive operations with `deletionEnabled = RETENTION_DELETE_ENABLED && !emergencyDisabled` and reports `mode: "dry-run", deletionEnabled: false` when active.
  - `functions/src/localGameSessions.js`: `finalizePreviousPlayGame` checks the flag before `delete-immediately` or `compact-retain` actions; returns `{ ok: false, action: "preserved-emergency-disable", legalPlies, reason: "retention-emergency-disable" }` preserving the local/saved game; normal gameplay (new game/leave) continues.
  - Activation: `firebase database:set /retentionConfig/emergencyDisableDeletion true --project iq-4u-chess-classroom` (Admin SDK bypasses rules); deactivation: set `false`. No gameplay disruption.
- **Admin student sync test fix**: `tests/admin-student-sync.test.js` updated to include `attemptedSan: null` in expected submission object, matching `toAdminStudentSummary` output which normalizes missing to `null`. Test now **6/6 PASS**.
- **Tests added/updated**: `retentionLifecycle.test.js` +1 test (emergency switch preserves short and long games); `rtdbRetention.test.js` +1 test (emergency switch forces scheduled dry-run, preserves due records). Total focused suites: **11/11** (retentionLifecycle) + **91/91** (rtdbRetention) + **6/6** (admin sync) = **108/108 PASS**.
- **Manifest verification**: `node tmp/verify-manifest.mjs` → `entries=813 ok=813 mismatches=0 missing=0` after updating hashes for `functions/src/rtdbRetention.js`, `localGameSessions.js`, `functions/test/retentionLifecycle.test.js`, `functions/test/rtdbRetention.test.js`, `tests/admin-student-sync.test.js`.
- **Scope**: 63 affected / 19 unaffected functions (dependency trace `tmp/dependency-trace2.mjs`); 4 new callables (`finalizePreviousPlayGameCallable`, `saveFinalGameScoresCallable`, `recordTacticsReviewCallable`, `setTeacherWatchCallable`); 59 updated existing. Candidate `RELEASE-MANIFEST.sha256` 813 entries verified.
- **Updated docs**: `RELEASE-REVIEW.md` updated with emergency switch, corrected function counts, updated test counts, manifest verification, and deployment order analysis. `RELEASE-SCOPE.json` unchanged (production deployment authorized true, automatic deletion false).
- **Deployment readiness**: Candidate verified for targeted rollout (`database.rules.json` + Hosting + 63 affected Functions). Emergency switch provides operational kill switch without redeployment. Auth-rules recovery (`lessonPermissionRevision` owner-read) still pending separate approval. No production deployment authorized.
