Module: Admin
Document: Render Tree
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 4
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, ../ARCHITECTURE.md, ../INDEX.md
Owner: Docs System

# Admin Render Tree

JSX region: `src/pages/admin.jsx:411` (component returns here; nested return at `:456`).

| Region | Notes |
|---|---|
| Root `.admin-page` | `:411` |
| Header | `HeaderBar` component |
| Engine settings bar | `EngineSettingsBar` (depth slider, MultiPV) |
| Board grid/list | User-selected 1–12 `BoardCard` components (default 1) |
| Engine panel | per-board analysis status + arrows |
| Notation table | move list |
| Puzzle stats | conditional |

> The exact JSX line ranges per region should be expanded from `admin.jsx:411-503` in a
> follow-up if finer navigation is needed (see recommended updates).

## Related Documents

- README.md
- ARCHITECTURE.md
- FILE-MAP.md
- ../ARCHITECTURE.md
- ../INDEX.md
