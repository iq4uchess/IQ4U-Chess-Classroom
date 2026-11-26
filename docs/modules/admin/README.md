Module: Admin
Document: README
Version: 1.2
Last Updated: 2026-11-25
Last Verified: 2026-11-25
Verified Against: working-tree source
Lifecycle: Current
Priority: 1
Related Documents: ARCHITECTURE.md, FILE-MAP.md, WIRING.md, DEBUG-GUIDE.md, DATA-FLOW.md, STATE-OWNERSHIP.md, REF-OWNERSHIP.md, EVENT-FLOW.md, RENDER-TREE.md, CHANGE-IMPACT.md, BUG-HISTORY.md, GLOSSARY.md, ../README.md, ../ARCHITECTURE.md, ../INDEX.md
Owner: Docs System

# Admin Module

## Overview

`Admin` is the teacher panel. Unlike Play, it is a **thin orchestration component**
(`src/pages/admin.jsx`, 503 lines) that wires together **~15 custom hooks** (state/logic)
and 3 presentational components. All substantial behavior lives in the hooks under
`src/hooks/` and `src/components/admin/`.

## Responsibilities

- Watch 1–12 student boards (default 1), using independent per-board controls and engine state.
- Engine settings (depth/time/MultiPV), arrows, puzzle stats.
- Answer Lock `[AL]` and Undo Lock administration.
- Room/match link creation, presence, notation sync.
- Match setup includes a clock duration in minutes (1–180, default 10). Generating a match
  creates separate White and Black seat links and copies both. The room starts pending and
  becomes active after two distinct users claim the seats. The room clock starts ready at the
  configured duration; its first accepted move starts the opponent's clock. Both clients
  render the shared room clock using its Firebase server timestamp and server-time offset.
  The Admin remains the room creator/viewer and does not take a player seat.

## Entry Point

- `src/pages/admin.jsx:69` — `export default function Admin()`.
- Lazy-loaded at `src/App.jsx:12`, routed at `src/App.jsx:31` (`/admin`).
- Board count is edited independently in `HeaderBar` beside Grid/List and applied on Enter or blur. It is saved in `localStorage` (`admin_board_count_v2`). Clearing the field selects 1. Shared capacity is `ADMIN_MAX_BOARDS` in `src/constants/adminConstants.js`; shrinking the count clears hidden boards so expanding creates fresh boards. Every Admin visit starts with “Watch: Select game”; teachers manually choose students or games.
- Each Watch selector is capped to its board’s current size and the available parent width (`BoardCard.jsx:69`; `WatchSelector.jsx:1-9`).

## Public API

- The component returns JSX; real logic is in hooks (`useAdminEngine`, `useAdminWatch`,
  `useAnalysisArrows`, …). See `FILE-MAP.md`.

## Related Documents

- ARCHITECTURE.md
- FILE-MAP.md
- WIRING.md
- DEBUG-GUIDE.md
- DATA-FLOW.md
- STATE-OWNERSHIP.md
- REF-OWNERSHIP.md
- EVENT-FLOW.md
- RENDER-TREE.md
- CHANGE-IMPACT.md
- BUG-HISTORY.md
- GLOSSARY.md
- ../README.md
- ../ARCHITECTURE.md
- ../INDEX.md
