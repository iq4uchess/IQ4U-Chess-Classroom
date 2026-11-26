Module: Firebase
Document: Schema
Version: 1.8
Last Updated: 2026-11-23
Last Verified: 2026-11-23
Verified Against: working-tree source
Lifecycle: Current
Priority: 2
Related Documents: RULES.md, FUNCTIONS.md, ../ARCHITECTURE.md, ../CODE-OWNERSHIP.md, ../INDEX.md, engine/UCI-PROTOCOL.md
Owner: Docs System

# Firebase Realtime Database Schema

The app uses **Firebase Realtime Database only** (no Firestore/Storage). Auth + DB are
initialized in `src/services/firebase.js:27-41`. This document is the SINGLE source of
truth for RTDB paths (blueprint §2.4, §17). Every path below is verified against
`database.rules.json` and the helper that writes it in `src/services/firebase.js`.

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
| `rooms/{id}/requests` | `auth != null` | `auth != null` | action requests (undo/redo) | `requestAction` (`firebase.js:867`) |
| `rooms/{id}/clockState` | `auth != null` | `auth != null` | clock tick state; Admin-generated matches store per-side milliseconds, minutes and `autoStartOnFirstMove` here | `startRoomClock` (`firebase.js:588`); `setClockFromInputSynced` (`src/services/playClockService.js`, SVC3); first accepted move starts Admin match clock (`advanceRoomClock`) |
| `rooms/{id}/clockResult` | `auth != null` | `auth != null` | flag-fall result (transaction) | `startRoomClock`; `recordClockResult` (`src/services/playClockService.js`, SVC3) |
| `rooms/{id}/redoStack` | `auth != null` | `auth != null` | redo stack | `performRedo` (`firebase.js:1053`) |
| `rooms/{id}/voiceCall` | `auth != null` | `auth != null` | WebRTC signalling (SDP/ICE) | Play voice block (`src/services/playVoiceService.js`, SVC4 — `startRoomVoiceCall`/`acceptRoomVoiceCall`/`endRoomVoiceCall`/`rejectRoomVoiceCall`/`bindVoiceAnswer`/`bindRemoteVoiceCandidates`/`listenVoiceCall`; the E39 listener effect stays in `play.jsx`) |
| `rooms/{id}/permissions` | `auth != null` | `auth != null` | granted perms | `grantPermission` (`firebase.js:1113`) |
| `userRooms/{uid}` | `$uid === auth.uid \|\| auth != null` | (effectively any) | room ids a user belongs to | `createRoom` (`firebase.js:220`); `createSharedInviteRoom`/`ensureSharedInviteRoom`/`acceptChallenge`/`cancelRoom` (`src/services/playRoomService.js`, SVC5) |
| `liveBoards/{uid}` | `auth != null` | `$uid === auth.uid \|\| auth != null` | **student→admin board mirror** (fen, drawings, stats, moveHistory, and retained local/AI `savedPlay` snapshot) | `updateLiveBoard` (`firebase.js:716`) |
| `undoLocks/{uid}` | `auth != null` | `auth != null` (bool validate) | admin undo lock | `setUndoLock` (`firebase.js:766`) |
| `answerLocks/{uid}` | `auth != null` | `auth != null` (bool validate) | admin answer lock | `setAnswerLock` (`firebase.js:813`) |
| `boardControlsLocks/{uid}` | `auth != null` | `auth != null` (bool validate) | admin board-controls lock | `setBoardControlsLock` (`firebase.js:858+`) |
| `users/{uid}/progress/{levelId}/{lessonId}` | (auth) | (auth) | `{ lessonTitle, completed, score, status }` | `saveLessonProgress` (`firebase.js:1182`) |
| `.info/serverTimeOffset` | (rtdb meta) | n/a | clock offset vs server | `play.jsx` clock (offset read, reconciled against `clockServerOffsetRef`) |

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
