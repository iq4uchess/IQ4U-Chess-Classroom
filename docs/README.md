Module: Root
Document: README
Version: 1.35
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5C/5D validation
Parent SHA (phase SVC4 baseline): 69b706a5b9d104f8edc28e543d4a38a1a566d639
Lifecycle: Current
Priority: 1
Related Documents: ARCHITECTURE.md, INDEX.md, AI/AI-WORKFLOW.md, engine/STOCKFISH-LITE-MIGRATION-PLAN.md, GLOSSARY.md, CODE-OWNERSHIP.md, GETTING-STARTED.md
Owner: Docs System

# IQ4U Chess Lessons — Documentation Index

This is the single entry point for the project knowledge base. All human and AI
assistants (Codex, Kilo, Claude, ChatGPT, Copilot, Gemini, Continue, Antigravity) should
start here, then follow
`AI/AI-WORKFLOW.md`.

## What this project is

For the historical source reconciliation and archive decision record, see [`PHASE5B-SOURCE-RECONCILIATION.md`](PHASE5B-SOURCE-RECONCILIATION.md).


IQ4U Chess Lessons is a React 19 SPA chess teaching platform. Stack and routing are
documented in `ARCHITECTURE.md` (evidence: `package.json:18-25`, `src/App.jsx:5-12`, `src/App.jsx:19-31`).

## Module folders (one paragraph each)

- **`AI/`** — The AI assistant contract: hard rules, workflow, scoring, checklist,
  review, search, and debugging procedures. Always read `AI/AI-RULES.md` first.
- **`modules/play/`** — The Play page (`src/pages/play.jsx`, ~930-line thin orchestrator after the
   Play refactor per `.kilo/plans/play-refactor-plan.md`; presentational JSX now lives in
  `src/components/play/*` — **all 18 Stage-1 components extracted** (the last, `PromotionModal`,
  in S1.18); local Play with AI uses Stockfish for Levels 3-10 opening turns, then Maia; the approved opening-book data remains documented in Phase 7 but is not queried by the current route; **Stage 2 (constants & pure utils) complete — 8 of 8** —
  `src/constants/playConstants.js` extracted in C1, `src/utils/playEngineLog.js`
  (`appendEngineLog` + the `window.__engineLogs` ring buffer) in C2,
  `src/utils/playChess.js` (`getDests`, `getDestsBothTurns`, `fenKey`,
  `deriveMoveBetweenFens`) in C3, `src/utils/playUrl.js` (`generateRoomId`,
  `getPlayJoinParams`) in C4, `src/utils/playClock.js` (`formatClock`,
  `getClockMinutesValue`, `getClockMsForMinutes`) in C5, `src/utils/playFormat.js`
  (`getPlayerDisplayName`, `emailToName`, `getInviteColorForUser`, `getInviteTimeLabel`,
  `getConfiguredPlayerColor`) in C6, `src/utils/playRoomPerm.js`
  (`getRoomMovePermission`, the client-side room move gate — NOT auth) in C7, and
  `src/utils/playVoiceRtc.js` (`describeRtcError`, the pure WebRTC error describer — direct
   named export, no wrapper) in C8.   **Stage 3 (services) complete — 5 of 5**; **Stage 4 (effect-free hooks) complete — 9 of 9**; **Stage 5 (21 effect-owning hooks) complete**; **Stage 6 (thin orchestrator + `PlayLayout`) complete**: `src/hooks/play/usePlayIdentity.js` (H1), `src/hooks/play/usePlayBoardRefs.js` (H2), `src/hooks/play/usePlayDebugState.js` (H3), `src/hooks/play/usePlayClockState.js` (H4), `src/hooks/play/usePlayVoiceState.js` (H5), `src/hooks/play/usePlayAiEngine.js` (H6), `src/hooks/play/usePlayBoardCore.js` (H7).
    `src/hooks/play/usePlayIdentity.js` (H1) wraps `useAuth()` + `useNavigate()` (call order
    preserved) and returns `{ user, navigate }`; `play.jsx` calls it as
    `const { user, navigate } = usePlayIdentity();` at the top of `Play()`, so the hook order and
    42-effect sequence are unchanged. H2–H9 follow in §4 order.
   `src/services/playEngineService.js` (`ensureEngine`, `stopEngine`, `requestBestMove` + the
   `engineWorkerSeq` counter, the Play page's Stockfish worker owner) in SVC1, which also took the
   `createStockfishWorker` and `appendEngineLog` imports out of `play.jsx` and left its module
   scope holding imports only, and `src/services/playPresenceService.js` (`startPresence`,
   `listenOnlineUsers`, `listenProfiles`, `loadLiveGames` — the Firebase orchestration of the four
   presence/profiles/live-games effects) in SVC2, which took the `onDisconnect` and `getLiveRooms`
   imports with it, and `src/services/playClockService.js` (`setClockFromInputSynced`,
   `handleClockStartPause`, `recordClockResult` — the Firebase write/transaction side of the Play
   clock) in SVC3, which took the `startRoomClock` import out of `play.jsx` and left two thin
   wrappers + the E36 clock-tick effect calling `recordClockResult`; no inline `clockResult`
   `runTransaction` remains; and `src/services/playVoiceService.js` (`getVoicePeerUid`,
   `cleanupVoicePeer`, `startRoomVoiceCall`, `acceptRoomVoiceCall`, `endRoomVoiceCall`,
   `rejectRoomVoiceCall`, `toggleVoiceMic` + the internal `createVoicePeerConnection` /
   `bindVoiceAnswer` / `bindRemoteVoiceCandidates` / `ensureLocalAudioStream` / `cleanupVoiceListeners`
   / `listenVoiceCall` — the RTCPeerConnection lifecycle, SDP/ICE signalling and the Firebase
   read/write side of the Play "Live Chat") in SVC4, which took `VOICE_RTC_CONFIG` out of `play.jsx`
   and left seven thin wrappers + a `voiceCtx()` helper + the E39/E40 effects in `play.jsx`. The
   effects, their dependency arrays and their setters stayed in `play.jsx`.
  Owns its own Firebase/Chessground/engine logic inline; shares
  nothing with the hooks layer.
- **`modules/admin/`** — The Admin page (`src/pages/admin.jsx`), refactored into a thin
  component + ~13 custom hooks under `src/hooks/` (evidence: `src/pages/admin.jsx:21-49`). Three independent locks: Answer Lock, Undo Lock, Board Controls Lock (each `locks/{uid}` = boolean, fail-open).
- **`modules/tactics/`** — The Tactic Trainer (`src/pages/tactics.jsx`, a thin orchestrator) + `src/components/tactics/*` presentational/engine/validator/parser components + `src/hooks/tactics/*` (20 extracted state/ref/effect hooks). Refactored per `.kilo/plans/tactics-refactor-plan.md`.
- **`modules/classroom/`** — The lesson renderer (`src/pages/classroom.jsx`) driven by `src/lessons/*`.
- **`modules/lessons/`** — The lesson registry (`src/lessons/index.js`, AUTO-GENERATED) + content contract.
- **`modules/shared/`** — Cross-module concerns: engine, firebase, auth, hooks, utils.
- **`firebase/`** — Realtime Database schema, security rules, and the `src/services/firebase.js` helper inventory.
- **`engine/`** — Stockfish worker lifecycle and the UCI command protocol per consumer.
- **`tests/`** — Playwright spec inventory, config differences, and local validation tools.
- **`ops/`** — Deploy/hosting notes and cleanup guidance for throwaway root scripts.

## Where do I start if I need X?

| Need | Start here |
|---|---|
| Debug a bug | `<module>/DEBUG-GUIDE.md` → `<module>/FILE-MAP.md` |
| Add a feature | `<module>/README.md` → `<module>/ARCHITECTURE.md` |
| Add a language / lesson translation | `modules/lessons/MULTILINGUAL.md` |
| Understand data / Firebase | `firebase/SCHEMA.md` |
| Engine / Stockfish question | `engine/STOCKFISH.md` → `engine/UCI-PROTOCOL.md` |
| Continue the Stockfish 19 Lite migration | `engine/STOCKFISH-LITE-MIGRATION-PLAN.md` |
| Implement or resume the AI Match Lab (`/games`) | `engine/AI-MATCH-LAB-PLAN.md` |
| Plan or resume Maia for Play with AI | `modules/play/MAIA-INTEGRATION-PLAN.md` |
| Continue the Maia Rapid INT8-FP16 migration | `modules/play/MAIA-INT8-FP16-MIGRATION-PLAN.md` |
| Plan or resume Play move scoring and mobile board gestures | `modules/play/AUTO-MOVE-SCORING-MOBILE-GESTURES-PLAN.md` |
| AI task guardrails | `AI/AI-RULES.md` |
| Set up the project | `GETTING-STARTED.md` |
| Manage permanent, temporary and archived workspaces | `ops/WORKSPACE-MANAGEMENT.md` |
| Prepare safe cleanup of legacy workspaces | `PHASE5-WORKSPACE-CLEANUP-PLAN.md` |
| Review final validation and historical archive status | `PHASE5C-5D-FINAL-VALIDATION-AND-ARCHIVAL.md` |
| Review Phase 3 documentation reconciliation and GitHub preparation | `PHASE3-GITHUB-PREPARATION-REPORT.md` |
| Find who owns a file | `CODE-OWNERSHIP.md` |
| Look up a term | `GLOSSARY.md` |
| Navigate by intent | `INDEX.md` |

## Mandatory AI entry point

Before modifying production code, an AI assistant MUST:

1. Read `AI/AI-RULES.md`.
2. Follow `AI/AI-WORKFLOW.md`.

## Related Documents

- ARCHITECTURE.md
- INDEX.md
- AI/AI-WORKFLOW.md
- AI/AI-RULES.md
- engine/STOCKFISH-LITE-MIGRATION-PLAN.md
- GLOSSARY.md
- CODE-OWNERSHIP.md
- GETTING-STARTED.md

<!-- IQ4U-AI-MEMORY:START -->
## AI continuity

For shared tasks, checkpoints, handovers and recovery across assistants, see [`AI/CENTRALIZED-MEMORY.md`](AI/CENTRALIZED-MEMORY.md) and [`AI/AI-MEMORY-MIGRATION-REPORT.md`](AI/AI-MEMORY-MIGRATION-REPORT.md).
<!-- IQ4U-AI-MEMORY:END -->
