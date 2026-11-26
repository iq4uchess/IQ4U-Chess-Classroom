Module: Root
Document: Glossary
Version: 1.1
Last Updated: 2026-11-23
Last Verified: 2026-11-23
Verified Against: 7496528f611cb93efaeb524c76aabbfd3a363c50
Lifecycle: Current
Priority: 4
Related Documents: README.md, ARCHITECTURE.md, modules/*/GLOSSARY.md
Owner: Docs System

# Glossary

Domain terms and project-specific tokens. Module-specific terms live in each
`modules/<name>/GLOSSARY.md`.

## Domain terms

- **FEN** — Forsyth–Edwards Notation, a one-line board position string. Parsed/validated by chess.js.
- **SAN** — Standard Algebraic Notation, human-readable move text (e.g. `e4`, `Nf3`, `Ra8#`).
- **UCI** — Universal Chess Interface move format, coordinate pairs (e.g. `e2e4`). Used by Stockfish.
- **MultiPV** — Engine option to report multiple principal variations (top candidate moves + scores). Used by Admin analysis arrows.
- **Room** — A live online game session stored under `rooms/{id}` in RTDB (players, spectators, board, clock, voice).
- **Live board** — The `liveBoards/{uid}` RTDB node mirroring a student's current board so Admin can watch.
- **Presence** — The `presence/{uid}` RTDB node listing online users (heartbeat + `onDisconnect`).
- **Watch** — Admin "watching" a student via their `liveBoards/{uid}` node.
- **Spectator** — A non-playing observer of a room (`rooms/{id}/spectators`).
- **Session restore** — Play page persists game state to `localStorage` and restores on reload.
- **Answer Lock `[AL]`** — Admin-flagged lock that disables a student's move input in Tactics. MUST fail open.
- **Undo Lock** — Admin-flagged lock that disables a student's undo in Play. MUST fail open.
- **Board Controls Lock** — Admin-flagged master lock that hides all board-control UI (Undo/Redo/Flip/Reset/Clear/Settings/Board Size/EditorPalette/MoveList/Positions/FenLoad/Previous/Next/Resign/Min Rating) in Play and Tactics while keeping the board visible and playable. ChessClockPanel stays visible but its Reset button is hidden. Answer Lock and Undo Lock remain independent. MUST fail open.

## Project-specific tokens

- **`liveBoards/{uid}`** — RTDB path; student→admin board mirror (evidence: `src/services/firebase.js:716`).
- **`rooms/{id}/board`** — RTDB path; authoritative online game state (evidence: `src/services/firebase.js:300`).
- **`__engineLogs`** — Legacy Stockfish in-memory ring buffer (cap 400), shape `{ type, workerId, line, timestamp }`. Maia Play-with-AI requests use a separate worker and do not write to this buffer; Maia coverage is in `tests/maia-play.spec.js` and `tests/worker.spec.js`.
- **`AL_BUILD_ID`** — Build identifier for Answer Lock runtime instrumentation (evidence: `src/utils/alLogger.js`).
- **`CENTRAL_SETTINGS_KEY`** — RTDB/settings key for shared Admin engine settings (evidence: `src/models/EngineSettings.js` export).
- **`[DIAG]`** — Console log tag emitted by hand-inserted diagnostic blocks in `src/pages/admin.jsx`. Four Playwright specs depend on these; `remove-depth-debug.mjs` deletes them. (Full treatment in `tests/PLAYWRIGHT.md`, Phase 5.)
- **`[AL]`** — Console/instrumentation tag for Answer Lock runtime (evidence: `src/utils/alLogger.js`).
- **`stockfish-17.1-asm-341ff22.js`** — The hardcoded asm.js engine filename, duplicated in `src/shared/stockfish/StockfishWorker.js:7` and `scripts/copy-engine.js`. A version bump MUST update both.

## Related Documents

- README.md
- ARCHITECTURE.md
- modules/play/GLOSSARY.md
- modules/admin/GLOSSARY.md
- modules/tactics/GLOSSARY.md
- modules/classroom/GLOSSARY.md
