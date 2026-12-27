Module: Shared
Document: ARCHITECTURE
Version: 1.9
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5B read-only reconciliation
Lifecycle: Current
Priority: 2
Related Documents: README.md, FILE-MAP.md, WIRING.md, DEBUG-GUIDE.md, ../engine/STOCKFISH.md, ../firebase/SCHEMA.md, ../admin/ARCHITECTURE.md
Owner: Docs System

# Shared — Architecture

## Subsystems

- **Engine factory** — `src/shared/stockfish/StockfishWorker.js`: `getEngineUrl`,
  `createStockfishWorker`, `terminateStockfishWorker`. Shared by Play/Admin/Tactics.
- **Engine settings model** — `src/models/EngineSettings.js`: `DEFAULT_ENGINE_SETTINGS`,
  `CENTRAL_SETTINGS_KEY`, sanitize/load/save, `getUCIOptionCommands`.
- **Firebase service** — `src/services/firebase.js` (46 exports). See `../firebase/`.
- **Admin hook library** — `src/hooks/*` (~15 hooks). See `../admin/`.
- **Auth** — `src/auth/AuthProvider.jsx`, `src/auth/authService.js`.
- **Utilities** — `src/utils/*` (`alLogger`, `engineArrows`, `engineStatus`, `fenUtils`,
  `lockTargets`, `presenceUtils`, `pvSan`, `studentLabels`). Play-specific, flat-prefixed
  utilities are being added here by the Play refactor and are **not** shared:
  `playEngineLog` (`appendEngineLog` + `window.__engineLogs`, phase C2), `playChess`
  (`getDests`, `getDestsBothTurns`, `fenKey`, `deriveMoveBetweenFens`, phase
  C3), `playUrl` (`generateRoomId`, `getPlayJoinParams`, phase C4), `playClock`
  (`formatClock`, `getClockMinutesValue`, `getClockMsForMinutes`, phase C5), `playFormat`
  (`getPlayerDisplayName`, `emailToName`, `getInviteColorForUser`, `getInviteTimeLabel`,
  `getConfiguredPlayerColor`, phase C6) and `playRoomPerm` (`getRoomMovePermission`, the
  client-side Play-Online move gate — **not** an authorization check, see
  `../firebase/RULES.md`; phase C7, the only one of these that imports another Play util,
  namely `playFormat.getConfiguredPlayerColor`). `playVoiceRtc` (`describeRtcError`, the pure
  WebRTC error-describer — a direct named export with no closure capture and no wrapper, so
  `play.jsx` imports it by the same name and its two call sites are unchanged; phase C8). Since
  phase SVC1 the same applies to the first Play **service**, `src/services/playEngineService.js`
  (`ensureEngine`, `stopEngine`, `requestBestMove` + the `engineWorkerSeq` counter): it is
  Play-only, wraps the LOCKED shared `createStockfishWorker` factory, owns the 9
  `appendEngineLog` call sites and takes `engineRef`/`aiMoveTimerRef`/`aiThinkingRef` as explicit
  ref arguments — do **not** merge it with the Admin engine layer (`useAdminEngine.js` /
  `stockfishUci.js`), whose UCI sequence and instrumentation differ. Phase SVC2 added the second
  Play service, `src/services/playPresenceService.js` (`startPresence`, `listenOnlineUsers`,
  `listenProfiles`, `loadLiveGames`): also Play-only, also React-free, it wraps the shared
  `src/services/firebase.js` (`db`, `getLiveRooms`) plus `firebase/database` directly, and it is
  the one Play service that takes **plain values** rather than refs, because the effects it
  serves already captured those values and list them as dependencies. Do **not** merge it with
  the Admin/classroom presence layer (`usePresenceState.js`, `presenceUtils.js`,
  `studentLabels.js`) — the shapes and the `emailToName` semantics differ. Note that
  `playChess.getDests` is a **Play-only copy** — Tactics has its own in
  `src/components/tactics/puzzleUtils.js`, and `openings.jsx`, `games.jsx`, `admin.jsx` and
  `play.js` each still declare their own; likewise `playUrl.generateRoomId` duplicates the
  private `generateRoomId` in `src/services/matchRoomService.js` (same body, two owners), and
  `playFormat.emailToName` **collides by name** with the genuinely shared
  `studentLabels.emailToName` while behaving differently (`"Unknown"` vs `""` for a falsy
  input; the shared one also `String()`-coerces) — import the right one. Do
  not consolidate any of them during the refactor
  (behavior-preservation rule, `.kilo/plans/play-refactor-plan.md` §0). Their constants live
  in `src/constants/playConstants.js` (phase C1). See `../play/FILE-MAP.md`.

## Cross-Module Deps

- Engine factory → `public/engine/stockfish-17.1-asm-341ff22.js` (see `../engine/STOCKFISH.md`).
- Firebase → RTDB paths in `../firebase/SCHEMA.md`.
- Hooks → consumed primarily by Admin; some (`usePresenceState`, `useChessgroundBoards`)
  are generic.

## Related Documents

- README.md
- FILE-MAP.md
- WIRING.md
- DEBUG-GUIDE.md
- ../engine/STOCKFISH.md
- ../firebase/SCHEMA.md
- ../admin/ARCHITECTURE.md
