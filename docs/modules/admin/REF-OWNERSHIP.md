Module: Admin
Document: Ref Ownership
Version: 1.0
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5B read-only reconciliation
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, STATE-OWNERSHIP.md, EVENT-FLOW.md, DEBUG-GUIDE.md, ../ARCHITECTURE.md
Owner: Docs System

# Admin Ref Ownership

Admin's ref discipline follows the same stale-closure pattern as Play, but centralized in
the hooks.

## Late-bound refs in `Admin()`

- `boardDepsRef` (`:90`), `engineOnRefHolder` (`:91`), `syncNotationToFenRef` (`:92`) — passed
  into hooks so cross-hook callbacks can read current values without re-rendering.

## Refs owned by hooks

- `useAdminEngine`: `engineWorkersRef`, `analyzeTimersRef`, `keepAliveTimersRef`,
  `analyzeInFlightRef`, `engineOnRef`, `analyzeSeqRef`, `activeRunRef`, … (full list in
  `useAdminEngine.js:46-57`).
- `useChessgroundBoards`: `boardRefs`, `grounds`, `games`, `sizesRef`.
- `useAdminEngineArrows`: local engine `autoShapes` synchronization; Firebase user annotations
  remain owned by the annotation sync path.

## Rule

When a hook callback runs outside React's render (engine `onMessage`, Firebase `onValue`,
`setTimeout`), it must read the `*Ref` mirror, not a captured `useState`. Editing a hook's
callback: mirror any new state into a ref first.

## Related Documents

- README.md
- ARCHITECTURE.md
- STATE-OWNERSHIP.md
- EVENT-FLOW.md
- DEBUG-GUIDE.md
- ../ARCHITECTURE.md
