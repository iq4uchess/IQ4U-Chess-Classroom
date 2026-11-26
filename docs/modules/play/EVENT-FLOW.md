Module: Play
Document: Event Flow
Version: 1.5
Last Updated: 2026-08-11
Last Verified: 2026-08-11
Verified Against: 7a41472c20ee9fe94d65bd5bbdf57bf793ed4948
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, REF-OWNERSHIP.md, DATA-FLOW.md, DEBUG-GUIDE.md, ../ARCHITECTURE.md
Owner: Docs System

# Play Event Flow

> Anchors are `file` + `symbol` for the duration of the refactor
> (`.kilo/plans/play-refactor-plan.md`); `:line` anchors return at phase F2.
> All Play symbols named below live in `src/pages/play.jsx`.

## Chessground events (wired in `initBoard`)

- `events.move(orig, dest)` → `handlePlayerMove`.
- `events.change()` → editor-only re-derive (`syncChessFromGround`); guarded by
  `editorModeRef`.
- `events.dropOff(orig)` → editor piece removal; **guarded by a stale `editorMode` state
  value, so it never fires** (see `DEBUG-GUIDE.md`, and `BUG-HISTORY.md` B4).

## Firebase listeners (≈16 concurrent subscriptions)

`presence` (presence-list effect), `profiles` (profiles effect), `challenges/{uid}`
(challenges-inbox effect), `rooms` full tree (auto-attach effect), `userRooms/{uid}`
(userRooms effect), `liveBoards/{uid}` (`listenLiveBoard`, admin-mirror effect),
`undoLocks/{uid}` (`listenUndoLock` effect), `.info/serverTimeOffset`
(server-time-offset effect), plus the room-listeners effect's 8 subscriptions
(`board`, `status`, `gameConfig`, `participants`, `requests`, `meta`, `history`,
`clockState`) and the `voiceCall` listener effect.

Since phase SVC2 the `presence` and `profiles` subscriptions are **attached** by
`listenOnlineUsers` / `listenProfiles` in `src/services/playPresenceService.js`, and the
`presence/{uid}` write + 15 s heartbeat + `onDisconnect` registration by `startPresence` in
the same file. The effects, their dependency arrays and their setters did not move, and each
service call returns the effect's original cleanup closure — so the subscription count,
timing and detach semantics are unchanged.

> Cleanup hazard: `off(presenceRef)`, `off(profilesRef)` and `off(chRef)` detach ALL
> listeners on those paths process-wide, not just this component's — don't add another
> mounted component (e.g. Admin) listening to `presence`. The first two now live in
> `src/services/playPresenceService.js` (SVC2), where they were relocated verbatim; the
> hazard is preserved, not fixed (blueprint §0).

## Click handlers

`handleUndo` / `handleRedo` / `handleReset`, `handleFlip`, `handleClear` (all five are
declared in `src/pages/play.jsx` and reach their buttons as the `onUndo` / `onRedo` /
`onReset` / `onFlip` / `onClear` props of `src/components/play/BoardControls.jsx`, together
with the `onToggleSettings` / `onGuidesChange` / `onToggleEditorMode` arrows that drive
`showSettings` / `showGuides` / `editorMode`),
`handleNotationSelect`, `handleLoadFen`, `loadPosition`, `setClockFromInputSynced` /
`handleClockStartPause` / the clock reset arrow (all three are declared in
`src/pages/play.jsx` and reach the buttons as the `onSet` / `onStartPause` / `onReset`
props of `src/components/play/ChessClockPanel.jsx`),
`confirmInviteSetup`, `startRoomVoiceCall` / `acceptRoomVoiceCall` /
`rejectRoomVoiceCall` / `endRoomVoiceCall` / `toggleVoiceMic`.

## AI drivers

The effect on `[notation, aiMode, aiHumanColor, aiLevel, promotionRequest, currentRoom]`
+ the 350 ms `setInterval` poll effect + `triggerAiMoveSoon()` (`setTimeout(..., 0)`) —
all funnel into `maybeMakeAiMove`.

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- REF-OWNERSHIP.md
- DATA-FLOW.md
- DEBUG-GUIDE.md
- ../ARCHITECTURE.md
