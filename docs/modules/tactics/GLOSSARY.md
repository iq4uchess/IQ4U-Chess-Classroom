Module: Tactics
Document: GLOSSARY
Version: 1.2
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 4
Related Documents: README.md, ARCHITECTURE.md, ../GLOSSARY.md, firebase/SCHEMA.md
Owner: Docs System

# Tactics — Glossary

## Module-specific terms

- **Puzzle Set** — a CSV under `src/assets/tactics/` enumerated via `import.meta.glob`
  (`tactics.jsx (PUZZLE_SOURCES (import.meta.glob))`). Each set is one option in the Tactic Set dropdown.
- **Queue** — the per-session ordered list of puzzles built in `handleLoad`
  (`useTacticsQueue.js (handleLoad)`, ~lines 843-901). Distinct from `queueRef` which is the ref mirror.
- **Session counter** — `puzzlesCount` / `incorrectCount` (`useTacticsStats.js`, `useTacticsStats.js`), reset on each new
  `handleLoad`.
- **Lifetime counter** — `lifetimeSolvedRef` / `lifetimeIncorrectRef` (`useTacticsStats.js`, `useTacticsStats.js`),
  persisted to `profiles/{uid}/puzzleStats` and never reset by a new session.
- **Answer Lock** — admin-controlled lock synced via `answerLocks/{uid}`; blocks the
  "Answer" hint button (`firebase.js (listenAnswerLock (E22))`, ~lines 1174-1189).
- **Alternative move acceptance** — a student move is accepted if it is the exact expected
  move, an alternate mate (`#`), or one of the engine's top MultiPV moves
  (`PuzzleValidator.js:22`–`PuzzleValidator.js:71`).
- **LICHESS_KEY** — `"__lichess_db_puzzle__"`, the synthetic "All Puzzle file" option that
  fetches a (currently missing) CSV at runtime (`useTacticsCsvLoad.js (LICHESS_KEY runtime fetch)`).
- **Auto-move** — the engine/opponent reply played automatically 1500ms
  (`AUTO_MOVE_DELAY_MS`, `tactics.jsx:29`) after the student's move.

## Related Documents

- README.md
- ARCHITECTURE.md
- ../GLOSSARY.md
- firebase/SCHEMA.md

