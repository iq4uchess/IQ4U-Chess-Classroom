Module: Admin
Document: Change Impact
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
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

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- DEBUG-GUIDE.md
- REF-OWNERSHIP.md
- ../ARCHITECTURE.md
