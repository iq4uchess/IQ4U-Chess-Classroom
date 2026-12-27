Module: Play
Document: README
Version: 1.38
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5B documentation reconciliation
Parent SHA (phase SVC5 baseline): 5903768f50287ec7fd22e3ec5e759359f4808c39
Lifecycle: Current
Priority: 1
Related Documents: ARCHITECTURE.md, FILE-MAP.md, WIRING.md, DEBUG-GUIDE.md, DATA-FLOW.md, TRAINING.md, AUTO-MOVE-SCORING-MOBILE-GESTURES-PLAN.md, MAIA-INTEGRATION-PLAN.md, STATE-OWNERSHIP.md, REF-OWNERSHIP.md, EVENT-FLOW.md, RENDER-TREE.md, CHANGE-IMPACT.md, BUG-HISTORY.md, GLOSSARY.md, ../README.md, ../ARCHITECTURE.md, ../INDEX.md
Owner: Docs System

# Play Module

> **Historical phase ledger below.** The status text in this document predates the completed
> Play extraction and contains stale line counts and phase progress. Current Play architecture
> and completed-stage status are summarized in the root [`README.md`](../../README.md); use the
> current source and test registry for behavior. The historical plan remains provenance only and
> does not reactivate pending checklist items. Phase 5B records this documentation conflict.

## Overview

### Current Play with AI engine

Local Play with AI uses Maia-2 Levels 0-10, labeled 1100-2100 Elo. For Levels 3-10, a separate Stockfish worker handles the AI's first five moves using the exact depth/time table in `playOpeningConfig.js`; later turns use Maia. Levels 0-2 use Maia throughout. Play does not query the local opening book; its lookup code and builder have been removed. If Stockfish cannot initialize or return a move, Maia is the fallback. The existing first-move rook-pawn restriction, move application, and room/Firebase flow remain in place. Stockfish is also used by Admin, Tactics Trainer, and Play training analysis. See `MAIA-INTEGRATION-PLAN.md` for engine details and `MAIA-INT8-FP16-MIGRATION-PLAN.md` for the active model migration.

`Play` is the local + online chess playground page. Admin-generated match links use a separate
path: each link claims a White or Black seat through `src/services/adminMatchService.js`. The
configured shared room clock starts on the first accepted move. It is a **~2942-line monolith**
(`src/pages/play.jsx`), with **no hooks or utils of its own** — all Firebase, Chessground,
and Stockfish logic is inline. This is the single most important architectural fact:
**Play shares nothing with the hooks layer** used by Admin/Tactics. A fix in a shared hook
does NOT fix Play.

**Refactor progress (Stage 1 — UI extraction):** presentational JSX is being moved to
`src/components/play/*`. Extracted so far: `BackBar` (phase S1.1), `IdentityPill`
(phase S1.2), `StatusBadge` (phase S1.3), `ChessClockPanel` (phase S1.4), `BoardSizeSlider`
(phase S1.5), `BoardControls` (phase S1.6), `EditorPaletteSet` (phase S1.7), `BoardCanvas` (phase S1.8), `MoveList` (phase S1.9), `PositionsCard` (phase S1.10), `PlayOnlineCard` (phase S1.11), `AiCard` (phase S1.12), `FenLoadRow` (phase S1.13), `TimeOverModal` (phase S1.14), `InviteSetupModal` (phase S1.15), `IncomingChallengeModal` (phase S1.16), `ActionApprovalModal` (phase S1.17). These components
hold **zero logic** — no state, refs, effects, Firebase, or engine access; they receive data
props and callbacks only.

**Refactor progress (Stage 2 — constants & pure utils, 8 of 8):**
`src/constants/playConstants.js` (phase C1, the 12 module constants),
`src/utils/playEngineLog.js` (phase C2, `appendEngineLog` + the `window.__engineLogs` ring
buffer), `src/utils/playChess.js` (phase C3, the four chess.js helpers `getDests`,
`getDestsBothTurns`, `fenKey`, `deriveMoveBetweenFens`), `src/utils/playUrl.js` (phase C4,
`generateRoomId` + the invite-link parser `getPlayJoinParams`), `src/utils/playClock.js`
(phase C5, the three pure clock helpers `formatClock`, `getClockMinutesValue`,
`getClockMsForMinutes`), `src/utils/playFormat.js` (phase C6, the five display/format
helpers `getPlayerDisplayName`, `emailToName`, `getInviteColorForUser`, `getInviteTimeLabel`,
  `getConfiguredPlayerColor`) and `src/utils/playRoomPerm.js` (phase C7, the client-side room
  move gate `getRoomMovePermission`). All eight are pure — no React, no Firebase, no engine
  commands — and `play.jsx` imports what it calls; every call site and value is byte-identical,
  with two deliberate signature changes: `getPlayerDisplayName(uid)` became
  `getPlayerDisplayName(uid, roomParticipants, profilesMap)` and `getRoomMovePermission()`
  became `getRoomMovePermission({ …eight refs… })`, both so the util layer stays pure
  (blueprint §9). The first forwards the same render-closure values from its one call site
  inside `resolvePlayerDisplayName`; the second takes **refs only**, so nothing is captured and
  every `.current` is still read at call time — and `play.jsx` keeps a zero-argument
  `getRoomMovePermission` wrapper so its three call sites are unchanged. The last Stage-2
  extraction (phase C8) is `src/utils/playVoiceRtc.js` — the single genuinely pure voice
  helper `describeRtcError` — which already took its `err`/`fallback` inputs explicitly and
  closed over nothing, so it is a **direct** named export with no signature change and no
  wrapper; `play.jsx` imports it by the same name and the two `describeRtcError(err, "…")`
   call sites are textually unchanged. The remaining voice helpers (`createVoicePeerConnection`,
   `startRoomVoiceCall`, `acceptRoomVoiceCall`, `endRoomVoiceCall`, `toggleVoiceMic`) moved
   **byte-for-byte** to `src/services/playVoiceService.js` in phase SVC4 — `play.jsx` keeps seven
   thin wrappers plus a `voiceCtx()` helper and the E39/E40 effects, so nothing is captured from
   React and `VOICE_RTC_CONFIG` left `play.jsx` for the service. Stage 2 is now complete (C1–C8 done).

**Refactor progress (Stage 3 — services, 4 of 5):** `src/services/playEngineService.js`
(phase SVC1) is the Play page's Stockfish worker owner: `ensureEngine`, `stopEngine` and
`requestBestMove` moved there byte-for-byte, together with the module-scope `engineWorkerSeq`
counter — so the module scope of `play.jsx` is now **imports only**. The service imports the
LOCKED `createStockfishWorker` factory, `appendEngineLog` (all 9 log call sites moved with the
functions) and `AI_TARGET_MOVE_MS`; it contains no React. Like C7 it takes its refs as explicit
arguments (`ensureEngine(engineRef)`, `stopEngine(engineRef, aiMoveTimerRef, aiThinkingRef)`,
`requestBestMove(engineRef, fen, level)`) — refs only, so nothing is captured — and `play.jsx`
keeps three one-line wrappers of the original names, leaving every call site textually
unchanged. The UCI command order, the `AI_TARGET_MOVE_MS + 500` timeout and the
`window.__engineLogs` entry shape were runtime-verified byte-identical.

Phase **SVC2** added `src/services/playPresenceService.js`, which owns the Firebase
orchestration of the four presence-family effects: `startPresence` (the `presence/{uid}`
write, the 15 s heartbeat and the `onDisconnect` registration), `listenOnlineUsers` and
`listenProfiles` (the `presence` / `profiles` `onValue` listeners) and `loadLiveGames` (the
one-shot `getLiveRooms()` fetch). All four bodies moved byte-for-byte (100-line text oracle,
0 deltas). The four `useEffect` calls, their dependency arrays and their `useState` setters
stayed in `play.jsx` — only the Firebase work moved — and the three subscription functions
**return** the effect's original cleanup closure, so listener count, timing and the
`off(ref)` detach semantics are unchanged. `play.jsx` consequently dropped its `onDisconnect`
and `getLiveRooms` imports. Still to come:
   `playClockService.js` (SVC3) and `playVoiceService.js` (SVC4) are now done; `playRoomService.js`
   (SVC5) is now done — Stage 3 (services) complete.

Phase **SVC3** added `src/services/playClockService.js`, which owns the Firebase
write/transaction side of the Play clock: `setClockFromInputSynced` (the original
`setClockFromInput` + `setClockFromInputSynced` pair — runs the `gameConfig` `runTransaction`
(`locked: true`) + the `clockState`/`clockResult` writes when in a room, or applies locally
(`status: "ready"`) when not), `handleClockStartPause` (calls `startRoomClock(...)` and rolls
back to `status: "ready"` on failure) and `recordClockResult` (the idempotent flag-fall
`runTransaction`, called from the still-in-`play.jsx` E36 clock-tick effect). All three moved
byte-for-byte (no inline `runTransaction` remains in `play.jsx` for the clock). `play.jsx` keeps
two thin wrappers (`setClockFromInputSynced` / `handleClockStartPause`) that forward the
render-closure state/refs/setters into the service and dropped its `startRoomClock` import. `playRoomService.js`
    (SVC5) is now done — Stage 3 (services) complete.

**Refactor progress (Stage 4 — effect-free hooks, 9 of 9 — COMPLETE):** `src/hooks/play/usePlayIdentity.js` (phase H1) is the first effect-free hook. It wraps `useAuth()` (from `../auth/AuthProvider`) then `useNavigate()` (from `react-router-dom`) — **preserving the original call order** (`useAuth()` before `useNavigate()`) — and returns `{ user, navigate }`. `play.jsx` imports it and calls `const { user, navigate } = usePlayIdentity();` at the top of `Play()`, so the two hook calls leave the component body but the React hook order — and therefore the 42-effect sequence of §12 — is byte-identical. No state, refs, effects, logic or Firebase; pure delegation. `src/hooks/play/usePlayBoardRefs.js` (phase H2) is the second effect-free hook — it declares the 31 board/chess/ground/suppression/drawings/revision/room/editor refs and returns them as a single object that `play.jsx` destructures at the top of `Play()` (right after `usePlayIdentity()`). The voice refs (8) and AI refs (6) stay inline until H5/H6; the 42-effect sequence and all ref-mirror semantics (including the suppression trio's `try`/`finally` guard and the `orientationRef`/`showGuidesRef`/`moveHistoryRef`/`undoLockedRef` mirrors) are unchanged. `src/hooks/play/usePlayDebugState.js` (phase H3) is the third effect-free hook — it declares the four write-only churn `useState` (`setLastWrite`, `setLastRead`, `setRoomFenError`, `setPresenceStatus`) and returns them as one object that `play.jsx` destructures at the position the declarations used to occupy (between `userRoomId` and `noLegalMoves`). The values are never read; the 42-effect sequence is unchanged. `src/hooks/play/usePlayClockState.js` (phase H4) is the fourth effect-free hook — it declares the clock/end-of-game `useState` (`clockState`, `clockMinutesInput`, `clockStartedByUid`, `gameEnded`) and returns them as one object that `play.jsx` destructures at the position those declarations used to occupy (between `showGuides` and `undoLocked`); initial values and setters are byte-identical, and `gameEnded` keeps its `gameEndedRef` mirror (owned by `usePlayBoardRefs`). The 42-effect sequence is unchanged. `src/hooks/play/usePlayVoiceState.js` (phase H5) is the fifth effect-free hook — it declares the three voice `useState` (`voiceCallState`, `voiceMicEnabled`, `voiceIncomingCaller`) and the eight voice `useRef` (`remoteAudioRef`, `localAudioStreamRef`, `voicePeerRef`, `voiceRoleRef`, `voiceUnsubsRef`, `voiceSeenRemoteCandidatesRef`, `voiceAnswerAppliedRef`, `voiceIncomingOfferRef`) and returns them as one object that `play.jsx` destructures at the position those declarations used to occupy (in the AI/voice block). The WebRTC lifecycle itself lives in `src/services/playVoiceService.js` (SVC4); the 42-effect sequence is unchanged. `src/hooks/play/usePlayAiEngine.js` (phase H6) is the sixth effect-free hook — it declares the three AI `useState` (`aiMode`, `aiHumanColor`, `aiLevel`) and the six AI `useRef` (`aiSettingsTouchedRef`, `aiThinkingRef`, `engineRef`, `aiMoveTimerRef`, `aiProcessedSeqRef`, `aiModeRef`), plus `levelOptions` and the three AI engine functions (`maybeMakeAiMove`, `triggerAiMoveSoon`, `getAiTurnStatus`). Because those functions read `applyMove`/`requestBestMove`/`currentRoom`/`promotionRequest`/the board refs that are defined later in the closure, `play.jsx` binds them each render via `setAiDeps(...)` (so the functions read current values, identical to the original closure capture, and no temporal-dead-zone read occurs at the hook-call site). `triggerAiMoveSoon` is returned for `usePlayBoardCore` (H7). The 42-effect sequence is unchanged. `src/hooks/play/usePlayBoardCore.js` (phase H7) is the seventh effect-free hook — it owns the board/AI/room reconciliation functions (`updateNotation`, `updateGround`, `applyMove`, `handlePlayerMove`, `initBoard`, `pushLive`, `syncRoomBoard`, `syncRoomMove`, `applyRemoteBoardState`, `hydrateRoomBoardFromServer`, `syncChessFromGround`, `resetPositionPlayState`, `getRoomMovePermission`). It receives `triggerAiMoveSoon` (from `usePlayAiEngine`) and a single `deps` object of refs, state setters and the three raw state reads (`editorMode`/`currentRoom`/`user`); each function is created fresh every render and captured like the original `Play()` closures, so the mount-captured Chessground `events.*` path preserves quirks D1/D2/B4, and the effect count (42) and order are unchanged. `play.jsx` destructures the functions it still uses directly. `src/hooks/play/usePlayRoomActions.js` (phase H8) is the eighth effect-free hook — it owns the room/invite/challenge action functions (`sendChallenge`, `createSharedInviteRoom`, `ensureSharedInviteRoom`, `acceptChallenge`, `declineChallenge`, `spectateGame`, `handleReset`, `togglePlayerSelect`, `getInviteTarget`, `openInviteSetup`, `closeInviteSetup`, `confirmInviteSetup`). The pure Firebase orchestration already lives in `src/services/playRoomService.js` (SVC5); the hook forwards `{ user, chessRef, currentRoomRef, ... }` to those service functions exactly as the original `Play()` closures did, and is called after `usePlayBoardCore` (so `handleReset` can read `updateNotation`/`updateGround`/`pushLive`/`resetPositionPlayState`/`stopEngine`/`cleanupVoicePeer`) and before `usePlayHandlers` (H9), preserving the §4 hook order. Each function is re-created every render and captures the current-render `deps`, identical to the original per-render closures; the 42-effect sequence is unchanged. `src/hooks/play/usePlayHandlers.js` (phase H9) is the ninth and final effect-free hook — it owns the board/UI action functions (`handleUndo`, `handleRedo`, `handleClear`, `handleFlip`, `handleNotationSelect`, `handleLoadFen`, `loadPosition`, `handleBoardDrop`). It receives a single `deps` object of refs, state setters, raw state reads and the cross-hook functions (`updateNotation`/`updateGround`/`pushLive`/`syncRoomBoard`/`resetPositionPlayState` from `usePlayBoardCore`, `triggerAiMoveSoon`/`aiThinkingRef` from `usePlayAiEngine`, `requestAction` from `firebase`) and is called last in the §4 effect-free order; the 42-effect sequence is unchanged and preserved defects D9 (Undo/Redo inert after game end) and D14 (sentinel re-select inert) are intact. **Stage 4 (effect-free hooks) is now complete; the next stage is Stage 5 (effect-owning hooks E1–E20 in strict §4 order).**

Phase **SVC4** added `src/services/playVoiceService.js`, which owns the RTCPeerConnection
lifecycle, SDP/ICE signalling and the Firebase read/write side of the Play "Live Chat" feature:
`getVoicePeerUid`, `cleanupVoicePeer`, `startRoomVoiceCall`, `acceptRoomVoiceCall`,
`endRoomVoiceCall`, `rejectRoomVoiceCall`, `toggleVoiceMic` plus the internal
`createVoicePeerConnection` / `bindVoiceAnswer` / `bindRemoteVoiceCandidates` /
`ensureLocalAudioStream` / `cleanupVoiceListeners` / `listenVoiceCall` (the E39 voice-call
listener effect body). All thirteen moved byte-for-byte; `play.jsx` keeps seven thin wrappers
plus a `voiceCtx()` helper that forwards the render-closure state/refs/setters, and the E39/E40
effects stay in `play.jsx` (now one/two lines). `VOICE_RTC_CONFIG` left `play.jsx` for the
service. Preserved defect D17 (Live Chat enabled but inert outside a room / signed out).

Phase **SVC5** added `src/services/playRoomService.js`, which owns the Firebase orchestration of
the Play room lifecycle: `sendChallenge`, `createSharedInviteRoom`, `ensureSharedInviteRoom`,
`transitionRoomStatus`, `acceptChallenge`, `declineChallenge`, `spectateGame`, `fetchRoomBoard`
(the `get(ref(db, rooms/{id}/board))` read half of `hydrateRoomBoardFromServer`) and `cancelRoom`
(the `Promise.all` teardown half of `handleReset`). All nine moved byte-for-byte; `play.jsx` keeps
same-name thin wrappers that bind `user`, `chessRef`, `currentRoomRef` and the relevant setters, so
every call site reads as before. The `alert(...)` rejections and the best-effort
`transitionRoomStatus(...).catch(() => {})` calls moved with the bodies, so no branch changed.
`addSpectator` and `resetRoomClock` left the `play.jsx` firebase import for this service (their only
Play consumers).

## Responsibilities

- Local board play (undo/redo, flip, FEN load, position editor, board-size slider).
- Play with AI (Levels 3-10 use Stockfish for the AI's first five moves, then Maia; Levels 0-2 use Maia throughout; see `MAIA-INTEGRATION-PLAN.md`).
- Maia-2 is integrated locally in its own browser worker for Levels 0–10. See
  `MAIA-INTEGRATION-PLAN.md` for isolation rules,
  phase status, assets, and restart/resume handling.
- Play online (rooms): presence, invites, colour+time-control setup, transactional move
  sync, undo/redo approval protocol.
- Chess clock (local + Firebase-canonical, flag-fall, TIME OVER modal).
- Live chat (WebRTC voice) signalled through the room node.
- Admin/classroom mirroring: writes `liveBoards/{uid}`; obeys admin-pushed positions and
  the `undoLocks/{uid}` flag.
- Opportunity Training: topic-specific opportunity validation, Search Accuracy and Missed
  lists, plus Stockfish-based Winning Accuracy and Decision Making Quality. The Play Settings
  validation switch also scores each move by the saved student side while Training Mode is off.
  Touch-only circle and hold-drag arrow gestures use the existing Admin annotation sync. Play uses same-root
  depth-18 CPL-based Winning Accuracy; PlayOnline retains the legacy calculation. See
  `TRAINING.md` for formulas and search details.

## Entry Point

- `src/pages/play.jsx` → `Play` — `export default function Play()`.
- Lazy-loaded at `src/App.jsx:8`, routed at `src/App.jsx:27` (`/play`).

## Presentational components (`src/components/play/`)

| Component | Props | Renders |
|---|---|---|
| `BackBar` | `onBack` | The first child `div` of `.play-page` — centered row wrapping the `Back` button; `onBack` is `() => navigate("/")` supplied by `Play`. |
| `IdentityPill` | `email` | The second child `div` of `.play-page` — centered row wrapping the rounded pill (green online dot + signed-in email). `email` is `user?.email`; the `"No email found"` fallback text lives with the markup. |
| `StatusBadge` | `currentRoom`, `roomStatus`, `paired` | The connection chip — first child of the top row inside `.board-wrapper`. Always rendered; the three ternaries pick text colour, dot colour/glow and label: `Invite pending` (room + `roomStatus === "pending"`), `Paired` (`paired && currentRoom`), else `Disconnected`. |
| `ChessClockPanel` | `clockState`, `clockMinutesInput`, `gameEnded`, `currentRoom`, `userUid`, `defaultClockMs`, `formatClock`, `onMinutesChange`, `onSet`, `onStartPause`, `onReset` | The `Chess Clock` panel — second (last) child of the top row inside `.board-wrapper`. Black/White times (active side turns orange), the minutes `<input>` (`title="Minutes for both sides"`) and the `Set` / `Start` / `Reset` buttons in that order. Renders `formatClock(defaultClockMs)` when `clockState` is null. Every side effect stays in `Play`: `onSet` = `setClockFromInputSynced`, `onStartPause` = `handleClockStartPause`, `onReset` = the inline arrow that clears `clockState`/`clockStartedByUid`, sets the input to `"40"` and calls `updateGround()`. |
| `BoardSizeSlider` | `boardSize`, `onSizeChange` | The `Board Size` `<label>` + range `<input>` (`min="260"`, `max="800"`) — the second and third children of `.board-wrapper`. Returns a **Fragment**, so it adds no DOM node and the `.board-wrapper` child count is unchanged. `boardSize` is both the controlled `value` and the inline `width`; `onSizeChange` is the `(e) => setBoardSize(Number(e.target.value))` arrow, still declared in `Play`. |
| `BoardControls` | `undoLocked`, `showSettings`, `showGuides`, `editorMode`, `gameEnded`, `onUndo`, `onRedo`, `onFlip`, `onReset`, `onClear`, `onToggleSettings`, `onGuidesChange`, `onToggleEditorMode` | The `.board-controls` row — fourth child of `.board-wrapper`. `Undo` / `Redo` / `Flip` / `Reset` / `Clear` in that order, then the `⚙` settings toggle and (when `showSettings`) the popover with the `Guide Lines` checkbox and the `Editor Mode` On/Off button. Every handler stays in `Play`: `onUndo`…`onClear` are `handleUndo`/`handleRedo`/`handleFlip`/`handleReset`/`handleClear`, `onToggleSettings` is `() => setShowSettings((v) => !v)`, `onGuidesChange` is `(e) => setShowGuides(e.target.checked)`, `onToggleEditorMode` is `() => { if (gameEnded) return; setEditorMode((v) => !v); }`. Only the `title`/`disabled`/`On`-`Off` display branches moved with the markup. |
| `EditorPaletteSet` | `color`, `editorPiece`, `onSelectPiece`, `onDragStartPiece` | One editor-mode palette row: six `editor-piece cg-wrap` buttons (`title="Place <code>"`, each wrapping a `<piece>`) followed by the `editor-piece remove` `X` button (`title="Remove piece"`). Rendered **twice** by `Play`, each still behind its own `{editorMode && ...}` guard: `color="black"` (`bP`…`bK`, `marginBottom: 8`) sits between `BoardControls` and the board container, `color="white"` (`wP`…`wK`, `marginTop: 8`) sits after the `noLegalMoves` warning. The `active` class is `editorPiece === code`, so the `X` highlights in **both** rows at once when `editorPiece === "x"` (pre-existing, preserved). Both side effects stay in `Play`: `onSelectPiece` is `(code) => setEditorPiece(code)`, `onDragStartPiece` is `(code) => { editorDragPieceRef.current = code; }` — the ref that `handleBoardDrop` reads. No setter and no ref is passed down. |
| `BoardCanvas` | `boardRef`, `showGuides`, `boardSize`, `editorMode`, `noLegalMoves`, `onDrop` | The board mount point — a single `.board-wrapper` child at the board container's original position. Returns a **Fragment**, so the board `<div className="chessboard-container…">` and the conditional `noLegalMoves` warning remain two **separate** children of `.board-wrapper` (every `nth`/`.last()` selector in `tests/helpers.js` unchanged). `boardRef` is the Chessground mount target — passed in as a plain prop and attached via `ref={boardRef}` (no new ref, no `forwardRef`); it is the same object `initBoard` reads in `Chessground(boardRef.current, …)` and `handleBoardDrop` reads in `boardRef.current.getBoundingClientRect()`. `onDrop` is `handleBoardDrop` (passed straight through); `onDragOver` early-returns unless `editorMode` — both are values/handlers owned by `Play`. `showGuides`, `boardSize`, `editorMode` and `noLegalMoves` are values only. |
| `MoveList` | `boardSize`, `moveHistory`, `selectedMoveIndex`, `gameEnded`, `onSelectMove` | The move-history block — the last child of `.board-wrapper` (after the board canvas). Renders the outer scrollable `<div>` (`maxHeight: 80`, `overflowY: "auto"`), and for each move a `<span>` (with a move-number `<span>` when `idx % 2 === 0`) wrapping a `<button type="button">` whose `background`/`cursor`/`opacity` branch on `selectedMoveIndex === idx` and `gameEnded` (disabled + `not-allowed` until `gameEnded`). The empty state renders the literal `—` (em dash), preserved exactly. `onSelectMove(idx)` is `handleNotationSelect`; `boardSize`, `moveHistory`, `selectedMoveIndex` and `gameEnded` are values only. |
| `PositionsCard` | `selectedPositionIndex`, `positionsList`, `onSelectPosition` | The `Positions` `.play-card` (`order: 0`, `minWidth: 220`) — the **first** child of `.play-options`. Renders the `<h3>Positions</h3>` heading, a `marginTop: 8` wrapper and the position `<select>` (`width: "100%"`, `height: 32`) holding the `-- Select position --` sentinel (`value={-1}`) followed by one `<option>` per entry, labelled `${i + 1}. ${p.name \|\| p.id \|\| "Position"}` and guarded by `Array.isArray(positionsList) ? positionsList : []`. This `<select>` is the **first** `select` in the page, so it anchors the `select` `nth` contract in `tests/helpers.js`. `onSelectPosition` is the original inline `onChange` arrow (`Number(e.target.value)` → `setSelectedPositionIndex` → `loadPosition(idx)` when `idx >= 0`), still declared in `Play`; neither the setter nor `loadPosition` is passed down. |
| `PlayOnlineCard` | `onlineUsers`, `selectedPlayers`, `playOnlineMode`, `liveGames`, `incomingChallenges`, `emailToName`, `onTogglePlayer`, `onInviteSelected`, `onClearSelection`, `onModeChange`, `onSpectate` | The `Play Online` `.play-card` (`order: 2`) — the **second** child of `.play-options`. Renders the flex heading row + `<h3>Play Online</h3>`, the bordered scroll box (`maxHeight: 250`) with the `Online Players (select to invite):` caption and either the `— No players online —` empty state or one checkbox row per `onlineUsers` entry (`key={u.uid}`, `checked={selectedPlayers.has(u.uid)}`, name from `emailToName(u.email)`), the `selectedPlayers.size > 0` separator row with `Invite Selected (n)` / `Clear`, the spectate `<select>` (`title="Spectate a live game"`) with its sentinel + disabled `— No live games —` option + one option per live game (`names.join(" vs ")` or `roomId`), the `playOnlineMode.startsWith("room:")` `Spectate` button and the `incomingChallenges.length > 0` counter. This `<select>` is the page's **second** one, so it is what keeps `nth(2)`/`nth(3)` on the AI selects. Every side effect stays in `Play`: `onTogglePlayer` = `togglePlayerSelect`, `onInviteSelected` = `openInviteSetup` (by reference), `onClearSelection` = `() => setSelectedPlayers(new Set())`, `onModeChange` = `(e) => setPlayOnlineMode(e.target.value)`, `onSpectate` = `() => spectateGame(playOnlineMode.split(":")[1])`. `emailToName` is passed in as a prop (like `formatClock`) because `Play` still uses it for the Invite Setup modal. |
| `AiCard` | `aiHumanColor`, `aiLevel`, `levelOptions`, `aiMode`, `currentRoom`, `getAiTurnStatus`, `voiceStatusText`, `voiceCallState`, `voiceIncomingCaller`, `voiceMicEnabled`, `onColorChange`, `onLevelChange`, `onToggleAi`, `onAcceptVoice`, `onRejectVoice`, `onStartVoice`, `onEndVoice`, `onToggleMic` | The `Play with AI` `.play-card` (`order: 1`) — the **third and last** child of `.play-options`. Renders `<h3>Play with AI</h3>`, the `.card-row` holding the AI colour `<select>` (the page's **third**, i.e. `nth(2)`), the AI level `<select>` mapped from `levelOptions` (`nth(3)`) and the Start/Stop button (the page's **last** `Start`, which reads `Stop` while `aiMode === "vs"`), the `{aiMode === "vs" && !currentRoom}` turn-status line, and the whole Live Chat sub-panel: the `Live Chat: <status>` line, the `voiceCallState === "incoming"` Join/Reject branch versus the default Live Chat / End Live Chat / Mute-Unmute Mic branch, and the `{!currentRoom}` hint. Both inline `<svg>` phone glyphs are relocated verbatim (not deduplicated). `getAiTurnStatus` is passed **by reference** and invoked inside its original guard, not pre-evaluated. Every side effect stays in `Play`: `onColorChange`/`onLevelChange` are the whole `onChange` arrows including the `aiSettingsTouchedRef.current = true` write, `onToggleAi` is the whole Start/Stop arrow (ten setters, `currentRoomRef.current = null`, and the `setAiMode("vs")` + `triggerAiMoveSoon()` / `stopEngine()` + `setAiMode("none")` branch), `onEndVoice` is `() => endRoomVoiceCall({ notifyRoom: true })`, and `onAcceptVoice`/`onRejectVoice`/`onStartVoice`/`onToggleMic` are the four voice helpers by reference. |
| `FenLoadRow` | `fenInput`, `gameEnded`, `onFenChange`, `onLoadFen` | A centered `<div>` sibling of `.play-options` (per blueprint §16 render tree: `PlayOptions / FenLoadRow / TimeOverModal / …`), rendered after the closing `</div>` of `.play-options` and before `TimeOverModal`. It is the page's only `placeholder="Paste FEN"` `<input>` and only `Load FEN` `<button>`; neither is a `Start`/`Reset` button, so the `select` `nth(2)`/`nth(3)` and `button:has-text("Start").last()` / `button:has-text("Reset").last()` contracts in `tests/helpers.js` are unaffected. The component returns the one outer `<div>` (no Fragment) so the page's direct-child order is unchanged. `onFenChange` is the whole original `onChange` arrow (`(e) => setFenInput(e.target.value)`), `onLoadFen` is `handleLoadFen` passed **by reference** (still closes over `chessRef`, `fenInput`, `redoRef`, `aiMode`, `resetPositionPlayState`, `updateNotation`, `updateGround`, `pushLive`, `triggerAiMoveSoon`), `fenInput`/`gameEnded` are data only. |
| `TimeOverModal` | `activeColor`, `onDismiss`, `onOk` | The `TIME OVER` flag-fall modal — **z-index 9996**, the lowest of the five Play modals. A direct child of the page root, rendered after `FenLoadRow` and before the Invite Setup modal. Renders the fixed backdrop (`inset: 0`, `rgba(0,0,0,0.35)`), the gradient dialog card (`minWidth: 320`) with its `onClick={(e) => e.stopPropagation()}` click-outside guard, the `TIME OVER` heading, the two-column White/Black result grid (`clock-result winner` / `clock-result loser` + the animated `winner-pop` child), the `Board locked until Reset.` line and the right-aligned `OK` button. The `{clockState && clockState.status === "ended" && …}` guard **stays at its call site** in `Play` (same pattern as the `{editorMode && …}` guards of `EditorPaletteSet`), so the component never sees a null `clockState`; only `clockState.activeColor` is read by the markup, so it arrives as the single `activeColor` data prop. Both side effects stay in `Play`: `onDismiss` (backdrop) and `onOk` (button) are the two original, separate `() => setClockState(null)` arrows. The `winner-pop` child renders the literal `????` — four ASCII question marks in the source, preserved verbatim (see `BUG-HISTORY.md` D18); the dialog carries no `role`/`aria-modal`/name and no Escape or focus handling (D19). |
| `InviteSetupModal` | `inviteTargetName`, `inviteSetupColor`, `onColorChange`, `inviteSetupClockMode`, `onClockModeChange`, `inviteSetupMinutes`, `onMinutesChange`, `inviteSetupError`, `inviteSetupSubmitting`, `onCancel`, `onSubmit` | The Invite Setup dialog — **z-index 9998** (same as the Undo/Redo approval modal), a direct child of the page root rendered after `TimeOverModal` and before the Incoming invite modal. Renders the fixed backdrop (`inset: 0`, `radial-gradient(circle at top, …)`), the gradient dialog card (`minWidth: 320`, `maxWidth: calc(100vw - 32px)`) with its `onClick={(e) => e.stopPropagation()}` click-outside guard, the `Game Setup` header, the `Invite {name}` line (the invitee display name is computed in `Play` via `emailToName(onlineUsers.find((p) => p.uid === inviteSetupTargetUid)?.email || inviteSetupTargetUid)` and passed as `inviteTargetName`), the `Your colour` `<select>` (`White`/`Black`) and `Time control` `<select>` (`Minutes`/`Unlimited`), the conditional `Minutes per player` `<input type="number">` (shown only when `inviteSetupClockMode === "minutes"`), the error line and the `Cancel` / `Send Invite` button row (`Send Invite` reads `Sending...` while `inviteSetupSubmitting`). The `{showInviteSetup && …}` guard **stays at its call site** in `Play`, so the component only mounts when the dialog is open; `onCancel` (backdrop + `Cancel`) and `onSubmit` (`Send Invite`) are the original `closeInviteSetup` / `confirmInviteSetup` arrows, still declared in `Play`, and the three `onChange` arrows `(e) => setInviteSetup*(e.target.value)` are passed verbatim. The modal contributes no `<select>` to the `tests/helpers.js` `nth(2)`/`nth(3)` contract — those are the AI selects in `AiCard` — so the selector contracts hold open or closed; its `Cancel` / `Send Invite` buttons are neither `Start` nor `Reset`. |
| `IncomingChallengeModal` | `requesterName`, `gameConfig`, `userUid`, `getInviteColorForUser`, `getInviteTimeLabel`, `onApprove`, `onReject` | The incoming `Play Online Invite` dialog — **z-index 9997**, a direct child of the page root rendered after `InviteSetupModal` and before the Undo/Redo approval modal. Renders the fixed backdrop (`inset: 0`, `radial-gradient(circle at top, …)`), the gradient dialog card (`minWidth: 320`) with its `onClick={(e) => e.stopPropagation()}` click-outside guard, the `Play Online Invite` header, the `{requesterName} invited you to a game` line, the detail block (the `gameConfig` ternary: `You will play as <colour>.` / `Time control: <label>.` / `Accept to join, or reject to dismiss this invite.` versus the single `Accept to join the room now, or reject to dismiss this invite.` string) and the `Approve` / `Reject` button row. The `{pendingChallengePrompt && …}` guard **stays at its call site** in `Play`, so the component only mounts while a prompt is pending and receives just the two fields the markup reads. `getInviteColorForUser` and `getInviteTimeLabel` are passed **by reference** (same pattern as `formatClock` → `ChessClockPanel`) and invoked inside the original ternary, so they still run only when `gameConfig` is truthy; `userUid` is the original `user?.uid` read. `onApprove` is `handleApproveChallengePrompt` and `onReject` is `handleRejectChallengePrompt`; `onReject` is wired to **both** the backdrop and the `Reject` button because the original JSX used that same reference in both places — so a backdrop click still *declines* the invite (see `BUG-HISTORY.md` D20), and the dialog carries no `role`/`aria-modal`/name and no Escape or focus handling (D21). The modal contributes no `<select>`, and `Approve`/`Reject` contain neither `Start` nor `Reset`, so the `tests/helpers.js` selector contracts hold open or closed. |
| `ActionApprovalModal` | `requesterName`, `type`, `onApprove`, `onReject` | The Undo/Redo `Action Approval` dialog — **z-index 9998** (the same layer as `InviteSetupModal`), a direct child of the page root rendered after `IncomingChallengeModal` and before the promotion modal. Renders the fixed backdrop (`inset: 0`, `radial-gradient(circle at top, …)`), the gradient dialog card (`minWidth: 320`) with its `onClick={(e) => e.stopPropagation()}` click-outside guard, the uppercase `Action Approval` header, the `{requesterName} requested {TYPE}` line, the static `Approve to apply this action for all participants.` line and the `Approve` / `Reject` button row. The `{pendingActionPrompt && …}` guard **stays at its call site** in `Play`, so the component only mounts while an approval is pending and receives just the two fields the markup reads — the whole prompt object (including `roomId`, `requesterUid`, `signature`), its `setPendingActionPrompt` setter and the approval-dismiss effect stay in `Play`. `type` is rendered through the **original** `{type.toUpperCase()}` expression, kept inside the component rather than pre-uppercased at the call site; in practice it is only ever `"undo"` or `"redo"` (the two `maybePromptApproval(...)` call sites). `onApprove` is `handleApprovePendingAction` and `onReject` is `handleRejectPendingAction`; `onReject` is wired to **both** the backdrop and the `Reject` button because the original JSX used that same reference in both places — so a backdrop click still *rejects* the request (see `BUG-HISTORY.md` D22), and the dialog carries no `role`/`aria-modal`/name and no Escape or focus handling (D23). The modal contributes no `<select>`, and `Approve`/`Reject` contain neither `Start` nor `Reset`, so the `tests/helpers.js` selector contracts hold open or closed. |

## Public API (module-internal)

All of the following live in `src/pages/play.jsx` and are module-private (not exported
elsewhere): `updateNotation`, `updateGround`, `applyMove`,
`handlePlayerMove`,
`initBoard`, `pushLive`, `syncRoomBoard`, `syncRoomMove`, `applyRemoteBoardState`,
`maybeMakeAiMove`, `handleUndo`, `handleRedo`, `handleReset`, `confirmInviteSetup`.
Since phase SVC1, `ensureEngine`, `stopEngine` and `requestBestMove` are the three named
exports of `src/services/playEngineService.js`; `play.jsx` imports them aliased and keeps
one-line same-name wrappers that bind `engineRef` / `aiMoveTimerRef` / `aiThinkingRef`, so all
call sites read exactly as before.

`appendEngineLog` is no longer module-private: since phase C2 it is the single named export
of `src/utils/playEngineLog.js` and is imported by `play.jsx`. The same applies to the four
chess helpers since phase C3 — `getDests`, `getDestsBothTurns`, `fenKey` and
`deriveMoveBetweenFens` are the named exports of `src/utils/playChess.js`; `play.jsx` imports
only `getDests` and `deriveMoveBetweenFens` (the two it calls). Since phase C4 the same
applies to `generateRoomId` and `getPlayJoinParams`, the two named exports of
`src/utils/playUrl.js`; `play.jsx` imports both. Since phase C5 the same applies to the three
pure clock helpers — `formatClock`, `getClockMinutesValue` and `getClockMsForMinutes` are the
named exports of `src/utils/playClock.js`; `play.jsx` imports all three (it calls all three,
and `formatClock` is passed by reference to `ChessClockPanel`). Since phase C6 the same
applies to the five display/format helpers — `getPlayerDisplayName`, `emailToName`,
`getInviteColorForUser`, `getInviteTimeLabel` and `getConfiguredPlayerColor` are the named
exports of `src/utils/playFormat.js`; `play.jsx` imports all five (it uses all five, and three
of them — `emailToName`, `getInviteColorForUser`, `getInviteTimeLabel` — are passed by
reference into `PlayOnlineCard` / `IncomingChallengeModal`). `getPlayerDisplayName` is the
only Stage-2 symbol whose signature changed to take **state**: it takes
`(uid, roomParticipants, profilesMap)` instead of closing over the two `useState` values, so
the util layer stays pure. Since phase C7 the same applies to `getRoomMovePermission`, the
single named export of `src/utils/playRoomPerm.js`; `play.jsx` imports it **aliased** as
`computeRoomMovePermission` and keeps a local zero-argument `getRoomMovePermission` wrapper
that forwards the eight refs the gate reads, so the three call sites (`updateGround`,
`handlePlayerMove`, `syncRoomMove`) are unchanged. Because the gate took
`getConfiguredPlayerColor` with it, `play.jsx` now imports four of the five `playFormat`
exports and `playRoomPerm.js` imports the fifth. Since phase C8 the same applies to `describeRtcError`, the single named export of `src/utils/playVoiceRtc.js`: the pure WebRTC error-describer that maps a `DOMException` to a user-facing string. Because it already took its `err`/`fallback` inputs explicitly (no closure capture) it is a **direct** named export with no signature change and no wrapper — `play.jsx` imports it by the same name and its two call sites (`startRoomVoiceCall`, `acceptRoomVoiceCall`, each `describeRtcError(err, "…")`) are textually unchanged.

Note that `src/utils/studentLabels.js` also exports an `emailToName`. The two are **different
functions** and are deliberately not consolidated during the refactor: the Play one returns
`"Unknown"` for a falsy input and does not `String()`-coerce; the Admin/shared one returns
`""` and does.

## Related Documents

- ARCHITECTURE.md
- FILE-MAP.md
- WIRING.md
- DEBUG-GUIDE.md
- DATA-FLOW.md
- STATE-OWNERSHIP.md
- REF-OWNERSHIP.md
- EVENT-FLOW.md
- RENDER-TREE.md
- CHANGE-IMPACT.md
- BUG-HISTORY.md
- GLOSSARY.md
- TRAINING.md
- ../README.md
- ../ARCHITECTURE.md
- ../INDEX.md
