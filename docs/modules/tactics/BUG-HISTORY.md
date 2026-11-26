Module: Tactics
Document: BUG-HISTORY
Version: 1.2
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 4
Related Documents: README.md, DEBUG-GUIDE.md, EVENT-FLOW.md, ARCHITECTURE.md, ../CODE-OWNERSHIP.md
Owner: Docs System

# Tactics — Bug History

## Overview

This file records recurring/resolved bugs. Seed entries below are derived from source
inspection and blueprint §6; entries marked *requires investigation* lack a confirmed
root-cause line.

## Entries

### B1 — "All Puzzle file" fails to load (missing CSV)
- **Symptom:** Selecting the "All Puzzle file" set shows no puzzles / set stays empty.
- **Root cause:** `LICHESS_KEY` fetch builds `../assets/lichess_db_puzzle.csv` and `fetch()`es it
  (`useTacticsCsvLoad.js:114` guard + `useTacticsCsvLoad.js:124` loader); that asset is absent from
  `src/assets/tactics/`. The dead `selectedSet === LICHESS_KEY` theme/filter block below it is also
  unreachable (see the hook header).
- **Fix status:** Not fixed in source. Documented and tracked; requires adding the asset
  or removing the option.
- **Guard test:** none yet.

### B2 — Answer Lock debug logging left in production
- **Symptom:** Console spams `ANSWER LOCK = …` / `BUTTON DISABLED = …`.
- **Root cause:** `console.log` calls at `useTacticsAnswerLock.js:75`
  (`"ANSWER LOCK =", locked`, inside the E22 `listenAnswerLock` subscription) and
  `TacticsBoard.jsx:46` (`"BUTTON DISABLED =", answerLocked`, mid-JSX in the Answer button).
- **Fix status:** Not fixed.
- **Guard test:** none.

### B3 — Stale-closure Flip (CONFIRMED in source, 2026-08-12 re-stamp)
- **Symptom:** Board orientation not applied consistently after Flip during auto-move / live-board push.
- **Root cause (verified):** `updateGround` (`useTacticsBoard.js:93`) reads the `orientation` **state**
  closure inside `ground.set(...)`. The Chessground `events.move` handler is captured at the E05 mount
  effect (`useTacticsBoardInit.js:75`, deps `[user?.uid]`) and calls the mount-render `handlePlayerMove`
  → `updateGround`, which closes over the mount-time `orientation` (`"white"`). After `handleFlip`
  (`useTacticsBoard.js:198`) the live-board / auto-move path keeps applying the stale `"white"`
  orientation. Same stale closure flows through `useTacticsAdminBoardListener.js` (E14) via
  `updateGround`.
- **Fix status:** Preserved verbatim (do not "fix" — confirmed defect from blueprint §6 / plan §22).
  File follow-up only.
- **Guard test:** none yet.

### B4 — PuzzleId lookup (reported)
- **Symptom:** Reported inconsistent puzzle identity resolution.
- **Root cause:** *Evidence not found.* Current code uses
  `id: row[nameIdx] || \`${idx+1}\`` (in `useTacticsCsvLoad.js` CSV parse) which is correct.
- **Fix status:** No defect — docs claim downgraded.

### B5 — Unmount cleanup mislabels cleared live board as `page: "play"`
- **Symptom:** When a student leaves Tactics, the Admin watch sees the cleared live board written with
  `page: "play"` instead of `page: "tactics"` (copy-paste from the Play page). Admin auto-detects
  `page === "tactics"` for puzzle stats, so this mislabel can desync the coach view of a leaving student.
- **Root cause (verified):** `useTacticsUnmountCleanup.js:63` (`page: "play"` inside the E12 zero-live-board
  write). Preserved verbatim per plan §22.
- **Fix status:** Preserved verbatim (do not "fix"). File follow-up.
- **Guard test:** `tests/bugs/live-puzzle-stats.spec.js` (requires explicit consent — RTDB mutation).

### B6 — `lastMoveRef` declared but never written (dead ref)
- **Symptom:** None (dead code). `lastMoveRef` is created but nothing ever assigns to it.
- **Root cause (verified):** `const lastMoveRef = useRef([])` at `useTacticsBoard.js:83`; no writer
  anywhere (noted in the hook header as B6). Preserved per plan §0 — do not delete.
- **Fix status:** Preserved (dead ref). Optional cleanup follow-up.

### B7 — Restore does not re-trigger auto-load when the restored set is invalid
- **Symptom:** After a session restore, if the restored `selectedSet` is no longer valid, the page relies
  on later effects to recover rather than explicitly re-loading; the set can sit empty until a manual
  interaction.
- **Root cause (verified):** the E04 restore branch in `useTacticsPuzzleSets.js` clears
  `restoredPayloadRef.current` and sets `selectedSet("")` when the restored set is invalid, but does not
  re-trigger auto-load (it depends on `E13`/`E20` ordering + the `pendingAutoLoadRef` interlock). Coupled
  to the `restoredPayloadRef.current` re-read in `useTacticsSessionRestore.js` (E20) — see the B7 note in
  that hook and in `useTacticsPuzzleSets.js`. Preserved verbatim per plan §22.
- **Fix status:** Preserved verbatim (do not "fix"). File follow-up.
- **Guard test:** none yet.

## Related Documents

- README.md
- DEBUG-GUIDE.md
- EVENT-FLOW.md
- ARCHITECTURE.md
- ../CODE-OWNERSHIP.md

