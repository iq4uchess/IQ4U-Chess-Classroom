Module: Admin
Document: File Map
Version: 1.2
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5B read-only reconciliation
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, DEBUG-GUIDE.md, ../README.md, ../INDEX.md
Owner: Docs System

# Admin File Map

| File | Lines | Owns |
|---|---|---|
| `src/pages/admin.jsx` | 503 | Thin orchestration component (`:69`); wires hooks + 3 components; JSX at `:411` |
| `src/hooks/useAdminEngine.js` | 588 | Engine lifecycle + analysis pipeline (E1) â€” 4 workers |
| `src/hooks/useAdminWatch.js` | â€” | Watch student `liveBoards/{uid}` |
| `src/hooks/useAdminEngineArrows.js` | ? | Local MultiPV engine arrows via Chessground `autoShapes` |
| `src/utils/engineArrows.js` | ? | Builds engine arrow shapes from current PV/FEN data |
| `src/hooks/useChessgroundBoards.js` | â€” | Board/ground/game refs |
| `src/hooks/useMoveHistories.js` | â€” | Move history |
| `src/hooks/usePresenceState.js` / `usePresenceSubscriptions.js` | â€” | Presence |
| `src/hooks/useAdminPuzzleStats.js` | â€” | Puzzle stats |
| `src/hooks/useUndoLock.js` / `useAnswerLock.js` / `useBoardControlsLock.js` | â€” | Locks (`[AL]` + Board Controls Lock) |
| `src/hooks/useMatchLink.js` | â€” | Match clock-minutes input state; creates White/Black links and copies both |
| `src/services/matchRoomService.js` | â€” | Creates the Admin match room, its initial minutes clock and side-specific links |
| `src/services/adminMatchService.js` | â€” | Transactionally claims a color seat, adds the player, and activates an Admin match when both distinct seats are filled |
| `src/services/adminMatchService.js` | â€” | Transactionally claims a color seat, adds the player to the room, and activates an Admin-created match when both distinct seats are filled |
| `src/hooks/useNotationSync.js` | â€” | Notation sync |
| `src/hooks/useAdminDebugLogs.js` | â€” | `[AL]` instrumentation |
| `src/hooks/useEngineTeardown.js` | â€” | Engine unmount cleanup |
| `src/hooks/useBoardActions.js` | â€” | Board actions |
| `src/components/admin/EngineSettingsBar.jsx`, `HeaderBar.jsx`, `BoardCard.jsx` | â€” | Presentational; HeaderBar owns the minutes input and displays both seat links |
| `src/components/admin/WatchSelector.jsx` | — | Per-board student/game selector; receives the board size and caps its width to the board and available parent width |
| `src/utils/alLogger.js` | â€” | `[AL]` logger (`AL_BUILD_ID`) |

> Exact line counts for hook files are not enumerated here; the per-hook `FILE-MAP` style
> detail can be expanded in a follow-up (see recommended updates). The component-level map
> above is verified (`admin.jsx:69`, `:411`, hooks imported `:32-46`).

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- DEBUG-GUIDE.md
- ../README.md
- ../INDEX.md
