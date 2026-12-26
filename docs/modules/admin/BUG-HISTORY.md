Module: Admin
Document: Bug History
Version: 1.2
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 2 Admin source and regression checks
Lifecycle: Current
Priority: 4
Related Documents: README.md, DEBUG-GUIDE.md, CHANGE-IMPACT.md, ../ARCHITECTURE.md, ../INDEX.md, ../../tests/multipv.spec.js, ../../tests/bugs/admin-analysis-regressions.spec.js
Owner: Docs System

# Admin Bug History

Seeded from `QA_REPORT.md` (generated 2026-07-10) plus the `tests/bugs/*` and `tests/*.spec.js`
guards. NOTE: `QA_REPORT.md` §1/§2 cite `src/pages/admin.jsx` line numbers from **before** the
admin→hooks refactor (see git log `refactor(admin-logic)` phases 01–38). Current `file:line`
anchors below point at the refactored hooks under `src/hooks/` and were re-verified at commit
`57a2e9c`. A repo-wide grep confirms the behaviors still exist in the new code.

## Confirmed Bugs

### Resolved - offline saved-game selection ReferenceError (2026-12-26)
- **Symptom:** Opening an offline saved game on Admin could throw
  `savedGameMatchesLiveSession is not defined` during render and leave the page blank.
- **Cause:** The training-color fallback referenced the live-session match flag without a
  declaration in the board render path.
- **Fix:** `BoardCard.jsx:107-109` derives the flag from the selected saved-game ID and the
  live session's `gameId`; the live session's training color is used only when both IDs match.
- **Regression coverage:** `tests/phase6-regression-contract.test.js:43-46` protects the
  declaration and guarded fallback. The Phase 6 browser and build groups passed on 2026-12-26.
- **Status:** Resolved in the new permanent workspace; no production deployment was run.

### A2 — Engine created without `isready` handshake
- **Date:** 2026-07-10 (QA_REPORT §1 Bug 2)
- **Symptom:** The first `go movetime` may be queued before Stockfish finishes initialization;
  timing-sensitive, can cause silent drops or unexpected search behavior.
- **Root cause:** `ensureEngine` (`src/hooks/useAdminEngine.js:129-158`) posts
  `uci` → `setoption` → `ucinewgame` (`src/hooks/useAdminEngine.js:147-151`) but never sends
  `isready`/`readyok`. Repo-wide grep finds **no `isready` in the admin engine path** — the only
  `isready`/`readyok` pair lives in `src/components/tactics/TacticsEngine.js:94,99`.
- **Fix (QA_REPORT §8 #2):** send `isready` after `ucinewgame` and await `readyok` before
  returning the worker. Risk if fixed: Minimal — slightly slower engine init.
- **Guarding test:** `tests/multipv.spec.js` (test 2 "Engine command sequence on admin board",
  test 3 "Engine response sequence on admin board"),
  `tests/bugs/admin-analysis-regressions.spec.js`.

### A3 — StrictMode double-init of Chessground boards (dev only)
- **Date:** 2026-07-10 (QA_REPORT §1 Bug 3)
- **Symptom:** Up to 4 Chessground instances are destroyed/recreated twice on mount in dev.
- **Root cause:** `<React.StrictMode>` (`src/main.jsx:15`); `useChessgroundBoards` creates the
  boards inside an effect that double-fires under StrictMode.
- **Fix:** Dev-only artifact of StrictMode; intentionally not "fixed".
- **Guarding test:** none (dev-only).

### A6 — Aggressive empty-result worker restart
- **Date:** 2026-07-10 (QA_REPORT §1 Bug 6)
- **Symptom:** Illegal positions, checkmates, or positions with no legal moves trigger an
  unnecessary worker restart (~2–3 s analysis freeze).
- **Root cause:** `emptyAnalyzeCountRef` threshold of `>= 2` consecutive empty analysis frames
  triggers `restartEngineWorker(i)` (`src/hooks/useAdminEngine.js:441-444`).
- **Fix (QA_REPORT §8 #6):** raise the threshold to `>= 3`/`>= 4` consecutive empties and verify
  legal-move count via `Chess().moves().length` before restarting. Risk if fixed: in the rare
  genuinely-broken-worker case, recovery is delayed ~2 s.
- **Guarding test:** `tests/multipv.spec.js` (test 5 "Rapid engine toggle does not accumulate
  workers"), `tests/bugs/admin-opponent-pv-arrows.spec.js`, `tests/arrows.spec.js` (test 4
  "Admin analysis restarts clear stale arrows").

### A-PERF — MultiPV per-line React state thrash
- **Date:** 2026-07-10 (QA_REPORT §4 #1)
- **Symptom:** ~100 `setState`/s per board at MultiPV 5 / depth ~20 re-renders the entire admin
  panel.
- **Root cause:** every `info multipv` line calls `setMultiPvPrimaryState` /
  `setMultiPvOtherState` (`src/hooks/useAdminEngine.js:77-78`, via `setTargetState` at
  `:89` / `:217`).
- **Fix (QA_REPORT §8 #3):** batch updates with `requestAnimationFrame` / throttle. Risk if
  fixed: slightly less live UI feedback, much better performance.
- **Guarding test:** `tests/multipv.spec.js`, `tests/arrows.spec.js`.

### A8 — Admin watch move-highlight missing for non-room student/engine/opponent moves
- **Date:** 2026-08-12 (found via move-highlight investigation task)
- **Status:** FIXED & COMMITTED (2026-08-13) — top-level `lastMove`/`lastSan`/`lastUci` now
  persisted by `pushLive` (`usePlayBoardCore.js`) and read with the `board?.lastMove ||
  board?.state?.lastMove` fallback in `useAdminWatch`. Verified via production build; live-Firebase
  runtime/Playwright verification was not run (requires credentials/consent — see AI-RULES Hard DON'T #4).
- **Symptom:** On the Admin board, the local teacher move (drag) highlights correctly, but
  watched moves that arrive through a **non-room** live board are not highlighted — specifically
  Stockfish/engine moves and the remote opponent's moves in a direct (non-room) game. Room moves
  highlight fine.
- **Root cause:** The Admin watch path highlights a move via `setLastMoveHighlight`
  (`src/hooks/useAdminWatch.js:61`), which reads `board?.lastMove`. That top-level field is only
  populated for **room** games, because `applyRoomMove` (`src/services/firebase.js:449`, `:491`)
  persists a top-level `lastMove`. For **non-room** Play games, the live board is written by
  `pushLive` (`src/hooks/play/usePlayBoardCore.js:94`), which stored the move ONLY nested under
  `state.lastMove` and never wrote a top-level `lastMove`. So the Admin received `board?.lastMove ===
  undefined` and fell back to `inferLastMove(prevFen, nextFen)`
  (`src/utils/fenUtils.js:11`). `inferLastMove` only returns a move when the incoming fen is
  **exactly one ply** from `lastFensRef.current[i]`. Under Firebase's latest-snapshot delivery,
  fast games (vs Stockfish, or a rapid human opponent) coalesce plies, so the Admin can receive a
  fen multiple plies ahead of `lastFensRef`; `inferLastMove` then returns `null` and the move is
  never highlighted. The local teacher move (`src/hooks/useChessgroundBoards.js:134`) sets
  `lastMove` directly and always works, which is why only the watched/remote paths failed.
- **Fix:**
  1. `pushLive` (`src/hooks/play/usePlayBoardCore.js:119-130`) now persists top-level `lastMove`,
     `lastSan`, `lastUci` on the live board, matching `applyRoomMove`'s contract and the existing
     `tests/bugs/admin-analysis-regressions.spec.js` assertion `liveAfterMove?.lastMove`.
  2. `setLastMoveHighlight` call sites (`src/hooks/useAdminWatch.js:109`, `:213`) now read
     `board?.lastMove || board?.state?.lastMove` as the move source (defensive fallback for any
     live board not yet carrying the top-level field).
- **Guarding test:** `tests/bugs/admin-analysis-regressions.spec.js` ("Admin last-move highlight
  follows Firebase room and live-board state across move, undo, redo, reset, and refresh") — extend
  its assertions to a **non-room** (student-vs-engine / direct game) scenario so it covers the
  `pushLive` top-level `lastMove` path; `inferLastMove` node simulation confirms the coalesced
  multi-ply case returns `null` under the old code and is resolved by the authoritative
  `lastMove`.

## Possible / Unproven (QA_REPORT §2)
### A-P2 — Stale engine messages after rapid admin toggle
- **Location:** `runMultipv` (`src/hooks/useAdminEngine.js`). Pending `info` lines from the old
  worker could theoretically update state, but `restartEngineWorker` calls `terminate()` and
  `runMultipv` removes its listener in `cleanup()` on timeout/`bestmove`.
- **Status:** Possible, not proven.

### A-P4 — Admin source-tag echo
- **Location:** `subscribeToStudent` ignores boards where `source === "admin"` for the current
  user only; another admin client's write of the same student `liveBoard` is still processed.
- **Status:** Possible, not proven.
- **Evidence note:** QA_REPORT §2 Possible Issue 4 cites the old `admin.jsx` lines 996-1026; the
  current hook location requires verification post-refactor — see `modules/admin/REF-OWNERSHIP.md`.

## Engine teardown note
`useEngineTeardown` exists specifically to clean up the admin engine on unmount, partially
addressing the "no termination" class of issues (contrast with Play B1, which still lacks an
unmount cleanup).

## Related Documents
- README.md
- DEBUG-GUIDE.md
- CHANGE-IMPACT.md
- ../ARCHITECTURE.md
- ../INDEX.md
- ../../tests/multipv.spec.js
- ../../tests/bugs/admin-analysis-regressions.spec.js
