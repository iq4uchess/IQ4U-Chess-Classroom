Module: Play
Document: Data Flow
Version: 1.15
Last Updated: 2026-12-26
Last Verified: Phase 6 Node 22 emulator/browser runtime
Verified Against: isolated Auth/RTDB/Functions emulators and authenticated Student/Admin Playwright sessions
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, STATE-OWNERSHIP.md, EVENT-FLOW.md, TRAINING.md, ../ARCHITECTURE.md, firebase/SCHEMA.md
Owner: Docs System

# Play Data Flow

> Anchors are `file` + `symbol` for the duration of the refactor
> (`.kilo/plans/play-refactor-plan.md`); `:line` anchors return at phase F2.
> All Play symbols named below live in `src/pages/play.jsx`.

## State → Firebase

- Local move → `chessRef`/`groundRef` updated → `pushLive(fen)` writes `liveBoards/{uid}`
  (via `updateLiveBoard`), including canonical `moveHistory` and a durable `savedPlay`
  snapshot. Local session storage also keeps the starting FEN and move sequence so replay can
  restore `chess.js` history after a FEN-only reload.
- A normally completed local game writes its final saved-game archive immediately, then calls
  `finalizePreviousPlayGameCallable` so the compact Admin selector index is ready before Reset.
  Reset finalizes an unfinished local game as LEFT with an in-memory history fallback before it
  clears the board. LEFT games below 30 verified legal plies (15 full moves) are deleted by the
  existing lifecycle; games at or above that boundary retain compact replay notation. Reset
  starts a fresh local game ID so the old finished/left archive cannot be overwritten by the
  starting position of the next game (`usePlayBoardCore.js`, `usePlayRoomActions.js`).
- Runtime acceptance verified 12/13/14/15/29-ply LEFT games are removed from canonical saved
  history, the local resumable record, and Admin index, and receive a permanent deleted fence.
  LEFT games at 30/31/54/100 plies retain compact notation, a 48-hour expiry queue entry, and
  no local resumable record. The active next game keeps a new identity. Refresh/reconnect and
  stale-tab lifecycle probes preserve the current owner and cannot resurrect retired games.
- Room move → `syncRoomMove` → `applyRoomMove` (`firebase.js:394`, a client-initiated RTDB
  transaction) → also mirrors the current board to every participant's `liveBoards/{uid}`.
  Its transaction prevents stale concurrent board overwrites; current RTDB rules do not make
  the helper's client-side color/turn checks authoritative against a modified client.
  Room notation remains canonical in `rooms/{id}/history`; an empty transient listener snapshot
  does not erase the last confirmed notation, and the room history listener updates the shared
  move-history ref used by optimistic moves.
- Clock → `clockState` local + `rooms/{id}/clockState` (written by `setClockFromInputSynced`
  and `handleClockStartPause`) and the `clockResult` transaction on flag-fall (clock-tick
  effect).
- Admin-generated match rooms store per-side minutes in `rooms/{id}/clockState` as `ready`.
  `applyRoomMove` advances this special `autoStartOnFirstMove` clock to `running` after the
  first accepted move, assigning the active clock to the next FEN turn. Later accepted moves
  deduct elapsed time using Firebase server-time offset and switch the active side. The Play
  clock panel remains the display; its manual Set/Start handlers ignore these Admin-configured
  match clocks.
- Admin-generated White/Black links use the dedicated `joinAdminMatchSeat` service to
  transactionally claim `rooms/{id}/meta/matchSeats/{color}` and add the user to
  `participants`. It reuses the existing `meta` rule and does not require a new RTDB rule. The
  room stays pending until both distinct seats are claimed. Old `shareMode: "link"` URLs without
  a seat query automatically claim the first free color; the old Admin creator entry is removed
  from `participants` so the viewer does not count as a player. `applyRoomMove` checks the actor's
  seat and turn in its client-side transaction helper before accepting a move. Because current
  RTDB rules allow authenticated users to write the `meta` path, this remains a gameplay
  constraint, not a security boundary.

## Firebase → UI

- `listenLiveBoard` (subscribed in the admin-mirror listener effect) applies admin-pushed
  `source === "admin"` positions.
- `listenUndoLock` (subscribed in the undo-lock effect) toggles `undoLocked`.
- The room-listeners effect drives `board`/`status`/`gameConfig`/`participants`/
  `requests`/`meta`/`history`/`clockState` into local state via `applyRemoteBoardState`.

## Engine → UI

### Local Play with AI (Stockfish opening + Maia)

Levels 3-10 use the dedicated Stockfish opening worker for the first five moves made by the AI side; Levels 0-2 use Maia throughout. The hook counts the AI color's moves in current chess.js history. The local opening-book lookup code has been removed. The opening adapter applies Stockfish Skill Level equal to the selected Play level and sends `go depth <cap> movetime <cap>` using `playOpeningConfig.js`: L3 `1/50 ms`, L4 `1/100 ms`, L5 `2/100 ms`, L6 `3/200 ms`, L7 `4/300 ms`, L8 `10/1000 ms`, L9 `15/1500 ms`, L10 `20/2000 ms`. Search ends at whichever cap is reached first. After the AI's fifth move, its worker is disposed and subsequent turns use Maia. Init/search failure falls back to Maia and disables repeated failed opening attempts for that AI session. Both providers use the existing turn/FEN guards and `applyMove`; neither writes Firebase or changes room sync.

The Play Maia strength profile maps Levels 0-10 to equal self/opponent Elo from 1100 through 2100 in 100-point steps. Temperatures are `[10.0, 8.0, 5.0, 1.3, 0.6, 1.5, 1.0, 0.8, 0.5, 0.25, 0.0]`; minimum probability is 0.01, all legal moves are eligible, and sampling uses the package's random default. The Level 3/4 temperatures (1.3/0.6) are Play-only profile values and do not alter Games Match Lab settings or the Stockfish opening route (`src/engine/maia/handlers/playStrengthProfile.js`, `src/engine/maia/consumers/playWithAiAdapter.js`).

For retained Stockfish consumers (Admin, Tactics, and Play training):

- `requestBestMove` → `bestmove` → `applyMove` → notation + `groundRef` update.
- AI drivers: the effect on `[notation, aiMode, aiHumanColor, aiLevel, promotionRequest,
  currentRoom]` + the 350 ms poll effect, both calling `maybeMakeAiMove`.

## Opportunity Training

- The active turn captures `originalFen`; validation and scoring use that position even while opportunity entry previews temporarily move pieces (`src/hooks/play/usePlayTraining.js`).
- `src/services/opportunityRuleEngine.js` dispatches topic analysis to `src/utils/opportunityRules/*`. Search Accuracy excludes Development and Pawn Spacing; the Missed list excludes only Pawn Spacing.
- A depth-18 Stockfish root search starts for the student's captured `originalFen`; choosing a legal move executes it immediately without waiting for scoring. The root result is reused. Play Winning Accuracy compares the best move with a restricted `searchmoves <studentUCI>` search on the same FEN/depth when the student move is not the best move. The existing after-move search remains for Decision Making Quality. A 60-second failure watchdog covers each handshake/search without imposing a UCI movetime limit; a timed-out or incomplete result becomes unavailable and releases the worker/queue. Results update the completed turn and existing Admin mirror asynchronously; request id, FEN, depth, legality, and completed search are validated (`src/pages/play.jsx`, `src/hooks/play/usePlayTraining.js`, `src/services/playTrainingEvaluationService.js`, `src/engine/stockfish/consumers/trainingAdapter.js`).
- Play calculates training locally and mirrors its score snapshot to Admin. Admin displays that score data and separately derives the current board's opportunity/missed-list breakdown (`src/components/admin/EnginePanel.jsx`).
- Completed move scores are indexed by ply in `scoresByPly`, including CPL and the quality tag. The same data feeds Play/Admin notation, and local-game score updates are merged into `liveBoards/{uid}/savedPlayGames/{gameId}` so offline game selection after refresh can restore the score annotations (`src/hooks/play/usePlayTraining.js`; `src/services/playTrainingService.js`).
- Copy PGN is generated on demand from the canonical SAN move history. It adds `{<rounded percent>}` comments after scored moves and appends `Mistake` or `Blunder` only for those quality tags; it does not persist a separate PGN copy (`src/utils/gamePgn.js`; `src/components/chess/CopyPgnButton.jsx`).
- Capture rules inspect immediate legal opponent replies for captures on any target square, including discovered attacks.

See `TRAINING.md` for exact topic rules, formulas and score exclusions.

## Local vs remote truth

- In a room, `rooms/{id}/board` is authoritative; local `chessRef` is reconciled via
  `applyRemoteBoardState` and the `syncRoomBoard` rev-check (`boardRevRef`).
- **Suppression flags** (`suppressLiveWriteRef`, `suppressChangeRef`, `roomMovePendingRef`)
  prevent echo loops between local edits and remote snapshots.
- The Admin can open offline local/AI games from the retained `liveBoards/{uid}/savedPlay`
  snapshot. The current `liveBoards/{uid}` mirror may continue changing for other pages; the
  saved Play FEN and notation remain available until a later Play game replaces that snapshot.

## Local Training Take Over lifecycle (2026-12-28)

- An active, unfenced, current local game (`meta.status === "active"`, not `ended`, not `gameEnded`, and `savedPlayGames` not `finished`) remains resumable and takeable even if a stale `savedPlayGames` `status: "left"` record exists for the same ID (`functions/src/localGameSessions.js`).
- Genuinely finished/ended games (including checkmate followed by failed finalization) and genuinely fenced games can never be resurrected by Take Over.
- Empty `moveHistory` stripped by RTDB is normalized to `[]` before snapshot validation (`src/services/playTrainingService.js`) so fresh 0-ply games restore cleanly across devices.
- Explicit Take Over clears stale `iq4u_play_retired_game_id_*` markers after verified ownership recovery and adopts the authoritative server `currentLocalGameId` if the client had a stale ID (`src/hooks/play/usePlayTraining.js`).
- **Owner policy for historical Case C:** Previously affected students with an existing `review-only-game-id` deletion fence manually Reset and start a New Game. No historical production recovery, fence removal, or backfill is performed.

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- STATE-OWNERSHIP.md
- EVENT-FLOW.md
- ../ARCHITECTURE.md
- firebase/SCHEMA.md
- TRAINING.md
