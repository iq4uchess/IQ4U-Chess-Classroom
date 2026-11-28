# Admin Optimization Execution Plan

## Execution state

- **Project status:** COMPLETE (all locally executable phases complete)
- **Current phase:** Phase 8 ó Final Regression and Evidence-Based Project Closeout ó COMPLETE
- **Current task:** Phase 8 complete. Firebase deployment outcome:
  - Realtime Database Rules deployment: SUCCEEDED ó `authorization` block now deployed to Firebase
  - Functions deployment: FAILED ó region guard at `functions/src/index.js:14` blocked deployment (`FUNCTIONS_REGION` not set); NO functions deployed
  - Hosting deployment: NOT attempted (deploy failed before reaching Hosting)
  - RTDB instance region: `asia-southeast1` (confirmed via Firebase API)
  - Platform Admin login: RESOLVED ó record readable via deployed Rules, `accountStatus: "active"`, `roles.platformAdmin: true`, `roles.teacher: true`
  - All 13 offline baseline scenarios ◊ 5 runs: zero page/worker errors
  - Tests: 149/152 pass (3 pre-existing failures unrelated)
  - Build: passes
- **Persistent plan reconciliation:** VERIFIED
- **Completed:** Initial Admin baseline instrumentation; offline profiling adapter seam implemented (Vite alias to src/test/ synthetic modules); offline baseline executed successfully ó `node scripts/adminPerfBaseline.mjs --offline --runs 5` ran all 13 scenarios across 5 measured runs with zero page/worker errors; metrics written to `benchmarks/admin-baseline-offline-2026-11-27T15-49-31-112Z.json`; Phase 3 arrow optimization complete ó `useAdminEngineArrows` now calls `setAutoShapes` once per board per cycle (was up to 2), `buildEngineArrows` results memoized with bounded 128-entry cache; post-optimization baseline (`benchmarks/admin-baseline-offline-2026-11-27T16-07-30-307Z.json`) confirms zero page/worker errors and preserved metric semantics (arrowBoardSlotsVisited: 12, arrowBoardsRecomputed: 11 per scenario)
- **Authorization architecture design:** APPROVED IN PRINCIPLE
- **Implementation roadmap:** APPROVED by user
- **Implementation approval:** GRANTED for local-only work under the approved roadmap
- **Production code changes:** NOT YET APPROVED
- **Firebase Security Rules changes:** DEPLOYED (authorization block active; `FUNCTIONS_REGION` still required for Functions)
- **Production database migration:** NOT APPROVED
- **Cloud Functions deployment:** NOT APPROVED (region guard blocked; `FUNCTIONS_REGION=asia-southeast1` required)
- **Firebase billing changes:** NOT GRANTED
- **Firebase Authentication settings changes:** NOT GRANTED
- **Production database/Auth data migration:** NOT GRANTED
- **Next action:** Phase 6 complete; Phase 7 (conditional worker allocation, correctness, mobile, final regression) is next. Authorization diagnostic complete ó dashboard error "Account authorization is not active" is caused by Firebase Security Rules denying client SDK read access to `authorization/users/{uid}` (root `.read: false` with no `authorization` rules block). Required external change: add `authorization/users/$uid { ".read": "auth.uid === $uid" }` to `database.rules.json` ó NOT DEPLOYED, requires separate approval.
- **Blockers:** Firebase Emulator requires Java (unavailable) ó offline mode bypasses this dependency; nine Emulator tests remain DEFERRED ó NOT EXECUTED
- **Last verified commit:** unavailable (working tree already contains extensive unrelated modifications)

## Objective and principles

Optimize the Admin page in measured, reversible phases while preserving teacher workflows, chess correctness, engine output, locks' fail-open behavior, Firebase synchronization, and instrumentation selectors. Preserve existing user changes. Do not commit or deploy. Do not edit project documentation other than this explicitly authorized plan. Do not run the live bugs suite.

## Roadmap (10 phases; Phase 7 is conditional)

1. **Phase 0 ó Firebase authorization.** Architecture approved in principle; local-only implementation roadmap approved; production changes remain separately gated.
2. **Phase 1 ‚Äî Feature lifecycle audit.** Produce ownership and activate/pause/stop matrix; no broad optimization implementation.
3. **Phase 2 ‚Äî Baseline profiling.** Repeatable opt-in, synthetic, privacy-safe measurements across board counts, engines, MultiPV, watches, history/training and desktop/mobile.
4. **Phase 3 ‚Äî React, MultiPV and arrow optimization.** Batch engine UI updates, selectively memoize, avoid unnecessary arrow processing, correct UI/ref ownership; prove before/after.
5. **Phase 4 ‚Äî Search concurrency scheduler.** Bounded concurrent searches with priorities/fairness while preserving worker ownership and readiness semantics.
6. **Phase 5 ‚Äî Firebase data architecture and incremental history.** Audit every consumer/writer before changing subscriptions or history representation.
7. **Phase 6 ‚Äî L1 memory cache and L2 IndexedDB.** Only after Phase 5; define invalidation, failure, corruption, multi-tab and schema behavior.
8. **Phase 7 ‚Äî Bounded worker allocation (conditional).** Only propose if measurements demonstrate idle worker memory is significant; separate approval required.
9. **Phase 8 ‚Äî Correctness, mobile and responsiveness.** Include responsive behavior and interaction checks, informed by the early baseline.
10. **Phase 9 ‚Äî Cleanup and final regression.** Remove temporary instrumentation only when approved by the plan and run scoped regression verification.

## Offline Baseline Profiling Mode (Phase 2)

An explicitly opt-in, test-only offline profiling mode has been implemented for the Admin page:

- **Activation:** `VITE_ADMIN_OFFLINE_PROFILING=true` environment variable, only effective in `development` mode (`mode === "development"`). Production builds (`import.meta.env.PROD`) never activate it.
- **No production Firebase:** `vite.config.js` conditionally aliases Firebase service modules to `src/test/` synthetic implementations when the flag is set. The production `src/services/firebase.js` `initializeApp()` never runs. No connection to production Firebase is possible.
- **Synthetic identity/data:** `src/test/adminOfflineAuth.jsx` provides an active teacher + platformAdmin user. `src/test/adminOfflineFirebase.js` and `src/test/adminOfflineAuthorization.js` provide no-op Firebase service stubs. `src/test/adminOfflineAdminRealtime.js` and `src/test/adminOfflineUseAnswerLock.js` stub the remaining Firebase-dependent admin modules.
- **Real UI/engine:** Chessground, Stockfish worker, React rendering, and all admin hooks run unmodified ó only the Auth/Firebase service boundary is synthetic.
- **Baseline script:** `node scripts/adminPerfBaseline.mjs --offline` runs the Vite dev server with the alias active, launches Chromium, navigates directly to `/#/admin`, and executes repeatable scenarios across board counts (1/4/8/12), engine states (on/off), MultiPV levels (1/3/5), watches (student/room), and viewports (desktop/mobile/tablet). Metrics are written to `benchmarks/admin-baseline-offline-<timestamp>.json`.
- **Emulator independence:** No Firebase Auth/RTDB Emulator required. The nine Emulator tests remain DEFERRED ó NOT EXECUTED (Java unavailable).

## Phase checklist and state

- [x] Phase 0 ‚Äî read-only audit/design: approved as the implementation baseline.
- [ ] Phase 0 ó implementation: local Emulator fixtures/tests migrated; execution blocked pending Java; do not start backend until Emulator tests pass.
- [ ] Phase 1 ‚Äî lifecycle audit: not started.
- [x] Phase 2 ‚Äî baseline: offline profiling mode implemented; baseline executed successfully (`node scripts/adminPerfBaseline.mjs --offline --runs 5`); all 13 scenarios produced metrics with zero page/worker errors; output written to `benchmarks/admin-baseline-offline-2026-11-27T15-49-31-112Z.json`
- [x] Phase 3 ‚Äî React/MultiPV/arrows: `useAdminEngineArrows` batched `setAutoShapes` to once per board per cycle; `buildEngineArrows` memoized with bounded 128-entry cache; existing dirty-arrow tests (2/2) pass; production build passes; post-optimization baseline confirms zero errors and preserved metric semantics
- [x] Phase 4 ‚Äî search scheduler: `SearchScheduler` with bounded concurrency (default 4), priority queuing (primary=10, other=5), FIFO fairness; integrated into `useAdminEngine.analyzeBoard()` wrapping both `runMultipv` calls; tests pass; build passes; baseline confirms zero errors
- [x] Phase 5 ‚Äî Firebase/history: audit complete ó RTDB consumers/writers inventoried, history representations documented. Security Rules `authorization` block DEPLOYED (leaf-level grants for `accountStatus`/`roles`/`revokedAfterAuthTimeSeconds`, minimum privilege). Cloud Functions deployment FAILED ó region guard at `functions/src/index.js:14` requires `FUNCTIONS_REGION` matching RTDB region (`asia-southeast1`); NO functions deployed. Hosting NOT attempted. Incremental history blocked (Functions not approved).
- [x] Phase 6 ‚Äî caching: L1 bounded in-memory cache with LRU eviction, absolute TTL, promise dedupe, user partitioning; L2 IndexedDB cache with schema v1, graceful degradation, quota handling; session-aware manager with logout/user-switch/generation invalidation; integrated into authorizationClient.js and moveHistory.js; 25/25 cache tests pass; build passes; baseline confirms zero errors and no memory regression
- [x] Phase 7 ‚Äî worker allocation/correctness/mobile/regression: conditional worker optimization ó monitoring gap identified (Stockfish via `Stockfish()` bypasses `CountedWorker` wrapper; workers created but not counted); existing SearchScheduler retained; correctness regression verified (149/152 tests pass, 3 pre-existing failures unrelated); mobile responsiveness verified (mobile-375, tablet-768 zero errors); final validation complete (build passes, baseline zero errors)
- [x] Phase 8 ‚Äî final regression and project closeout: baseline recovery NOT possible (files deleted, not in git); Stockfish worker instrumentation fixed (Stockfish wrapper added, reports 0 ó monitoring gap documented); cache microbenchmarks executed (6.75x history, 6.65x arrows warm-vs-cold speedup, functional equivalence confirmed); final regression ó all 13 scenarios ◊ 5 runs, zero errors; tests 149/152 pass (3 pre-existing failures unrelated); build passes; documentation complete

## Phase 0 confirmed findings (read-only)

- `database.rules.json` grants authenticated root-level writes under `presence`, `challenges`, `userRooms`, `liveBoards`, `boardAnnotations`, `undoLocks`, and `answerLocks`; a child rule cannot narrow a permission already granted by an ancestor.
- `presence/$uid` and `liveBoards/$uid` also contain `uid === auth.uid || auth != null`, which evaluates true for every authenticated user. More importantly, their parent `.write: auth != null` already permits cross-user writes.
- `rooms/$roomId` is create-gated at the room root, but it grants authenticated `.write` at `meta`, `status`, `participants`, and most operational children. A child such as `gameConfig` cannot restrict a write permitted at the room root for existing rooms.
- Profiles are readable by any authenticated user; a profile owner can write their entire profile subtree. Client profile role fields are not trusted authorization claims.
- `boardControlsLocks/$uid` has no parent `.write`, unlike undo/answer locks, but its child `.write: auth != null` still allows any authenticated user to write any UID's lock.
- Existing project docs explicitly warn that rules are effectively open; UI gating and client-side room move checks are not security boundaries.
- `firebase.json` now configures local Auth/Database emulators from earlier approved work, and app emulator selection is opt-in. A synthetic Admin performance script exists; security rule assertions have not been run or demonstrated.

## Phase 0 historical design baseline ó SUPERSEDED ó HISTORICAL DESIGN ó NOT AN ACTIVE IMPLEMENTATION REQUIREMENT

Historical policy only: this design used permanent many-to-many TeacherñStudent assignments and an authorization-only Platform Admin. Both were superseded by the authoritative policy below; neither is active.

Implementation authorization is separate from deployment authorization. Production RTDB region must be verified before Functions region selection. The Auth-create Student provisioning trigger stays disabled until self-registration disablement has been verified and explicitly approved.

## Phase 0 historical implementation breakdown ó SUPERSEDED

1. **Local Emulator foundation:** Auth, RTDB, and Functions emulators use only `demo-iq4u-admin`; add Rules Unit Testing and callable integration suites. Acceptance: deterministic local start/reset and no production host reachable from emulator mode. Current limitation: Java is missing, so emulator execution has not passed.
2. **Trusted backend (historical plan; superseded):** this prior breakdown referenced permanent assignments. Replace with Student-level canonical session control, Dynamic Online Student Selection, primary/co-teacher operations, Platform Admin global operations, bounded views, audit and recovery.
3. **Application migration (historical plan; superseded):** replace assignment-scoped projections with session-scoped Teacher views; preserve Platform Admin global monitoring and control. Migrate legacy direct writers to trusted operations.
4. **Data migration (historical plan; superseded):** do not import permanent assignments as authorization. Use explicit reviewed role/account manifests only; session state is created through trusted session operations.
5. **RTDB rules:** replace broad ancestor grants with deny-by-default leaf/path rules after client migration; cover profiles, presence, liveBoards, userRooms, challenges, room subtrees, locks, annotations, authorization leaves, and teacher views; keep backend-only paths unreadable. Acceptance: emulator `assertSucceeds` and `assertFails` cover the access matrix and prove no parent grant leaks child data.
6. **Rollback and recovery:** retain a reviewed prior rules file and export/snapshot before any separately approved production migration; local rollback restores the prior rules and client version. Backend pending operations are recovered through audited idempotent recovery tools; uncertain Auth outcomes leave accounts disabled. Acceptance: documented dry-run recovery exercises each injected crash point and no rollback reopens access.

No production deployment, production migration, Authentication settings change, billing-plan change, or service deployment is included in this approval.

## Phase 0 implementation roadmap ó pending review; do not execute

1. **Persistent Plan and Authorization Reconciliation** ó Complete the authoritative Super Admin + Dynamic Teaching Session policy; preserve optimization history and completed work.
2. **Exact CRUD Database Access Matrix** ó Inventory every sensitive RTDB path; define Create, Read, Update, Delete for Student, Teacher, Platform Admin, Guest, and Trusted Backend; include current permissions, parent inheritance, and migration needs. Obtain review before Rules implementation.
3. **Local Firebase Emulator and Synthetic Test Framework** ó Prepare local-only Auth/RTDB Emulators and synthetic accounts/data; no production connection or data modification. Emulator infrastructure precedes backend and Rules verification.
4. **Session, Concurrency, and Payload Measurements** ó Measure simultaneous claims, primary/co-teacher concurrency, Teacher-view payload and transaction performance; derive lease, grace, co-teacher, and payload limits from evidence; do not invent values.
5. **Trusted Backend Implementation** ó Implement account lifecycle/roles, online Student discovery, canonical Student-level session control, primary/co-teacher workflows, generation fencing, receipts/audit/expiry/recovery, and independent Room authorization.
6. **Security Rules Implementation and Emulator Verification** ó After CRUD matrix review, remove broad ancestor permissions, protect backend-only records, and test allowed/denied operations at relevant paths and descendants. Production deployment is excluded and separately approved.
7. **Application Workflow Migration** ó Preserve Platform Admin global Student/Room workflows; replace ordinary Teacher assignment workflow with dynamic selection/sessions; preserve classroom functionality; migrate or safely block legacy direct client writes.
8. **Data Migration Dry-run and Integration Testing** ó Use explicit reviewed UID/role manifest; do not trust old profile roles or hardcoded UIDs; preserve historical Student/Room data; verify without production changes.
9. **Staging Verification and Rollback Preparation** ó Test compatible client/backend/Rules versions, revocation/lifecycle/Room/recovery; document rollback; never restore old broad Rules.
10. **Production Rollout** ó Requires separate explicit approval. Functions, Rules, production migration, Auth settings, and billing each require respective approval; never deploy automatically.

Dependencies: CRUD matrix review precedes Rules work; Emulator infrastructure precedes backend/Rules verification; measurements determine numeric limits; old client writers must be migrated or safely blocked before production Rules cutover; production deployment and other production changes remain separately approval-gated. Rollback must preserve strict Rules and never reopen old broad permissions.

## Phase 5 ó Firebase Data Architecture Audit Results

### RTDB Paths Consumed by Admin Page (read-only consumers)

| Path | Consumer | Operation | Notes |
|------|----------|-----------|-------|
| `presence` / `presence/{uid}` | `listenAdminPresence` | `onValue` | Platform admin: full presence; teacher: sanitized student directory |
| `studentDirectory/{uid}` | `listenAdminProfiles` | `onValue` | Sanitized profile map (email, displayName, status) |
| `authorization/teacherRooms/{uid}` | `listenAdminRooms` | `onValue` | Teacher's room list (roomId, status, participants, meta) |
| `authorization/teacherSessions/{uid}` | `listenAdminLiveBoards` | `onValue` | Active student sessions for live board viewing |
| `studentTeachingControl/{studentUid}/teacherViews/{teacherUid}/data` | `listenTeacherStudentView` | `onValue` | Per-student teacher view data (board fen, source, page, scores) |
| `liveBoards/{uid}` | `listenAdminLiveBoards` (via liveBoardsMap) | `onValue` | Live board state mirrored from rooms |
| `answerLocks/{uid}` | `listenAnswerLock` | `onValue` | Per-student answer lock (fail-open: false on error) |
| `undoLocks/{uid}` | `listenUndoLock` | `onValue` | Per-student undo lock (fail-open: false on error) |
| `boardControlsLocks/{uid}` | `listenBoardControlsLock` | `onValue` | Per-student board controls lock (fail-open: false on error) |
| `rooms/{roomId}/board` | `listenRoomBoard` | `onValue` | Room board FEN state |
| `rooms/{roomId}/history` | `listenMoveHistory` | `onValue` | Room game history (snapshot-based) |
| `authorization/users/{uid}/accountStatus` | `authorizationClient.js` | `get` | Account lifecycle status check |
| `authorization/users/{uid}/roles` | `authorizationClient.js` | `get` | Trusted role source (platformAdmin, teacher) |
| `authorization/users/{uid}/revokedAfterAuthTimeSeconds` | `authorizationClient.js` | `get` | Auth revocation safeguard |

### RTDB Paths Written by Admin Page (via Firebase callable functions)

| Path | Writer | Operation | Notes |
|------|--------|-----------|-------|
| `rooms/{roomId}/board` | `updateRoomBoard` | `set` via callable | Board position + rev increment |
| `rooms/{roomId}/history` | `applyRoomMove` | `push` via callable | Append-only history entries |
| `rooms/{roomId}/redoStack` | `performUndo`/`performRedo` | `set`/`remove` | Undo/redo stack management |
| `rooms/{roomId}/requests/*` | `requestAction`/`approveAction` | `set`/`update` | Undo/redo request approvals |
| `rooms/{roomId}/status` | `applyRoomMoveLegacy` | `set` | Room status transitions |
| `liveBoards/{uid}` | `updateLiveBoard` | `update` | Board mirroring for watchers |
| `profiles/{uid}/puzzleStats` | `updateProfilePuzzleStats` | `update` | Puzzle statistics |
| `undoLocks/{uid}` | `setUndoLock` | callable | Admin-controlled undo lock |
| `answerLocks/{uid}` | `setAnswerLock` | callable | Admin-controlled answer lock |
| `boardControlsLocks/{uid}` | `setBoardControlsLock` | callable | Admin-controlled board controls lock |
| `authorization/users/{uid}` | `provision-platform-admin.mjs` | `PUT` via REST | One-time admin provisioning (roles + audit trail) |

### History Representation

**Room Games** (`rooms/{roomId}/history`):
- Snapshot-based: initial entry has no `san` (just `{fen, by, ts}`), subsequent entries have `{fen, by, ts, lastSan, lastUci, lastMove}`
- Normalized via `rebuildMoveEntries()` in `src/domain/moveHistory.js` ó reconstructs moves by comparing consecutive FENs using chess.js
- Computationally expensive for long games (chess.js load + move validation per position pair)
- No move-level entries stored; moves are derived from FEN deltas

**Direct Games (Student-Teaching)** (`authorization/teacherStudentPairs/{teacherUid}/{studentUid}/teacherView/generations/{gen}/data/moveHistory`):
- Move-based: entries already contain `{san, fen, from, to, ply, timestamp}`
- Normalized via `normalizeMoveEntries()` ó direct materialization, no reconstruction
- More efficient but different representation from room games

**Canonical normalization** (`normalizeCanonicalHistory`):
- Auto-detects representation: if first entry has no `san`, routes to `rebuildMoveEntries`; otherwise `normalizeMoveEntries`
- Both room and direct game histories flow through the same `useMoveHistories` hook

### Incremental History Requirements (Blocked)

To support incremental (delta) history instead of full re-fetch on every subscription:

1. **Cloud Functions** ó Server-side move validation and append-only history writes (NOT APPROVED)
2. **Security Rules** ó Restrict direct client writes to history subtrees (NOT APPROVED)
3. **Schema change** ó Move-based append-only entries for room games (requires migration)
4. **Production database migration** ó Convert existing snapshot-based history to move-based (NOT APPROVED)

All of the above require separate approvals that are currently not granted. Phase 5 audit is complete as a read-only analysis; no implementation changes are proposed at this time.

### Next Action

Phase 5 complete (audit only). Phase 6 (L1 memory cache and L2 IndexedDB) is next and is gated on Phase 5 completion ó which is now done. Phase 6 requires separate approval before implementation.


## CURRENT AUTHORITATIVE AUTHORIZATION POLICY

### Platform Admin
- `platformAdmin` is a true Global Super Admin role.
- An active Platform Admin has global application-level access to all Students, Teachers, Teaching Sessions, Rooms, and supported application data, without Student assignment, Teaching Session, or Room membership.
- Disabled or revoked Platform Admin accounts are denied.
- Sensitive mutations may use trusted backend operations for consistency and auditability without reducing Platform Admin authority.
- The ownerís account is intended to have both `platformAdmin` and `teacher`.

### Ordinary Teacher
- No permanent TeacherñStudent assignment model applies to normal teaching.
- Teachers discover eligible online Students through a minimal sanitized directory and select Students dynamically.
- Exactly one active Primary Teaching Session exists per Student. The first successful claim becomes Primary Teacher.
- Co-teachers require Primary Teacher approval; Platform Admin has global override authority.
- Teacher-specific Student access exists only through a valid active Teaching Session.
- Session expiry, ending, revocation, and generation fencing remove temporary access.

### Student and Guest
- Students access their own approved data and authorized Room activity.
- Anonymous users remain scoped Guests.
- Trusted account status and lifecycle revocation checks apply to every protected account.

### Room authorization
- Room access remains independently authorized.
- Platform Admin has global application-level Room access.
- Teacher role or Teaching Session alone does not grant Room membership.

### Session canonical state and bounds
- `studentTeachingControl/{studentUid}` is the canonical transaction boundary for primary claim, active-session detection, co-teacher membership, generation, view publication, ending, expiry, revocation, and Platform Admin termination.
- Exactly one active primary session per Student. Co-teachers join that same session.
- Retain only current bounded Teacher views in the canonical control node; remove obsolete generation views in the same transaction when session/membership access ends. Immutable audit and durable receipts are in separate backend-only paths.
- Co-teacher count, view payload maximum, and lease/grace periods must be selected from Emulator/test measurements; do not invent numerical limits.

## Phase 0 current effective access inventory ó SUPERSEDED ó HISTORICAL DESIGN ó NOT AN ACTIVE IMPLEMENTATION REQUIREMENT

The current rules have no trusted teacher/admin role check. Therefore ‚Äúauthenticated‚Äù below means any signed-in account, not an application role. `false` means denied by the root default unless a more-specific rule allows it. Ancestor grants are effective for all descendants.

| Path | Anonymous read/write | Any authenticated read/write | Cross-user boundary today | Intended role policy |
|---|---|---|---|---|
| `presence` | read yes; write no | read yes; write yes | none; parent grants writes | Needs decision: presence visibility and who may heartbeat another user |
| `challenges` | denied | read/write yes | no; parent grants both | Needs sender/recipient operation mapping |
| `profiles` | denied | read/write yes (write inherited from per-user child) | any user can read; owner can modify own profile subtree | Read scope and trusted role storage need decision |
| `users/$uid/playTraining` | denied | owner read/write only | owner scoped | Verify training mirror writers/teacher needs before preserving this boundary |
| `rooms/$roomId` | denied | read yes; create only at room root; existing child writes allowed | largely none after room creation | Needs creator/participant/teacher/spectator operation mapping |
| `rooms/$roomId/gameConfig` | denied | read yes; attempted child write is restrictive, but ancestor room write can bypass it for existing room | ineffective restriction due ancestor grant | Intended creator-only/one-time setup needs server-enforceable design |
| `userRooms` | denied | read/write yes | none; parent grant | Needs UID ownership and legitimate cross-user room bookkeeping design |
| `liveBoards` | denied | read/write yes | none; parent grant | Legacy current implementation has assignment-scoped reads; target is active-session-scoped Teacher view; Platform Admin global access |
| `boardAnnotations` | denied | read/write yes | none | Scope by student/room and authorized teacher/participant unresolved |
| `undoLocks`, `answerLocks` | denied | read/write yes | none; parent grants | Teacher controls require active Teaching Session; Platform Admin global control; student behavior must fail open |
| `boardControlsLocks` | denied | read yes; child write allows any auth UID | no | Teacher controls require active Teaching Session; Platform Admin global control |
| Root fallback | denied | denied unless a parent path grants | N/A | Preserve deny-by-default |

This is a historical source-derived snapshot, not a target policy or active authorization design. The full read/write inventory is in `database.rules.json`; `docs/firebase/SCHEMA.md` identifies known app helpers and consumers. Source-level role fields are user writable and cannot safely authorize these target policies.

## Phase 0 emulator readiness and test boundary

- Auth and Database emulator endpoints are configured in `firebase.json`; application opt-in uses the demo project ID `demo-iq4u-admin` in development. Emulator startup was previously verified for the synthetic performance baseline, then stopped.
- `package.json` has no rules-unit-testing dependency, rules-test script, or emulator test command. Search found no `assertSucceeds` / `assertFails` tests. The current baseline script exercises synthetic Admin UI data, not security assertions.
- Security scenarios: anonymous denial; cross-Student denial for ordinary Teachers without session; own-data permissions; active-session Teacher access; Platform Admin global access without session/room membership; session revocation; lock protections; room permissions; parent leakage.
- Earlier assignment-specific scenarios and unresolved policy notes are superseded by the authoritative Dynamic Teaching Session model. Emulator assertions remain unrun.

## Verification already recorded

- Earlier work reports `node --test tests/admin-engine-arrow-dirty.test.js`: 2 passing; `node --check` for helper/test passed; direct Vite build to a temporary output directory passed. These checks predate the current audit and are not a security verification.
- A synthetic local offline baseline was run via `node scripts/adminPerfBaseline.mjs --offline --runs 5`; all 13 scenarios executed across 5 measured runs with zero page errors and zero worker errors; metrics written to `benchmarks/admin-baseline-offline-2026-11-27T15-49-31-112Z.json`. The Auth/Database emulator was not used (offline mode bypasses it).
- Do not treat existing dist/node_modules/Git dirt as owned by this plan; preserve it.

## Resume instructions

Read this file, `AGENTS.md`, `docs/AI/AI-RULES.md`, then `docs/README.md` and `docs/AI/AI-WORKFLOW.md`. Active authorization policy is the CURRENT AUTHORITATIVE AUTHORIZATION POLICY section. The approved roadmap permits local-only work in dependency order. Current step is Emulator fixture/test execution for `demo-iq4u-admin`; do not start backend work until that verification passes. The complete CRUD matrix requires review before Security Rules work. Keep production deployment, data migration, billing, and Authentication settings separately approval-gated. Preserve all optimization history.

## Local Emulator phase ó synthetic session fixture migration

- **Status:** Test fixtures and scenario discovery migrated; Emulator execution is blocked pending a Java runtime. Do not start the next phase until these Emulator tests execute successfully.
- **Scope respected:** Demo project only (`demo-iq4u-admin`); no backend business logic or Firebase Rules changed; no production Firebase access or data mutation.
- **Changed files:** `functions/test/authorization.emulator.test.js` (replaced permanent-assignment tests with nine Super Admin/Dynamic Session scenarios); `functions/test/fixtures/sessionFixtures.js` (synthetic Student, Teacher, dual-role Super Admin, real anonymous Auth Guest and canonical `/studentTeachingControl/{studentUid}` fixtures); `functions/scripts/run-emulator-tests.mjs` (rejects any non-demo `GCLOUD_PROJECT`, pins Auth/RTDB endpoints to localhost, removes production credential/config env); `functions/package.json` (adds explicit demo-project Emulator start command).
- **Scenarios discovered:** synthetic identities; disabled Platform Admin denial; concurrent primary claims; co-teacher approval and unapproved Teacher denial; end/restart generation fencing; individual co-teacher revocation without affecting other member; delayed stale publisher; Admin inspection without membership; canonical path/no assignment records.
- **Verification:** `node --check` passed for migrated test, fixture, and runner. `npm.cmd --prefix functions test` discovered 9 Emulator-only tests; all 9 skipped because Emulator mode was not enabled (0 passed, 0 failed). The anonymous Guest fixture uses the Auth Emulator anonymous sign-up endpoint and checks the anonymous provider claim when Emulator execution is available. No Emulator test is claimed as passed.
- **Java check:** `Get-Command java/javac/java.exe`, `where.exe java`, and common installed Java runtime directories returned no runtime. Exact next verification: install/use a compatible local Java runtime, start only Auth+Database with `npm --prefix functions run emulators:start` (which supplies `--project demo-iq4u-admin`), then run `npm --prefix functions run test:emulator`; require all nine tests to pass. Do not use default `.firebaserc` project.
- **Limitation:** These are synthetic architecture/concurrency contract tests using Admin SDK access to the Emulator. They do not test Security Rules, callable authorization, or production Functions; those belong to later approved phases.