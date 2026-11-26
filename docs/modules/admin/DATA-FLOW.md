Module: Admin
Document: Data Flow
Version: 1.8
Last Updated: 2026-11-25
Last Verified: 2026-11-25
Verified Against: working-tree source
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

## Admin → Student (locks)

- `useAnswerLock` / `useUndoLock` call `setAnswerLock` (`:813`) / `setUndoLock` (`:766`).
- Student pages obey these (Play `listenUndoLock` `:772`; Tactics `listenAnswerLock` `:819`).
- **Fail open:** a read failure resolves `false` so a student is never trapped
  (`firebase.js:781`, `:828`).

## Engine → UI

- `useAdminEngine.runMultipv` → `setEngineShapesForSide` (arrows) + `setBestMoves`.
- `publishEngineSuggestions` (`:124`) writes engine suggestions to a student's live board.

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
  first turn record exists and automatically expands the section. The teacher can collapse or
  expand it manually afterward (`src/pages/admin.jsx`; `src/components/admin/EnginePanel.jsx`).
- Play and Admin both exclude Development and Pawn Spacing from Search Accuracy; Development may
  still appear in the Missed list. See `../play/TRAINING.md`.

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
