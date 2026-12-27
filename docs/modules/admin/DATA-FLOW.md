Module: Admin
Document: Data Flow
Version: 2.4
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 6 isolated authenticated browser E2E
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, STATE-OWNERSHIP.md, EVENT-FLOW.md, ../play/TRAINING.md, ../ARCHITECTURE.md, firebase/SCHEMA.md
Owner: Docs System

# Admin Data Flow

## Student → Admin (watch)

- Play/Tactics push `liveBoards/{uid}` (`firebase.js:716`).
- `useAdminWatch` subscribes (`listenLiveBoard`, `firebase.js:747`) and renders the student
  board + applies admin-pushed positions.
- Room choices are maintained with per-room child listeners instead of re-reading `rooms/`
  for every board/history update. Only participant/meta changes republish the selector list;
  board snapshots are cached separately for immediate first render (`adminRealtime.js`).
- Selecting a cached student/room seeds Chessground immediately, then its focused Firebase
  board listener reconciles the latest position. Duplicate FEN updates do not rerun notation
  and engine analysis (`useAdminWatch.js`).
- Local/AI Play mirrors retain a separate `liveBoards/{uid}/savedPlay` snapshot containing FEN
  and move history. When the student is offline, Admin lists that snapshot under Live Games and
  watches it without following unrelated later page-board updates. Online room notation still
  comes from `rooms/{id}/history`.
- Archived/left Play games are read from `liveBoards/{uid}/savedPlayGames` (plus the latest
  `savedPlay` compatibility snapshot) and mirrored into the compact
  `adminWatchIndex/savedGames/{uid}/{gameId}` summaries (which now carry `email`/`label`).
  The index carries `reviewExpiresAt`; `adminRealtime.js` filters finished/left reviews at
  their 48-hour deadline. Compact v2 `moves`/`legalPlies` are reconstructed and normalized
  by the history worker when a saved game is selected. The selector shows finished games and
  LEFT games only at or above 30 verified legal plies (15 full moves); nonfinished short games
  stay out even if a stale/active index record remains. Saved-game notation is accepted by the
  selected target ID, so an asynchronous final-FEN board update cannot suppress its move list.
  `usePresenceState` prefers the index `email`/`label` for the offline selector label (email prefix,
  `Finished`/`Left` state) and only loads the authenticated account directory through
  `listAuthorizationAccounts` (platform-admin-only) when the index label is absent; it is not called
  for other Admin roles.
- Presence child events (`onChildAdded/Changed/Removed` on `/presence`) are coalesced into a single
  ~50 ms fallback publish (`adminRealtime.js`) so a reconnect burst does not rebuild the online list
  per event.
- Selecting a saved game seeds Chessground from the summary FEN, then loads the full record and
  normalizes notation in the history worker. A response is applied only while its saved-game ID
  remains selected, preventing rapid switching from painting stale notation. The history worker
  is terminated on Admin unmount (`useAdminWatch.js`, `useEngineTeardown.js`).
- Admin does not subscribe to `adminWatchIndex/tacticsReviews`, offer offline tactic attempts in
  the selector, or fetch their replay records. Live Tactic Trainer presence and puzzle stats
  remain available through the student board view.
- Runtime acceptance kept the Admin selector open before a student finished a short checkmate;
  the finished game appeared without a page refresh. Finished short games and retained LEFT
  history rendered move notation and per-ply scores from their selected saved-game identity,
  even while the live board FEN differed. Student switching and stale selection guards remained
  active. The Student Tactics attempt still saved while its offline Admin review entry stayed
  absent.
- Play training snapshots carry a `turnKey`; current-turn decision and score values are
  mirrored together so a stale turn cannot be presented as the active decision
  (`src/hooks/play/usePlayTraining.js`, `src/utils/adminWatchIndex.js`).

## Admin → Student (locks)

- `useAnswerLock` / `useUndoLock` call `setAnswerLock` (`:813`) / `setUndoLock` (`:766`).
- Student pages obey these (Play `listenUndoLock` `:772`; Tactics `listenAnswerLock` `:819`).
- **Fail open:** a read failure resolves `false` so a student is never trapped
  (`firebase.js:781`, `:828`).

Teacher lock requests go through `setTeacherControlCallable`, which checks the caller's
teacher/platform-admin role, writes the selected legacy boolean lock projection, and persists an
idempotency receipt. The student still reads the same lock node; its RTDB rule currently allows
any authenticated client to write it, so the callable is the intended path but not a security
boundary. Teaching-session state is separate under `studentTeachingControl/{studentUid}`, with
session and per-teacher view generations.

Ending a session clears the three lock values, student board annotations, selected active fields
under `liveBoards/{studentUid}`, and `adminWatchIndex/students/{studentUid}`. Saved-game archives
remain available. A generation-scoped cleanup marker and durable operation/audit receipts make
retries recoverable; old receipts are pruned by the authorization-history cleanup job.

## Engine → UI

- `useAdminEngine.runMultipv` → `setEngineShapesForSide` (arrows) + `setBestMoves`.
- Engine PV arrows stay local to the Admin board: `useAdminEngine` supplies analysis and
  `useAdminEngineArrows` builds Chessground `autoShapes`. User annotations use the separate
  board-annotation sync path. The former Firebase `engineSuggestions` publisher is historical
  and is not part of the current flow; see `../../PHASE5B-SOURCE-RECONCILIATION.md` for the
  unresolved cross-board feature decision.

## Play training scores → Admin

- Play runs a fixed-depth-18 root search when the student's turn opens and reuses it after the
  choice; it searches the resulting position once. Both evaluations are captured in one immutable
  shared analysis record and mirrored to `liveBoards/{uid}/playTraining/session` with
  `writePlayTrainingMirror` (`src/hooks/play/usePlayTraining.js:294-306, 898-911`;
  `src/services/playTrainingEvaluationService.js:324-381`). The record includes both FENs,
  canonical best/student UCI and SAN moves, raw student-perspective evaluations, actual depths,
  legal move count, PVs, and raw CPL. Admin receives the student snapshot through the live-board
  watch (`src/components/admin/EnginePanel.jsx:493-647`).
- Winning Accuracy alone maps the Win% drop through the existing exponential curve; raw engine
  evaluations remain unclamped in the shared record. Decision Making Quality is independent:
  one legal move is `Forced`, an exact canonical UCI match is `Best`, and other centipawn moves
  use the CPL thresholds. Mate evaluations are compared separately. CPL is reference data, not
  an input to Winning Accuracy (`src/services/playTrainingEvaluationService.js:129-153, 212-258`).
- Admin's Move Assessment shows Winning Accuracy, highlighted Decision Making Quality, and Best
  Move by default. A closed “Show analysis details” section contains the UCI moves, evaluations,
  CPL, PVs, win percentages, depth, and status. Play sets `showEngineDetails={false}`, keeping
  its compact primary-score and quality view (`TrainingScoreResult.jsx:99-165`;
  `PlayLayout.jsx:294-297`).
- The Admin `Student Opportunity Moves` section is independent of the Engine ON/OFF analysis
  results and has its own per-board expand/collapse control. Play mirrors both `enabled` and
  `opportunityValidationEnabled`; when both are true, Admin includes the session even before its
  first turn record exists. With Training Mode off, Play also mirrors a `scoreOnly` session so the
  latest independent per-move result appears in Admin. The teacher can collapse or expand the section
  manually (`src/pages/admin.jsx`; `src/components/admin/EnginePanel.jsx`).
- Play and Admin both exclude Development and Pawn Spacing from Search Accuracy; Development may
  still appear in the Missed list. See `../play/TRAINING.md`.
- The shared Admin move notation shows per-move Winning Accuracy as a rounded whole-number
  percentage and only adds `Mistake` or `Blunder` when that is the score's quality tag. Copy PGN
  exports the complete SAN line with a PGN comment such as `{79% Mistake}` after the scored move.
  Offline saved games retain the per-ply score and quality tag, so refresh/reselection preserves
  both the notation labels and copied PGN annotations.

## Pasted-game analysis

- `GameAnalysisPanel` accepts complete PGN or SAN notation and passes it to
  `adminGameAnalysisService`. Analysis begins only after Submit; the service creates one Stockfish
  Lite worker for that request, searches each position to depth 22 or up to 4 seconds per position,
  and enforces a 5-minute total ceiling. It terminates the worker after completion, cancellation,
  or failure.
- The panel reports per-side accuracy, average CPL, and counts of inaccuracies, mistakes, and
  blunders, plus per-move depth/CPL/accuracy/category. Move accuracy reuses Play's
  `lichessMoveAccuracy`; game accuracy combines the volatility-weighted mean and harmonic mean.
  Categories use win-percentage loss thresholds of 5/10/20 points.
- Input, progress, and results live only in hook state. They are not written to Firebase or browser
  storage and are cleared when the panel is cleared or the component unloads.

## Local vs remote truth

- Admin is a viewer/mirror; the authoritative game state is `rooms/{id}/board`. Admin writes
  positions back through `updateRoomBoard` (`:300`) and locks.

## Admin match setup → Play

- The teacher chooses whole minutes in `HeaderBar` (default 10, clamped to 1–180) before
  generating a match. `createMatchRoom` writes the room with `status: "pending"`, an initial
  `clockState` (`ready`, equal White/Black milliseconds, `autoStartOnFirstMove: true`) and
  `meta.createdBy`; the teacher is not a player participant.
- Admin displays and copies a White link and a Black link. Each Play join transaction claims
  its requested seat in `rooms/{id}/meta/matchSeats` via `joinAdminMatchSeat`, then records the
  user under `participants`. This reuses the existing `meta` RTDB rule. Old
  `shareMode: "link"` URLs without a seat query are assigned the first free color automatically;
  old `rooms/{id}/seats` claims are imported. The creator is removed from old participant lists
  because Admin watches as a viewer. The room remains `pending` after one seat and changes to
  `active` only after both seats contain distinct UIDs. `applyRoomMove` checks seat ownership
  and FEN turn before applying a move.
- After the first accepted move, `advanceRoomClock` starts the next side's clock. Later accepted
  moves deduct elapsed time and change `activeColor`. Both Play clients receive `clockState`
  through the room listener and calculate display time against Firebase's server-time offset.
- The Admin still watches the game from its Live Games selector. Failed seat claims are logged
  as `[Admin match join]` with Firebase error code and message; the invite URL stays available
  for retry because the join handler cleans it only after a successful join.

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- STATE-OWNERSHIP.md
- EVENT-FLOW.md
- ../ARCHITECTURE.md
- firebase/SCHEMA.md
- ../play/TRAINING.md
