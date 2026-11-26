Module: Play
Document: Debug Guide
Version: 1.23
Last Updated: 2026-11-25
Last Verified: 2026-11-25
Verified Against: working-tree source at a5a04d048745750261aa543cb3f588f7fa245ffb
Parent SHA (phase SVC5 baseline): 5903768f50287ec7fd22e3ec5e759359f4808c39
Lifecycle: Current
Priority: 3
Related Documents: README.md, FILE-MAP.md, WIRING.md, EVENT-FLOW.md, BUG-HISTORY.md, TRAINING.md, ../CODE-OWNERSHIP.md, ../AI/AI-DEBUGGING.md, engine/UCI-PROTOCOL.md
Owner: Docs System

# Play Debug Guide

> Anchors are `file` + `symbol` for the duration of the refactor
> (`.kilo/plans/play-refactor-plan.md`); `:line` anchors return at phase F2.

## High-risk files / regions

- **Notation resets or starts at move 1 after a reload/FEN sync:** `chess.load(FEN)` clears
  chess.js's internal move history. Check `gameStartFenRef` + `moveHistoryRef` in
  `usePlayBoardCore.updateNotation`, and confirm session restore calls
  `restoreLocalMoveHistory` with the saved starting FEN and move entries. For online rooms,
  `rooms/{id}/history` is authoritative; `usePlayRoomListeners` should update both state and
  `moveHistoryRef`, and an absent snapshot should preserve the last confirmed line. Admin uses
  `liveBoards/{uid}/moveHistory` for local/AI games and the room history listener for online
  games. Offline local/AI snapshots are under `liveBoards/{uid}/savedPlay` and appear in Admin's
  Live Games selector.

- **Opportunity Training:** inspect `src/hooks/play/usePlayTraining.js`,
  `src/services/playTrainingEvaluationService.js`,
  `src/engine/stockfish/consumers/trainingAdapter.js`, and the selected rule under
  `src/utils/opportunityRules/`. Training validates against captured `activeTurn.originalFen`,
  not a transient board preview. Search Accuracy excludes Development and Pawn Spacing;
  Missed excludes only Pawn Spacing. See `TRAINING.md`.
- **Capture classification:** `src/utils/opportunityRules/captureRule.js` considers immediate
  legal replies, including captures on targets other than the student's landing square. Inspect
  `initialCaptureGain`, `opponentBestReply`, `opponentReplyGain`, `immediateMate`, `netSee`, and
  `reason` before changing the rule. This is not a complete engine search.
- **Play Winning Accuracy:** a depth-18 unrestricted search starts at the student's turn using
  the captured original FEN. Choose executes the legal move immediately; it marks an in-flight
  root request as selected so scoring can reuse its result. A non-best move adds a depth-18
  root search restricted to the student's exact canonical UCI; an exact best move skips it. The
  after-move search remains for Decision Making Quality. Verify root FEN, restriction, request
  id, and actual depth before interpreting the result. Incomplete, stale, mismatched, or
  unresolved mate results should be unavailable. Each handshake/search has a 60-second failure
  watchdog (no `go movetime` command). `DM_EVAL_TIMEOUT` plus phase `handshake` means UCI
  readiness did not complete; phase `search` means Stockfish did not return `bestmove` before
  the watchdog. While it runs, the panel reports the latest completed depth for root,
  student-move, or after-move search. Partial-depth results are rejected and an undrained
  worker is terminated.

- **Engine / clock / room sections of `src/pages/play.jsx`** — the engine block
  (`ensureEngine` → `stopEngine` → `requestBestMove`, all three in
  `src/services/playEngineService.js` since phase SVC1, → `maybeMakeAiMove`, still in
  `play.jsx`), the clock-tick effect + the `clockResult` flag-fall transaction (the transaction
  itself moved to `recordClockResult` in `src/services/playClockService.js` in phase SVC3;
  `setClockFromInputSynced` / `handleClockStartPause` also moved there, with thin wrappers left in
  `play.jsx`), and the 8-listener room-listeners effect. Most fragile:
  the 4-sources-of-truth reconciliation lives here.
- `handleReset` — destructive, no confirmation; cancels the room for everyone. Since phase SVC5
  the local half (ref detach, `chess.reset()`, `updateGround`, `stopEngine`, setters) stays in
  `play.jsx` and the Firebase half is `cancelRoom(roomId, uid)` in
  `src/services/playRoomService.js` (the `Promise.all` that writes `status: "cancelled"` +
  `meta/closedAt`/`closedBy`, clears `participants`/`spectators`/`requests`/`clockResult`/
  `voiceCall`, calls `resetRoomClock` and nulls `userRooms/{uid}`). If a Reset "half works",
  check which half.
- **Invites / challenges / spectating misbehaving** — since phase SVC5 the Firebase side lives in
  `src/services/playRoomService.js`: `sendChallenge`, `createSharedInviteRoom`,
  `ensureSharedInviteRoom`, `transitionRoomStatus`, `acceptChallenge`, `declineChallenge`,
  `spectateGame`, `fetchRoomBoard`. `play.jsx` keeps same-name thin wrappers that bind `user`,
  `chessRef`, `currentRoomRef` and the setters, so every call site reads as before; the alerts and
  the best-effort `transitionRoomStatus(...).catch(() => {})` calls moved with the bodies.
- **"Pieces won't move" / "every square is legal"** — the legal-destination `Map` is built by
  `getDests` in `src/utils/playChess.js` (phase C3), but *which* map reaches Chessground is
  decided in `updateGround` (`isGameOver` / `allowFree` / `activeRoom` + `getRoomMovePermission`
  branches) and in `initBoard`. Check the branch first, then the util: `getDests` was relocated
  byte-for-byte and its behaviour is unchanged.
- **"I can't move in a room" (but local play works)** — that is the gate,
  `getRoomMovePermission` in `src/utils/playRoomPerm.js` (phase C7), reached through the
  zero-argument wrapper of the same name in `play.jsx`. It denies in five distinct ways and
  **none of them tells the user anything**: (1) not in `roomParticipants` (`isParticipantRef`)
  or watching as a spectator (`spectatingRef`); (2) `rooms/{id}/gameConfig` has not arrived yet
  (`roomGameConfigLoadedRef`) — a transient deny right after joining; (3) `roomStatus` is not
  exactly `"active"` (`pending`, `closed`, `""`); (4) the config is `locked` but neither
  `whiteUid` nor `blackUid` matches your uid — which also happens when the two are **equal** or
  one is empty, because `getConfiguredPlayerColor` returns `null` there; (5) it is simply not
  your turn. Read the refs, not the state: the gate reads `currentRoomRef`, `isParticipantRef`,
  `spectatingRef`, `roomGameConfigLoadedRef`, `roomStatusRef`, `roomGameConfigRef`,
  `userUidRef` and `chessRef`, all passed in from the wrapper, and it re-reads every `.current`
  on every call. A deny surfaces three ways at once — an empty `dests` map, `movable.color`
  falling back to `"both"`, and `handlePlayerMove`/`syncRoomMove` bouncing the move with a bare
  `updateGround()` snap-back. Do **not** "fix" a deny by loosening the gate: it is client-side
  only and is not what protects the room (`firebase/RULES.md`); the `applyRoomMove` transaction
  is.
- **"The invite link doesn't join the room"** — the link is parsed by `getPlayJoinParams` in
  `src/utils/playUrl.js` (phase C4), but parsing is almost never the fault. It reads
  `window.location.search` first and only falls back to the HashRouter query
  (`#/play?room=…&join=1`) for whichever of `room`/`join` is still empty, and both reads sit in
  bare `catch {}` blocks, so a bad URL yields `{ room: "", join: "" }` silently instead of
  throwing. Check, in order: (1) `join` must be exactly the string `"1"` — `join=true` / `join=0`
  are ignored; (2) `inviteJoinDoneRef` makes the join effect run **once per mount**, so a second
  link opened without a reload does nothing; (3) `joinFromLink` returns silently when the room is
  missing, has `meta.closedAt`, or has a past `meta.expiresAt` — all three are bare returns with
  no user feedback; (4) on success it calls `history.replaceState` to strip the query, so the URL
  no longer showing the params is the *expected* end state, not evidence the parse failed.
- **"A player's name shows as `Unknown` / `A player` / a raw uid"** — the five naming helpers
  live in `src/utils/playFormat.js` (phase C6) and are all total functions with fallback
  returns, so they never throw; a wrong name almost always means the *input* was empty, not
  that the helper is broken. Trace the source, not the helper: `emailToName` returns
  `"Unknown"` only when its argument is falsy (an `onlineUsers` row with no `email`, or an
  `inviteSetupTargetUid` that matched no row); `getPlayerDisplayName` returns `"A player"` only
  for a falsy `uid` and the raw `uid` when neither `roomParticipants` nor `profilesMap` holds an
  email; `getInviteColorForUser` returns `"Unknown"` when the `gameConfig` has no matching
  `whiteUid`/`blackUid`. Note `getPlayerDisplayName` is the one helper that takes state
  explicitly — `(uid, roomParticipants, profilesMap)` — so a stale name means a stale argument
  at the call site (`resolvePlayerDisplayName`), and note that its result is memoised in
  `requesterNameCacheRef`, which is never invalidated: a name resolved before the profile loaded
  stays wrong for the life of the mount. Do **not** "fix" this by consolidating with the
  same-named `emailToName` in `src/utils/studentLabels.js` — that one returns `""`, not
  `"Unknown"`, and is used by Admin/classroom.

## Never-edit list (within Play)

- Module constants (`DEFAULT_FEN`, `AI_TARGET_MOVE_MS` = 2800, `STOCKFISH_MIN/MAX_LEVEL`).
- Suppression-ref logic (`suppressLiveWriteRef`/`suppressChangeRef`/`roomMovePendingRef`).
- `getRoomMovePermission` gating logic (client-only; not security) — now in
  `src/utils/playRoomPerm.js` (phase C7), including the `getConfiguredPlayerColor` it calls,
  which stayed in `src/utils/playFormat.js` (phase C6).
- `describeRtcError` (the WebRTC/`getUserMedia` error → message mapper) — now in
  `src/utils/playVoiceRtc.js` (phase C8); it is a pure direct export with no closure capture,
  so the two call sites (`startRoomVoiceCall`, `acceptRoomVoiceCall`) are unchanged. The voice
  *orchestration* (`createVoicePeerConnection`, `startRoomVoiceCall`, `acceptRoomVoiceCall`,
  `endRoomVoiceCall`, `toggleVoiceMic`, plus the `voicePeerRef` wiring) moved **byte-for-byte**
  to `src/services/playVoiceService.js` (phase SVC4) — `play.jsx` keeps seven thin wrappers plus
  a `voiceCtx()` helper that forwards the render-closure state/refs/setters, and the E39/E40
  effects stay in `play.jsx` (now one/two lines). `VOICE_RTC_CONFIG` is no longer imported by
  `play.jsx` (it moved into the service in SVC4).
- The retained legacy Play Stockfish service (`src/services/playEngineService.js`) and its UCI
  command sequence are not used by the current Play-with-AI route. Maia worker behavior is
  covered by `tests/maia-play.spec.js` and `tests/worker.spec.js`.

## Stale-closure hazards

- `initBoard()` runs once from the `[]` mount effect; Chessground `events` capture the mount
  render's closures. Adding a `useState` read inside a callback reads the mount value.
- `initBoard` → `events.dropOff` guards on a mount-time `editorMode` and never fires.
- `handlePlayerMove`'s `!currentRoom` test always sees `null` (mount capture).

## Dead code / no-ops

- `getDestsBothTurns` (`src/utils/playChess.js` since phase C3; previously module scope of
  `src/pages/play.jsx`) — never called. It is exported but deliberately NOT imported by
  `play.jsx`.
- The `configured` field of the `getRoomMovePermission` result
  (`src/utils/playRoomPerm.js` since phase C7) — computed on all six return paths and read by
  nothing in the repo; the three call sites use only `.allowed` and `.color`
  (`BUG-HISTORY.md` D29). Kept verbatim.
- `fenKey` (`src/utils/playChess.js`) — exported, but its only reader is
  `deriveMoveBetweenFens` inside the same module; `play.jsx` does not import it.
- `src/pages/play.js` — unused module singleton.
- `src/pages/play.css` — orphaned (no importer).
- `removeSpectator` imported in the module import block but never called.

## Desync traps

- **Admin match link stays `Invite pending` / `Disconnected`:** check the browser console for
  `[Admin match join]`. The seat join service logs its Firebase error code and message and leaves
  the URL intact if claiming fails. In RTDB, inspect `rooms/{id}/meta/matchSeats`,
  `rooms/{id}/participants`, and `rooms/{id}/status`: each side needs a distinct UID, both users
  must appear in participants, and the room status should become `active`. The `Online` pill
  indicates a signed-in session; the `Paired` badge depends on both room participants. Board
  snapshots can appear before pairing; move sync begins only once the room is active.

- **Dismissed promotion leaves a pawn stuck on the 8th rank.** Chessground moves the pawn
  optimistically (on `events.move`) *before* `handlePlayerMove` runs, and the promotion picker's
  backdrop handler is just `setPromotionRequest(null)` — it does not re-render the board from
  `chessRef`. So after you open a promotion (drag a pawn to the last rank) and click the backdrop,
  the move list / FEN input / Firebase are unchanged but the board still shows the pawn on the
  promotion square — an impossible position — until the next `updateGround()` (Flip / Undo /
  Reset / a room or admin push / an AI poll). If you see a pawn "floating" on the back rank with an
  empty move list, click Flip to resync. This is current behavior, not a regression
  (`BUG-HISTORY.md` D25). The picker itself is NOT a dialog — no `role`/`aria-modal`/name/Escape
  (D24), `promotionRequest.color` is dead state (D26), and online promotion is silently forced to a
  queen so the picker never opens in a room (D27).

## Test contract

- `window.__engineLogs` (written by `appendEngineLog` in `src/utils/playEngineLog.js` since
  phase C2, capped at `ENGINE_LOG_LIMIT` = 400) is the legacy Stockfish log buffer. Maia tests
  verify that Play with AI does not invoke Stockfish and don't read its entries. Don't change
  its entry shape `{ type, workerId, line, timestamp }`,
  the FIFO `splice` trim, or the companion `window.__engineInstrumentationActive` /
  `window.__engineLogCount` writes. Since phase SVC1 the 9 call sites live in
  `src/services/playEngineService.js` (`ensureEngine`, the worker `onmessage` handler,
  `requestBestMove`), which owns the `appendEngineLog` import — if engine logs go missing,
  check that import first, then the call sites, then the util.

## Play with AI engine routing

- Levels 3–10 use the dedicated Stockfish opening worker for the AI's first five moves, then use
  Maia. Levels 0–2 use Maia throughout. The opening-book lookup code has been removed; no book request is possible.
- During an opening Stockfish move, `window.__engineLogs` should include a worker ID beginning
  `play-opening#` and the configured `go depth … movetime …` command. The per-level values are in
  `src/engine/stockfish/consumers/playOpeningConfig.js`.
- The AI move count comes from the current `chess.js` history for the AI's color. If Stockfish
  fails to initialize or return a move, Play falls back to Maia; the board's existing FEN guard,
  move application, and cancellation rules still apply.
- After the AI's fifth move, the opening worker is disposed. Later turns should
  show Maia worker activity and no further `play-opening#` searches.

- If Maia does not move, check the Network panel for `models/maia2-rapid.onnx` and the emitted
  Maia worker/WASM assets. The first model load is about 93 MB; later loads can use the Cache
  API. Then check for a worker initialization error and confirm the selected side is to move.
- `stopAi` invalidates the outstanding request and disposes the worker on Stop, Reset, level or
  side change, room entry, game end, and unmount. A late response must not reach `applyMove`.
- Admin, Tactics, and Play training still use Stockfish; use their consumer-specific diagnostics
  and `window.__engineLogs` as documented below.

## Related Documents

- README.md
- FILE-MAP.md
- WIRING.md
- EVENT-FLOW.md
- BUG-HISTORY.md
- ../CODE-OWNERSHIP.md
- engine/UCI-PROTOCOL.md
- TRAINING.md
