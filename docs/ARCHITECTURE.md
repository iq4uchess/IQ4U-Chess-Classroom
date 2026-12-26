Module: Root
Document: Architecture
Version: 1.5
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 3 source and RTDB rule review
Lifecycle: Current
Priority: 1
Related Documents: README.md, INDEX.md, modules/play/README.md, modules/admin/README.md, firebase/SCHEMA.md, engine/STOCKFISH.md, GLOSSARY.md, CODE-OWNERSHIP.md
Owner: Docs System

# System Architecture

## Tech stack

| Concern | Technology | Evidence |
|---|---|---|
| Build tool | Vite 7 | `package.json:32` (devDep `vite ^7.3.0`) |
| UI framework | React 19 (StrictMode ON) | `package.json:22-23`; `src/main.jsx:15` |
| Routing | react-router-dom 7 (HashRouter) | `package.json:24`; `src/main.jsx:3` |
| Chess rules | chess.js 1.4 | `package.json:19` |
| Board UI | chessground 9.2.1 | `package.json:20` |
| Backend | Firebase 12: Realtime Database, Auth, Cloud Functions, and Secret Manager (no Firestore/Storage) | `package.json:21`; `src/services/firebase.js`; `functions/src/` |
| Engine | Stockfish 17.1 **asm.js** (single-threaded, no WASM/SAB) | `package.json:25`; `src/shared/stockfish/StockfishWorker.js:7` |

## Routing table

All pages are lazy-loaded in `src/App.jsx` and mounted under `<HashRouter>` (`src/main.jsx:3`).

| Path | Page | Evidence |
|---|---|---|
| `/` | Dashboard | `src/App.jsx:5`, `src/App.jsx:19` |
| `/level/:levelId` | Level index | `src/App.jsx:6`, `src/App.jsx:20` |
| `/classroom/:levelId/:lessonId` | Classroom (lesson renderer) | `src/App.jsx:7`, `src/App.jsx:21-24` |
| `/play` | Play | `src/App.jsx:8`, `src/App.jsx:27` |
| `/tactics` | Tactic Trainer | `src/App.jsx:9`, `src/App.jsx:28` |
| `/openings` | Openings (placeholder) | `src/App.jsx:10`, `src/App.jsx:29` |
| `/games` | AI Match Lab | `src/App.jsx:11`, `src/App.jsx:30` |
| `/admin` | Admin (teacher panel) | `src/App.jsx:12`, `src/App.jsx:31` |

## The four sources of truth

A central architectural concept: a board position can be represented in four places that
must be reconciled manually. Any change to one must be traced through the others.

| Source | What it is | Evidence |
|---|---|---|
| chess.js instance | Authoritative move/rule engine in JS | `src/hooks/play/usePlayBoardRefs.js:5` (`chessRef`) |
| Chessground instance | Rendered board + drag state | `src/hooks/play/usePlayBoardRefs.js:6` (`groundRef`) |
| `rooms/{id}/board` | Authoritative online game state (RTDB) | `src/services/firebase.js:300` (`updateRoomBoard`), `src/services/firebase.js:704` (`listenRoomBoard`) |
| `liveBoards/{uid}` | Admin "watch" mirror of a student's board (RTDB) | `src/services/firebase.js:716` (`updateLiveBoard`), `src/services/firebase.js:747` (`listenLiveBoard`) |

## Module interaction (text diagram)

```
Dashboard ──login/role──> AuthProvider (src/auth/AuthProvider.jsx)
   │
   ├─> Play ──── writes liveBoards/{uid} ────> Admin (watch)
   ├─> Tactics ─writes liveBoards/{uid} ─────> Admin (watch)
   ├─> Classroom ─writes users/{uid}/progress─> Firebase RTDB
   └─> Admin ─pushes positions / undoLocks / answerLocks ─> Play & Tactics

Shared services:
  src/services/firebase.js  (auth + db + ~46 helpers)
  src/shared/stockfish/StockfishWorker.js  (engine factory used by Admin, Tactics, Play training, and Play AI opening turns)
  src/engine/stockfish/consumers/playOpeningAdapter.js  (Play-only Stockfish search for Levels 3-10 first five AI moves)
  src/engine/maia/handlers/openingRules.js  (Play-only first-move pawn restriction)
  functions/src/matchLab.js  (authenticated Lichess proxy + encrypted token vault)
```

## Phase 6 feature ownership map

- Admin watch summaries and saved-game review: `src/services/adminRealtime.js`,
  `src/hooks/useAdminWatch.js`, and `functions/src/adminWatchIndex.js`.
- Tactics review records and Admin replay: `functions/src/tacticsReview.js`,
  `src/services/playTrainingService.js`, and `src/components/admin/WatchSelector.jsx`.
- Play training mirror and final saved-game scores: `src/hooks/play/usePlayTraining.js` and
  `src/services/playTrainingService.js`.
- Board Controls Lock subscriptions: `src/hooks/play/usePlayBoardControlsLock.js` and
  `src/hooks/tactics/useTacticsBoardControlsLock.js`.

Use `AI/PHASE6-REGRESSION-GUARDRAILS.md` and `tests/REGRESSION-REGISTRY.md` to map shared
schema, callable, lock, retention and Admin-projection changes to their regression gates.

## Cross-cutting concerns

- **React.StrictMode is ON** (`src/main.jsx:15`): every effect mounts twice in dev. This
  doubles Chessground instances, Firebase subscriptions, and presence writes, and causes a
  second `worker-created` log entry if the engine starts. Engine tests that count
  `worker-created` events are sensitive to this.
- **Stale-closure ref pattern:** Chessground and Firebase callbacks are created once at mount
  and would otherwise read stale `useState` closures. Nearly every piece of state has a
  shadow `*Ref` (e.g. `chessRef`, `groundRef`, `orientationRef`). Documentation rule: any new
  state read inside a Chessground/Firebase callback MUST be mirrored into a ref.
- **Admin `liveBoards` mirror:** Play and Tactics push their board/FEN/drawings to
  `liveBoards/{uid}` so the Admin page can watch students (evidence:
  `src/services/firebase.js:716`). Admin can also push positions and locks back.
- **AI Match Lab credentials and resume:** Lichess credentials are encrypted by authenticated
  Cloud Functions using the stable `LICHESS_TOKEN_ENCRYPTION_KEY` Secret Manager value; clients
  cannot read the server-only `serverSecrets` path. Credential-free active match snapshots remain
  in browser storage so `/games` can resume after reload and reattach to the same Lichess game.
- **Admin offline game discovery:** Platform admins can resolve saved student game UIDs to email
  prefixes through the authorization-account callable. Admin game analysis runs Stockfish Lite
  only on submission and keeps PGN/SAN plus results in page memory for that session.
- **Answer Lock `[AL]` / Undo Lock:** server-flagged locks that disable student input. They
  MUST fail open (never trap a student). Evidence: `src/services/firebase.js:766`
  (`setUndoLock`), `src/services/firebase.js:813` (`setAnswerLock`); the "fail open" contract
  is documented in the code comments at `src/services/firebase.js:781` and `:828`.
- **Board Controls Lock:** server-flagged master lock that hides board-control UI in Play and
  Tactics while keeping the board visible and playable. ChessClockPanel panel stays visible
  but its Reset button is hidden. Answer button in Tactics remains governed by Answer Lock
  only. Independent of Answer Lock and Undo Lock. MUST fail open. Evidence:
  `src/services/firebase.js:858+` (`setBoardControlsLock`), `database.rules.json`
  `boardControlsLocks` block.

## Related Documents

- README.md
- INDEX.md
- modules/play/README.md
- modules/admin/README.md
- firebase/SCHEMA.md
- engine/STOCKFISH.md
- GLOSSARY.md
- CODE-OWNERSHIP.md
