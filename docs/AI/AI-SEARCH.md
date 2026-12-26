Module: AI
Document: AI Search
Version: 1.1
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 2 working-tree changes and relevant regression checks
Lifecycle: Current
Priority: 2
Related Documents: AI-WORKFLOW.md, AI-DEBUGGING.md, ../README.md, ../INDEX.md, ../CODE-OWNERSHIP.md, firebase/SCHEMA.md
Owner: Docs System

# AI Search (locate things without scanning blindly)

Canonical index so an AI assistant never greps the whole tree by guesswork. Pair with
`AI-WORKFLOW.md` ("search before scan") and `INDEX.md` (intent router).

## Where to find what

- **Functions / symbols:** `grep -rn "export (function|const) <name>" src/`
- **Hooks (admin only):** `src/hooks/` — list each with purpose (see `modules/admin/ARCHITECTURE.md`).
- **Components:** `src/components/{admin,chess,play,shared,tactics}/` — Admin watch sizing is in `WatchSelector.jsx`; training score UI is in `shared/TrainingScoreResult.jsx`.
- **Services:** `src/services/` — especially `src/services/firebase.js` (~46 exports; see
  `firebase/FUNCTIONS.md`, Phase 3).
- Play training score calculation is in `src/services/playTrainingEvaluationService.js` and its
  Stockfish adapter in `src/engine/stockfish/consumers/trainingAdapter.js`; see
  `modules/play/TRAINING.md` and `engine/UCI-PROTOCOL.md`.
- **Firebase paths:** `firebase/SCHEMA.md` — the SINGLE source of truth for RTDB paths.
- **Engine logic:** `engine/` + `src/shared/stockfish/`.
- **Board logic:** chessground API + `chess.js`; per-module `getDests` helper.
- **Ownership:** `CODE-OWNERSHIP.md` (LOCKED markers + high-risk files).
- **Dependencies:** module `WIRING.md` + `CHANGE-IMPACT.md`.

## Canonical grep patterns

```
# Find a React component / page
grep -rn "export default function <Name>" src/pages

# Find a Firebase helper
grep -rn "export (async function|function) <name>" src/services/firebase.js

# Find a Stockfish UCI command
grep -rn "postMessage" src/pages src/hooks src/components

# Find Chessground event wiring
grep -rn "events:" src/pages src/hooks

# Find LOCKED / generated markers
grep -rn "LOCKED|AUTO-GENERATED|UNCHANGED" src

# Find a lesson by id
grep -rn "id: \"lesson-<n>\"" src/lessons
```

## Search then read

1. Grep to get `file:line`.
2. Read only that region (and its module `FILE-MAP.md` entry).
3. If the symbol crosses modules, read the shared doc (`firebase/SCHEMA.md`,
   `engine/UCI-PROTOCOL.md`) before the second module.

## Related Documents

- AI-WORKFLOW.md
- AI-DEBUGGING.md
- ../README.md
- ../INDEX.md
- ../CODE-OWNERSHIP.md
- firebase/SCHEMA.md

<!-- IQ4U-AI-MEMORY:START -->
## Shared memory and recovery

For cross-assistant task ownership, checkpoints, handovers, file claims and recovery, read [`CENTRALIZED-MEMORY.md`](CENTRALIZED-MEMORY.md) and [`AI-MEMORY-MIGRATION-REPORT.md`](AI-MEMORY-MIGRATION-REPORT.md). The PowerShell implementation and isolated fixture verifier live in `scripts/ai-memory/`.
<!-- IQ4U-AI-MEMORY:END -->
