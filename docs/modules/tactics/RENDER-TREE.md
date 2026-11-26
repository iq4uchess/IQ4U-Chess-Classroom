Module: Tactics
Document: RENDER-TREE
Version: 1.2
Last Updated: 2026-08-12
Last Verified: 2026-08-12
Verified Against: 0e4d373fba933c20dce5884545addd0794260179
Lifecycle: Current
Priority: 4
Related Documents: README.md, ARCHITECTURE.md, DEBUG-GUIDE.md, ../CODE-OWNERSHIP.md
Owner: Docs System

# Tactics — Render Tree

## Overview

The presentational tree lives in `src/components/tactics/TacticsLayout.jsx` (the page is now a thin orchestrator — `src/pages/tactics.jsx` calls `TacticsLayout`). All Tactics UI is composed there.

## Top-level regions

```
<div class="play-page tactics-page">                 (TacticsLayout.jsx)
  ├─ Back button (navigate("/"))                      (TacticsLayout.jsx)
  ├─ Online/email badge                              (TacticsLayout.jsx)
  ├─ <div class="board-wrapper">                     (TacticsLayout.jsx)
  │   ├─ Board Size range input (handleResize)        (TacticsLayout.jsx)
  │   ├─ <div class="board-controls">                 (TacticsLayout.jsx)
  │   │   ├─ Undo / Redo / Flip / Previous / Next / Resign buttons
  │   │   ├─ Answer button (disabled when answerLocked) TacticsBoard.jsx
  │   │   └─ Settings gear → Guide Lines checkbox      (TacticsBoard.jsx)
  │   └─ <div ref={boardRef} class="chessboard-container"> TacticsLayout.jsx
  ├─ <div class="play-options">                        (TacticsLayout.jsx)
  │   ├─ Tactic Set card (selectedSet / themes select) TacticsLayout.jsx
  │   ├─ Controls card (min rating input)              TacticsLayout.jsx
  │   └─ Stats card (solved/incorrect/rating/balance)  TacticsLayout.jsx
  └─ Promotion dialog (conditional, zIndex 9999)       (TacticsLayout.jsx)
```

## Modal z-index

- Promotion overlay: `zIndex: 9999` (`TacticsLayout.jsx`). Full-screen dim backdrop; inner card stops
  propagation so board clicks behind it are ignored.

## Notes

- The board element carries `no-guides` class toggled by `showGuides` (`TacticsBoard.jsx`).
- The "Answer" button renders `console.log("BUTTON DISABLED =", answerLocked)` at
  `TacticsBoard.jsx:46` (debug noise — see DEBUG-GUIDE).

## Related Documents

- README.md
- ARCHITECTURE.md
- DEBUG-GUIDE.md
- ../CODE-OWNERSHIP.md

