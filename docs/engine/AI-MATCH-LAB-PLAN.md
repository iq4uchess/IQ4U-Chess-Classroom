# AI Match Lab — Implementation and Resume Plan

**Status:** IMPLEMENTATION COMPLETE — live Lichess verification requires a connected Bot account  
**Updated:** 2026-11-29  
**Scope:** `/games` only; local Stockfish Lite 19, local Maia-2 Rapid, and Lichess AI matches  
**Release:** Firebase Functions and Firebase Hosting deployed on 2026-11-29 at the user's request; no commit was made.

## Objective and accepted behavior

Turn the existing `/games` board page into a one-game-at-a-time AI Match Lab. The user chooses
the local engine and the Lichess AI opponent, chooses which color the Lichess AI plays, adjusts
each local engine's settings, starts a game, watches it on the existing chessboard, and can stop,
review, export, or replay a locally saved game. Also support local Stockfish Lite vs Maia-2 in
either color order. Match settings, completed history, and credential-free active snapshots stay in
this browser. The Lichess authorization credential is encrypted server-side and accessed only
through authenticated Firebase Functions.

The currently routed `/games` page already owns a `chess.js` game and a Chessground board, but
its Previous/Next controls are disabled and it has no engine controller (`src/pages/games.jsx`).
The shared Stockfish profile is Lite single-thread (`src/engine/stockfish/assetConfig.js`), and
the Maia runtime/client already exists (`src/engine/maia/maiaWorkerClient.js`). Preserve those
shared consumers and do not change Play with AI behavior or its settings.

### Engine pairing and game behavior

- Local-only pairs: Stockfish Lite vs Maia-2, either White/Black assignment.
- Lichess mode: one local engine (Stockfish Lite or Maia-2) plays the Bot account's color against
  Lichess AI on the opposite color. A Lichess AI game is created by the official AI challenge
  endpoint; the bot account must make its own side's moves through the Bot API. Lichess AI is not
  a third local worker and cannot be selected as a worker that chooses arbitrary colors.
- The Lichess AI difficulty selector is exactly levels 1–8. Its underlying clock is a fixed,
  casual 5+0 challenge; no other Lichess game options are exposed in this version.
- Local engines use independent per-color settings. Only one game may run at once. Use the same
  legal chess.js position for board display, engine requests, move legality, result, and PGN.
- Persist configuration, completed/aborted records, and an active snapshot (moves, mode/config,
  and the existing Lichess game ID/URL when applicable) in browser storage. Never persist the
  Lichess access token in browser storage. The OAuth callback sends the token to an authenticated
  callable for encrypted storage; the page retains only public Bot account details.
- On reload, restore manual/local positions. Resume local engine games from saved moves and
  reattach Lichess games to the saved game ID; do not create a second challenge. Verify stored
  authorization on page load and clear it on explicit disconnect or confirmed revocation.
- Render paired notation as `1. e4 e5` (one number, with a space between sides) and provide Copy
  PGN for the current game.

### Full customization contract

**Stockfish Lite**: provide independent controls for both side configurations, using values
reported by the engine's UCI handshake rather than a hard-coded subset. Render UCI `spin`,
`check`, `combo`, `string`, and `button` options with correct limits; handle names containing
spaces. Keep the shipped NNUE/EvalFile visible and fixed, keep Threads at the Lite build's
supported value of 1, and keep UCI_Chess960 disabled because this page runs standard chess.
Expose `Clear Hash` as an action. Search controls allow depth limit, move-time limit, and a choice
of depth, time, or both (`go depth N`, `go movetime N`, or both; the engine stops at the first
limit reached). Validate all numbers against UCI limits. If a Hash allocation fails, terminate the
worker, display the error, and retain the selected setting; never silently lower it.

**Maia-2**: independent side controls for the existing Play level preset (0–10), self Elo bucket,
opponent Elo bucket, temperature, top-K, minimum probability, and optional deterministic seed.
Use the package's `sampleMove`/`mulberry32` behavior. The shipped Maia model supports eleven Elo
categories (`<1100`, 1100–1199 … 1900–1999, `>=2000`); label the endpoint buckets accurately.
Temperature 0 is deterministic argmax. The selected preset populates defaults, then manual
changes are allowed. Do not change the Play page's fixed profile.

**Lichess AI**: show only the 1–8 AI level control. Use PKCE OAuth with the dedicated Bot
account and `bot:play`; never ask the user to paste or reveal tokens. Send the exchanged token to
an authenticated Firebase callable, encrypt it with AES-256-GCM using the
`LICHESS_TOKEN_ENCRYPTION_KEY` Secret Manager value, and store ciphertext under the private RTDB
path `serverSecrets/lichessTokens/{uid}`. All account, challenge, move, abort, and game-stream
requests run through authenticated Firebase Functions; the stream verifies the Firebase ID token.
Provide Connect/Disconnect, account identity, and useful authorization/API errors.
Use the official `/api/challenge/ai` endpoint with the selected level, color, standard chess, and
5+0 clock, then stream the bot game and submit the local engine's legal moves. Do not automate the
Lichess website. Respect API single-request-at-a-time guidance, handle 429 with a clear wait
message, and allow stopping/aborting cleanly. A live Lichess verification requires the user's
already configured Bot account; automated tests use mocked HTTP/stream responses.

### Local saved game contract

Save engine pair, effective settings, timestamp, result/status, move list, PGN, and Lichess game
URL/ID (if present). Show match history with open/replay, PGN download/copy, and delete actions.
Storage failures must be shown and must not corrupt the active board. Never include the OAuth
token in a saved record, console log, URL, test artifact, or export.

## Implementation phases and acceptance evidence

### Phase 0 — Source and compatibility audit (COMPLETE)

- Read the AI rules/workflow, root architecture, Play docs, Stockfish/UCI docs, and actual Games,
  Stockfish Lite, Maia worker/client and sampling code.
- Verified the official Lichess AI challenge uses levels 1–8 and supports `bot:play`; verified a
  Bot account is required for Bot API moves and its upgrade is irreversible.
- Evidence sources: `src/pages/games.jsx`, `src/engine/stockfish/assetConfig.js`,
  `src/engine/stockfish/workerFactory.js`, `src/engine/maia/consumers/playWithAiAdapter.js`,
  `node_modules/@indiefoundry/maia2-onnx/dist/sample.d.ts`, and official Lichess API references
  linked under [Lichess references](#lichess-api-references).

### Phase 1 — Pure configuration and UCI/engine adapters (COMPLETE)

- Add AI Match Lab defaults/validation, UCI option parser/serializer, Maia settings/preset
  mapping, legal-move normalization, local PGN storage helpers, and Lichess OAuth/API/NDJSON
  helpers with injectable fetch/worker factories.
- Add unit tests for validation, UCI option types/names/ranges, Maia controls and deterministic
  sampling, local PGN serialization/storage, PKCE state/verifier/token exchange, challenge
  payload, NDJSON game-state parsing, move submission, errors, and cancellation.
- Implemented under `src/engine/matchLab/`: profile validation, Maia setting mapping, UCI option
  parsing/commands, Stockfish and Maia adapters, legal-move validation, local storage, and Lichess
  PKCE/Bot API stream helpers.
- Evidence: `node --test tests/ai-match-lab.test.js` — 15 passed, 0 failed. Mock tests make no
  real network or Firebase calls. Stockfish actual browser worker returned a legal move and
  advertised 13 options; Maia actual browser worker loaded the model and returned a legal move.

### Phase 2 — Board match controller and local engine-vs-engine games (COMPLETE)

- Extend the Games page controller while preserving the current board, resize, flip, undo/redo
  where they make sense, result handling, and accessibility.
- Initialize Stockfish by the shared profile/factory; wait for `uciok` and `readyok`, parse actual
  engine options, configure only the selected side, and await `bestmove` or cancellation.
- Initialize Maia through the existing Maia worker client; use the selected Elo inputs and
  sampling settings; ensure workers terminate on stop, game end, engine change, and unmount.
- Validate every engine UCI move against the current chess.js position before applying it. Add
  request IDs/timeouts so stale responses cannot modify a reset/replayed game.
- Implemented the Games board controller, Stockfish Lite vs Maia-2 alternating engine turns,
  UCI validation, Stockfish initialization/search timeout/allocation handling, cancellation and
  adapter teardown. The worker uses the shared Lite worker factory/profile. Live browser smoke
  observed Stockfish move `e2e3` at depth 4/time 1000 ms and Maia move `g1f3` at temperature 0.
- Unit evidence: local runner alternates both colors and recognizes Fool's Mate; cancellation,
  init disposal, allocation failure, invalid UCI and adapter teardown are covered.
- Browser evidence: the Playwright local match test observed legal play, Stop, and one saved match.

### Phase 3 — Per-side full settings UI and local persistence (COMPLETE)

- Add White/Black engine selectors, pairing constraints, collapsible per-side settings, engine
  option controls, Maia advanced controls, run/stop/replay, status/error, and match history.
- Save non-secret settings and completed records in versioned browser storage; migrate invalid or
  old entries safely. Support PGN export and Lichess URL link without storing credentials.
- Keep layout responsive and keyboard-operable; label fixed/unsupported settings and model
  bucket semantics in the UI.
- Implemented separate White/Black dynamic UCI option settings, search limits, Maia level/Elo/
  temperature/top-K/minP/seed controls, responsive board, stop/reset/flip/undo/redo, browser-only
  history, PGN export, and saved-game loading. Threads, Chess960, EvalFile and Hash memory bounds
  are handled explicitly; Hash is retained on allocation failure.
- Evidence: Playwright verified settings render and document width at 375, 390, 768 and 1440px;
  the result at each width was `scrollWidth === clientWidth`. Browser test verifies an aborted
  game persists locally and never stores a Lichess token.

### Phase 4 — Lichess Bot OAuth and AI opponent play (IMPLEMENTED — LIVE BOT CHECK PENDING)

- Implement PKCE authorization code flow for the dedicated Bot account (`bot:play` only), storing
  the exchanged token encrypted server-side and keeping only non-secret account metadata in the
  page module. Use exact redirect URI for current origin/base path and clean callback parameters.
- Create a casual Lichess AI challenge (level 1–8, chosen Bot color, standard chess, 5+0), stream
  the Bot game as NDJSON, mirror server moves on the same chess.js board, submit only local-engine
  moves, and abort/cleanup on Stop/unmount. Serialize requests and do not retry 429 immediately.
- Do not make the UI claim a live game passed unless an actual API stream and moves were observed.
- Implemented OAuth callback with PKCE S256, `bot:play` scope, Bot identity check, authenticated
  encrypted token storage, Functions proxies for account/challenge/move/abort, and an ID-token
  protected NDJSON stream. Added page-load authorization revalidation and active-game resume by
  saved game ID without creating a duplicate challenge.
- Added browser-only active snapshots, paired notation formatting, Copy PGN, and a null-safe
  initial config guard after a deployed `/games` startup error.
- Evidence: OAuth/PKCE success, state mismatch, token non-persistence, challenge parameters,
  streaming, move submission, abort, malformed stream and 429 tests pass. Browser mock verified a black Bot
  game at selected Lichess AI level 6, one real local Stockfish move submission through the mock
  Bot API, and the returned match result. No live Lichess request was made.
- Manual live check remains external: connect a dedicated account already upgraded to BOT with
  `bot:play`. Bot account upgrade is irreversible and this app does not perform that upgrade.

### Phase 5 — Regression, isolated build, deployment, and final report (COMPLETE)

- Run targeted unit/component/browser tests and the project test set relevant to touched files.
- Build to a unique temporary output directory (do not overwrite the already-dirty `dist/`).
- Inspect changed-file status and diff to ensure prior dirty/untracked work is still present;
  verify no Firebase files, shared consumer behavior, deployment, or commit was touched.
- Final evidence:
  - `node --test tests/ai-match-lab.test.js` — 15/15 passed.
  - Start Vite with `node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5178`, then run
    `node ./node_modules/@playwright/test/cli.js test --config=playwright.ai-match-lab.config.js`
    — 4/4 passed. The dedicated Playwright config assumes this local Vite server is already up.
  - `node ./node_modules/vite/bin/vite.js build --outDir <unique-temp-directory> --emptyOutDir` —
    passed; output was written to
    `C:\Users\Arjun\AppData\Local\Temp\iq4u-ai-match-lab-final-d6b94b7ee9944addbf1a87a4d6ca56cf`.
  - `dist/` was already dirty, so builds were written to temporary directories.
  - Secret Manager API was enabled for `iq-4u-chess-classroom`; the secret
    `LICHESS_TOKEN_ENCRYPTION_KEY` has one enabled 32-byte key version. Its value was not logged
    or committed.
  - Firebase Functions were deployed and verified with `firebase functions:list`; the Lichess
    callables and stream endpoint were present.
  - The null-safe `/games` build was deployed to Firebase Hosting site
    `iq-4u-chess-classroom` (`https://iq-4u-chess-classroom.web.app`) from temporary build output,
    preserving the dirty `dist/` tree. No GitHub Pages deploy or commit was made.
- Remaining limitation: the live Lichess service path still needs one manual run with the user's
  dedicated Bot account. Code and mock integration are complete; do not represent mocks as live
  Lichess verification.

## Resume protocol for any AI/session

1. Read `AGENTS.md`, then `docs/AI/AI-RULES.md`, then `docs/README.md` and
   `docs/AI/AI-WORKFLOW.md`.
2. Read this complete plan, `docs/ARCHITECTURE.md`, `docs/engine/STOCKFISH.md`,
   `docs/engine/UCI-PROTOCOL.md`, and the Play module README/architecture/file map/wiring/debug
   guide before changing shared engine or Maia paths.
3. Inspect `git status --short` and the actual diffs for every file you intend to touch. Preserve
   all existing dirty and untracked files; do not restore, delete, overwrite, or include them by
   default. Never build into dirty `dist/`.
4. Find the first phase not marked COMPLETE, inspect its current source/tests and ledger, and
   continue there. Do not repeat completed phases unless new evidence invalidates them.
5. Make safe implementation decisions independently; do not request phase-by-phase approval.
   On errors, inspect the exact failure, fix the smallest compatible cause, record evidence, and
   continue. If an external prerequisite is unavailable (for example Bot OAuth), complete all
   mockable work and mark only the live check pending with the exact user action required.
6. After each phase, record status, changed files, commands, actual results, limitations, and next
   step in this file. Never claim unrun tests, successful engine execution, live API behavior, or
   performance improvements.
7. Do not deploy, mutate production data, commit, or expose secrets unless explicitly authorized.
   The Functions and Hosting releases in this task followed the user's explicit request. Keep the
   encryption key stable because changing it makes previously stored Lichess tokens unreadable.

## Lichess API references

- [Official API specification: OAuth PKCE, bot scope and API guidance](https://github.com/lichess-org/api/blob/master/doc/specs/lichess-api.yaml)
- [Official AI challenge endpoint, levels and accepted fields](https://github.com/lichess-org/api/blob/master/doc/specs/tags/challenges/api-challenge-ai.yaml)
- [Official Bot account upgrade requirements](https://github.com/lichess-org/api/blob/master/doc/specs/tags/bot/api-bot-account-upgrade.yaml)

## Phase ledger

| Phase | Status | Evidence / changed paths | Next action |
|---|---|---|---|
| 0. Source and compatibility audit | COMPLETE | Current source + official API contract reviewed; see Phase 0 | Complete |
| 1. Pure configuration/adapters | COMPLETE | `src/engine/matchLab/*`; 15 Node tests pass | Complete |
| 2. Local engine match controller | COMPLETE | `src/pages/games.jsx`; real browser Stockfish/Maia smoke + local match test | Complete |
| 3. Settings UI/persistence | COMPLETE | `src/components/games/MatchEngineSettings.jsx`, `src/pages/styles/games.css`, local history; 4 viewport checks pass | Complete |
| 4. Lichess Bot OAuth/API | IMPLEMENTED — LIVE CHECK PENDING | PKCE, encrypted server vault, authenticated Functions proxy/stream, refresh resume | User can connect dedicated BOT account for live verification |
| 5. Regression/isolated build/deploy/report | COMPLETE | Temporary production build; Functions and Firebase Hosting release on 2026-11-29 | No code phase remains |
| 6. Mobile status-layout regression follow-up | IMPLEMENTED — DEVICE QA PENDING | `src/pages/styles/games.css`: status slot has fixed 72px height, centered text, and internal overflow; isolated Vite build passed on 2026-11-30 | Verify status changes on a physical narrow-screen device |
