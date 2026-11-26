Module: Root
Document: Code Ownership
Version: 1.33
Last Updated: 2026-11-23
Last Verified: 2026-11-23
Verified Against: working-tree source
Parent SHA (phase C7 baseline): 9a7f5c999d796b7af0d3e66134da7242dff02f86
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, CODE-OWNERSHIP.md (self), modules/*/DEBUG-GUIDE.md, GLOSSARY.md
Owner: Docs System

# Code Ownership

> **Current Play AI routing:** `src/hooks/play/usePlayAiEngine.js` calls the Maia consumer in
> `src/engine/maia/` for local Play with AI. The first-move rook-pawn restriction is isolated in
> `src/engine/maia/handlers/openingRules.js`. The retired opening-book implementation and
> generated data were removed after the route stopped using them. Older notes below about `playEngineService.js` as
> Play's active Stockfish opponent describe the earlier routing and are now historical. Admin,
> Tactics, and Play training retain their existing Stockfish consumers.

## Ownership model

This project has **no per-file human owner**. "Ownership" here means *responsibility for
correctness* and especially the set of files that MUST NOT be edited without a deliberate,
documented reason (LOCKED markers).

## NEVER EDIT (LOCKED markers)

These files/regions carry explicit LOCKED/AUTO-GENERATED/UNCHANGED markers. Editing them
breaks behavior or the build silently.

| File | Marker | Evidence | Why |
|---|---|---|---|
| `src/main.jsx:6-9` | `CHESSGROUND (LOCKED – DO NOT CHANGE)` | `src/main.jsx:6` | The three `styles/chessground.*.css` imports must load before app CSS; reordering breaks board rendering. |
| `src/styles/chessground.base.css`, `chessground.brown.css`, `chessground.cburnett.css` | implied by above | `src/main.jsx:6-9` | Chessground theme CSS — locked by the import comment. |
| `src/shared/stockfish/StockfishWorker.js` | "intentionally does NOT contain engine commands, chess logic, or UI" | `src/shared/stockfish/StockfishWorker.js:1-5` | Shared by Play/Admin/Tactics; adding behavior here changes all three. |
| `src/lessons/index.js` | `AUTO-GENERATED — DO NOT EDIT MANUALLY` | `src/lessons/index.js:1` | Barrel of 117 lesson exports; regenerate, don't hand-edit. |
| `src/pages/level.jsx:10` | `LEVEL FILTER RULES (LOCKED)` | `src/pages/level.jsx:10` | `LEVEL_FILTERS` map controls which lessons appear per level. |
| `src/services/firebase.js:1173` | `LESSON PROGRESS (UNCHANGED)` | `src/services/firebase.js:1173` | `saveLessonProgress` shape must stay compatible with stored data. |

Also treat as locked-by-convention:
- `stockfish-17.1-asm-341ff22.js` filename, hardcoded in **two** places
  (`src/shared/stockfish/StockfishWorker.js:7` and `scripts/copy-engine.js`). Bumping the
  `stockfish` package MUST update both, or the engine 404s.

## HIGH-RISK files (edit with extreme care)

| File | Risk | Evidence / note |
|---|---|---|
| `src/pages/play.jsx`            | **REFACTORED (COMPLETE)** (`.kilo/plans/play-refactor-plan.md` — structural only, zero  
   behavior change); ~930-line thin orchestrator (refactor complete); engine/clock/room logic; owns 4 sources of truth reconciliation | `chessRef`/`groundRef` now in `src/hooks/play/usePlayBoardRefs.js`; engine section `ensureEngine` → `getAiTurnStatus`. Line anchors are de-lined to `file`+`symbol` for the refactor and restored at phase F2 (now complete); do not edit outside the active phase. Extracted (all stages complete): `src/components/play/BackBar.jsx` (S1.1), `src/components/play/IdentityPill.jsx` (S1.2), `src/components/play/StatusBadge.jsx` (S1.3), `src/components/play/ChessClockPanel.jsx` (S1.4), `src/components/play/BoardSizeSlider.jsx` (S1.5), `src/components/play/BoardControls.jsx` (S1.6), `src/components/play/EditorPaletteSet.jsx` (S1.7), `src/components/play/BoardCanvas.jsx` (S1.8), `src/components/play/MoveList.jsx` (S1.9), `src/components/play/PositionsCard.jsx` (S1.10), `src/components/play/PlayOnlineCard.jsx` (S1.11), `src/components/play/AiCard.jsx` (S1.12), `src/components/play/FenLoadRow.jsx` (S1.13), `src/components/play/TimeOverModal.jsx` (S1.14), `src/components/play/InviteSetupModal.jsx` (S1.15), `src/components/play/IncomingChallengeModal.jsx` (S1.16), `src/components/play/ActionApprovalModal.jsx` (S1.17),
`src/components/play/PromotionModal.jsx` (S1.18) — presentational only. `src/constants/playConstants.js` (C1) — module constants. `src/utils/playEngineLog.js` (C2) — `appendEngineLog` + the `window.__engineLogs` ring buffer (test contract: `tests/stockfish.spec.js`, `tests/worker.spec.js`; see `engine/STOCKFISH.md`). `src/utils/playChess.js` (C3) — the four pure chess.js helpers `getDests` / `getDestsBothTurns` (dead, kept per D4) / `fenKey` / `deriveMoveBetweenFens`; `play.jsx` imports only `getDests` and `deriveMoveBetweenFens`. `src/utils/playUrl.js` (C4) — `generateRoomId` (the `rooms/{id}` key minted by `createSharedInviteRoom`) and `getPlayJoinParams` (the `#/play?room=…&join=1` invite-link parser feeding the two invite-join effects); `play.jsx` imports both. `src/utils/playClock.js` (C5) — the three pure clock helpers `formatClock` (the `mm:ss` renderer, passed by reference to `ChessClockPanel`) / `getClockMinutesValue` / `getClockMsForMinutes`; `play.jsx` imports all three. `src/utils/playFormat.js` (C6) — the five pure display/format helpers `getPlayerDisplayName` / `emailToName` / `getInviteColorForUser` / `getInviteTimeLabel` / `getConfiguredPlayerColor`; since C7 `play.jsx` imports **four** of them (`getConfiguredPlayerColor` left with its only caller). `src/utils/playRoomPerm.js` (C7) — `getRoomMovePermission`, the client-side room move gate that returns `{ allowed, configured, color }` and decides whether `updateGround` hands Chessground a real `getDests` map or an empty `new Map()`, plus the guards in `handlePlayerMove` and `syncRoomMove`; it imports `getConfiguredPlayerColor` from `playFormat.js` and takes its eight inputs as one destructured **refs** object (`currentRoomRef`, `isParticipantRef`, `spectatingRef`, `roomGameConfigLoadedRef`, `roomStatusRef`, `roomGameConfigRef`, `userUidRef`, `chessRef`), with `play.jsx` keeping a zero-argument wrapper of the same name so the three call sites are unchanged. `src/utils/playVoiceRtc.js` (C8) — `describeRtcError`, the pure WebRTC error-describer, a direct named export with no wrapper; `play.jsx` imports it by the same name and its two call sites            (`startRoomVoiceCall`, `acceptRoomVoiceCall`) are unchanged. The voice *orchestration*
           (`createVoicePeerConnection`, `startRoomVoiceCall`, `acceptRoomVoiceCall`, `endRoomVoiceCall`,
           `toggleVoiceMic` + the internal `bindVoiceAnswer` / `bindRemoteVoiceCandidates` /
           `ensureLocalAudioStream` / `cleanupVoiceListeners` / `listenVoiceCall`) moved **byte-for-byte** to
           `src/services/playVoiceService.js` in phase SVC4 — `play.jsx` keeps seven thin wrappers plus a
           `voiceCtx()` helper and the E39/E40 effects; `VOICE_RTC_CONFIG` left `play.jsx` for the service. Stage 2 (C1–C8) is
           complete. Stage 3 complete (5 of 5); Stage 4 complete (9 of 9): `src/hooks/play/usePlayIdentity.js` (H1) — effect-free identity hook wrapping `useAuth()` + `useNavigate()` and returning `{ user, navigate }`; no logic. `src/hooks/play/usePlayBoardRefs.js` (H2) — effect-free board/refs hook declaring the 31 board/room/editor refs (voice/AI refs stay inline until H5/H6); no logic. `src/hooks/play/usePlayDebugState.js` (H3) — effect-free debug/churn hook declaring the four write-only churn `useState` (`setLastWrite`, `setLastRead`, `setRoomFenError`, `setPresenceStatus`) and returning them; values never read (defect D3). `src/hooks/play/usePlayClockState.js` (H4) — effect-free clock/end-of-game hook declaring `clockState`, `clockMinutesInput`, `clockStartedByUid`, `gameEnded` and returning them; `gameEndedRef` mirror stays in `usePlayBoardRefs`. `src/hooks/play/usePlayVoiceState.js` (H5) — effect-free voice hook declaring the three voice `useState` (`voiceCallState`, `voiceMicEnabled`, `voiceIncomingCaller`) and the eight voice `useRef` (`remoteAudioRef`, `localAudioStreamRef`, `voicePeerRef`, `voiceRoleRef`, `voiceUnsubsRef`, `voiceSeenRemoteCandidatesRef`, `voiceAnswerAppliedRef`, `voiceIncomingOfferRef`) and returning them; WebRTC lifecycle stays in `playVoiceService.js`. `src/hooks/play/usePlayAiEngine.js` (H6) — effect-free AI hook declaring `aiMode`/`aiHumanColor`/`aiLevel`, the six AI `useRef` (`aiSettingsTouchedRef`, `aiThinkingRef`, `engineRef`, `aiMoveTimerRef`, `aiProcessedSeqRef`, `aiModeRef`), `levelOptions`, and the three AI engine functions (`maybeMakeAiMove`, `triggerAiMoveSoon`, `getAiTurnStatus`); cross-hook deps bound via `setAiDeps` and `triggerAiMoveSoon` returned for `usePlayBoardCore`. `src/hooks/play/usePlayBoardCore.js` (H7) — effect-free board core hook owning the board/AI/room reconciliation functions (`updateNotation`, `updateGround`, `applyMove`, `handlePlayerMove`, `initBoard`, `pushLive`, `syncRoomBoard`, `syncRoomMove`, `applyRemoteBoardState`, `hydrateRoomBoardFromServer`, `syncChessFromGround`, `resetPositionPlayState`, `getRoomMovePermission`); receives `triggerAiMoveSoon` plus a single `deps` object of refs/setters/raw state and preserves quirks D1/D2/B4 by re-creating the functions each render (mount capture for the Chessground `events.*`), so the 42-effect sequence is unchanged. `src/services/playEngineService.js` (SVC1) — the Play page's Stockfish worker owner (`ensureEngine`, `stopEngine`, `requestBestMove` + the `engineWorkerSeq` counter and all 9 `appendEngineLog` calls), which imports the LOCKED `createStockfishWorker` factory and takes `engineRef`/`aiMoveTimerRef`/`aiThinkingRef` as explicit **ref** arguments; `play.jsx` keeps one-line same-name wrappers so all call sites are unchanged, and its module scope is now imports only. Its UCI command order and `window.__engineLogs` entry shape are a test contract (`tests/stockfish.spec.js`, `tests/worker.spec.js`) and were runtime-verified byte-identical; preserved defect B1 (no unmount `stopEngine`) moved with it. `src/services/playClockService.js` (SVC3) — the Firebase write/transaction side of the Play clock (`setClockFromInputSynced`, `handleClockStartPause`, `recordClockResult`); thin wrappers in `play.jsx` forward the render-closure state/refs/setters and `recordClockResult` is called from the still-in-`play.jsx` E36 clock-tick effect, so the effect count (42) and order are untouched; `play.jsx`            dropped its `startRoomClock` import and has no inline `clockResult` `runTransaction`; preserved defects D6
           (Reset hardcodes `setClockMinutesInput("40")`) and D7 (Start enabled but inert outside a room) moved with
           it. `src/services/playVoiceService.js` (SVC4) — the RTCPeerConnection lifecycle, SDP/ICE signalling and
           the Firebase read/write side of the Play "Live Chat" feature (`getVoicePeerUid`, `cleanupVoicePeer`,
           `startRoomVoiceCall`, `acceptRoomVoiceCall`, `endRoomVoiceCall`, `rejectRoomVoiceCall`, `toggleVoiceMic`
           + the internal `createVoicePeerConnection` / `bindVoiceAnswer` / `bindRemoteVoiceCandidates` /
           `ensureLocalAudioStream` / `cleanupVoiceListeners` / `listenVoiceCall`); `play.jsx` keeps seven thin
           wrappers + a `voiceCtx()` helper and the E39/E40 effects, so the effect count (42) and order are
           untouched; `play.jsx` dropped its `VOICE_RTC_CONFIG` import; preserved defect D17 (Live Chat enabled but
           inert outside a room / signed out) moved with it. `src/services/playPresenceService.js` (SVC2) — the Firebase orchestration of the four presence-family effects (`startPresence` = the `presence/{uid}` write + 15 s heartbeat + `onDisconnect`, `listenOnlineUsers` = the `presence` listener, `listenProfiles` = the `profiles` listener, `loadLiveGames` = the one-shot `getLiveRooms()` fetch), which took the `onDisconnect` and `getLiveRooms` imports out of `play.jsx`; the four `useEffect` calls, their dependency arrays and their setters stayed behind, and each subscription function returns the effect's original cleanup closure, so the `off(presenceRef)` / `off(profilesRef)` whole-path detach hazard (`modules/play/EVENT-FLOW.md`) is preserved, not fixed. **This gate is client-only and NOT auth** — see `firebase/RULES.md` and `AI/AI-RULES.md` Hard DON'T #2; its `configured` field is dead return state kept per `modules/play/BUG-HISTORY.md` D29. `getPlayerDisplayName` is the one Stage-2 symbol whose signature changed to take **state** (`(uid, roomParticipants, profilesMap)`, so the util layer stays pure per blueprint §9). Not consolidated with the same-bodied private `generateRoomId` in `src/services/matchRoomService.js`, nor with the same-named but **different** `emailToName` in `src/utils/studentLabels.js` (that one returns `""`, not `"Unknown"`, and `String()`-coerces). |
| `src/pages/admin.jsx` | Hook orchestration + `[DIAG]` diagnostic blocks that 4 Playwright specs depend on | see `tests/PLAYWRIGHT.md` (Phase 5); `remove-depth-debug.mjs` deletes these blocks |
| `src/services/firebase.js` | Open security rules; every RTDB helper lives here (~46 exports) | `src/services/firebase.js:40-41`, `:716`, `:747` |
| `src/pages/tactics.jsx` | Thin orchestrator; logic in 20 hooks (`src/hooks/tactics/*`). Known defects B1–B7 tracked in `modules/tactics/BUG-HISTORY.md` (B4 downgraded — no defect) | see `modules/tactics/DEBUG-GUIDE.md` + `BUG-HISTORY.md` |
| `src/pages/classroom.jsx` | Rules-of-Hooks crash risk (early returns before hooks); hardcoded q31–q35 arrows | see `modules/classroom/DEBUG-GUIDE.md` (Phase 4) |

## Related Documents

- README.md
- ARCHITECTURE.md
- GLOSSARY.md
- modules/play/DEBUG-GUIDE.md
- modules/admin/DEBUG-GUIDE.md
- modules/tactics/DEBUG-GUIDE.md
- modules/classroom/DEBUG-GUIDE.md
