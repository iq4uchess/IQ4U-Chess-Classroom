import { useEffect } from "react";
import { TACTICS_STORAGE_KEY } from "../../constants/tacticsConstants.js";

// Tactics page — E17: persist the live session to localStorage (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K12 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the twelfth Stage-4 phase. Not flagged in the
// §21 risk table, but it is the write half of the session-restore feature whose read half is E03
// (K2) and whose apply half is E20 (K14) — the payload shape below is a contract shared by all
// three.
//
// OWNS (effect, §10):
//   E17 — six validity guards, then build the session payload and
//         `localStorage.setItem(TACTICS_STORAGE_KEY, JSON.stringify(payload))`.
//         Deps: the 15-entry array `[selectedSet, selectedTheme, queue, queueIndex, currentPuzzle,
//         currentMoves, currentFormat, moveIndex, orientation, puzzlesCount, incorrectCount,
//         lastRating, minRating, minRatingAuto, drawings]`. No cleanup.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 12
// — "after session state — 2nd" — i.e. immediately after `useTacticsAutoLoad` (K11, E16) and
// before the stats-emit run (E18/E19, still inline until K13). E17 therefore remains the 17th
// effect of the 22-effect sequence, with the same 15-entry dependency array and no cleanup.
//
// THE PAYLOAD IS A CROSS-EFFECT CONTRACT (do NOT reshape): E03 (K2) reads this exact object on
// mount into `restoredPayloadRef`, and E20 (K14) validates and applies it (`payload.selectedSet`,
// `payload.queue`, `payload.queueIndex`, `payload.puzzle`, `payload.currentMoves`,
// `payload.currentFormat`, `payload.moveIndex`, `payload.fen`, `payload.drawings`,
// `payload.minRating`, `payload.minRatingAuto`, `payload.puzzlesCount`, `payload.incorrectCount`,
// `payload.lastRating`). Renaming or dropping any key silently breaks restore for every student
// with an existing localStorage entry, so every key is relocated exactly as written.
//
// STATE-VS-REF ASYMMETRY (deliberate, preserved): the dependency array watches STATE
// (`queue`, `queueIndex`, `currentPuzzle`, `moveIndex`), but the payload reads the matching REFS
// (`queueRef.current`, `queueIndexRef.current`, `currentPuzzleRef.current`,
// `moveIndexRef.current`) plus `chessRef.current?.fen()`. The state changes are what SCHEDULE the
// write; the refs are what get WRITTEN. Because refs are updated synchronously (often before the
// corresponding setState commits), this captures the freshest values rather than the rendered
// ones. Swapping either side to match the other would change what is persisted.
//
// THE SIX GUARDS (all preserved — they exist to avoid persisting a mismatched session):
//   1. `!selectedSet`                                          — nothing selected yet.
//   2. `!currentPuzzleRef.current`                             — no active puzzle.
//   3. `currentPuzzleRef.current.sourceSet !== selectedSet`    — puzzle belongs to a different set
//                                                                (mid-switch, E13 already changed
//                                                                `selectedSet` but the puzzle has
//                                                                not been cleared/replaced yet).
//   4. `!queueRef.current.length`                              — empty queue.
//   5. `queueRef.current.some(p => p?.sourceSet !== selectedSet)` — queue contaminated by another set.
//   6. current puzzle not present in the queue by `id`+`fen`   — inconsistent pointer.
// Together these mean a half-swapped state is simply NOT persisted, leaving the previous good
// entry intact. That is why a rapid set switch never corrupts the saved session.
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - The whole write is wrapped in a bare `try {} catch {}`, so a QuotaExceededError (the queue
//     can hold thousands of puzzles — see the observation logged for this phase) is silently
//     swallowed and the session simply stops being saved, with no user-visible signal.
//   - `queue` and `queueIndex` are dependencies but `queueRef`/`queueIndexRef` are what is
//     written; likewise `moveIndex` vs `moveIndexRef`. Preserved (see the asymmetry note above).
//   - `showGuides` and `boardSize` are NOT persisted, so board UI preferences do not survive a
//     reload — only the puzzle session does.
//   - `fen` falls back to `""` when `chessRef.current` is missing; E20 treats a falsy `fen` as
//     "no position to restore" and keeps the puzzle's own starting FEN.
//   - The payload key is `puzzle` (singular) while the state is `currentPuzzle`; E20 reads
//     `payload.puzzle`. The name mismatch is intentional and preserved.
//
// PRESERVED DEFECTS (§22): none originate here.
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook:
//   board (H2): chessRef, orientation, drawings
//   stats (H3): puzzlesCount, incorrectCount, lastRating
//   queue (H4): selectedSet, selectedTheme, queue, queueRef, queueIndex, queueIndexRef,
//               currentPuzzle, currentPuzzleRef, currentMoves, currentFormat, moveIndex,
//               moveIndexRef, minRating, minRatingAuto
//   page: sessionStarted
// `TACTICS_STORAGE_KEY` is imported from the constants module (C1), matching the other extracted
// hooks and the reader in E03.
//
// OWNS NO STATE and NO REFS.
export function useTacticsPersist({
  selectedSet,
  selectedTheme,
  queue,
  queueRef,
  queueIndex,
  queueIndexRef,
  currentPuzzle,
  currentPuzzleRef,
  currentMoves,
  currentFormat,
  moveIndex,
  moveIndexRef,
  chessRef,
  orientation,
  puzzlesCount,
  incorrectCount,
  lastRating,
  minRating,
  minRatingAuto,
  drawings,
  sessionStarted
}) {
  useEffect(() => {
    if (!selectedSet) return;
    if (!currentPuzzleRef.current) return;
    if (currentPuzzleRef.current.sourceSet !== selectedSet) return;
    if (!queueRef.current.length) return;
    if (queueRef.current.some((p) => p?.sourceSet !== selectedSet)) return;
    if (!queueRef.current.some((p) => p?.id === currentPuzzleRef.current.id && p?.fen === currentPuzzleRef.current.fen)) {
      return;
    }
    const payload = {
      selectedSet,
      selectedTheme,
      sessionStarted,
      queue: queueRef.current,
      queueIndex: queueIndexRef.current,
      puzzle: currentPuzzleRef.current,
      currentMoves,
      currentFormat,
      moveIndex: moveIndexRef.current,
      fen: chessRef.current?.fen() || "",
      orientation,
      puzzlesCount,
      incorrectCount,
      lastRating,
      minRating,
      minRatingAuto,
      drawings
    };
    try {
      localStorage.setItem(TACTICS_STORAGE_KEY, JSON.stringify(payload));
    } catch {}
  }, [selectedSet, selectedTheme, sessionStarted, queue, queueIndex, currentPuzzle, currentMoves, currentFormat, moveIndex, orientation, puzzlesCount, incorrectCount, lastRating, minRating, minRatingAuto, drawings]);
}
