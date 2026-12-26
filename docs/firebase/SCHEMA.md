Module: Firebase
Document: Schema
Version: 2.4
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 3 source and RTDB rule review
Lifecycle: Current
Priority: 2
Related Documents: RULES.md, FUNCTIONS.md, ../ARCHITECTURE.md, ../CODE-OWNERSHIP.md, ../INDEX.md, engine/UCI-PROTOCOL.md
Owner: Docs System

# Firebase Realtime Database Schema

The app uses Firebase Auth and Realtime Database for client/server state, plus Cloud Functions
and Secret Manager for trusted operations and encrypted credentials (no Firestore/Storage). Auth,
DB, and Functions are initialized in `src/services/firebase.js`. This document is the SINGLE
source of truth for RTDB paths (blueprint §2.4, §17). Every path below is verified against
`database.rules.json` and its source writer.

> SECURITY CAVEAT (read `RULES.md`): the rules are effectively "any authenticated user can
> read/write almost everything". Never treat a client-side gate as authorization.

## Path reference

| Path | Read | Write | Data shape | Primary helper |
|---|---|---|---|---|
| `presence/{uid}` | world (`".read": true`) | `auth != null` | online-user record (email, heartbeat) | `setUserOnline` (`firebase.js:129`); the Play page writes it directly via `startPresence` (`src/services/playPresenceService.js`, phase SVC2 — the write, the 15 s heartbeat and the `onDisconnect(...).update({ online: false })` registration) |
| `presence` (whole path) | world (`".read": true`) | — | map of all presence records | Play: `listenOnlineUsers` (`src/services/playPresenceService.js`, SVC2). Its cleanup calls `off(ref(db, "presence"))`, which detaches **every** listener on the path process-wide — see `../modules/play/EVENT-FLOW.md` |
| `profiles` (whole path) | `auth != null` | — | map of all profiles (uid → email) | Play: `listenProfiles` (`src/services/playPresenceService.js`, SVC2); same whole-path `off` caveat |
| `profiles/{uid}` | `auth != null` | `$uid === auth.uid` | user profile | `ensureUserProfile` (`firebase.js:68`) |
| `profiles/{uid}/puzzleStats` | `auth != null` | (profile owner) | `{ solved, incorrect, rating, balance }` | `updateProfilePuzzleStats` (`firebase.js:734`) |
| `profiles/{uid}/role` | `auth != null` | (profile owner) | role string (teacher/student) | read by `dashboard.jsx` |
| `challenges/{targetUid}/{fromUid}` | `$targetUid === auth.uid` | `auth != null` | invite/challenge record | `sendChallenge` (`src/services/playRoomService.js`, SVC5); `declineChallenge`/`acceptChallenge` (same); `requestAction` (undo/redo, `firebase.js:867`) |
| `rooms/{id}` | `auth != null` | create-only + meta.createdBy | room root | `createRoom` (`firebase.js:220`); `createSharedInviteRoom`/`ensureSharedInviteRoom`/`cancelRoom` (`src/services/playRoomService.js`, SVC5 — room creation, active-room resumption and the `handleReset` teardown `Promise.all`); `transitionRoomStatus` (same, `runTransaction` on `rooms/{id}/status`) |
| `rooms/{id}/meta` | `auth != null` | `auth != null` | `{ createdBy, ..., matchSeats: { white, black } }`; Admin match claims reuse this existing path | `createRoom`; `joinAdminMatchSeat` (`src/services/adminMatchService.js`) |
| `rooms/{id}/status` | `auth != null` | `auth != null` | `"pending" \| "active" \| "cancelled"`; Admin-generated match becomes active when White and Black are claimed | Admin match join (`src/hooks/play/usePlayInviteJoin.js`); `applyRoomMove` / `performUndo` |
| `rooms/{id}/gameConfig` | `auth != null` | strict (locked + configuredBy + !exists) | clock/colour config | `confirmInviteSetup` (Play); `setClockFromInputSynced` (`src/services/playClockService.js`, SVC3) |
| `rooms/{id}/participants` | `auth != null` | `auth != null` | participant uids | `joinRoom` (`firebase.js:267`) |
| `rooms/{id}/meta/matchSeats` | inherited `rooms/{id}/meta` rules | inherited `rooms/{id}/meta` rules | `{ white: { uid, email, claimedAt }, black: { uid, email, claimedAt } }`; dedicated Admin-match handler transactionally claims one side | `joinAdminMatchSeat` (`src/services/adminMatchService.js`); checked by `applyRoomMove` (`firebase.js`); legacy `rooms/{id}/seats` values are merged for compatibility |
| `rooms/{id}/spectators` | `auth != null` | `auth != null` | spectator uids | `addSpectator` (`firebase.js:282`); `spectateGame` (`src/services/playRoomService.js`, SVC5) |
| `rooms/{id}/board` | `auth != null` | `auth != null` | **authoritative FEN + drawings** | `updateRoomBoard` (`firebase.js:300`) |
| `rooms/{id}/history` | `auth != null` | `auth != null` | move-history pushes | `listenRoomHistory` (`firebase.js:853`) |
| `rooms/{id}/requests` | `auth != null` | `auth != null` | action requests (undo/redo) and shared `gameResult` (`type`, `winnerColor`, `by`, `ts`) | `requestAction` (`firebase.js:867`); `applyRoomMove` / `claimRoomDraw` (`functions/src/rooms.js`) |
| `rooms/{id}/clockState` | `auth != null` | `auth != null` | clock tick state; Admin-generated matches store per-side milliseconds, minutes, `clockMode` (`minutes` or `unlimited`) and `autoStartOnFirstMove` here; unlimited mode stores zero milliseconds | `startRoomClock` (`firebase.js:588`); `setClockFromInputSynced` (`src/services/playClockService.js`, SVC3); first accepted move starts Admin match clock (`advanceRoomClock`) |
| `rooms/{id}/clockResult` | `auth != null` | `auth != null` | flag-fall result (transaction) | `startRoomClock`; `recordClockResult` (`src/services/playClockService.js`, SVC3) |
| `rooms/{id}/redoStack` | `auth != null` | `auth != null` | redo stack | `performRedo` (`firebase.js:1053`) |
| `rooms/{id}/voiceCall` | `auth != null` | `auth != null` | WebRTC signalling (SDP/ICE) | Play voice block (`src/services/playVoiceService.js`, SVC4 — `startRoomVoiceCall`/`acceptRoomVoiceCall`/`endRoomVoiceCall`/`rejectRoomVoiceCall`/`bindVoiceAnswer`/`bindRemoteVoiceCandidates`/`listenVoiceCall`; the E39 listener effect stays in `play.jsx`) |
| `rooms/{id}/permissions` | `auth != null` | `auth != null` | granted perms | `grantPermission` (`firebase.js:1113`) |
| `userRooms/{uid}` | `$uid === auth.uid \|\| auth != null` | (effectively any) | room ids a user belongs to | `createRoom` (`firebase.js:220`); `createSharedInviteRoom`/`ensureSharedInviteRoom`/`acceptChallenge`/`cancelRoom` (`src/services/playRoomService.js`, SVC5) |
| `liveBoards/{uid}` | `auth != null` | `$uid === auth.uid \|\| auth != null` | **student→admin board mirror** (fen, drawings, stats, moveHistory, retained local/AI `savedPlay` and `savedPlayGames` snapshots, and Play training score session). Compact v2 `savedPlayGames/{gameId}` stores UCI `moves`, verified `legalPlies`, scores, lifecycle timestamps, retention hash and expiry. | `updateLiveBoard` (`firebase.js:716`); `writePlayTrainingMirror` (`playTrainingService.js`); local-game finalizer (`functions/src/localGameSessions.js`) |
| `adminWatchIndex/students/{uid}` | `auth != null` | `$uid === auth.uid` (owner) or Cloud Function | **compact student summary** derived from `liveBoards/{uid}` (`SUMMARY_FIELDS`: fen, drawings, lastMove/San/Uci, page, roomId, source, adminAction, updatedAt, email, label, puzzles/incorrect counts, rating, balance, playTraining). Written atomically with the board by `updateLiveBoard` and reconciled by the `onStudentLiveBoardWritten` trigger. | `updateLiveBoard` (`firebase.js:913`); `buildAdminWatchIndexUpdates` (`functions/src/adminWatchIndex.js`) |
| `adminWatchIndex/savedGames/{uid}/{gameId}` | `auth != null` | Any authenticated client can read under the current RTDB rule; owner-scoped client writes or Cloud Function | **compact archive summary** per saved game (fen, startingFen, finished/status, result, roomId, moveCount, updatedAt, `reviewExpiresAt`, and `email`/`label` carried from the board for offline labels). Omits moveHistory and scoresByPly. Expired reviews are hidden by the Admin client at the deadline. | `summarizeAdminSavedGames` (`functions/src/adminWatchIndex.js`); `toAdminSavedGamesSummary` (`src/utils/adminWatchIndex.js`); expiry filter (`src/utils/reviewExpiryFilter.js`) |
| `users/{uid}/tacticsReview/{attemptId}` | owner / assigned teacher / platform admin | Those roles can read; client writes are denied and the callable uses Admin SDK | Compact, expiring Tactics attempt review with puzzle, moves, result, counters and expiry. Permanent `profiles/{uid}/puzzleStats` and `users/{uid}/progress` are separate. | `database.rules.json`; `recordTacticsReviewCallable` (`functions/src/tacticsReview.js`); client reader (`src/services/firebase.js`) |
| `adminWatchIndex/tacticsReviews/{uid}/{attemptId}` | `auth != null` | Any authenticated client can read under the current RTDB rule; client writes are denied | Compact summary for the Admin Offline Tactics Reviews selector; expired rows are filtered immediately by `reviewExpiresAt`. | `database.rules.json`; `recordTacticsReviewCallable` (`functions/src/tacticsReview.js`); Admin subscriptions (`src/services/adminRealtime.js`) |
| `serverSecrets/lichessTokens/{uid}` | denied to RTDB clients | denied to RTDB clients | `{ version: 1, iv, tag, ciphertext, account, updatedAt }`; OAuth token ciphertext encrypted with AES-256-GCM. Functions Admin SDK only. | `storeLichessToken` / `getLichessAccount` (`functions/src/matchLab.js`) |
| `boardAnnotations/students/{uid}` / `boardAnnotations/rooms/{roomId}` | `auth != null` | `auth != null` | User arrow/circle shapes shared between Play and Admin; room annotations use room id, local annotations use student uid | `writeBoardAnnotations` / `listenBoardAnnotations` (`firebase.js`) |
| `undoLocks/{uid}` | `auth != null` | `auth != null` (bool validate) | admin undo lock | `setUndoLock` (`firebase.js:766`) |
| `answerLocks/{uid}` | `auth != null` | `auth != null` (bool validate) | admin answer lock | `setAnswerLock` (`firebase.js:813`) |
| `boardControlsLocks/{uid}` | owner / teacher / platform admin read | Cloud Functions Admin SDK only (`.write: false`) | Server-managed structured lock with enabled state, admin/session id, session and watch generations, lease expiry and timestamp. | `setTeacherControlCallable` (`functions/src/assignments.js`); `setTeacherWatchCallable`; `cleanupStudentSessionState` (`functions/src/teachingSessions.js`) |
| `studentTeachingControl/{studentUid}` | Functions Admin SDK only | Functions Admin SDK only | Active teaching-session state: generation, primary teacher, member roster, per-teacher view generations, lease and transient pending event. `teacherViews/{teacherUid}/generations/{n}/data` carries the teacher's current student-board projection. | `claimTeachingSessionCallable`, `requestCoTeacherCallable`, `decideCoTeacherCallable`, `revokeSessionMemberCallable`, `endTeachingSessionCallable` (`functions/src/teachingSessions.js`); projector (`functions/src/teacherViews.js`) |
| `authorization/teacherStudentPairs/{teacherUid}/{studentUid}` | authenticated callable/server path | Cloud Functions Admin SDK | Teacher/student assignment and teacher-view generation metadata. | `setTeacherAssignmentCallable` (`functions/src/assignments.js`); projector (`functions/src/teacherViews.js`) |
| `authorization/controlOperations/{teacherUid}/{operationHash}` | Cloud Functions Admin SDK only | Cloud Functions Admin SDK only | Idempotency receipt for a teacher lock-control operation. | `setTeacherControlCallable` (`functions/src/assignments.js`) |
| `authorization/sessionOperationReceipts/{teacherUid}/{operationHash}`, `authorization/sessionAudit/{studentUid}/{eventKey}`, `authorization/sessionCleanup/{studentUid}` | Cloud Functions Admin SDK only | Cloud Functions Admin SDK only | Idempotency receipts, session audit events and a generation-scoped cleanup marker used when ending a session. | `functions/src/teachingSessions.js` |
| `users/{uid}/playTraining/localGames/{gameId}` | owner | owner unless a permanent retention fence exists | Local chess snapshot, verified lifecycle status, last activity, completed training turns and summary | `saveLocalTrainingGameSnapshot` (`src/services/playTrainingService.js`); `permanentlyDeleteLocalGame` (`functions/src/rtdbRetentionCleanup.js`) |
| `users/{uid}/playTraining/localGames/{gameId}/activeSessions/{sessionId}` | owner | owner unless the game is retention-fenced | Temporary per-tab presence marker; RTDB removes it on disconnect. The latest unfinished game remains resumable for 48 hours without being marked `LEFT`. | `startLocalTrainingGameActivitySession` (`src/services/playTrainingService.js`) |
| `expiryQueue/{queueKey}` / `retentionFences/{category}/{owner}/{key}` | Cloud Functions only | Cloud Functions only | Due-time queue plus generation fences required to prevent stale writers, rematch races and resurrection of expired records. No permanent gameplay archive is written. | `functions/src/rtdbRetention.js`; `functions/src/rtdbRetentionCleanup.js` |
| `users/{uid}/progress/{levelId}/{lessonId}` | (auth) | (auth) | `{ lessonTitle, completed, score, status }` | `saveLessonProgress` (`firebase.js:1182`) |
| `.info/serverTimeOffset` | (rtdb meta) | n/a | clock offset vs server | `play.jsx` clock (offset read, reconciled against `clockServerOffsetRef`) |

## Retention schedule and local-game lifecycle

The alternate-day schedule is anchored at **2026-12-06 08:00 Asia/Kolkata** in
`functions/src/rtdbRetention.js`. A daily scheduler tick skips slots that are not exactly
48 hours apart from that fixed anchor; retries and failures do not move it. `eligibleAt` is
the verified completion, closure, expiry, or last-activity timestamp plus 48 hours. Deletion
is disabled unless `RTDB_RETENTION_DELETE_ENABLED=true` is explicitly configured.

Local game snapshots write `meta.lastActivityAt` with actual saved game/training state. A
current browser tab separately holds an `activeSessions/{sessionId}` marker; RTDB removes it
on disconnect. The canonical full move record remains in `liveBoards/{uid}/savedPlayGames`
for offline Teacher review; the local training snapshot drops its duplicate move list after a
matching verified save while retaining scores and resume metadata. Completed games expire 48
hours after completion; unfinished games expire 48 hours after verified activity, subject to
the live-session marker and current-writer fences. Expiry never creates a permanent archive.

## Teacher controls and teaching-session cleanup

Teacher lock controls are submitted through `setTeacherControlCallable`; it writes the existing
boolean projection at `undoLocks/{studentUid}`, `answerLocks/{studentUid}` or
`boardControlsLocks/{studentUid}` and records an idempotency receipt under
`authorization/controlOperations`. Student clients continue to subscribe to those boolean lock
nodes. The RTDB rules still allow any authenticated client to write these legacy lock projections,
so the callable is the intended path rather than an RTDB security boundary.

Teaching-session membership and teacher board views live under
`studentTeachingControl/{studentUid}`. Each session generation and teacher view generation is
checked before the server publishes or a teacher listens to its view. Ending a session increments
the generation, clears its active roster/views and lease, then removes that student's three lock
projections, board annotations, selected live-board summary fields, and the compact
`adminWatchIndex/students/{uid}` entry. Saved-game archives remain intact. A temporary
`authorization/sessionCleanup/{studentUid}` marker protects cleanup from a newer session; audit
and idempotency receipts remain for recovery/retention and are pruned separately.

## The four sources of truth (repeated from ARCHITECTURE)

A board position is represented in four places that must be reconciled: chess.js,
Chessground, `rooms/{id}/board` (authoritative online), and `liveBoards/{uid}` (admin
mirror). When a board desyncs, trace all four.

## Related Documents

- RULES.md
- FUNCTIONS.md
- ../ARCHITECTURE.md
- ../CODE-OWNERSHIP.md
- ../INDEX.md
- engine/UCI-PROTOCOL.md
