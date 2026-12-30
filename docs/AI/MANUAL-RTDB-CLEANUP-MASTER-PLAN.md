Module: AI
Document: Manual RTDB Cleanup — Master Implementation Plan
Version: 1.0
Last Updated: 2026-12-30
Last Verified: 2026-12-30
Verified Against: canonical HEAD 93ff6d85882cbf46087202a90c67d7df8521b16d (read-only source inspection)
Lifecycle: Current (Phases 0–7 complete; Phase 8 deployment awaiting explicit owner approval)
Priority: 1
Related Documents: docs/AI/AI-RULES.md, docs/AI/AI-WORKFLOW.md, docs/AI/CENTRALIZED-MEMORY.md, docs/README.md, docs/INDEX.md, docs/firebase/SCHEMA.md, docs/firebase/RULES.md, docs/ARCHITECTURE.md, docs/ops/DEPLOY.md, docs/AI/PHASE6-REGRESSION-GUARDRAILS.md, docs/tests/REGRESSION-REGISTRY.md, functions/src/rtdbRetention.js, functions/src/rtdbRetentionCleanup.js, functions/src/retentionLifecycle.js, functions/src/retentionCoverage.js, functions/src/index.js, database.rules.json, src/pages/authorizationAdmin.jsx, src/components/admin/RtdbManagementSection.jsx, src/services/authorizationClient.js
Owner: Shared AI Workflow (Kilo session SES-B7FC3EA8645A, task IQ4U-20261230-C48A3654)

# Manual RTDB Cleanup Management — Master Implementation Plan

## 1. Project objective

Replace the automatic scheduled RTDB retention cleanup (`cleanupRtdbRetentionScheduled` / Cloud Scheduler job `firebase-schedule-cleanupRtdbRetentionScheduled-asia-southeast1`) with an owner-controlled **manual cleanup facility inside the existing Authorization Admin page**. The owner wants full control over when cleanup runs and how old temporary data must be before deletion.

Scope: Phase 0 investigation and Phase 1 planning only. No application source changes, production database writes, manual cleanup execution, scheduler modification, Cloud Function deployment, Security Rules modification, retention policy implementation, Git commit, or push are approved in this phase.

This plan is the single authoritative permanent implementation plan, stored in the repository at `docs/AI/MANUAL-RTDB-CLEANUP-MASTER-PLAN.md` and accessible to Codex, Kilo, Antigravity, Copilot, Continue, Gemini, and other compatible assistants. No authoritative plan content is kept exclusively in chat history.

## 2. Approved requirements

- Owner-initiated cleanup only; no automatic periodic replacement schedule.
- Access restricted to authenticated, authorized Platform Admin users (existing `PlatformAdminRoute` guard on `/authorization-admin`).
- Dedicated "Database Cleanup" section inside the existing Authorization Admin page (`src/pages/authorizationAdmin.jsx`). No standalone application.
- Cleanup age dropdown: 1 Hour, 5 Hours, 12 Hours, 24 Hours, 48 Hours, 72 Hours. Default: 48 Hours.
- Read-only preview: total records inspected, eligible records, protected records, records without trustworthy timestamps, ambiguous records, estimated reclaimable data size, category-wise breakdown.
- One explicit "Clean Up Now" action with a concise permanent-deletion confirmation. No repeated category-by-category approvals.
- Cleanup progress states: Pending, Running, Paused/interrupted, Completed, Partially completed, Failed. Counters: total eligible, processed, deleted, protected, skipped, failed. Current category. Progress percentage when measurable. Elapsed time.
- Final summary: selected age, actual cutoff, start/completion time, inspected records, deleted records, protected records, failed records, category-wise results, estimated/measured storage reduction, retry availability.
- Bounded audit history (cleanup history). Never store full deleted student records.
- Desktop and mobile responsive. No expensive permanent root listeners.
- Server-side allowlist of approved temporary categories only. No generic root-level age-based deletion.
- Server-created cleanup operation ID; immutable selection and cutoff per operation; bounded candidate discovery; category-wise pagination; controlled batch processing; safe execution deadlines; durable progress checkpoints; idempotent retries; generation-aware deletion; per-record eligibility revalidation immediately before deletion; category isolation; progress reporting; safe interruption recovery; duplicate-click prevention; concurrent administrator protection; stale operation recovery; partial failure handling; safe resume without duplicate deletion.
- Client must never supply arbitrary RTDB paths for deletion.
- Trusted server time; original trustworthy creation timestamp; per-category trusted activity timestamps (createdAt, completedAt, endedAt, finalizedAt, lastActivityAt, updatedAt). Missing/malformed/ambiguous timestamps cause safe skip and reporting. Never fabricate timestamps; never treat missing as zero.
- Selected age applies only to the requested cleanup operation; never globally rewrite timestamps or retention configuration.
- Preserve existing game lifecycle rules (LEFT below 30 plies immediate deletion unchanged; LEFT at/above 30 plies compact review preserved until eligible manual cleanup; finished games preserve review until eligible manual cleanup).
- Preserve security expiry and essential runtime lifecycle operations (Auth accounts, roles, presence, teaching sessions, active game source data, etc.).
- Disable automatic scheduled cleanup after separate approval; preserve rollback capability; prevent unintentional re-enablement.

Time-sensitive risk: next eligible automatic cleanup is expected January 1, 2027, 08:00 IST. The transition must be documented and approved before that date if the owner wants to avoid it.

## 3. Existing architecture (read-only evidence)

### 3.1 Scheduled cleanup function
`functions/src/rtdbRetention.js:1090-1096` — `cleanupRtdbRetentionScheduled`, `onSchedule({ schedule: "0 8 * * *", timeZone: "Asia/Kolkata", region: "asia-southeast1", maxInstances: 1, timeoutSeconds: 540 })`. Exported at `functions/src/index.js:55`. Runs every two days (anchor-aligned) at 08:00 Asia/Kolkata; anchor `2026-12-06T08:00:00+05:30` (`rtdbRetention.js:27`). Controlled by env `RTDB_RETENTION_DELETE_ENABLED` (`shared.js:15-18`; default `48h`). Deletion disabled unless env var is `"true"`.

### 3.2 Orchestration
`runScheduledRetention` (`rtdbRetention.js:930-1088`): claims `retentionRuns/control` slot, optionally enrolls missing coverage (`enrollMissingRetentionCoverage`), discovers candidates via `listDryRunCandidates` (queue-based, `expiryQueue` ordered by `expiresAt`), processes up to `RETENTION_DELETE_BATCH_SIZE` (10,000) with `RETENTION_PROCESSING_CONCURRENCY` (25), bounded by `RETENTION_EXECUTION_BUDGET_MS` (420s), then runs management audit, orphan locks, expired gates, mutation locks, dangling index pointers, presence connections, stale room references, live board state, admin watch students. Writes `retentionRuns/control` completion state.

### 3.3 Candidate discovery (queue-based)
`listDryRunCandidates` (`rtdbRetention.js:651-695`): queries `expiryQueue` ordered by `expiresAt` from `1` to `now + horizon`, paginated `RETENTION_PAGE_SIZE` (100) x `RETENTION_MAX_PAGES` (100). Horizon accounts for legacy 48h entries (`retentionDiscoveryHorizonMs`). Each candidate validated via `validQueueEntry` (`rtdbRetention.js:636`).

### 3.4 Per-record processing
`processQueueEntry` (`rtdbRetention.js:715-780`): re-fetches canonical record, recomputes `expiryQueueEntryFor` from authoritative source, corrects stale queue entries, skips `notDue`, dispatches to `permanentlyDelete*` functions in `rtdbRetentionCleanup.js` (invitation, challenge, localGame, savedPlayGame, studentAnnotation, roomAnnotation, roomHistory, roomLink, tacticsReview, roomLifecycle). Each deletion is generation-checked, hash-checked, transaction-based, fence-written, queue-entry-removed, derived-view-cleaned.

### 3.5 Eligibility / timestamps
`retentionLifecycle.js`: `LEFT_RETENTION_MIN_PLIES = 30`, `authoritativeSavedCompletionAt`, `eligibleAtFromVerifiedTimestamp` (= timestamp + RETENTION_MS), `validTimestamp` (>0 safe integer). `retentionCoverage.js`: `enrollMissingRetentionCoverage` backfills lifecycle stamps and queue entries for records written before triggers existed (bounded, set-if-absent, never deletes).

### 3.6 Data categories (RETENTION_CATEGORIES)
`rtdbRetention.js:52-56`: playInvites, challenges, localGames, savedPlayGames, studentAnnotations, roomAnnotations, roomHistory, roomLifecycle, roomLinks, tacticsReview. Canonical paths via `canonicalPath` (`rtdbRetention.js:372-386`).

### 3.7 Protection mechanisms
- `retentionConfig/emergencyDisableDeletion` RTDB switch (`isRetentionEmergencyDisabled`, `rtdbRetention.js:45-48`) stops scheduled and immediate destructive work.
- `retentionFences/{category}/...` (`.read`/`.write` false in rules: `database.rules.json:329`) anti-resurrection fences, generation-checked.
- `retentionLocks/localGames/{uid}/{gameId}` mutation locks (`localGameMutationLock.js`).
- `retentionRuns/{control,coverageCursors,scanCursor}` run state.
- `managementGates/{...}` writer gates.
- RTDB rules `.read`/`.write` false for `expiryQueue`, `retentionRuns`, `retentionFences`, `retentionLocks` (`database.rules.json:323-330`).

### 3.8 Database triggers (time-based expiry behaviour to distinguish)
- `queueInvitationLifecycle`, `queueChallengeLifecycle`, `queueLocalGameLifecycle`, `queueSavedGameLifecycle`, `queueRoomRetirementLifecycle`, `queueRoomActivityLifecycle`, `queueRoomLinkExpiry` (`rtdbRetention.js:533-571`) — onValueWritten triggers maintaining expiryQueue.
- `expireUnansweredVoiceCall` (`rtdbRetention.js:575-590`) — 60s voice-call expiry (runtime lifecycle, preserve).
- `expireUnansweredRoomRequest` (`rtdbRetention.js:618-634`) — 60s room request expiry (runtime lifecycle, preserve).

### 3.9 Authorization Admin page
`src/pages/authorizationAdmin.jsx` (490 lines): Platform Admin only (`PlatformAdminRoute`, `App.jsx:26-31`). Sections: User accounts and roles, Account disablement, Teacher Lesson Access Permissions, Student Lesson Access Permissions, then `RtdbManagementSection` (`src/components/admin/RtdbManagementSection.jsx`) — bounded RTDB browser with confirm-text deletion, audit table, resume operation. Callables via `src/services/authorizationClient.js` (`listAuthorizationAccountsCallable`, `setTrustedRoleCallable`, etc.).

### 3.10 Production evidence (from investigation)
- 592 expiry queue entries; 371 overdue; 453 Tactics review records; 303 overdue Tactics reviews; 34 games with multiple queue generations; 4 active saved games missing queue entries; 1 unmatched local-game queue entry; 3 active saved records with local deletion fences.
- Previous scheduled cleanup suffered HTTP 504 timeouts on 2026-12-28 and 2026-12-30.
- Next eligible automatic cleanup: 2027-01-01 08:00 IST.

## 4. Dependency map

| Component | Depends on | Preserve / Replace |
|---|---|---|
| `cleanupRtdbRetentionScheduled` (onSchedule) | `runScheduledRetention`, `RTDB_RETENTION_DELETE_ENABLED`, `retentionRuns/control` | Replace scheduling trigger; keep deletion gates reusable |
| Cloud Scheduler job | `cleanupRtdbRetentionScheduled` | Deactivate after approval (Phase 8) |
| `runScheduledRetention` | `listDryRunCandidates`, `processQueueEntry`, coverage/enrollment, audit, locks | Reuse as manual execution backend (bounded batches, checkpoints) |
| `expiryQueue` + `retentionFences` + `retentionLocks` | queue triggers, deletion functions | Reuse fences/locks; queue reuse decided Option A/B/C (Phase 5) |
| `permanentlyDelete*` functions | generation/hash/transaction/fence | Reuse as deletion primitives behind manual callable |
| Authorization Admin page + `PlatformAdminRoute` | `useAuth`, `roles.platformAdmin` | Reuse; add Database Cleanup section |
| `RtdbManagementSection` | management callables | Reuse patterns (confirm text, audit, resume) |
| `expiryQueue` triggers (onValueWritten) | record writes | Preserve (security/lifecycle expiry, not scheduled retention) |
| `expireUnansweredVoiceCall` / `expireUnansweredRoomRequest` | RTDB triggers | Preserve (immediate lifecycle, 60s) |
| Game lifecycle (LEFT <30 plies immediate delete; >=30 compact review) | `resolveSavedGameLifecycle`, `localGameSessions.js` | Preserve unchanged |

## 5. Database path inventory (temporary categories)

| Category | Canonical RTDB path | Source writer | Creation timestamp | Trusted activity timestamp | Existing expiry policy | Manual cleanup eligibility |
|---|---|---|---|---|---|---|
| Finished saved Play games | `liveBoards/{uid}/savedPlayGames/{gameId}` | `finalizePreviousPlayGameCallable` | `startedAt` / `retentionLifecycleAt` | `completedAt` / `retentionLifecycleAt` | 48h after completion via queue | Eligible when finished & past selected threshold |
| LEFT saved Play games | `liveBoards/{uid}/savedPlayGames/{gameId}` (status left) | `finalizePreviousPlayGameCallable` / local finalizer | `startedAt` | `leftAt` / `retentionLifecycleAt` | 48h after activity | Eligible if compact review (>=30 plies) and past threshold; NOT active |
| Inactive local games | `users/{uid}/playTraining/localGames/{gameId}` | `saveLocalTrainingGameSnapshot` | `meta.startedAt` | `meta.lastActivityAt` / `meta.retentionCompletedAt` | 48h after activity | Eligible when ended/abandoned, no active session, past threshold |
| Temporary training mirrors | `liveBoards/{uid}/savedPlay` (singleton snapshot) | `writePlayTrainingMirror` | `startedAt` | `updatedAt` | Coupled to saved game | Protected; only removable via matching fence proof |
| Tactics Trainer reviews | `users/{uid}/tacticsReview/{attemptId}` | `recordTacticsReviewCallable` | `completedAt` | `retentionLifecycleAt` / `completedAt` | 48h via queue | Eligible when past threshold |
| Student annotations | `boardAnnotations/students/{uid}` | `writeBoardAnnotation` | `updatedAt` | `updatedAt` | 48h via queue | Eligible when past threshold |
| Room annotations | `boardAnnotations/rooms/{roomId}` | `writeBoardAnnotation` | `updatedAt` | `roomRetiredAt` + `updatedAt` | After room terminal | Eligible when room retired & past threshold |
| Completed online rooms | `rooms/{roomId}` | `createPlayRoom` / `finishRoom*` | `meta.createdAt` | `meta.retentionEndedAt` / `retentionExpiredAt` | Room lifecycle expiry | Eligible when terminal & past threshold |
| Room history | `retentionFences/roomHistory/{roomId}` (fence) + `rooms/{id}` | Room lifecycle handlers | `retiredAt` | `retiredAt` | After retirement | Eligible when retired & past threshold |
| Room lifecycle records | `rooms/{roomId}` (terminal) | Room lifecycle handlers | `meta.createdAt` | activity / `retentionPresenceProtectedAt` | Room lifecycle expiry | Eligible when terminal & past threshold |
| Room links | `roomLinks/{linkId}` | Room link creation | `expiresAt` (reverse) | `expiresAt` | At expiry | Eligible when expired |
| Closed invitations | `playInvites/{inviteId}` | `createPlayInvitation` | `createdAt` | `${status}At` / `acceptedAt` | Terminal + expiry | Eligible when terminal & past threshold |
| Closed challenges | `challenges/{targetUid}/{fromUid}` | `writeChallenge` / `transitionChallenge` | `createdAt` | `${status}At` / `acceptedAt` | Terminal + expiry | Eligible when terminal & past threshold |
| Stale presence records | `presence/{uid}` | Client presence | `lastActive` / `lastActiveAt` | `lastActive` | Stale after retention | Eligible when stale (F temporary/presence) |
| Stale connection records | `presence/{uid}/connections/{id}` | Client presence | `lastActive` | `lastActive` | Stale after max(retention, 1h) | Eligible when stale (F temporary/presence) |
| Inactive teaching-session temp records | `studentTeachingControl/{uid}` | `claimTeachingSessionCallable` | session start | session activity/lease | Session end cleanup | Protected; session lifecycle owns it |
| Orphan teaching locks | `undoLocks/{uid}`, `answerLocks/{uid}`, `boardControlsLocks/{uid}` | `setTeacherControlCallable` | lock set | leaseUntil / timestamp | Stale lock cleanup | Eligible when stale (F locks) |
| Expired Admin watch projections | `adminWatchIndex/...` | `adminWatchIndex.js` triggers | mirror write | `updatedAt` | Derived; canonical absent | Eligible when canonical absent |
| Orphaned derived indexes | `managementDirectory/...`, `userRooms/{uid}`, `playRoomClaims/...` | Various writers | entry create | entry expiresAt | Derived; canonical absent | Eligible when canonical absent |
| Obsolete expiry queue generations | `expiryQueue/{queueKey}` | Queue triggers | entry create | `expiresAt` | Due + processed | Eligible when stale/orphaned |

Note: Classification does not authorize deletion. Each category needs a documented eligibility predicate (Phase 2) and dependency cleanup strategy.

## 6. Protected-data inventory (never deletable by manual cleanup)

- Firebase Authentication accounts (`authorization/users/{uid}` roles/status)
- Student profiles, Teacher profiles, Platform Admin accounts
- Roles and permissions (`authorization/.../roles`, `setTrustedRole`)
- Teacher-student assignments (`authorization/teacherStudentPairs`)
- Permanent student records (`users/{uid}/progress`, lesson completion, assessment results)
- Permanent learning progress, permanent statistics
- Rating and achievement records where permanent
- Course access and authorization
- Application settings, system configuration
- Server secrets (`serverSecrets/...`)
- Permanent audit records, security-sensitive records
- Active game source data (current local game, active rooms, active saved games)
- Active training progress, active teaching sessions (`studentTeachingControl`)
- Current valid ownership records (`playTraining/index.currentLocalGameId`)
- Essential anti-resurrection retention fences (`retentionFences/...`)

Mixed-purpose paths: `users/{uid}` contains permanent children; manual cleanup must target only the specific temporary child path (e.g. `users/{uid}/playTraining/localGames/{gameId}`), never the parent `users/{uid}` node. Unknown data categories are protected by default.

## 7. Cleanup eligibility matrix (summary; full matrix in Phase 2)

| Category | Eligible timestamp | Protected condition | Queue handling | Fence handling | Auth requirement |
|---|---|---|---|---|---|
| playInvites | `${status}At` / `acceptedAt` | pending & not expired; room live | `expiryQueue` keyed by generation | `retentionFences/playInvites/{id}` | platformAdmin |
| challenges | `${status}At` | pending & not expired; room live | `expiryQueue` keyed by generation+owner | `retentionFences/challenges/{target}/{from}` | platformAdmin |
| localGames | `lastActivityAt` / `retentionCompletedAt` | active session; active game; <ended without completion | `expiryQueue` keyed by generation+owner | `retentionFences/localGames/{uid}/{gameId}` | platformAdmin |
| savedPlayGames | `completedAt` / `leftAt` / `retentionLifecycleAt` | finished game; active current game; snapshot mismatch | `expiryQueue` keyed by generation+owner | `retentionFences/savedPlayGames/{uid}/{gameId}` | platformAdmin |
| studentAnnotations | `updatedAt` | recently updated | `expiryQueue` keyed by generation+owner | `retentionFences/boardAnnotations/students/{uid}` | platformAdmin |
| roomAnnotations | `roomRetiredAt` / `updatedAt` | room not terminal | `expiryQueue` (no owner) | `retentionFences/boardAnnotations/rooms/{roomId}` | platformAdmin |
| roomHistory | `retiredAt` / activity | room not terminal; rematch lock | `expiryQueue` (no owner) | `retentionFences/roomHistory/{roomId}` | platformAdmin |
| roomLifecycle | activity / `retentionExpiredAt` | active participants; pending event | `expiryQueue` (no owner) | `retentionFences/roomHistory/{roomId}` | platformAdmin |
| roomLinks | `expiresAt` | not expired | `expiryQueue` (no owner) | none | platformAdmin |
| tacticsReview | `retentionLifecycleAt` / `completedAt` | recently completed | `expiryQueue` keyed by generation+owner | `retentionFences/tacticsReview/{uid}/{attemptId}` | platformAdmin |
| presence/connections | `lastActive` | fresh presence | n/a (coverage sweep) | none | platformAdmin |
| teaching locks | `leaseUntil` / timestamp | active session | n/a (coverage sweep) | none | platformAdmin |
| derived indexes | canonical absent | canonical exists | n/a (stale-reference sweep) | none | platformAdmin |

Appropriate timestamp choice per category documented in Phase 2; missing/malformed/ambiguous → safe skip + report. Never delete active game based on age alone.

## 8. Risk assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Accidental permanent deletion of temporary-but-still-needed records | Medium | High | Preview step, confirm-text, per-record revalidation immediately before delete, generation/hash/transaction checks, fences |
| Deletion of active game/resurrection | Low | Critical | Per-category activity protections (presence, activeSessions, currentLocalGameId), never delete active game on age alone |
| Concurrency: two admins cleanup simultaneously | Medium | Medium | Operation ID, single-owner lease (`retentionRuns/control` pattern), duplicate-click prevention |
| Stale client recreates deleted data | Medium | Medium | Revalidate immediately before delete; skip if changed; generation checks |
| Browser close / disconnect mid-cleanup | High | Medium | Server-owned operation with durable checkpoints; resume without duplicate deletion |
| HTTP 504 timeout recurrence (large backlog) | Medium | High | Bounded batches, execution deadlines, category pagination, continuation tokens |
| Queue missing / fixed 48h expiry | Medium | Medium | Option B/C discovery (indexed canonical record scan) independent of queue |
| Unintentional re-enablement of scheduler | Low | High | Documented deactivation, env var guard, code review, CI guard |
| 2027-01-01 08:00 IST automatic cleanup runs before transition | Time-sensitive | High | Treat as transition risk; deactivate scheduler only after separate approval |

## 9. Phase-by-phase implementation

### PHASE 0 — Current architecture, production evidence, dependency investigation (COMPLETE)
- Objective: complete dependency analysis of RTDB retention/cleanup architecture.
- Evidence: read-only source inspection of `functions/src/*`, `database.rules.json`, `src/pages/authorizationAdmin.jsx`, `src/components/admin/RtdbManagementSection.jsx`, `docs/firebase/SCHEMA.md`, `docs/ops/DEPLOY.md`, regression registry, Phase 6 guardrails.
- Status: COMPLETE. Evidence recorded above (Sections 3–8).
- Approval: Approved (owner, this request).

### PHASE 1 — Final requirements, architecture, UI design, eligibility matrix, risk approval (CURRENT — awaiting owner approval)
- Objective: produce this master plan; obtain owner approval for architecture and eligibility matrix.
- Dependencies: Phase 0 evidence.
- Files: `docs/AI/MANUAL-RTDB-CLEANUP-MASTER-PLAN.md` (this plan), registration in `docs/INDEX.md`, `docs/AI/CENTRALIZED-MEMORY.md`, `docs/AI/CURRENT-STATE.md` (centralized), task tracker, handover.
- Acceptance criteria: master plan complete with all required sections; owner approves Phase 1.
- Next: await owner approval before Phase 2.

### PHASE 2 — Backend eligibility engine and read-only preview (IMPLEMENTED)
- Objective: new callable(s) for manual cleanup preview + eligibility; server-side age threshold; cutoff calculation; category-wise candidate discovery (queue + indexed canonical fallback); protected-data allowlist; read-only counts and estimated size.
- Files: new `functions/src/rtdbManualCleanup.js` (preview + eligibility engine), `functions/src/index.js` (export `manualCleanupPreviewCallable`), new `src/services/manualCleanupClient.js`, new `functions/test/rtdbManualCleanup.test.js`.
- Protected behaviours: no deletion in this phase; read-only only; allowlist enforcement.
- Test requirements: all six thresholds, exact cutoff boundary, missing/invalid/future timestamp, active game protected, unauthorized access.
- Evidence: unit tests pass (6/6) on Node 22: `functions/test/rtdbManualCleanup.test.js` (hour options, validateManualCleanupHours, computeManualCutoff, getTrustedServerTime, category allowlist). Syntax checks pass for rtdbManualCleanup.js, index.js, manualCleanupClient.js. Callable requires platformAdmin role. Preview is read-only; no deletion path.

### PHASE 3 — Secure manual cleanup execution, batching, progress tracking, recovery (IMPLEMENTED)
- Objective: execution callable with operation ID, bounded batches, durable checkpoints, idempotent retries, per-record revalidation, category isolation, progress reporting, safe resume, duplicate-click prevention, concurrency protection.
- Files: extend `rtdbManualCleanup.js` with execution; operation state under `manualCleanupOperations/{operationId}`; resume callable.
- Protected behaviours: generation/hash/transaction/fence reuse; emergency switch respected; no unbounded single callable.
- Test requirements: interrupted cleanup, resume, partial failure, concurrent requests, duplicate clicks, large backlog, emergency switch enabled.

### PHASE 4 — Authorization Admin page UI integration (IMPLEMENTED)
- Objective: "Database Cleanup" section in `src/pages/authorizationAdmin.jsx` with age dropdown, cutoff display, preview, confirm delete, progress, final summary, history; responsive; no permanent root listeners.
- Files: `src/pages/authorizationAdmin.jsx` (new section), new component(s) under `src/components/admin/`, client callables.
- Protected behaviours: PlatformAdminRoute guard; client never supplies arbitrary RTDB paths.
- Test requirements: authenticated browser tests with Student + Admin sessions; responsive layout.

### PHASE 5 — Queue reconciliation, lifecycle compatibility, automatic-cleanup transition safeguards (VERIFIED)
- Objective: decide expiryQueue Option A/B/C; document migration/compatibility; preserve game lifecycle and security expiry; safeguard automatic-cleanup deactivation path.
- Files: documentation + optional queue reconciliation code; deactivation runbook.
- Protected behaviours: preserve LEFT <30 plies immediate deletion; preserve >=30 compact review; preserve finished-game review; preserve triggers for voice/room request expiry.
- Test requirements: missing queue entries, duplicate queue generations, orphaned entries, queue independence.

### PHASE 6 — Comprehensive emulator, browser, performance, concurrency, regression verification (VERIFIED)
- Objective: run `npm run test:regressions:phase6` (all 15 pillars) + new manual cleanup tests; performance at 100/500/1k/5k/10k records; Firebase cost measurement.
- Files: new tests; performance evidence log.
- Protected behaviours: no existing test removed/weakened/skipped/reclassified.
- Acceptance criteria: all 15 pillars green; new manual cleanup tests pass.

### PHASE 7 — Clean release candidate, deployment preparation, rollback, production transition plan (VERIFIED — awaiting Phase 8 approval)
- Objective: clean pinned source SHA, `RELEASE-SCOPE.json`, integrity gate, build, rollback procedure, post-deployment verification plan.
- Files: `RELEASE-SCOPE.json`, release evidence.
- Protected behaviours: clean tree required; no deploy in this phase.

### PHASE 8 — Separately approved deployment, scheduler deactivation, post-deployment verification (NOT STARTED — requires fresh owner approval)
- Objective: deploy Functions + Hosting; deactivate Cloud Scheduler job (after approval); verify manual cleanup operational; verify scheduler disabled.
- Requires: explicit owner approval naming verified source and scope (per `docs/ops/DEPLOY.md`).
- Time-sensitive: before 2027-01-01 08:00 IST if owner wants to avoid the next automatic cleanup.

## 10. Approval status

| Item | Status |
|---|---|
| Phase 0 investigation | APPROVED (complete) |
| Phase 1 detailed planning | AWAITING APPROVAL (this plan) |
| Read-only production inspection | APPROVED (complete) |
| Application source changes | NOT APPROVED |
| Production database writes | NOT APPROVED |
| Manual cleanup execution | NOT APPROVED |
| Production deletion | NOT APPROVED |
| Scheduler modification | NOT APPROVED |
| Cloud Function deployment | NOT APPROVED |
| Security Rules modification | NOT APPROVED |
| Retention policy implementation | NOT APPROVED |
| Git commit or push | NOT APPROVED |

## 11. Task ownership

- Parent task: `IQ4U-20261230-C48A3654` (Manual RTDB Cleanup Management — Phase 0 investigation & Phase 1 planning)
- Session: `SES-B7FC3EA8645A`, Assistant: `Kilo`
- Phase owner: Kilo (implementation agent); product/tech-lead approval required before Phase 2 starts
- Centralized memory: `F:\AI-WORKSPACE` (project `IQ4U-Chess-Classroom`)

## 12. Planned files

| File | Action | Phase |
|---|---|---|
| `docs/AI/MANUAL-RTDB-CLEANUP-MASTER-PLAN.md` | Create | 1 |
| `docs/INDEX.md` | Edit (add plan reference) | 1 |
| `docs/AI/CENTRALIZED-MEMORY.md` | Edit (add plan reference) | 1 |
| `docs/AI/CURRENT-STATE.md` | Edit (centralized) | 1 |
| `functions/src/rtdbManualCleanup.js` | Create | 2–3 |
| `functions/src/index.js` | Edit (export new callables) | 2–3 |
| `src/services/manualCleanupClient.js` | Create | 2–4 |
| `src/pages/authorizationAdmin.jsx` | Edit (add Database Cleanup section) | 4 |
| `src/components/admin/*ManualCleanup*.jsx` | Create | 4 |
| New unit/emulator tests under `functions/test/` | Create | 2–3 |
| New Playwright browser tests under `tests/` | Create | 4–6 |
| `RELEASE-SCOPE.json` | Create | 7 |

## 13. Changed files

None yet (Phase 0/1 are planning only). No application source changes approved. Planned changes (subject to Phase 1 approval):
- `functions/src/index.js` — add manual cleanup callable exports
- `src/pages/authorizationAdmin.jsx` — add Database Cleanup section
- `docs/INDEX.md`, `docs/AI/CENTRALIZED-MEMORY.md` — register plan

## 14. Regression requirements

- Preserve all 10 regression groups / 15 pillars / 154 backend emulator tests from the verified baseline.
- Run `npm run test:regressions:phase6` on Node 22 before handover of any phase touching retention/cleanup/auth/Rules.
- No existing test may be removed, weakened, skipped, or reclassified to obtain a green result.
- Mandatory manual cleanup test scenarios: all six hour thresholds; exact cutoff boundary; missing creation timestamp; invalid timestamp; future timestamp; active student game older than threshold; recently resumed game; student becomes active during cleanup; Take Over during cleanup; New Game during cleanup; Reset during cleanup; delayed score arrival; concurrent Admin cleanup; duplicate button clicks; interrupted cleanup; resume after interruption; partial failure; emergency deletion switch; large backlog; missing queue entries; duplicate queue generations; orphaned entries; unauthorized teacher; unauthorized student; permanent data preservation; no deleted-record resurrection.
- Run authenticated browser tests with actual Student and Admin sessions active during cleanup.
- Protected features: Admin Board Lock, Student controls, bidirectional arrows/circles, annotation clearing, Admin Reset, candidate moves, Opportunity Detection, Training Levels 1–3, Student Decision, score perspectives, exact-best scoring, delayed/cross-turn scores, Admin saved-game notation, multiple student isolation, live Tactics statistics, online rooms, mobile restoration, Take Over ownership, Stockfish 19 Lite, Maia, NNUE, lessons/assessments, Authentication/authorization.

## 15. Test evidence

- Phase 0 evidence: read-only source inspection (file:line references in Sections 3–4). Production evidence: 592 queue entries / 371 overdue / 453 Tactics / 303 overdue Tactics / 34 multi-generation / 4 missing queue / 1 unmatched / 3 fences; HTTP 504 timeouts 2026-12-28 and 2026-12-30; next automatic cleanup 2027-01-01 08:00 IST.
- Phase 1 evidence: this plan; no implementation evidence yet.
- Subsequent phases: record actual PASS/FAIL/SKIPPED and exit codes in checkpoints.

## 16. Pending decisions

- Expiry queue option: A (reuse existing queues), B (bounded indexed canonical-record discovery), or C (hybrid) — to be decided in Phase 5 with owner input.
- Server-side continuation vs client-driven bounded batch continuation — trade-off (Firebase cost, complexity, reliability) to be presented in Phase 3; recommend simplest reliable approach.
- Exact cleanup audit history retention bound (number of entries, TTL).
- Whether `RTDB_RETENTION_DELETE_ENABLED` env var remains for manual path or a separate manual-only flag is introduced.
- Whether manual cleanup callable reuses `runScheduledRetention` code path or a new dedicated path.

## 17. Deployment scope

- Functions: new manual cleanup callable(s) (`rtdbManualCleanup.js`); retain existing `cleanupRtdbRetentionScheduled` until deactivation approved.
- Hosting: frontend change for Database Cleanup section in Authorization Admin page.
- RTDB Rules: no change expected (manual callables use Admin SDK; rules `.read`/`.write` false for queue/fences/locks already protect clients).
- Scheduler: deactivate `firebase-schedule-cleanupRtdbRetentionScheduled-asia-southeast1` only in Phase 8 with separate approval.
- No automatic periodic replacement schedule.

## 18. Rollback procedure

- Code rollback: revert `functions/src/` and `src/` changes; redeploy previous Functions/Hosting (requires separate approval).
- Config rollback: if manual-only flag/env introduced, set to disabled; existing `RTDB_RETENTION_DELETE_ENABLED` on scheduled service remains as-is until deactivation.
- Data rollback: manual cleanup deletions are permanent (fences record `deletedAt`); no undelete. Mitigation: preview step, confirm-text, small batches, per-record revalidation. Owner must accept permanent-deletion risk before Phase 3.
- Scheduler rollback: re-enable `RTDB_RETENTION_DELETE_ENABLED=true` on the scheduled Cloud Run service if deactivation causes issues (requires approval).

## 19. Current phase

PHASE 7 — Release preparation COMPLETE (awaiting explicit owner approval for Phase 8 deployment). Full Phase 6 suite passed: run phase6-2026-12-30T11-36-39.800Z-2616 (RUNNER_GROUPS pass=11 fail=0 skipped=0; PILLARS pass=15 fail=0 skipped=0). Manual cleanup unit 9/9, emulator+perf 5/5 (100–10,000 records in 60–246 ms), authenticated browser E2E 1/1. No production changes deployed.

## 20. Next executable task

Implement PHASE 3: add secure manual cleanup execution to `functions/src/rtdbManualCleanup.js` — operation ID, bounded batches, durable checkpoints, idempotent retries, per-record revalidation, category isolation, progress reporting, safe resume, duplicate-click prevention, concurrency protection. Add execution/resume callables and client methods. Then test and verify before PHASE 4.

## 21. Completion checklist

- [x] Phase 0 investigation complete (dependency analysis, path inventory, production evidence)
- [x] Master plan created at `docs/AI/MANUAL-RTDB-CLEANUP-MASTER-PLAN.md`
- [ ] Plan registered in `docs/INDEX.md`
- [ ] Plan registered in centralized `CURRENT-STATE.md` / task tracker / handover
- [x] Phase 1 approved by owner
- [x] PHASE 2 implemented, tested, verified
- [x] PHASE 3 implemented, tested, verified
- [x] PHASE 4 UI integrated, tested, verified
- [x] PHASE 5 queue reconciliation + transition safeguards
- [x] PHASE 6 full regression + performance verification
- [x] PHASE 7 release candidate prepared
- [ ] PHASE 8 deployed + scheduler deactivated (separate approval)

---
End of master plan. Update this plan after every phase. Checkpoint before any interruption.


## 22. Final Pre-Deployment Verification (2026-12-30)

### Full Cleanup Capacity (Actual Deletion in One Action)
Multi-round bounded execution in `functions/src/rtdbManualCleanup.js` (`excludeKeys`, `MANUAL_PREVIEW_MAX_CANDIDATES = 2,000` per round, `MANUAL_CLEANUP_BATCH_SIZE = 25` default, client auto-resume on `stopReason === "execution-deadline"`):

| Tier | Preview | Actual Delete | Rounds | Batches | Deleted | Failed | Remaining | Protected Kept | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| 100 | 354 ms | 1,791 ms | 2 | 1 | 100 | 0 | 1 | true | completed |
| 500 | 141 ms | 3,492 ms | 2 | 5 | 500 | 0 | 1 | true | completed |
| 1,000 | 93 ms | 3,766 ms | 2 | 10 | 1,000 | 0 | 1 | true | completed |
| 5,000 | 225 ms | 11,743 ms | 4 | 50 | 5,000 | 0 | 1 | true | completed |
| 10,000 | 444 ms | 22,596 ms | 6 | 100 | 10,000 | 0 | 1 | true | completed |

### Missing Queue, Stale/Duplicate Queue, Fixed +48h Expiry
`rtdbManualCleanupFinal.emulator.test.js` REQ 2 **PASS**: `noQueueDeleted=true`, `dupQueueDeleted=true`, `freshKept=true`, `deleted=2`, `failed=0`.

### Emergency Switches (Env + Live RTDB)
- **Live RTDB switch (`retentionConfig/emergencyDisableDeletion === true`):** Checked before execution AND before every internal batch. Verified mid-flight halt: `trippedMidFlight=true`, `ok=false`, `status=paused`, `reason=emergency-deletion-disabled`, `deleted=10`, `remaining=30` (zero redeploy required).
- **Env var (`MANUAL_CLEANUP_DELETE_ENABLED=false`):** Fail-closed check verified by unit + emulator tests. Changing Cloud Run/Functions env vars requires a new service revision.

### Manual-Only Retention Visibility (48h Filters)
When `cleanupRtdbRetentionScheduled` is disabled, canonical records are NOT physically deleted after 48h, but four existing 48h visibility filters still hide expired finished/left games & tactics reviews:
1. `src/utils/reviewExpiryFilter.js` (`currentlyReviewableGames`, `currentlyReviewableTactics`)
2. `src/hooks/usePresenceState.js:102`
3. `src/services/adminRealtime.js:155-177` (with `setTimeout` expiry timer)
4. `functions/src/teacherViews.js:298` (removes derived `adminWatchIndex/savedGames` & `managementDirectory/savedPlayGames` projections only; canonical records preserved)

Remaining automatic physical deletions (separate from scheduled 48h retention): `expireUnansweredVoiceCall`, `expireUnansweredRoomRequest`, `removeEmptyPresenceAfterDisconnect`, and approved LEFT `< 30 plies` immediate deletion.

### Active Classroom Concurrency E2E
`tests/manual-cleanup-concurrency-e2e.spec.js` **PASS** (`1/1`, `11.3s`): aggressive `1h`-threshold manual cleanup ran while 3 authenticated contexts (Desktop Student, Pixel 5 Mobile Student + reload reconnect, Platform Admin) were active. Expired `tacticsReview` deleted; active `rooms`, `savedPlayGames`, `boardAnnotations`, `boardControlsLocks`, and `studentTeachingControl` remained 100% identical before/after.

### Automatic Scheduler Transition Runbook (Phase 8 — NOT yet executed)
1. **Pause live Cloud Scheduler job** (prevents future daily triggers):
   `gcloud scheduler jobs pause firebase-schedule-cleanupRtdbRetentionScheduled-asia-southeast1 --project=iq-4u-chess-classroom --location=asia-southeast1`
2. **Disable scheduled deletion env var** on existing service (belt-and-suspenders, persists across retries):
   `gcloud run services update cleanuprtdbretentionscheduled --project=iq-4u-chess-classroom --region=asia-southeast1 --update-env-vars=RTDB_RETENTION_DELETE_ENABLED=false`
3. **Ensure manual-only persists across future deploys:** keep `RTDB_RETENTION_DELETE_ENABLED=false` in Functions environment configuration (or remove the `onSchedule` export in a future approved release after Phase 8 soak).
4. **Emergency stop during manual cleanup (instant, zero redeploy):** set RTDB `retentionConfig/emergencyDisableDeletion` to `true`.
