Module: Admin
Document: Wiring
Version: 1.2
Last Updated: 2026-11-29
Last Verified: 2026-11-29
Verified Against: working-tree source
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, DATA-FLOW.md, EVENT-FLOW.md, ../ARCHITECTURE.md, firebase/SCHEMA.md, engine/UCI-PROTOCOL.md
Owner: Docs System

# Admin Wiring

## Import map (`src/pages/admin.jsx:1-49`)

- React: `useRef, useState` (`:1`); `Chess` (`:2`); `useAuth` (`:3`); `useNavigate` (`:4`);
  `logout` (`:4`).
- firebase (`:13`): `listenMoveHistory, updateRoomBoard, updateLiveBoard, setUndoLock,
  setAnswerLock, setBoardControlsLock, normalizeFen`.
- Components: `EngineSettingsBar, HeaderBar, BoardCard` (`:47-49`).
- Hooks: `useMoveHistories … useBoardActions` (`:32-46`).

## Export

- Only `export default function Admin()` (`:69`).

## Firebase paths used

- Reads student mirrors: `listenLiveBoard` (via `useAdminWatch`) → `liveBoards/{uid}`
  (`firebase.js:747`).
- Writes: `updateRoomBoard` (`:300`), `updateLiveBoard` (`:716`), `setUndoLock` (`:766`),
  `setAnswerLock` (`:813`), `setBoardControlsLock` (`:858+`).
- History: `listenMoveHistory` (`:953`).
- Offline game labels: platform admins call `listAuthorizationAccounts` to resolve saved game
  UIDs to account email prefixes; student game records remain under `liveBoards/{uid}/savedPlayGames`.
- Game analysis: Admin's Game Analysis panel starts its isolated Stockfish Lite worker only after
  submit and stores the PGN/SAN and result in page memory for the current session.
- Match setup: `useMatchLink` → `createMatchRoom` writes selected minutes to `clockState`
  and returns White/Black links. Admin owns the room as creator and watches through Live Games;
  it is not inserted as a player participant.

## Engine hooks

- `useAdminEngine` owns per-board Stockfish workers up to `ADMIN_MAX_BOARDS` (12); Admin renders the selected visible count (default 1).
  command sequence in `engine/UCI-PROTOCOL.md` (Admin section). No `isready` handshake
  (gap — see `DEBUG-GUIDE.md`).

## Chessground config

- Boards created in `useChessgroundBoards`; config recomputed there. Each board has its own
  ground + engine worker.

## Related Documents

- README.md
- ARCHITECTURE.md
- FILE-MAP.md
- DATA-FLOW.md
- EVENT-FLOW.md
- ../ARCHITECTURE.md
- firebase/SCHEMA.md
- engine/UCI-PROTOCOL.md
