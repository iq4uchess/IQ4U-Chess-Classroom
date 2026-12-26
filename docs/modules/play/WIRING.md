Module: Play
Document: Wiring
Version: 1.47
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 3 source and RTDB rule review
Parent SHA (phase SVC5 baseline): 5903768f50287ec7fd22e3ec5e759359f4808c39
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, DATA-FLOW.md, EVENT-FLOW.md, ../ARCHITECTURE.md, firebase/SCHEMA.md, engine/UCI-PROTOCOL.md
Owner: Docs System

# Play Wiring

> Anchors are `file` + `symbol` for the duration of the refactor
> (`.kilo/plans/play-refactor-plan.md`); `:line` anchors return at phase F2.

## Import map (module top of `src/pages/play.jsx`)

- React: `useEffect, useRef, useState`. Since phase H1, `useNavigate` (from `react-router-dom`) and `useAuth` (from `../auth/AuthProvider`) are imported by `src/hooks/play/usePlayIdentity.js` (which `play.jsx` imports and calls as `usePlayIdentity()`), so `play.jsx` no longer imports them directly — the hook returns `{ user, navigate }`, preserving the original `useAuth()` → `useNavigate()` call order so the hook order and 42-effect sequence are unchanged. Since phase H2, the 31 board/room/editor refs are declared by `src/hooks/play/usePlayBoardRefs.js` (called as `usePlayBoardRefs()` and destructured at the top of `Play()`), so `play.jsx` no longer declares them inline; the AI refs (6) and voice refs (8) remain inline until H6/H5, and the suppression-trio `try`/`finally` guard plus the `orientationRef`/`showGuidesRef`/`moveHistoryRef`/`undoLockedRef` mirrors are unchanged. Since phase H3, the four write-only churn `useState` (`setLastWrite`, `setLastRead`, `setRoomFenError`, `setPresenceStatus`) are declared by `src/hooks/play/usePlayDebugState.js` (called as `usePlayDebugState()` and destructured at the position those declarations used to occupy, between `userRoomId` and `noLegalMoves`); `play.jsx` no longer declares them inline and the values stay unread (defect D3), so the 42-effect sequence is unchanged. Since phase H4, the clock/end-of-game `useState` (`clockState`, `clockMinutesInput`, `clockStartedByUid`, `gameEnded`) are declared by `src/hooks/play/usePlayClockState.js` (called as `usePlayClockState()` and destructured at the position those declarations used to occupy, between `showGuides` and `undoLocked`); `play.jsx` no longer declares them inline and the initial values/setters are unchanged, with `gameEndedRef` (a ref owned by `usePlayBoardRefs`) still mirroring `gameEnded`, so the 42-effect sequence is unchanged. Since phase H5, the three voice `useState` (`voiceCallState`, `voiceMicEnabled`, `voiceIncomingCaller`) and the eight voice `useRef` (`remoteAudioRef`, `localAudioStreamRef`, `voicePeerRef`, `voiceRoleRef`, `voiceUnsubsRef`, `voiceSeenRemoteCandidatesRef`, `voiceAnswerAppliedRef`, `voiceIncomingOfferRef`) are declared by `src/hooks/play/usePlayVoiceState.js` (called as `usePlayVoiceState()` and destructured at the position those declarations used to occupy, in the AI/voice block); `play.jsx` no longer declares them inline and the WebRTC lifecycle stays in `src/services/playVoiceService.js` (SVC4), so the 42-effect sequence is unchanged. Since phase H6, the three AI `useState` (`aiMode`, `aiHumanColor`, `aiLevel`) and the six AI `useRef` (`aiSettingsTouchedRef`, `aiThinkingRef`, `engineRef`, `aiMoveTimerRef`, `aiProcessedSeqRef`, `aiModeRef`) plus `levelOptions` and the three AI engine functions (`maybeMakeAiMove`, `triggerAiMoveSoon`, `getAiTurnStatus`) are declared by `src/hooks/play/usePlayAiEngine.js`; because those functions read `applyMove`/`requestBestMove`/`currentRoom`/`promotionRequest`/the board refs (defined later in the closure), `play.jsx` binds them each render via `setAiDeps(...)` so the functions read current values (identical to the original closure capture, no temporal-dead-zone), and `triggerAiMoveSoon` is returned for `usePlayBoardCore` (H7). Since phase H7, the board/AI/room reconciliation functions (`updateNotation`, `updateGround`, `applyMove`, `handlePlayerMove`, `initBoard`, `pushLive`, `syncRoomBoard`, `syncRoomMove`, `applyRemoteBoardState`, `hydrateRoomBoardFromServer`, `syncChessFromGround`, `resetPositionPlayState`, `getRoomMovePermission`) are declared by `src/hooks/play/usePlayBoardCore.js` (called as `usePlayBoardCore(triggerAiMoveSoon, {...})`); `play.jsx` destructures the functions it still uses directly and passes the `deps` object of refs/setters/raw state each render, so nothing is captured from React and the 42-effect sequence is unchanged. Since phase H8, the room/invite/challenge action functions (`sendChallenge`, `createSharedInviteRoom`, `ensureSharedInviteRoom`, `acceptChallenge`, `declineChallenge`, `spectateGame`, `handleReset`, `togglePlayerSelect`, `getInviteTarget`, `openInviteSetup`, `closeInviteSetup`, `confirmInviteSetup`) are declared by `src/hooks/play/usePlayRoomActions.js`; the pure Firebase orchestration lives in `src/services/playRoomService.js` (SVC5) and the hook forwards `{ user, chessRef, currentRoomRef, ... }` exactly as the original `Play()` closures did, while `handleReset` reads `updateNotation`/`updateGround`/`pushLive`/`resetPositionPlayState` (from `usePlayBoardCore`), `stopEngine`/`setAiMode` (from `usePlayAiEngine`) and `cleanupVoicePeer` (from `play.jsx`); the hook is called after `usePlayBoardCore` and before `usePlayHandlers` (H9) per §4, so the 42-effect sequence is unchanged. Since phase H9, the board/UI action functions (`handleUndo`, `handleRedo`, `handleClear`, `handleFlip`, `handleNotationSelect`, `handleLoadFen`, `loadPosition`, `handleBoardDrop`) are declared by `src/hooks/play/usePlayHandlers.js`; it receives a single `deps` object of refs, state setters, raw state reads and the cross-hook functions (`updateNotation`/`updateGround`/`pushLive`/`syncRoomBoard`/`resetPositionPlayState` from `usePlayBoardCore`, `triggerAiMoveSoon`/`aiThinkingRef` from `usePlayAiEngine`, `requestAction` from `firebase`) and is called last in the §4 effect-free order, so the 42-effect sequence is unchanged and defects D9/D14 are preserved. This completes Stage 4; Stage 5 (effect-owning hooks E1–E20 in strict §4 order) follows.
- `Chess` (chess.js); `Chessground`.
- `db` from `../services/firebase`. `auth` and `signInAnonymously` (from `firebase/auth`) left this list in phase E9 for the invite-join effects — they are now imported by `src/hooks/play/usePlayInviteJoin.js` (the E19/E20 owner), the only Play consumer.
- `firebase/database`: `ref, onValue, off, set, update, remove, get, serverTimestamp` — `remove` unused. `onDisconnect` left this list in phase SVC2; it is now imported by `src/services/playPresenceService.js`, the only Play consumer. `push` and `runTransaction` left this list in phase SVC5 (with the room orchestration) — they are now imported by `src/services/playRoomService.js`, the only Play consumer.
- Second `../services/firebase` import: `removeSpectator, applyRoomMove, updateRoomBoard, requestAction, approveAction, rejectAction, performUndo, performRedo, updateLiveBoard, listenLiveBoard, listenUndoLock, normalizeFen`. `startRoomClock` left this list in phase SVC3 for the same reason — it is now imported by `src/services/playClockService.js`, the only Play consumer. `getLiveRooms` left this list in phase SVC2 for the same reason. `addSpectator` and `resetRoomClock` left this list in phase SVC5 for the same reason — they are now imported by `src/services/playRoomService.js`, the only Play consumers.
- `play.jsx` imports `{ setClockFromInputSynced as setClockFromInputSyncedSvc, handleClockStartPause as handleClockStartPauseSvc, recordClockResult }` from `../services/playClockService.js` (phase SVC3). Aliased so the two one-line wrappers (`setClockFromInputSynced`, `handleClockStartPause`) can keep the original names and every call site stays textually unchanged; `recordClockResult` is called directly from the still-in-`play.jsx` E36 clock-tick effect. The service is React-free and owns its own `ref, set, runTransaction` (from `firebase/database`) and `db` + `startRoomClock` (from `../services/firebase`) imports, so the module-evaluation order of `play.jsx` is unchanged.
- `play.jsx` imports `{ sendChallenge as sendChallengeSvc, createSharedInviteRoom as createSharedInviteRoomSvc, ensureSharedInviteRoom as ensureSharedInviteRoomSvc, transitionRoomStatus, acceptChallenge as acceptChallengeSvc, declineChallenge as declineChallengeSvc, spectateGame as spectateGameSvc, fetchRoomBoard, cancelRoom }` from `../services/playRoomService.js` (phase SVC5). The wrappers (`sendChallenge`, `createSharedInviteRoom`, `ensureSharedInviteRoom`, `acceptChallenge`, `declineChallenge`, `spectateGame`) keep the original names so every call site stays textually unchanged; `transitionRoomStatus` is imported by its own name and its inline body removed from `play.jsx`; `fetchRoomBoard` backs the `hydrateRoomBoardFromServer` wrapper and `cancelRoom` backs the `handleReset` teardown. The service is React-free and owns its own `ref, set, update, get, push, serverTimestamp, runTransaction` (from `firebase/database`) and `db` + `addSpectator` + `resetRoomClock` (from `../services/firebase`) imports, so the module-evaluation order of `play.jsx` is unchanged.
- `./styles/play.css`; `positions`; `createStockfishWorker`.
- Play components (Stage 1, appended after `createStockfishWorker`, in extraction order):
  `BackBar` from `../components/play/BackBar.jsx`, `IdentityPill` from
  `../components/play/IdentityPill.jsx`, `StatusBadge` from
  `../components/play/StatusBadge.jsx`, `ChessClockPanel` from
  `../components/play/ChessClockPanel.jsx`, `BoardSizeSlider` from
  `../components/play/BoardSizeSlider.jsx`, `BoardControls` from
  `../components/play/BoardControls.jsx`, `EditorPaletteSet` from
  `../components/play/EditorPaletteSet.jsx`, `BoardCanvas` from
  `../components/play/BoardCanvas.jsx`, `MoveList` from
  `../components/play/MoveList.jsx`, `PositionsCard` from
  `../components/play/PositionsCard.jsx`, `PlayOnlineCard` from
  `../components/play/PlayOnlineCard.jsx`, `AiCard` from
  `../components/play/AiCard.jsx`, `FenLoadRow` from
  `../components/play/FenLoadRow.jsx`, `TimeOverModal` from
  `../components/play/TimeOverModal.jsx`, `InviteSetupModal` from
  `../components/play/InviteSetupModal.jsx`, `IncomingChallengeModal` from
  `../components/play/IncomingChallengeModal.jsx`, `ActionApprovalModal` from
  `../components/play/ActionApprovalModal.jsx`, `PromotionModal` from
  `../components/play/PromotionModal.jsx`. These imports pull in no CSS, so the
  `./styles/play.css` cascade position is unchanged.
- Play constants (Stage 2, appended after the component imports): `DEFAULT_FEN`,
  `DEFAULT_CLOCK_MINUTES`, `DEFAULT_CLOCK_MS`, `AI_TARGET_MOVE_MS`, `STOCKFISH_MIN_LEVEL`,
  `STOCKFISH_MAX_LEVEL`, `DEFAULT_AI_VS_LEVEL`, `INVITE_EXPIRY_MS`,
  `ROOM_AUTO_ATTACH_MAX_AGE_MS`, `ADMIN_LIVE_SYNC_MAX_AGE_MS`, `VOICE_RTC_CONFIG` from
  `../constants/playConstants.js` (phase C1). `ENGINE_LOG_LIMIT` left this list in phase C2:
  its only reader, `appendEngineLog`, moved out, so `playEngineLog.js` now imports it directly.
- Play utils: `appendEngineLog` from `../utils/playEngineLog.js` (phase C2) � **removed from
  `play.jsx` again in phase SVC1**: its 9 call sites left with the engine functions, so the
  import now lives in `../services/playEngineService.js`. The `createStockfishWorker` import
  (from the LOCKED `../shared/stockfish/StockfishWorker`) moved with it for the same reason.
  In their place `play.jsx` imports
  `{ ensureEngine as ensureEngineWorker, stopEngine as stopEngineWorker, requestBestMove as
  requestEngineBestMove }` from `../services/playEngineService.js`, aliased so the three
  one-line wrappers can keep the original names (`ensureEngine`, `stopEngine`,
  `requestBestMove`) and every call site stays textually unchanged. The service is React-free
  and has no top-level side effect other than its own `let engineWorkerSeq = 0;` counter (moved
  from the module scope of `play.jsx`), so the module-evaluation order is unchanged.
  Then `{ getDests, deriveMoveBetweenFens }` from `../utils/playChess.js` (phase C3), the last
  import line. That module also exports `fenKey` and the dead `getDestsBothTurns`, which
  `play.jsx` deliberately does NOT import � it never called them (`fenKey` is read only by
  `deriveMoveBetweenFens` inside the util; `getDestsBothTurns` has no caller at all, see
  `BUG-HISTORY.md` D4). `playChess.js` is pure (it imports only `Chess` from `chess.js` and
  `DEFAULT_FEN` from `../constants/playConstants.js`) and has no top-level side effects, so the
  module-evaluation order of `play.jsx` is again unchanged. The four call sites in `play.jsx` are
  untouched: `getDests(chess)` in both `updateGround` branches, `getDests(chess)` in the
  `initBoard` Chessground config, and `deriveMoveBetweenFens(fens[i - 1], fens[i])` in the
  `histR` room-history listener. `Chess` and `DEFAULT_FEN` stay imported by `play.jsx` � both
  still have other readers there.
   Finally `{ generateRoomId, getPlayJoinParams }` from `../utils/playUrl.js` (phase C4). Both
   names are imported because `play.jsx` calls both. That module imports **nothing** (not even
   the Play constants) and touches `window` only inside `getPlayJoinParams`' body � never at
   module scope � so it is side-effect-free on import and the module-evaluation order of
   `play.jsx` is once again unchanged. The three call sites in `play.jsx` are untouched:
   `generateRoomId()` in `createSharedInviteRoom` and `getPlayJoinParams()` in the
   anonymous-signin effect and the invite-join effect. Then
   `{ formatClock, getClockMinutesValue, getClockMsForMinutes }` from `../utils/playClock.js`
   (phase C5), now the last import line. All three names are imported because `play.jsx` calls
   all three: `formatClock` inside the `ChessClockPanel` render and as the `formatClock` prop,
   and `getClockMinutesValue` / `getClockMsForMinutes` from `setClockFromInput`,
   `setClockFromInputSynced` and the clock-reset arrow. `playClock.js` is pure � `formatClock`
   and `getClockMsForMinutes` import nothing; `getClockMinutesValue` imports only
   `DEFAULT_CLOCK_MINUTES` from `src/constants/playConstants.js` � and has no top-level side
   effects, so the module-evaluation order of `play.jsx` is unchanged. Finally
   `{ getPlayerDisplayName, emailToName, getInviteColorForUser, getInviteTimeLabel,
   getConfiguredPlayerColor }` from `../utils/playFormat.js` (phase C6), now the last import
   line � written as a multi-line named-import block. All five names are imported because
   `play.jsx` uses all five: `emailToName` as the `emailToName` prop of `PlayOnlineCard` and in
   the `inviteTargetName` expression of `InviteSetupModal`, `getInviteColorForUser` /
   `getInviteTimeLabel` as the two by-reference props of `IncomingChallengeModal`,
   `getConfiguredPlayerColor` inside `getRoomMovePermission`, and `getPlayerDisplayName` inside
   `resolvePlayerDisplayName`. `playFormat.js` imports **nothing at all** (not even the Play
   constants) and has no top-level side effects, so the module-evaluation order of `play.jsx` is
   once again unchanged. Since C5 the module scope of `play.jsx` holds only the imports and
   `let engineWorkerSeq = 0;`.
   **One signature change** � the only one in Stage 2: `getPlayerDisplayName(uid)` became
   `getPlayerDisplayName(uid, roomParticipants, profilesMap)`. The original read those two
   `useState` values from the `Play()` render closure, which a pure util cannot do
   (blueprint �9); the parameterised shape matches
   `getStudentLabel(uid, boardEmail, presenceEmail, profileMap, liveBoardsMap)` in
   `src/utils/studentLabels.js`. Its **only** call site is the fallback branch of
   `resolvePlayerDisplayName`, which is declared in the SAME render closure, so the arguments it
   forwards are the very same `roomParticipants` array and `profilesMap` object the helper used
   to capture � including after the `await`s, because both are per-render `const` bindings that
   never mutate. `roomParticipants` and `profilesMap` keep every other reader in `play.jsx`
   (`resolvePlayerDisplayName`'s own email lookup, the presence/profiles listeners, the
   challenge-prompt effect, the voice-call listener) untouched.
   `emailToName` is deliberately NOT consolidated with the same-named export of
   `src/utils/studentLabels.js`: the Play one returns `"Unknown"` for a falsy input and does not
   `String()`-coerce, the Admin one returns `""` and does � merging them would change behavior
   (blueprint �0), exactly as `generateRoomId` was left un-consolidated in C4.
   Finally `{ getRoomMovePermission as computeRoomMovePermission }` from
   `../utils/playRoomPerm.js` (phase C7), now the last import line. It is the only **aliased**
   import in `play.jsx`: the alias exists purely so the file can keep a local binding still
   called `getRoomMovePermission`, which is what all three call sites invoke. `playRoomPerm.js`
   imports exactly one thing � `getConfiguredPlayerColor` from `./playFormat.js` � and has no
   React, no Firebase, no engine and no top-level side effects, so the module-evaluation order
   of `play.jsx` is once again unchanged. **C7 also shrank the `playFormat` import block from
   five names to four:** `getConfiguredPlayerColor`'s only caller was `getRoomMovePermission`,
   which left with the gate, so `play.jsx` no longer imports it and `playRoomPerm.js` does
   instead (same "import only what you call" rule that kept `fenKey` /
   `getDestsBothTurns` out of the C3 import list).
   **Refs-in parameterisation:** `getRoomMovePermission({ currentRoomRef, isParticipantRef,
   spectatingRef, roomGameConfigLoadedRef, roomStatusRef, roomGameConfigRef, userUidRef,
   chessRef })` replaces eight render-closure reads with one destructured argument. This is
   categorically safer than C6's `getPlayerDisplayName` change: every input is a **ref object**,
   not a `useState` value, so nothing is captured � the util still performs each `.current` read
   itself, at call time, in the same order. `play.jsx` keeps the zero-argument wrapper
   `const getRoomMovePermission = () => computeRoomMovePermission({ �the eight refs� })`, so the
   three call sites are textually identical to before: `getRoomMovePermission()` in
    `updateGround`, `if (!getRoomMovePermission().allowed)` in the room branch of
    `handlePlayerMove`, and the same guard at the top of `syncRoomMove`. All eight refs stay
    declared and owned by `play.jsx` and keep every other reader they had.
    Finally `{ describeRtcError }` from `../utils/playVoiceRtc.js` (phase C8), now the last
    import line. This is the **only** Stage-2 extraction that needed **no signature change and
    no wrapper**: `describeRtcError(err, fallback)` already took its two inputs as explicit
    arguments and read nothing from the `Play()` render closure, so it is a direct named export
    and `play.jsx` imports it by the same name. The two call sites stay textually identical �
    `describeRtcError(err, "Please allow microphone access and try again.")` in
    `startRoomVoiceCall` and `describeRtcError(err, "Please try again.")` in `acceptRoomVoiceCall`
    � each with its own distinct fallback string. `playVoiceRtc.js` imports **nothing** (not even
    the Play constants) and has no top-level side effects, so the module-evaluation order of
    `play.jsx` is unchanged. The remaining voice helpers — `getVoicePeerUid`, `cleanupVoicePeer`,
    `startRoomVoiceCall`, `acceptRoomVoiceCall`, `endRoomVoiceCall`, `rejectRoomVoiceCall`,
    `toggleVoiceMic` (the seven passed by reference into `AiCard`) plus the internal
    `createVoicePeerConnection` / `bindVoiceAnswer` / `bindRemoteVoiceCandidates` /
    `ensureLocalAudioStream` / `cleanupVoiceListeners` / `listenVoiceCall` (the E39 effect body) —
    moved **byte-for-byte** to `src/services/playVoiceService.js` in phase SVC4. `play.jsx` keeps
    seven thin wrappers of the original names plus a `voiceCtx()` helper that forwards the
    render-closure state/refs/setters (and `VOICE_RTC_CONFIG`, which left `play.jsx` for the
    service); the E39/E40 effects and every `voice*` ref / `voice*` `useState` stay in `play.jsx`.
    `describeRtcError` is the only voice import still consumed by `play.jsx` under its own name.

## Export

- Only `export default function Play()`. Nothing imports `play.js` (dead).

## Component wiring (`src/components/play/*`)

| Component | Props passed by `Play` |
|---|---|
| `BackBar` | `onBack={() => navigate("/")}` — a fresh arrow per render, exactly as the inline `onClick` was. |
| `IdentityPill` | `email={user?.email}` — the same optional-chained read the inline JSX performed; the `\|\| "No email found"` fallback is applied inside the component. |
| `StatusBadge` | `currentRoom={currentRoom} roomStatus={roomStatus} paired={paired}` — the three state values the inline ternaries read; all branch logic moved with the markup, so the chip is a pure function of these props. |
| `ChessClockPanel` | `clockState={clockState} clockMinutesInput={clockMinutesInput} gameEnded={gameEnded} currentRoom={currentRoom} userUid={user?.uid} defaultClockMs={DEFAULT_CLOCK_MS} formatClock={formatClock}` (data) plus four callbacks: `onMinutesChange={(e) => setClockMinutesInput(e.target.value)}`, `onSet={setClockFromInputSynced}`, `onStartPause={handleClockStartPause}`, and `onReset={() => {…}}` — the reset arrow (early-returns, `setClockState(null)`, `setClockStartedByUid("")`, `setClockMinutesInput("40")`, `updateGround()`) is unchanged and still lives in `play.jsx`. The `disabled` expressions moved with the markup and read only the data props. `formatClock` is imported from `src/utils/playClock.js` (phase C5) and `DEFAULT_CLOCK_MS` from `src/constants/playConstants.js` (phase C1); both are passed into the component as the `formatClock` / `defaultClockMs` props. |
| `BoardSizeSlider` | `boardSize={boardSize}` (data) and `onSizeChange={(e) => setBoardSize(Number(e.target.value))}` — the same arrow the inline `onChange` used, still declared in `play.jsx`; `setBoardSize` is never passed down. The component returns a Fragment, so `.board-wrapper` still has the same children in the same order. `boardSize` is *also* read directly by `play.jsx` for the board-canvas `width`/`height` and by the `boardSize` redraw effect — the extraction does not change either reader. |
| `BoardControls` | `undoLocked={undoLocked} showSettings={showSettings} showGuides={showGuides} editorMode={editorMode} gameEnded={gameEnded}` (data) plus eight callbacks: `onUndo={handleUndo}`, `onRedo={handleRedo}`, `onFlip={handleFlip}`, `onReset={handleReset}`, `onClear={handleClear}` (the five named handlers, passed by reference and otherwise unchanged), `onToggleSettings={() => setShowSettings((v) => !v)}`, `onGuidesChange={(e) => setShowGuides(e.target.checked)}` and `onToggleEditorMode={() => { if (gameEnded) return; setEditorMode((v) => !v); }}` — the three arrows are unchanged and still declared in `play.jsx`; no setter is passed down. Only display branches moved with the markup: `disabled={undoLocked}` + the `title` ternary on `Undo`, `disabled={gameEnded}` on the `Editor Mode` button, the `showGuides ? "On" : "Off"` / `editorMode ? "On" : "Off"` labels and the `{showSettings && …}` popover guard. `showGuides`, `editorMode`, `gameEnded` and `undoLocked` keep all their other readers in `play.jsx` (board-canvas class, palettes, redraw effects, ref mirrors) untouched. |
| `EditorPaletteSet` | Rendered twice, each inside its own unchanged `{editorMode && (…)}` guard: `<EditorPaletteSet color="black" …/>` between `BoardControls` and the board container, `<EditorPaletteSet color="white" …/>` after the `noLegalMoves` warning. Both calls pass `editorPiece={editorPiece}` (data) plus two callbacks: `onSelectPiece={(code) => setEditorPiece(code)}` and `onDragStartPiece={(code) => { editorDragPieceRef.current = code; }}`. These replace the per-button `() => setEditorPiece(p.code)` / `() => setEditorPiece("x")` and `() => { editorDragPieceRef.current = p.code; }` / `= "x"` arrows; the code that was hard-coded per button is now the callback argument, so the same setter call and the same ref write happen with the same value. Neither `setEditorPiece` nor `editorDragPieceRef` is passed down. `editorDragPieceRef` keeps its only other reader, `handleBoardDrop` (`data \|\| editorDragPieceRef.current`), and   `editorMode` keeps every other reader (`updateGround`, `initBoard`, board-canvas `onDragOver`, the `noLegalMoves` guard, `editorModeRef` mirror, redraw and clock-tick effects). The colour-specific bits that moved with the markup are the piece list (`bP`…`bK` / `wP`…`wK`, now module-level `EDITOR_PIECES`) and the `marginBottom: 8` vs `marginTop: 8` wrapper style. |
| `BoardCanvas` | Rendered as a single `.board-wrapper` child at the board container's original position: `<BoardCanvas boardRef={boardRef} showGuides={showGuides} boardSize={boardSize} editorMode={editorMode} noLegalMoves={noLegalMoves} onDrop={handleBoardDrop} />`. The component returns a **Fragment**, so the board `<div>` and the conditional `noLegalMoves` warning stay as two separate children of `.board-wrapper`. `boardRef` is the Chessground mount target, passed in as a plain prop and attached via `ref={boardRef}` — no `forwardRef`, no new ref — so `initBoard` / `handleBoardDrop` keep reading the same node. `onDrop` is the original `handleBoardDrop` (passed straight through); `onDragOver` is the original arrow that early-returns unless `editorMode`. `showGuides`, `boardSize`, `editorMode` and `noLegalMoves` are values only. |
| `MoveList` | Rendered as the last `.board-wrapper` child (after the board canvas): `<MoveList boardSize={boardSize} moveHistory={moveHistory} selectedMoveIndex={selectedMoveIndex} gameEnded={gameEnded} onSelectMove={handleNotationSelect} />`. The component renders the scrollable outer `<div>` and, per move, a `<span>` (move number when `idx % 2 === 0`) wrapping a `<button type="button">` whose `background`/`cursor`/`opacity` branch on `selectedMoveIndex === idx` and `gameEnded` (disabled + `not-allowed` until `gameEnded`). The empty state renders the literal `—` (em dash). `onSelectMove` is `handleNotationSelect` (passed by reference, unchanged) — the `onClick` arrow `() => handleNotationSelect(idx)` is replaced by `() => onSelectMove(idx)`, the same call with the same `idx`. `boardSize`, `moveHistory`, `selectedMoveIndex` and `gameEnded` are values only. |
| `PositionsCard` | Rendered as the **first** `.play-options` child, at the card's original position: `<PositionsCard selectedPositionIndex={selectedPositionIndex} positionsList={positionsList} onSelectPosition={(e) => {…}} />`. `onSelectPosition` is the original inline `onChange` arrow — `const idx = Number(e.target.value); setSelectedPositionIndex(idx); if (idx >= 0) loadPosition(idx);` — unchanged and still declared in `play.jsx`; the component hands it straight to the `<select>`'s `onChange`, so a fresh arrow is still created per render exactly as before. Neither `setSelectedPositionIndex` nor `loadPosition` is passed down, so `loadPosition`'s `chess.load` → `resetPositionPlayState` → `updateNotation` → `updateGround` → `pushLive` → `triggerAiMoveSoon` → `setFenInput` → `setSelectedPositionIndex` chain is untouched, and the sentinel (`value={-1}`) still skips it via `idx >= 0`. `selectedPositionIndex` and `positionsList` are values only; `selectedPositionIndex` keeps its other writer (`resetPositionPlayState`, reached from `handleReset`/`loadPosition`/room sync) and `positionsList` keeps its other reader (`loadPosition`). The card owns the page's **first** `<select>`, so the `select` `nth(2)` = AI colour / `nth(3)` = AI level contract in `tests/helpers.js` depends on it staying the first child of `.play-options`. |
| `PlayOnlineCard` | Rendered as the **second** `.play-options` child, at the card's original position, with five data props (`onlineUsers`, `selectedPlayers`, `playOnlineMode`, `liveGames`, `incomingChallenges`), the `emailToName={emailToName}` helper and five callbacks: `onTogglePlayer={(uid) => togglePlayerSelect(uid)}` (replaces the per-row `() => togglePlayerSelect(u.uid)`; the uid is now the callback argument, so the same call happens with the same value), `onInviteSelected={openInviteSetup}` (passed **by reference**, unchanged — it still runs `getInviteTarget()` and alerts when the selection is not exactly one other player), `onClearSelection={() => setSelectedPlayers(new Set())}`, `onModeChange={(e) => setPlayOnlineMode(e.target.value)}` and `onSpectate={() => spectateGame(playOnlineMode.split(":")[1])}` — the **whole** original arrow, so the room-id derivation and the Firebase call both stay in `play.jsx`. No setter and no ref is passed down. `emailToName` is supplied as a prop (same pattern as `formatClock` → `ChessClockPanel`); since phase C6 it is imported by `play.jsx` from `../utils/playFormat.js` rather than declared there, and it keeps its other caller, the Invite Setup modal (`emailToName(onlineUsers.find(...)?.email ...)`). The render-only branches that moved with the markup are `onlineUsers.length === 0`, `selectedPlayers.has(u.uid)` / `.size > 0`, `liveGames.length === 0`, the `(g.participants \|\| []).map(...)` / `names.length > 0` option label, `playOnlineMode.startsWith("room:")` and `incomingChallenges.length > 0`. Every state value keeps all of its other readers/writers in `play.jsx` (presence + profiles listeners, the liveGames listener, the challenges-inbox listener, the challenge-prompt effect, `getInviteTarget`, `confirmInviteSetup`). The card owns the page's **second** `<select>`, so the `select` `nth(2)` = AI colour / `nth(3)` = AI level contract in `tests/helpers.js` depends on it staying the second child of `.play-options` with exactly one `<select>`. |
| `AiCard` | Rendered as the **third and last** `.play-options` child, at the card's original position, with nine data props (`aiHumanColor`, `aiLevel`, `levelOptions`, `aiMode`, `currentRoom`, `voiceStatusText`, `voiceCallState`, `voiceIncomingCaller`, `voiceMicEnabled`), the `getAiTurnStatus={getAiTurnStatus}` helper and eight callbacks. `getAiTurnStatus` is passed **by reference** and invoked inside its original `{aiMode === "vs" && !currentRoom && �}` guard � it is NOT pre-evaluated into a value prop, which would change *when* it runs; it still closes over `play.jsx`'s `aiMode`, `currentRoom`, `chessRef` and `aiHumanColor` and still runs in the same render pass (same pattern as `formatClock` ? `ChessClockPanel`). The callbacks are: `onColorChange={(e) => { aiSettingsTouchedRef.current = true; setAiHumanColor(e.target.value); }}` and `onLevelChange={(e) => { aiSettingsTouchedRef.current = true; setAiLevel(Number(e.target.value)); }}` (the whole original `onChange` arrows, including the ref write, handed straight to each `<select>`), `onToggleAi={() => {�}}` � the **whole** original Start/Stop arrow: `setEditorMode(false)`, `setCurrentRoom(null)`, `currentRoomRef.current = null`, `setIsParticipant(false)`, `setPaired(false)`, `setSpectating(false)`, `setUserRoomId(null)`, `setGameEnded(false)`, `setClockState(null)`, `setClockStartedByUid("")` and then either `setAiMode("vs")` + `triggerAiMoveSoon()` or `stopEngine()` + `setAiMode("none")` � plus `onAcceptVoice={acceptRoomVoiceCall}`, `onRejectVoice={rejectRoomVoiceCall}`, `onStartVoice={startRoomVoiceCall}` and `onToggleMic={toggleVoiceMic}` (passed **by reference**, unchanged) and `onEndVoice={() => endRoomVoiceCall({ notifyRoom: true })}` (the whole arrow, so the `notifyRoom` payload stays in `play.jsx`). No setter, no ref (`aiSettingsTouchedRef`, `currentRoomRef`, `engineRef`, `aiMoveTimerRef`) and no engine or WebRTC call is passed down. The render-only branches that moved with the markup are `aiMode !== "vs" ? "Start" : "Stop"`, `aiMode === "vs" && !currentRoom`, the `voiceCallState === "incoming"` ternary, the two `idle`/`error` and `calling`/`connecting`/`connected` guards, `voiceMicEnabled ? "Mute Mic" : "Unmute Mic"`, `voiceIncomingCaller || "Opponent"` and `!currentRoom`. Both inline `<svg>` phone glyphs are relocated verbatim rather than deduplicated. Every state value keeps all of its other readers/writers in `play.jsx` (the two AI driver effects, `maybeMakeAiMove`, the session-restore effect that reads `aiSettingsTouchedRef`, the AI room guard, the clock/room resets and the whole voice listener). The card owns the page's **third** and **fourth** `<select>` and its **last** `Start` button, so the `select` `nth(2)`/`nth(3)` and `button:has-text("Start").last()` contracts in `tests/helpers.js` depend on it staying the third child of `.play-options` with exactly two selects in this order; it contributes no `Reset`, so `button:has-text("Reset").last()` is unaffected. |


| `FenLoadRow` | Rendered as a **sibling of `.play-options`** � immediately after the closing `</div>` of `.play-options` and before the `TimeOverModal` (per blueprint �16 render tree: `PlayOptions / FenLoadRow / TimeOverModal / �`) � so it is a direct child of the page root, not nested inside `.play-options`. It receives four props: `fenInput` (the `placeholder="Paste FEN"` `<input>`'s `value`, state), `gameEnded` (the `<input>`'s `readOnly` flag, state) and two callbacks. `onFenChange` is the **whole** original `onChange` arrow � `(e) => setFenInput(e.target.value)` � handed straight to the `<input>` (the `setFenInput` setter stays in `play.jsx`), and `onLoadFen` is `handleLoadFen` passed **by reference**, unchanged (so it still closes over `play.jsx`'s `chessRef`, `fenInput`, `redoRef`, `aiMode`, `resetPositionPlayState`, `updateNotation`, `updateGround`, `pushLive` and `triggerAiMoveSoon`). No setter, no ref (`chessRef`, `redoRef`, `aiMoveTimerRef`) and no engine or board call is passed down; `fenInput` and `gameEnded` are pure data. The component returns the single outer centered `<div>` (no Fragment), so the page's direct-child order (and the `select` `nth(2)`/`nth(3)` and `button:has-text("Start"/"Reset").last()` contracts in `tests/helpers.js`) is unaffected � it owns the page's only `Paste FEN` `<input>` and only `Load FEN` `<button>`, neither of which is a `Start`/`Reset`. |
| `TimeOverModal` | Rendered as a **direct child of the page root**, after `FenLoadRow` and before the Invite Setup modal, still behind its **unchanged** call-site guard: `{clockState && clockState.status === "ended" && (<TimeOverModal � />)}`. It receives three props. `activeColor={clockState.activeColor}` is the only field the markup reads (the whole `clockState` object stays in `play.jsx`, together with the clock-tick effect, the `clockResult` transaction and every other `setClockState` writer). `onDismiss={() => setClockState(null)}` and `onOk={() => setClockState(null)}` are the **two original, separate** arrows � the backdrop's and the OK button's � kept as two distinct call sites rather than merged into one `onClose`, so each element still receives its own arrow exactly as before; `setClockState` itself is never passed down. The card's `onClick={(e) => e.stopPropagation()}` click-outside guard is pure DOM and moved with the markup, so clicking inside the dialog still does nothing and clicking the backdrop still clears `clockState`. Because the guard did not move, the modal's mount/unmount timing, the `clockState` re-render triggers and the 42-effect order are all untouched. The modal contributes no `<select>` and exactly one `<button>` (`OK`), so the `select` `nth(2)`/`nth(3)` and `button:has-text("Start"/"Reset").last()` contracts in `tests/helpers.js` hold in both the open and the closed state � note the string `Reset` appears in the dialog only inside the non-button `Board locked until Reset.` line. |
| `InviteSetupModal` | Rendered as a **direct child of the page root**, after `TimeOverModal` and before the Incoming invite modal, still behind its **unchanged** call-site guard: `{showInviteSetup && (<InviteSetupModal � />)}`. It receives eleven props. `inviteTargetName={emailToName(onlineUsers.find((p) => p.uid === inviteSetupTargetUid)?.email || inviteSetupTargetUid)}` is the invitee display name, computed in `play.jsx` (the `emailToName` helper is imported from `src/utils/playFormat.js` since phase C6; the expression itself stays at this call site); `inviteSetupColor` / `inviteSetupClockMode` / `inviteSetupMinutes` / `inviteSetupError` / `inviteSetupSubmitting` are data (the five `inviteSetup*` state values stay in `play.jsx`, together with `openInviteSetup`, `closeInviteSetup` and `confirmInviteSetup`). `onColorChange={(e) => setInviteSetupColor(e.target.value)}`, `onClockModeChange={(e) => setInviteSetupClockMode(e.target.value)}` and `onMinutesChange={(e) => setInviteSetupMinutes(e.target.value)}` are the **original** `onChange` arrows, handed straight to the `<select>`/`<input>` (the `setInviteSetup*` setters stay in `play.jsx`); `onCancel={closeInviteSetup}` (the backdrop and the `Cancel` button � `closeInviteSetup` early-returns while `inviteSetupSubmitting`) and `onSubmit={confirmInviteSetup}` (the `Send Invite` button, which runs the `sendChallenge` / room-creation chain). No setter and no ref is passed down; the card's `onClick={(e) => e.stopPropagation()}` click-outside guard is pure DOM and moved with the markup. Because the guard did not move, the modal's mount/unmount timing, the `inviteSetup*` re-render triggers and the 42-effect order are all untouched. The modal contributes no `<select>` to the `tests/helpers.js` `nth(2)`/`nth(3)` contract (those are the AI selects in `AiCard`), so the selector contracts hold in both the open and closed state � its `Cancel` / `Send Invite` buttons are neither `Start` nor `Reset`. |
| `IncomingChallengeModal` | Rendered as a **direct child of the page root**, after `InviteSetupModal` and before the Undo/Redo approval modal, still behind its **unchanged** call-site guard: `{pendingChallengePrompt && (<IncomingChallengeModal � />)}`. It receives seven props. `requesterName={pendingChallengePrompt.requesterName}` and `gameConfig={pendingChallengePrompt.gameConfig}` are the only two fields the markup reads � the whole `pendingChallengePrompt` object and its `setPendingChallengePrompt` setter stay in `play.jsx`; the challenge-prompt loader effect moved to `usePlayChallengePrompt` (phase E17). `userUid={user?.uid}` is the original optional-chained read. `getInviteColorForUser={getInviteColorForUser}` and `getInviteTimeLabel={getInviteTimeLabel}` are passed **by reference** (both helpers moved to `src/utils/playFormat.js` in phase C6 and are imported by `play.jsx`) and are invoked **inside** the original `{gameConfig ? (�) : "�"}` ternary � they are deliberately NOT pre-evaluated into value props, which would run them even when `gameConfig` is falsy (same reasoning as `getAiTurnStatus` ? `AiCard`). `onApprove={handleApproveChallengePrompt}` and `onReject={handleRejectChallengePrompt}` are the two async handlers, passed by reference and otherwise unchanged, so `setPendingChallengePrompt(null)` + `acceptChallenge(id)` / `declineChallenge(id)` still run from `play.jsx`. `onReject` is wired to **both** the backdrop and the `Reject` button because the original JSX used the very same `handleRejectChallengePrompt` reference in both places � clicking outside therefore still *declines* the invite and writes `challenges/{uid}/{id}` (see `BUG-HISTORY.md` D20). The card's `onClick={(e) => e.stopPropagation()}` click-outside guard is pure DOM and moved with the markup. Because the guard did not move, the modal's mount/unmount timing, the `pendingChallengePrompt` re-render triggers and the 42-effect order are all untouched. The modal contributes no `<select>` and two buttons (`Approve`, `Reject`), neither containing the substring `Start` or `Reset`, so every `tests/helpers.js` selector contract holds in both the open and the closed state. |
| `ActionApprovalModal` | Rendered as a **direct child of the page root**, after `IncomingChallengeModal` and before the promotion modal, still behind its **unchanged** call-site guard: `{pendingActionPrompt && (<ActionApprovalModal � />)}`. It receives four props. `requesterName={pendingActionPrompt.requesterName}` and `type={pendingActionPrompt.type}` are the only two fields the markup reads � the whole `pendingActionPrompt` object (`roomId`, `requesterUid`, `signature` included), its `setPendingActionPrompt` setter, `promptedActionRef`, the `maybePromptApproval`/`maybePerform` pair inside the room-listeners effect and the approval-dismiss effect (moved to `usePlayActionPrompt`, phase E18) all stay in `play.jsx`. `type` is handed down raw and uppercased **inside** the component by the original `{type.toUpperCase()}` expression � it is deliberately NOT pre-uppercased at the call site, which would move that read (and its throw-on-non-string behaviour) out of its current render position; in practice `type` is only ever the literal `"undo"` or `"redo"`, from the two `maybePromptApproval("undo"|"redo")` call sites. `onApprove={handleApprovePendingAction}` and `onReject={handleRejectPendingAction}` are the two handlers, passed by reference and otherwise unchanged, so `approveAction(pendingActionPrompt.roomId, pendingActionPrompt.type, user.uid)` + `setPendingActionPrompt(null)` and `setPendingActionPrompt(null)` + the `undo`-only `await rejectAction(prompt.roomId, prompt.type, user?.uid)` still run from `play.jsx` � the `roomId` never reaches the component. `onReject` is wired to **both** the backdrop and the `Reject` button because the original JSX used the very same `handleRejectPendingAction` reference in both places � clicking outside therefore still *rejects* the request and writes `rooms/{roomId}/requests/undo` (see `BUG-HISTORY.md` D22), and because the handler's `if (prompt.type !== "undo") return;` early-return runs *after* the prompt is cleared, that same backdrop click is destructive for `undo` and local-only for `redo`. The card's `onClick={(e) => e.stopPropagation()}` click-outside guard is pure DOM and moved with the markup. Because the guard did not move, the modal's mount/unmount timing, the `pendingActionPrompt` re-render triggers and the 42-effect order are all untouched. The modal contributes no `<select>` and two buttons (`Approve`, `Reject`), neither containing the substring `Start` or `Reset`, so the `tests/helpers.js` selector contracts hold in both the open and the closed state. The dialog carries no `role`/`aria-modal`/accessible name and no Escape or focus handling (`BUG-HISTORY.md` D23). |
| `PromotionModal` | Rendered as a **direct child of the page root**, rendered **last** (after `ActionApprovalModal`), still behind its **unchanged** call-site guard: `{promotionRequest && (<PromotionModal � />)}` (blueprint �6.18). It receives only two props � `onDismiss` and `onSelectPiece` � and **no field of `promotionRequest`** is passed down, because the markup itself reads none: the only reads of `promotionRequest` in `play.jsx` are `.orig`/`.dest` inside the button handler plus three truthiness checks (`maybeMakeAiMove`'s `if (promotionRequest) return;` guard and the two AI effect dependency lists). The whole `promotionRequest` object, its `setPromotionRequest` setter, the `color` field that `handlePlayerMove` still computes and stores, and the entire promotion flow (`handlePlayerMove` ? `applyMove`, `updateGround`) all stay in `play.jsx`. The call site wires `onDismiss={() => setPromotionRequest(null)}` and `onSelectPiece={(p) => { applyMove(promotionRequest.orig, promotionRequest.dest, p); setPromotionRequest(null); }}` � verbatim the two arrows from the original inline JSX, so the distinct behaviors are preserved: the backdrop arrow only clears the request and does **not** apply the move (abandons it; `BUG-HISTORY.md` D25), while each piece button arrow applies the move first and then clears the request (`applyMove` ends in `updateGround()`). The `["q","r","b","n"]` array literal and its `Queen`/`Rook`/`Bishop`/`Knight` labels are relocated verbatim inside the component; the `onClick={(e) => e.stopPropagation()}` click-outside guard is pure DOM and moved with the markup. The backdrop is a flat `rgba(0,0,0,0.35)` scrim at `z-index: 9999` (topmost of the five Play modals � above ActionApproval/InviteSetup 9998, IncomingChallenge 9997 and TimeOver 9996) and uses a white `#fff` card, unlike the radial-gradient dialogs; this is intentional and byte-identical to the original. Because the `{promotionRequest && �}` guard did not move, the picker's mount/unmount timing, the `promotionRequest` re-render triggers and the 42-effect order are untouched. The component contributes no `<select>` and four buttons (`Queen`/`Rook`/`Bishop`/`Knight`), none containing `Start` or `Reset`, so the `tests/helpers.js` selector contracts hold in both the open and the closed state. The picker carries no `role`/`aria-modal`/accessible name and no Escape or focus handling (`BUG-HISTORY.md` D24); `color` is dead state (`BUG-HISTORY.md` D26); online promotion is forced to a queen via the room branch of `handlePlayerMove` and never reaches this component (`BUG-HISTORY.md` D27). | `requesterName={pendingActionPrompt.requesterName}` and `type={pendingActionPrompt.type}` are the only two fields the markup reads � the whole `pendingActionPrompt` object (`roomId`, `requesterUid`, `signature` included), its `setPendingActionPrompt` setter, `promptedActionRef`, the `maybePromptApproval`/`maybePerform` pair inside the room-listeners effect and the approval-dismiss effect (moved to `usePlayActionPrompt`, phase E18) all stay in `play.jsx`. `type` is handed down raw and uppercased **inside** the component by the original `{type.toUpperCase()}` expression � it is deliberately NOT pre-uppercased at the call site, which would move that read (and its throw-on-non-string behaviour) out of its current render position; in practice `type` is only ever the literal `"undo"` or `"redo"`, from the two `maybePromptApproval("undo"|"redo")` call sites. `onApprove={handleApprovePendingAction}` and `onReject={handleRejectPendingAction}` are the two handlers, passed by reference and otherwise unchanged, so `approveAction(pendingActionPrompt.roomId, pendingActionPrompt.type, user.uid)` + `setPendingActionPrompt(null)` and `setPendingActionPrompt(null)` + the `undo`-only `await rejectAction(prompt.roomId, prompt.type, user?.uid)` still run from `play.jsx` � the `roomId` never reaches the component. `onReject` is wired to **both** the backdrop and the `Reject` button because the original JSX used the very same `handleRejectPendingAction` reference in both places � clicking outside therefore still *rejects* the request and writes `rooms/{roomId}/requests/undo` (see `BUG-HISTORY.md` D22), and because the handler's `if (prompt.type !== "undo") return;` early-return runs *after* the prompt is cleared, that same backdrop click is destructive for `undo` and local-only for `redo`. The card's `onClick={(e) => e.stopPropagation()}` click-outside guard is pure DOM and moved with the markup. Because the guard did not move, the modal's mount/unmount timing, the `pendingActionPrompt` re-render triggers and the 42-effect order are all untouched. The modal contributes no `<select>` and two buttons (`Approve`, `Reject`), neither containing the substring `Start` or `Reset`, so the `tests/helpers.js` selector contracts hold in both the open and the closed state. The dialog carries no `role`/`aria-modal`/accessible name and no Escape or focus handling (`BUG-HISTORY.md` D23). |

## Firebase paths used (direct `ref(db, ...)`)

| Path | Owning symbol (in `src/pages/play.jsx` unless noted) |
|---|---|
| `presence/{uid}` | `startPresence` (`src/services/playPresenceService.js`, SVC2) — the write, the 15 s heartbeat and the `onDisconnect` registration; called from the `usePlayPresence` presence effect (E10) |
| `presence` | `listenOnlineUsers` (`src/services/playPresenceService.js`, SVC2); called from the `usePlayPresence` presence-list effect (E10) |
| `profiles` | `listenProfiles` (`src/services/playPresenceService.js`, SVC2); called from the `usePlayPresence` profiles effect (E10) |
| `profiles/{uid}/email` | `startPresence`'s email-backfill lookup (`src/services/playPresenceService.js`, SVC2); also `resolvePlayerDisplayName` in `play.jsx` |
| *(live rooms, via `getLiveRooms`)* | `loadLiveGames` (`src/services/playPresenceService.js`, SVC2); called from the `usePlayLiveGames` live-games effect (E12) |
| `challenges/{targetUid}/{fromUid}` | `sendChallenge` |
| `challenges/{uid}` | challenges-inbox listener effect (now in `usePlayChallenges`, E11); `acceptChallenge`, `declineChallenge` |
| `rooms` (full tree) | auto-attach rooms listener effect |
| `rooms/{id}/{meta,status,gameConfig,participants,spectators,board,history,requests,clockState,clockResult,voiceCall}` | room-listeners effect (`boardR`, `statusR`, `gameConfigR`, `partR`, `reqR`, `metaR`, `histR`, `clockStateR`, `clockResultR`) + `createSharedInviteRoom`, Admin match join service (`adminMatchService`), voice helpers |
| `rooms/{id}/gameConfig` | `setClockFromInputSynced` (`src/services/playClockService.js`, SVC3) — the `runTransaction` that locks the config on Set; called from the still-in-`play.jsx` Set handler wrapper |
| `rooms/{id}/clockState` | `setClockFromInputSynced` for standard room clock setup; Admin match `advanceRoomClock` starts the stored ready clock after its first accepted move, then tracks server-timestamped turns |
| `rooms/{id}/meta/matchSeats` | Admin-match-only `joinAdminMatchSeat` (`src/services/adminMatchService.js`) claims the requested side; it updates `participants` and activates the room when both distinct seats are claimed |
| `rooms/{id}/clockResult` | `recordClockResult` (`src/services/playClockService.js`, SVC3) — the flag-fall `runTransaction` on time expiry; called from the still-in-`play.jsx` E36 clock-tick effect. Also cleared to `null` by `setClockFromInputSynced` and by `handleReset`. |
| `rooms/{id}/voiceCall` (+ `…/voiceCall/{callerCandidates,calleeCandidates}`) | `get`/`set`/`update`/`onValue` orchestration lives in `src/services/playVoiceService.js` (SVC4): `startRoomVoiceCall` writes the offer + clears candidates, `acceptRoomVoiceCall` writes the answer, `endRoomVoiceCall`/`rejectRoomVoiceCall` clear the node, `bindVoiceAnswer`/`bindRemoteVoiceCandidates` attach the ICE/SDP `onValue` listeners (funneled through `voiceUnsubsRef`), and `listenVoiceCall` is the E39 voice-call listener effect body (still called from `play.jsx`). All writes read `user?.uid` and `currentRoomRef.current` passed in via `ctx`; `off`-equivalent `unsub()` cleanup preserved byte-for-byte. |
| `userRooms/{uid}` | invite-join effect (`joinFromLink`, entered via `getPlayJoinParams` from `src/utils/playUrl.js`); userRooms listener effect |
| `liveBoards/{uid}` | `pushLive`; the `updateLiveBoard("student","play")` mark effect |
| `undoLocks/{uid}` | `listenUndoLock` subscription effect |
| `.info/serverTimeOffset` | server-time-offset listener effect |

## Presence hooks (phase SVC2)

`src/services/playPresenceService.js` owns the Firebase orchestration of the four
presence-family effects; `play.jsx` still owns the effects themselves. The contract is
"call, and return what you get back":

| Effect (presence rows moved to `usePlayPresence` in E10; live-games moved to `usePlayLiveGames` in E12; auto-attach moved to `usePlayAutoAttach` in E13) | Deps | Call | Cleanup |
|---|---|---|---|
| presence write + heartbeat (in `usePlayPresence`, E10) | `[user?.uid, user?.email]` | `return startPresence(user.uid, user.email, setPresenceStatus);` after the unchanged `if (!user?.uid) return;` guard | the service **returns** the original closure (`cancelled = true`, `clearInterval(hb)`, offline `update(presenceRef, …)`) |
| presence-list listener (in `usePlayPresence`, E10) | `[user, profilesMap]` | `return listenOnlineUsers(profilesMap, setOnlineUsers);` | returns the original `try { off(presenceRef) } catch {}` + `unsub()` |
| profiles listener (in `usePlayPresence`, E10) | `[]` | `return listenProfiles(setProfilesMap);` | returns the original `try { off(profilesRef) } catch {}` + `unsub()` |
| live-games fetch (in `usePlayLiveGames`, E12) | `[]` | `loadLiveGames(setLiveGames);` — the promise is deliberately **not** returned, matching the original statement-bodied effect | none (one-shot `getLiveRooms()`, no listener) |
| auto-attach to latest room (in `usePlayAutoAttach`, E29) | `[user?.uid, currentRoom, spectating, userRoomId, aiMode]` | inline `onValue(ref(db, "rooms"), …)` filter (active + participant + within `ROOM_AUTO_ATTACH_MAX_AGE_MS`) → `setCurrentRoom`/`setIsParticipant`/`setSpectating` | `if (typeof unsub === "function") unsub();` |
| explicit user-room mapping (in `usePlayAutoAttach`, E30) | `[user?.uid, currentRoom, spectating, aiMode]` | inline `onValue(ref(db, \`userRooms/${user.uid}\`), …)` + `get(ref(db, \`rooms/${roomId}\`))` → `setUserRoomId`/`setCurrentRoom`/room context | `if (typeof unsub === "function") unsub();` |
| room listeners (in `usePlayRoomListeners`, E31) | `[currentRoom, user?.uid, aiMode]` | inline 8× `onValue` on `board`/`status`/`gameConfig`/`participants`/`requests`/`meta`/`history`/`clockState` (hydrate on mount via `hydrateRoomBoardFromServer`) — incl. `maybePromptApproval`/`maybePerform` async helpers and the per-ref cleanup | 8× `if (typeof unsubX === "function") unsubX();` |
| serverTimeOffset (in `usePlayRoomListeners`, E32) | `[currentRoom, user?.uid]` | inline `onValue(ref(db, ".info/serverTimeOffset"), …)` → `clockServerOffsetRef.current = Number(snap.val() || 0)` | `try { unsub(); } catch {}` |
| AI move driver (in `usePlayAiDrivers`, E34) | `[notation, aiMode, aiHumanColor, aiLevel, promotionRequest, currentRoom]` | `maybeMakeAiMove();` (return value ignored) | none (statement-bodied effect) |
| AI poll interval (in `usePlayAiDrivers`, E35) | `[aiMode, currentRoom, aiHumanColor, aiLevel, promotionRequest]` | `if (aiMode === "none") return; if (currentRoom) return; setInterval(() => maybeMakeAiMove(), 350);` | `clearInterval(tick)` |
| clock tick (in `usePlayClockTick`, E36) | `[clockState, editorMode, gameEnded, currentRoom, user?.uid]` | gated on `clockState.status === "running"` / `!editorMode` / `!gameEnded` / `currentRoom`; `setInterval(() => { … setClockState(prev => … recordClockResult(…) on flag-fall …) }, 100)` | `clearInterval(tick)` |
| challenge-prompt loader (in `usePlayChallengePrompt`, E37) | `[incomingChallenges, profilesMap]` | when `incomingChallenges.length === 0` → `setPendingChallengePrompt(null)`; else `loadInviteDetails()` reads `incomingChallenges[0]`'s `fromEmail`/`profilesMap[from]`/`from` for `requesterName` and `get(ref(db, \`rooms/${ch.roomId}/gameConfig\`))` for `gameConfig`, then `setPendingChallengePrompt({ id, requesterName, gameConfig })`; a `cancelled` guard prevents the async write after unmount/dep-change | `cancelled = true` |
| action-prompt dismiss (in `usePlayActionPrompt`, E38) | `[roomRequests, pendingActionPrompt, user?.uid]` | if `!pendingActionPrompt` → return; `req = roomRequests?.[pendingActionPrompt.type]`; if `!req` → `setPendingActionPrompt(null)` and return; if `!user?.uid` → return; if `req.approvals?.[user.uid]` → `setPendingActionPrompt(null)` | none (statement-bodied effect) |
| voice-call listener (in `usePlayVoiceListener`, E39) | `[currentRoom, user?.uid, aiMode, roomParticipants, profilesMap, voiceCallState]` | `return listenVoiceCall(voiceCtx());` (the service returns its own unsubscribe, used directly as the effect cleanup) | the service-provided `unsub` returned by `listenVoiceCall` |
| voice peer cleanup (in `usePlayVoiceListener`, E40) | `[]` | `return () => { cleanupVoicePeer(); }` (unmount-only peer teardown) | `cleanupVoicePeer()` |
| undo-lock mirror (in `usePlayUndoLock`, E41) | `[undoLocked]` | `undoLockedRef.current = undoLocked;` (keeps the ref mirror in sync with state) | none (statement-bodied effect) |
| undo-lock listener (in `usePlayUndoLock`, E42) | `[user?.uid]` | if `!user?.uid` → `setUndoLocked(false)` + `undoLockedRef.current = false` and return early; else `const unsub = listenUndoLock(user.uid, (locked) => { const next = locked === true; undoLockedRef.current = next; setUndoLocked(next); })`; cleanup `try { unsub?.(); } catch {}` | `unsub?.()` |

Notes for anyone changing this:

- The service takes **plain values** (`uid`, `userEmail`, `profilesMap`), not refs — unlike
  `playRoomPerm` (C7) and `playEngineService` (SVC1). That is faithful, not a shortcut: the
  original effect bodies also read the render-closure values captured by the run that created
  the subscription, and every one of those values is in its effect's dep list, so a change
  re-runs the effect and re-passes the new value. Do **not** "improve" this into a ref read —
  it would change when `profilesMap` is observed.
- `setPresenceStatus` is passed as `onStatus`. It is a write-only churn state (`BUG-HISTORY.md`
  D3): nothing reads it, but the re-renders it causes are preserved behavior.
- The `off(presenceRef)` / `off(profilesRef)` calls detach **all** listeners on those whole
  paths, including any registered by another mounted page — see the cleanup hazard in
  `EVENT-FLOW.md`. SVC2 relocated that hazard verbatim; it is not fixed.
- **Page render relocated to `PlayLayout` (F1).** `play.jsx` no longer imports the 18 presentational
  components or contains the inline JSX tree; it calls the effect-free + effect-owning hooks in §4
  order and returns `<PlayLayout {...all view props} />`. `src/components/play/PlayLayout.jsx` is a
  pure pass-through (no logic, no state, no effects) that forwards every value/callback to the 18
  components exactly as the original `Play()` return did — verified whitespace-identical, so the DOM,
  `className`, inline `style`, `data-testid`, `title`, element ordering and modal z-index stacking are
  unchanged (`tests/helpers.js` contract preserved).

## Engine hooks

### Current local Play-with-AI path

- Play Levels 3-10 use the dedicated `playOpeningAdapter.js` Stockfish consumer for the first five moves made by the AI side. `playOpeningConfig.js` sets Skill Level to the selected Play level and applies the exact depth/time caps: L3 1/50 ms, L4 1/100 ms, L5 2/100 ms, L6 3/200 ms, L7 4/300 ms, L8 10/1000 ms, L9 15/1500 ms, L10 20/2000 ms. It does not query the local opening book; its lookup code and builder have been removed.
- Levels 0-2 use `createPlayWithAiAdapter()` / Maia throughout. After the AI's fifth move, Levels 3-10 resume Maia at their configured Elo and temperature. If the Stockfish worker fails to initialize or return a move, Maia is used as fallback and the failed engine is not retried during the same AI session.
- The existing side/turn/FEN checks and `applyMove` path remain responsible for applying moves. `AI_BOARD_MIN_DELAY_MS` remains the minimum visible move delay. The first-move a-/h-pawn restriction remains in place.
- `stopAi` cancels pending work and disposes both workers on stop, reset, level/color/room changes, game end, and unmount. The Maia model remains local under `public/models/` and uses the Cache API where available.
- Opening Stockfish commands use the existing `window.__engineLogs` entry shape and a `play-opening#` worker ID. Maia moves use its own worker and do not emit UCI commands.
Admin, Tactics, and Play training continue to use their existing Stockfish consumers below.

- `src/services/playEngineService.js` retains the former Play Stockfish worker functions and
  `window.__engineLogs` instrumentation, but `src/pages/play.jsx` no longer imports or calls
  that service for Play with AI.
- Active Stockfish consumers use the shared factory or consumer wrappers listed in
  `engine/UCI-PROTOCOL.md`: Admin, Tactics, Play training, and Play opening turns. Maia handles
  the remaining Play-with-AI turns.
- The `window.__engineLogs` entry shape remains `{ type, workerId, line, timestamp }`; Maia does
  not write into that legacy Stockfish buffer.

## Clock service (phase SVC3)

`src/services/playClockService.js` owns the Firebase write/transaction side of the Play clock;
`play.jsx` still owns the handler wrappers, the `clockState`/`clockStartedByUid` state and the
E36 clock-tick effect. The contract is "forward the render-closure values, call":

| Symbol (service) | Called from `play.jsx` | Notes |
|---|---|---|
| `setClockFromInputSynced(ctx)` | the `onSet` wrapper (`setClockFromInputSynced`) bound to `clockState`, `currentRoom`, `user`, `setClockState`, `setClockStartedByUid`, `setGameEnded`, `clockServerOffsetRef` | the original `setClockFromInput` + `setClockFromInputSynced` pair, relocated byte-for-byte; applies locally (`status: "ready"`) when not in a room, else runs the `gameConfig` `runTransaction` + the `clockState`/`clockResult` writes |
| `handleClockStartPause(ctx)` | the `onStartPause` wrapper (`handleClockStartPause`) bound to `clockState`, `gameEnded`, `currentRoom`, `user`, `chessRef`, `setClockState`, `setClockStartedByUid` | the original `handleClockStartPause`, relocated byte-for-byte; calls `startRoomClock(...)` and rolls back to `status: "ready"` on failure |
| `recordClockResult(roomId, uid, winnerColor)` | the E36 clock-tick effect, in place of the two inline `runTransaction` blocks | the idempotent flag-fall transaction (`current \|\| {...}`), payload byte-identical |

Notes for anyone changing this:

- The service takes **plain values + refs + setters**, not React — same pattern as `playEngineService`
  (SVC1). The state/setters are bound at call time by the `play.jsx` wrappers, so the captured
  values are the same render's values the original closures held.
- `setClockState` / `setClockStartedByUid` / `setGameEnded` are React `useState` setters forwarded
  in; the service performs no `useState` of its own.
- Preserved defects: D6 (Reset hardcodes `setClockMinutesInput("40")`) lives in the `onReset` arrow
  in `play.jsx` and is untouched; D7 (Start enabled but inert outside a room) is preserved —
  `handleClockStartPause` early-returns on `!currentRoom || !user?.uid` yet the button has no
  disabled branch.

## Chessground config

- Constructed in `initBoard`; `movable.color`, `dests`, `drawable.onChange`,
  `events.move/change/dropOff` wired there. `updateGround` is the single recompute
  choke point. The `dests` `Map` itself is produced by `getDests` from
  `../utils/playChess.js` (phase C3) � both `updateGround` branches and the `initBoard`
  config call it with `chessRef.current`; the room branch still substitutes `new Map()`
  when `getRoomMovePermission()` denies the move. Since phase C7 that gate is
  `getRoomMovePermission` in `../utils/playRoomPerm.js`, reached through the zero-argument
  wrapper in `play.jsx`; `updateGround` reads `.allowed` (real map vs `new Map()`) and
  `.color` (`movable.color`, falling back to `"both"`), exactly as before.

## Retention and Board Controls Lock wiring

- `finalizePreviousPlayGameCall` and `saveFinalGameScoresCall` in `src/services/playTrainingService.js` call their authenticated Functions. The server validates local-game lifecycle and delayed-score writes before persisting compact review data.
- `usePlayBoardControlsLock` subscribes to the session-scoped `boardControlsLocks/{uid}` projection and keeps the Board Controls Lock state in sync.

## Related Documents

- README.md
- ARCHITECTURE.md
- FILE-MAP.md
- DATA-FLOW.md
- EVENT-FLOW.md
- ../ARCHITECTURE.md
- firebase/SCHEMA.md
- engine/UCI-PROTOCOL.md
