Module: Play
Document: Glossary
Version: 1.2
Last Updated: 2026-08-11
Last Verified: 2026-08-11
Verified Against: 7a41472c20ee9fe94d65bd5bbdf57bf793ed4948
Lifecycle: Current
Priority: 4
Related Documents: README.md, ARCHITECTURE.md, ../GLOSSARY.md, ../INDEX.md
Owner: Docs System

# Play Glossary

Module-specific terms (global terms in `../GLOSSARY.md`).

> Anchors are `file` + `symbol` for the duration of the refactor
> (`.kilo/plans/play-refactor-plan.md`); `:line` anchors return at phase F2.

- **Session restore** — Play persists game state to `localStorage[PLAY_SESSION_KEY]`
  (`"iq4u_play_session_" + uid`, built in `src/pages/play.jsx`) and auto-restores on reload
  in the session-restore effect; can resurrect a cancelled room.
- **Suppression ref** — `suppressLiveWriteRef` / `suppressChangeRef` / `roomMovePendingRef`;
  re-entrancy guards that prevent echo loops between local edits and remote snapshots.
- **Room** — a live online game; authoritative state in `rooms/{id}/board` (`firebase.js:300`).
- **Live board** — `liveBoards/{uid}` mirror the Admin page watches (`firebase.js:716`).
- **AI_TARGET_MOVE_MS** — fixed 2800 ms floor per AI move (module constant in
  `src/pages/play.jsx`).
- **Flip side-to-move hack** — `applyMove` rewrites FEN field 2 to allow a user to move the
  "wrong" colour locally; bypasses chess.js validation (disabled in rooms).

## Related Documents

- README.md
- ARCHITECTURE.md
- ../GLOSSARY.md
- ../INDEX.md
