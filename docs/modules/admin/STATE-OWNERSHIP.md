Module: Admin
Document: State Ownership
Version: 1.0
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5B read-only reconciliation
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, REF-OWNERSHIP.md, WIRING.md, DEBUG-GUIDE.md, ../ARCHITECTURE.md
Owner: Docs System

# Admin State Ownership

Unlike Play, `Admin()` itself holds almost no `useState`. It declares **late-bound holder
refs** and consumes state returned by hooks.

## State owned by `Admin()`

- Late-bound holders (`:90-92`): `boardDepsRef`, `engineOnRefHolder`, `syncNotationToFenRef`.
  These are populated after the hooks that own the real refs run (TDZ-safe).
- `engineOnRefHolder` is passed into `useAdminEngineArrows` (`:121`) and read by `useAdminEngine`
  so the engine-on state is visible across hooks.

## State owned by hooks (not Admin)

| Concern | Hook |
|---|---|
| move history | `useMoveHistories` |
| board/ground/game | `useChessgroundBoards` |
| engine arrows | `useAdminEngineArrows` (`autoShapes`); user annotations have separate ownership |
| presence | `usePresenceState` |
| puzzle stats | `useAdminPuzzleStats` |
| puzzle stats | `useAdminPuzzleStats` |
| undo/answer/board-controls lock | `useUndoLock` / `useAnswerLock` / `useBoardControlsLock` |
| engine on/settings/PVs | `useAdminEngine` |
| notation | `useNotationSync` |

If you need a specific piece of state, go to its owning hook's doc (Phase 4 shared/hooks
detail can expand this).

## Related Documents

- README.md
- ARCHITECTURE.md
- REF-OWNERSHIP.md
- WIRING.md
- DEBUG-GUIDE.md
- ../ARCHITECTURE.md
