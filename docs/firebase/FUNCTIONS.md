Module: Firebase
Document: Functions
Version: 1.2
Last Updated: 2026-11-23
Last Verified: 2026-11-23
Verified Against: working-tree source
Lifecycle: Current
Priority: 2
Related Documents: SCHEMA.md, RULES.md, ../ARCHITECTURE.md, ../CODE-OWNERSHIP.md, ../INDEX.md
Owner: Docs System

# Firebase Helper Functions (`src/services/firebase.js`)

Every `export` of `src/services/firebase.js`, with line number, one-line purpose, and the
module that consumes it (evidence = the `import` lines found in source). Line numbers are
verified against the current file (46 exports total).

> Consumer columns marked "Phase 4" mean the per-module `FILE-MAP.md` (Phase 4) will
> enumerate exact usage; the import is not yet traced for that helper.

## Auth / user

| Export | Line | Purpose | Consumed by |
|---|---|---|---|
| `auth` | 40 | Firebase Auth instance | `authService.js:1`, `play.jsx:6`, `tactics.jsx (firebase import)` |
| `db` | 41 | Realtime Database instance | `play.jsx:6`, `tactics.jsx (firebase import)`, `dashboard.jsx:5` |
| `DEFAULT_START_FEN` | 43 | Default start position constant | internal |
| `listenToAuth` | 58 | Subscribe to auth state | `AuthProvider` (Phase 4) |
| `ensureUserProfile` | 68 | Create user profile on login | `AuthProvider.jsx:3` |
| `setUserOnline` | 129 | Mark user online (presence) | `AuthProvider.jsx:3` |
| `updateLastActive` | 163 | Touch last-active timestamp | `AuthProvider.jsx:3` |
| `getOnlineUsers` | 201 | List online users | Phase 4 (verify usage) |

## Rooms / online play

| Export | Line | Purpose | Consumed by |
|---|---|---|---|
| `createRoom` | 220 | Create a room node | `play.jsx:15` (import), `matchRoomService` (Phase 4) |
| `joinRoom` | 267 | Join a room | `play.jsx:15` |
| `leaveRoom` | 275 | Leave a room | Phase 4 |
| `addSpectator` | 282 | Add spectator to room | `play.jsx:15` |
| `removeSpectator` | 289 | Remove spectator (currently unused in Play) | `play.jsx:15` |
| `updateRoomBoard` | 300 | Write authoritative room board (rev-guarded) | `play.jsx:15`, `admin.jsx:13` |
| `normalizeFen` | 385 | Normalize FEN string | `play.jsx:15`, `admin.jsx:13` |
| `applyRoomMove` | 394 | Transactional validated move (server-checked) | `play.jsx:15` |
| `startRoomClock` | 568 | Start room clock (transaction) | `play.jsx:15` |
| `resetRoomClock` | 595 | Reset room clock | `play.jsx:15` |
| `updateRoomDrawings` | 670 | Write board drawings | Phase 4 |
| `listenRoomBoard` | 704 | Subscribe to room board | `play.jsx:15` |
| `requestAction` | 867 | Request undo/redo action | `play.jsx:15` |
| `approveAction` | 924 | Approve an action | `play.jsx:15` |
| `clearRequest` | 931 | Clear a request | `play.jsx:15` |
| `rejectAction` | 936 | Reject an action | `play.jsx:15` |
| `listenRoomHistory` | 853 | Subscribe to room move history | `play.jsx:15` |
| `performUndo` | 984 | Apply undo (unanimous approval) | `play.jsx:15` |
| `performRedo` | 1053 | Apply redo | `play.jsx:15` |
| `grantPermission` | 1113 | Grant a permission | Phase 4 |
| `revokePermission` | 1120 | Revoke a permission | Phase 4 |
| `getLiveRooms` | 1130 | List live rooms | `play.jsx:15` |

## Live board / admin mirror

| Export | Line | Purpose | Consumed by |
|---|---|---|---|
| `updateLiveBoard` | 716 | Push student board to `liveBoards/{uid}` | `play.jsx:15`, `tactics.jsx (firebase import)`, `admin.jsx:13` |
| `saveMoveHistory` | 726 | Persist move history | Phase 4 |
| `listenLiveBoard` | 747 | Admin subscribes to a student board | `play.jsx:15`, `tactics.jsx (firebase import)`, `admin.jsx:13` |
| `listenMoveHistory` | 953 | Subscribe to move history | `admin.jsx:13` |

## Locks (MUST fail open)

| Export | Line | Purpose | Consumed by |
|---|---|---|---|
| `setUndoLock` | 766 | Set admin undo lock | `admin.jsx:13` |
| `listenUndoLock` | 772 | Subscribe to undo lock | `play.jsx:15` |
| `listenUndoLocks` | 790 | Subscribe to all undo locks | Phase 4 |
| `setAnswerLock` | 813 | Set admin answer lock | `admin.jsx:13` |
| `listenAnswerLock` | 819 | Subscribe to answer lock | `tactics.jsx (firebase import)` |
| `listenAnswerLocks` | 836 | Subscribe to all answer locks | Phase 4 |
| `setBoardControlsLock` | 858+ | Set admin board-controls lock | `admin.jsx:13` |
| `listenBoardControlsLock` | 858+ | Subscribe to board-controls lock | `play.jsx:15`, `tactics.jsx (firebase import)` |
| `listenBoardControlsLocks` | 858+ | Subscribe to all board-controls locks | Phase 4 |

## Puzzle stats / progress

| Export | Line | Purpose | Consumed by |
|---|---|---|---|
| `updateProfilePuzzleStats` | 734 | Write lifetime puzzle stats | `tactics.jsx (firebase import)` |
| `getUserProgress` | 1175 | Read user lesson progress | `dashboard.jsx:5` |
| `saveLessonProgress` | 1182 | Write lesson progress | `classroom.jsx:7` |
| `getUserLocks` | 1205 | Read user locks | Phase 4 |

## Invite links

| Export | Line | Purpose | Consumed by |
|---|---|---|---|
| `createInviteLink` | 1152 | Create room invite link | `matchRoomService` / Play |
| `resolveInviteLink` | 1163 | Resolve invite link to room | Play (`getPlayJoinParams`) |

Admin-generated match seat claims are handled outside `firebase.js` by
`src/services/adminMatchService.js` (`joinAdminMatchSeat`). It transactionally updates
`rooms/{id}/meta/matchSeats`, writes `participants` and `userRooms/{uid}`, and activates the
room when distinct White and Black UIDs are present. This is deliberately separate from the
ordinary Play challenge/invite flow.

## Notes

- The line numbers above were verified by grepping `export (async function|function|const)`
  in `src/services/firebase.js` (46 matches).
- Per-module deep usage will be captured in each module's `FILE-MAP.md` / `WIRING.md` during
  Phase 4.

## Related Documents

- SCHEMA.md
- RULES.md
- ../ARCHITECTURE.md
- ../CODE-OWNERSHIP.md
- ../INDEX.md

