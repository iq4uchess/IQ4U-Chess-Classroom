Module: Play
Document: Change Impact
Version: 1.9
Last Updated: 2026-11-23
Last Verified: 2026-11-23
Verified Against: working-tree source
Parent SHA (phase C7 baseline): 9a7f5c999d796b7af0d3e66134da7242dff02f86
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, DEBUG-GUIDE.md, REF-OWNERSHIP.md, ../ARCHITECTURE.md
Owner: Docs System

# Play Change Impact

> Anchors are `file` + `symbol` for the duration of the refactor
> (`.kilo/plans/play-refactor-plan.md`); `:line` anchors return at phase F2.
> All Play symbols named below live in `src/pages/play.jsx`, except `appendEngineLog`
> (`src/utils/playEngineLog.js`, phase C2), the chess helpers `getDests` /
> `getDestsBothTurns` / `fenKey` / `deriveMoveBetweenFens` (`src/utils/playChess.js`,
> phase C3), the URL/room-id helpers `generateRoomId` / `getPlayJoinParams`
> (`src/utils/playUrl.js`, phase C4) and the module constants
> (`src/constants/playConstants.js`, phase C1) and the three clock helpers
> `formatClock` / `getClockMinutesValue` / `getClockMsForMinutes`
> (`src/utils/playClock.js`, phase C5) and the five display/format helpers
> `getPlayerDisplayName` / `emailToName` / `getInviteColorForUser` / `getInviteTimeLabel` /
> `getConfiguredPlayerColor` (`src/utils/playFormat.js`, phase C6) and the room move gate
> `getRoomMovePermission` (`src/utils/playRoomPerm.js`, phase C7 — `play.jsx` keeps only a
> zero-argument wrapper of the same name).

| If you change… | Also check… |
|---|---|
| The four-sources reconciliation (`updateGround`, `applyRemoteBoardState`) | All four owners: `chessRef`, `groundRef`, `rooms/{id}/board`, `liveBoards/{uid}` |
| `getDests` (now `src/utils/playChess.js`) | Every consumer of the Chessground destination map: both `updateGround` branches and the `initBoard` config; the room branch also depends on `getRoomMovePermission`. A change here changes which moves are droppable in local, room and editor modes at once |
| `deriveMoveBetweenFens` / `fenKey` (now `src/utils/playChess.js`) | The `histR` room-history listener — it is the only caller; it rebuilds `moveHistory`/`notation`/`selectedMoveIndex` from consecutive `rooms/{id}/history` FENs, so a change here rewrites the online move list |
| `getPlayJoinParams` (now `src/utils/playUrl.js`) | Both invite-link effects — anonymous sign-in and `joinFromLink`. Admin match `seat=white|black` queries are routed to `joinAdminMatchSeat` in `src/services/adminMatchService.js`, which writes `meta.matchSeats`, `participants`, `userRooms`, and activates the room once both distinct seats are occupied. Ordinary invite links remain on their existing path. |
| `generateRoomId` (now `src/utils/playUrl.js`) | `createSharedInviteRoom` — the returned string becomes the `rooms/{id}` key and therefore the invite-link `room` value, the `userRooms/{uid}.roomId`, and the id every room listener subscribes to (`firebase/SCHEMA.md`). `src/services/matchRoomService.js` keeps a **separate** copy with the same body; changing one does not change the other |
| `getClockMinutesValue` / `getClockMsForMinutes` (now `src/utils/playClock.js`) | The clock minute-input coercion (`getClockMinutesValue`) and the minutes→ms budget (`getClockMsForMinutes`); both feed `setClockFromInput`, `setClockFromInputSynced` and the clock-reset arrow. A change here changes the clock's initial/min/display values and the `40`-minute-reset desync (D6) — but D6 is preserved verbatim, so do not "fix" it |
| `formatClock` (now `src/utils/playClock.js`) | The `mm:ss` renderer for both clock faces in `ChessClockPanel` (and the `DEFAULT_CLOCK_MS` fallback); a change here changes every displayed time string, including the `10:00` fallback in D6 |
| `getConfiguredPlayerColor` (now `src/utils/playFormat.js`) | `getRoomMovePermission` in `src/utils/playRoomPerm.js` (phase C7) — it is the **only** caller and, since C7, the only importer of this symbol (`play.jsx` no longer imports it). Its return value decides `{ allowed, configured, color }`, which in turn decides whether `updateGround` hands Chessground a real `getDests` map or an empty `new Map()`. A change here can silently freeze or unfreeze every piece in a configured room. Client gating is NOT auth (`firebase/RULES.md`) |
| `emailToName` (now `src/utils/playFormat.js`) | Two Play call sites: the `emailToName` prop of `PlayOnlineCard` (every online-player row label) and the `inviteTargetName` expression of `InviteSetupModal`. **Do not** merge it with the same-named export of `src/utils/studentLabels.js` — that one returns `""` (not `"Unknown"`) for a falsy input and `String()`-coerces, and it is consumed by Admin/classroom via `usePresenceState` |
| `getInviteColorForUser` / `getInviteTimeLabel` (now `src/utils/playFormat.js`) | `IncomingChallengeModal` — both are passed **by reference** and invoked inside the `gameConfig` ternary, so they run only when a `gameConfig` exists. They render the `You will play as …` / `Time control: …` lines a user reads before accepting an invite; a change here changes what the invitee is told about a room they have not joined yet |
| `getPlayerDisplayName` (now `src/utils/playFormat.js`) | Its single caller `resolvePlayerDisplayName` (the fallback branch, after the `profiles/{uid}/email` and `presence/{uid}/email` lookups both miss), which feeds `requesterNameCacheRef` and the `requesterName` of the undo/redo `ActionApprovalModal`. Since phase C6 it takes `(uid, roomParticipants, profilesMap)` explicitly — if you add a new caller, pass the **same render's** state values or the name will be resolved against a stale snapshot |
| `getRoomMovePermission` (now `src/utils/playRoomPerm.js`) | Client move gating is NOT auth (see `firebase/RULES.md`) — do not add "security" here. All three consumers at once: `updateGround` (`.allowed` picks a real `getDests` map vs `new Map()`; `.color` sets `movable.color`), the room branch of `handlePlayerMove` and the pre-write guard of `syncRoomMove` — so one edit can freeze every piece in every room, or let a spectator write moves. It calls `getConfiguredPlayerColor` from `src/utils/playFormat.js` (phase C6). It reads **only refs**, passed in as one destructured argument since C7 (`currentRoomRef`, `isParticipantRef`, `spectatingRef`, `roomGameConfigLoadedRef`, `roomStatusRef`, `roomGameConfigRef`, `userUidRef`, `chessRef`); if you add an input, it must be a ref, never a `useState` value, or the mount-captured Chessground callbacks will read a stale render. Adding an argument also means touching the wrapper in `play.jsx`, not the call sites |
| The `configured` field of the `getRoomMovePermission` result | Nothing — it has **no reader in the repo** (`BUG-HISTORY.md` D29). It is still computed on all six return paths and must stay (blueprint §0/§24). If you ever wire a reader, note it is `false` for a locked room whose config has not loaded or whose status is not `active` |
| A suppression ref toggle | Every callback that sets/clears it (in `try/finally`); a missed clear wedges the board |
| Engine command order (`requestBestMove`) | `engine/UCI-PROTOCOL.md`; `tests/stockfish.spec.js` |
| `window.__engineLogs` shape (`appendEngineLog`, now `src/utils/playEngineLog.js`) | `engine/STOCKFISH.md` test contract; `tests/stockfish.spec.js`, `tests/worker.spec.js`; the 9 call sites still in `play.jsx` (`ensureEngine`, worker `onmessage`, `requestBestMove`) |
| `handleReset` | Wipes room for everyone (no confirm); destructive |
| `clockState`/`clockResult` | `firebase/SCHEMA.md`; `tests/bugs/timer-sync.spec.js` |
| Chessground event handlers | `REF-OWNERSHIP.md` — mirror new state into a ref |
| Anything at all, while the refactor is active | `.kilo/plans/play-refactor-plan.md` — the phase contract, §0 behavior-preservation rule and §12 effect-order invariant |

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- DEBUG-GUIDE.md
- REF-OWNERSHIP.md
- ../ARCHITECTURE.md
