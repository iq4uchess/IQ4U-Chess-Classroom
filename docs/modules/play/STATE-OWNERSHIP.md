Module: Play
Document: State Ownership
Version: 1.8
Last Updated: 2026-08-11
Last Verified: 2026-08-11
Verified Against: 7a41472c20ee9fe94d65bd5bbdf57bf793ed4948
Parent SHA (phase C6 baseline): fe9dc9cc0dcf2bb8f923a216648ac9401f3f26ef
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, REF-OWNERSHIP.md, WIRING.md, DEBUG-GUIDE.md, ../ARCHITECTURE.md
Owner: Docs System

# Play State Ownership

> Anchors are `file` + `symbol` for the duration of the refactor
> (`.kilo/plans/play-refactor-plan.md`); `:line` anchors return at phase F2.

Play has **52 `useState` declarations** and **45 `useRef`** (all in `src/pages/play.jsx`).
They are grouped by concern; nearly every piece of state has a shadow `*Ref` (see
`REF-OWNERSHIP.md`) because Chessground/Firebase callbacks capture mount-time closures.

## Groups (by declaration block)

| Concern | Declaration block (first → last symbol) | Key state | Mutated by |
|---|---|---|---|
| Board/UI core | `boardSize` → `editorDragPieceRef` | `boardSize` (default `420`), `fenInput`, `notation`, `moveHistory`, `orientation`, `showGuides`, `editorMode` | `handleLoadFen`, `handleBoardDrop`, `handleFlip` |
| Play online | `onlineUsers` → `setPresenceStatus` | `onlineUsers`, `currentRoom`, `roomStatus`, `isParticipant`, `incomingChallenges`, `spectating` | room listeners, `acceptChallenge` |
| AI | `aiMode` → `aiLevel` | `aiMode` (`"none"` \| `"vs"`), `aiHumanColor`, `aiLevel` | `ensureEngine`, Start/Stop | Since phase **H6** `aiMode`, `aiHumanColor`, `aiLevel` (the three AI `useState`) and the six AI `useRef` (`aiSettingsTouchedRef`, `aiThinkingRef`, `engineRef`, `aiMoveTimerRef`, `aiProcessedSeqRef`, `aiModeRef`) are declared inside `src/hooks/play/usePlayAiEngine.js`, which also owns `levelOptions` and the three AI engine functions (`maybeMakeAiMove`, `triggerAiMoveSoon`, `getAiTurnStatus`). `play.jsx` destructures them and binds the cross-hook dependencies (`applyMove`, `requestBestMove`, `currentRoom`, `promotionRequest`, `chessRef`, `currentRoomRef`, `gameEndedRef`) each render via `setAiDeps` so the functions read current values — identical to the original closure capture. `triggerAiMoveSoon` is returned for `usePlayBoardCore` (H7). |
| Voice | `voiceCallState` → `voiceIncomingCaller` | `voiceCallState`, `voiceMicEnabled`, `voiceIncomingCaller` | WebRTC handlers |

## Notable state

- `noLegalMoves` — drives the "no legal moves" warning.
- `undoLocked` — mirrored from `undoLocks/{uid}`.
- `boardControlsLocked` — mirrored from `boardControlsLocks/{uid}` via `usePlayBoardControlsLock` (fail-open, signed-out → `false`).
- `gameEnded` — gates clock/engine. Since phase **H4** `gameEnded` (and `clockState`,
  `clockMinutesInput`, `clockStartedByUid`) are declared inside `src/hooks/play/usePlayClockState.js`
  and returned as a `{ clockState, setClockState, clockMinutesInput, setClockMinutesInput,
  clockStartedByUid, setClockStartedByUid, gameEnded, setGameEnded }` object that `play.jsx`
  destructures at the same source position the declarations used to occupy (between `showGuides`
  and `undoLocked`). `gameEnded` still has its `gameEndedRef` mirror in `usePlayBoardRefs`; both stay.
- `voiceCallState` / `voiceMicEnabled` / `voiceIncomingCaller` — the three voice React states. Since
  phase **H5** these three `useState` and the eight voice `useRef` (`remoteAudioRef`,
  `localAudioStreamRef`, `voicePeerRef`, `voiceRoleRef`, `voiceUnsubsRef`,
  `voiceSeenRemoteCandidatesRef`, `voiceAnswerAppliedRef`, `voiceIncomingOfferRef`) are declared
  inside `src/hooks/play/usePlayVoiceState.js` and returned as one object that `play.jsx` destructures
  at the source position the declarations used to occupy (in the AI/voice block). The WebRTC lifecycle
  itself lives in `src/services/playVoiceService.js` (SVC4); this hook only owns the local state/refs
  the service reads/writes through the render-closure values passed into it.

## State read through an argument (not a closure)

Every one of the 52 `useState` values is still declared and owned by `src/pages/play.jsx`;
Stage 2 moved no state out. One helper, however, no longer *closes over* the state it reads:
since phase C6 `getPlayerDisplayName` lives in `src/utils/playFormat.js` and takes
`(uid, roomParticipants, profilesMap)` explicitly, because the utility layer must be pure
(`.kilo/plans/play-refactor-plan.md` §9). Its only call site — the fallback branch of
`resolvePlayerDisplayName` in `play.jsx` — forwards the same render closure's values, so the
snapshot it sees is identical to the one it used to capture. **Rule for new call sites:** pass
the current render's `roomParticipants` / `profilesMap`; do not cache the arguments across
renders, and do not reach for a `*Ref` mirror (neither value has one).

## Value-discarded state (write-only, churn)

`setLastWrite`, `setLastRead`, `setRoomFenError`, `setPresenceStatus` are declared
`const [, setX] = useState(...)` and never read — pure re-render churn / vestigial debug
instrumentation. Do not rely on them, and do not remove them: they are preserved verbatim
during the refactor (see `.kilo/plans/play-refactor-plan.md` §24, defect D3).

Since phase **H3** these four `useState` are declared inside `src/hooks/play/usePlayDebugState.js`
and returned as a `{ setLastWrite, setLastRead, setRoomFenError, setPresenceStatus }` object that
`play.jsx` destructures at the same source position the declarations used to occupy
(`src/pages/play.jsx:168` area, between `userRoomId` and `noLegalMoves`). The values remain
unread; only the setters are consumed. Since phase SVC2 `setPresenceStatus` is passed **into**
`src/services/playPresenceService.js` as the `onStatus` argument of `startPresence`, so the two
calls that produce the churn now live in the service; the state itself is still declared (in the
hook) and still unread.

## Related Documents

- README.md
- ARCHITECTURE.md
- REF-OWNERSHIP.md
- WIRING.md
- DEBUG-GUIDE.md
- ../ARCHITECTURE.md
