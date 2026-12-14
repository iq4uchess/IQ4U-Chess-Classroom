Module: Admin
Document: Change Impact
Version: 1.1
Last Updated: 2026-12-03
Last Verified: 2026-12-03
Verified Against: working-tree source
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, DEBUG-GUIDE.md, REF-OWNERSHIP.md, ../ARCHITECTURE.md
Owner: Docs System

# Admin Change Impact

| If you change… | Also check… |
|---|---|
| `useAdminEngine` command order | `engine/UCI-PROTOCOL.md`; `tests/multipv*.spec.js` |
| `[DIAG]` console tags | The 4 diagnostic specs that depend on them; `remove-depth-debug.mjs` deletes them — coordinate |
| `data-testid` / `title` attributes | `tests/admin.spec.js` (locates depth slider by title) |
| Locks (`useAnswerLock`/`useUndoLock`) | Fail-open behavior (`firebase.js:781`, `:828`) + student consumers |
| `CENTRAL_SETTINGS_KEY` | `src/models/EngineSettings.js:30`; `localStorage` key |
| A hook's callback | Mirror new state into a ref (`REF-OWNERSHIP.md`) |
| Board count (visible 1–12; capacity `ADMIN_MAX_BOARDS`) | Per-board arrays in Admin hooks and engine adapter; `HeaderBar`; board mount/watch lifecycle |
| `listenAdminPresence` fallback batching (`adminRealtime.js`) | Online-list freshness; reconnect burst behavior; `usePresenceSubscriptions` |
| Saved-game index fields (`adminWatchIndex/savedGames/{uid}`) | `functions/src/adminWatchIndex.js`, `src/utils/adminWatchIndex.js`, offline labels in `usePresenceState.js`, `firebase/SCHEMA.md` |
| History worker lifecycle (`adminHistoryNormalization.js`) | `useEngineTeardown.js` termination, `useMoveHistories.js` token guard, `useAdminWatch.js` FEN stale guard |

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- DEBUG-GUIDE.md
- REF-OWNERSHIP.md
- ../ARCHITECTURE.md
