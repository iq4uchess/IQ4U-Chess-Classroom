Module: Play / Engine
Document: Maia Integration Plan
Version: 1.3
Last Updated: 2026-11-29
Last Verified: 2026-11-29
Verified Against: project worker/runtime and MIT upstream repositories
Lifecycle: Complete
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, DATA-FLOW.md, DEBUG-GUIDE.md, TRAINING.md, ../../engine/STOCKFISH.md, ../../engine/UCI-PROTOCOL.md, ../../firebase/SCHEMA.md
Owner: Play + Engine

# Maia Integration Plan

## Goal

Use a Maia model only to choose the opponent move for **Play page → Play with AI**.
Keep Stockfish available for analysis and every current Stockfish consumer, including
Admin, Tactics Trainer, Opportunity Training, Decision Making Score, and CPL. Maia must
not become a shared replacement for the Stockfish worker or its consumers.

The user selected Maia-2 for Play with AI and approved the 93 MB `rapid` fp32 ONNX model
(93,238,685 bytes). The model is copied to `public/models/maia2-rapid.onnx` from the
MIT-licensed `ChessWaveIO/maia2-uci` repository at commit
`05d51ac73ca3ad006882f8956c848fe2411ce718`; its SHA-256 is recorded beside the model.
The original Maia-2 weights are attributed to CSSLab under MIT. The app loads the model
locally on demand in a Maia-only worker and caches it with the Cache API. This means a
large first download; browser checks confirmed subsequent worker loads use the cache.
No Maia server is used or planned.
## Current verified boundaries

- `src/hooks/play/usePlayAiEngine.js` owns `maybeMakeAiMove`. It already declines to run
  when a room is active, checks the selected side, and applies the returned move through
  the existing Play callback.
- `src/pages/play.jsx` binds the local Play with AI request callback to
  `src/engine/maia/consumers/playWithAiAdapter.js`; it no longer imports or calls the
  Stockfish Play service.
- `src/engine/stockfish/workerFactory.js` creates Stockfish workers. The shared worker
  contract in `src/shared/stockfish/StockfishWorker.js` is locked and must not be changed
  for Maia.
- Maia-3's engine repository documents Python/PyTorch UCI inference and 5M, 23M and
  79M model variants. Its README recommends 5M as the first CPU model. The official Maia
  web platform separately documents browser-side Maia inference through ONNX Runtime Web.
  Its frontend repository is GPL-3.0, so treat it as an architectural reference until its
  reuse/license implications are reviewed.
- License audit (2026-11-23): CSSLab's Maia-3 code repository contains an AGPL-3.0
  license. The official 5M model card says CC BY 4.0 applies to the paper and refers code
  and weights licensing back to the repository; it does not provide a distinct model
  weight license statement. Therefore the exact permission to redistribute the weights
  inside this Firebase-hosted app is unresolved; do not bundle them yet.
- A community `maia3-js` npm package documents a browser API using `onnxruntime-web`; its
  5M model is about 21 MB, while larger variants download on first use and are cached.
  It is not an official CSSLab package. Its MIT package license does not by itself prove
  that it can relicense or redistribute the upstream model weights. Resolve exact package
  and weight licensing before packaging either code or weights.
- A second candidate is the community `@indiefoundry/maia2-onnx` package. Its repository
  documents browser/WebAssembly ONNX Runtime use and states that the exported model files
  are Maia-2 weights from CSSLab distributed under MIT; its `NOTICE` requires keeping that
  notice when redistributing the ONNX models. The official CSSLab Maia-2 repository also
  declares MIT. Its model variants are 27–85 MB; the repository reports browser-runtime
  checks hosted in Node, not real-browser/mobile measurements. Treat this as clearer
  published weight-license evidence than Maia-3, but still verify the exact package/model
  version and keep required notices before shipping.
- Maia-3 exposes rating conditioning and move sampling options. It can use reconstructed
  UCI move history; a FEN-only request loses that history context. The Play integration
  must investigate how to serialize history for loaded FENs and normal games.

Evidence links: [Maia-3 repository](https://github.com/CSSLab/maia3),
[Maia-3 5M model card](https://huggingface.co/UofTCSSLab/Maia3-5M),
[official Maia web platform](https://github.com/CSSLab/maia-platform-frontend),
[community maia3-js package](https://www.npmjs.com/package/maia3-js),
[maia3-js browser README](https://huggingface.co/cemoss17/maia3-onnx/blob/main/README.md),
[Maia-2 repository](https://github.com/CSSLab/maia2),
[Maia-2 ONNX browser package](https://github.com/IndieFoundry/maia2-onnx),
[Maia-2 ONNX license](https://github.com/IndieFoundry/maia2-onnx/blob/main/LICENSE),
[Maia-2 ONNX model NOTICE](https://github.com/IndieFoundry/maia2-onnx/blob/main/NOTICE),
[ChessWaveIO Maia-2 ONNX model and MIT license](https://github.com/ChessWaveIO/maia2-uci), [ChessWaveIO model MIT license](https://github.com/ChessWaveIO/maia2-uci/blob/main/LICENSE),
[Maia-1 repository](https://github.com/CSSLab/maia-chess).

## Non-negotiable isolation rules

1. Maia owns a separate engine namespace, worker, lifecycle, adapter, settings, and
   diagnostics. Do not put Maia commands or model logic in Stockfish's worker factory,
   Stockfish adapters, or Stockfish log contract.
2. Only the local Play with AI opponent request may call Maia. Online rooms, online
   friends, Admin-generated links, Admin analysis, Tactics Trainer, and Opportunity
   Training must continue on their existing paths.
3. Maia returns a candidate move only. The existing Play code remains responsible for
   turn/request staleness checks, legal-move validation, and applying the move. The
   existing application path may continue its current Admin/live-board mirroring; Maia
   must not write to Firebase or change that path.
4. Do not import Firebase from the Maia engine namespace. Do not edit Firebase rules,
   schemas, room services, presence, clock, notation/history sync, or Admin/play sync as
   part of Maia integration.
5. Do not change `src/shared/stockfish/StockfishWorker.js`, Stockfish asset versioning,
   or the existing Stockfish analysis consumers to add Maia.
6. Keep the existing Play with AI controls and layout. Any UI or level-control change
   needs a separate user decision.
7. Every request needs a request identifier, cancellation, stale-result rejection, and
   worker cleanup. A result from an old turn must never reach `applyMove`.
8. Keep Maia diagnostics separate from `window.__engineLogs`; that buffer is an existing
   Stockfish instrumentation contract.
9. The working tree already contains unrelated user changes, including shared Stockfish
   and Play files. Before each implementation phase, record the initial status of the files
   it may touch. Never reset, clean, stash, overwrite, or revert unrelated existing work.

## Proposed structure (confirm after Phase 1)

Keep reusable model/runtime code separate from the Play-specific consumer mapping. The
exact files depend on whether the approved Maia runtime is a browser worker, a WASM
runtime, or another client-side option.

```text
src/engine/maia/
  runtime/                 model loading and inference only
  worker/                  shared core plus Vite dev/prod worker entries
  handlers/                rating profile, sampling, history conversion
  consumers/
    playWithAiAdapter.js    Play AI request/cancel/dispose interface
```

Keep these ownership rules even if the eventual runtime needs a different file layout:

- Engine core has no React, Play UI, or Firebase imports.
- Consumer adapter owns request serialization, response parsing, cancellation, and
  lifecycle; it does not mutate board or room state.
- `usePlayAiEngine` selects the Maia adapter only for local Play with AI. Its final move
  still passes through the existing Play move callback.
- A later feature can add its own consumer adapter without changing Play with AI or
  importing Play-specific state into the Maia core.

## Phases and acceptance gates

Status values: `PENDING`, `IN PROGRESS`, `DONE`, `BLOCKED`, or `NEEDS USER DECISION`.
Mark a phase `DONE` only when its acceptance evidence is recorded below. A phase that is
partially complete remains `IN PROGRESS`; do not infer completion from elapsed time or
from a prior conversation.

| Phase | Work | Status | Exit evidence |
|---|---|---|---|
| 0 — Plan and isolation contract | Record scope, boundaries, phases, and recovery procedure in this document. | DONE | This plan is indexed from Play docs; no production source changed in Phase 0. |
| 1 - Runtime/model feasibility | Verify the selected Maia-2 client runtime, licensing path, model behavior, and static-hosting fit. Defer mobile performance to Phase 5. | DONE | User approved the 93 MB rapid fp32 model. Browser execution passed in a desktop headless browser in dev and production preview; Firebase Hosting and mobile behavior remain Phase 5 checks. |
| 2 - Isolated Maia engine core | Implement only the approved Maia runtime, separate worker protocol, request IDs, cancellation/termination, model-load errors, and Maia-only diagnostics. No Play integration yet. | DONE | Model hash and licenses are recorded. Project runtime returned legal moves in Node and desktop browser in dev and production preview; Cache API reuse and worker lifecycle were verified. No Play/Firebase/Stockfish routing changed. |
| 3 - Maia consumer handler and difficulty mapping | Add reusable rating/sampling settings and the Play consumer adapter. Map Maia Levels 0-10 to its 11 Elo categories. | DONE | User approved 11 Elo buckets, gradually adjusted sampling temperature, and opponent Elo 1500. The original mapping was later revised to direct 1100–2100 labels. |
| 4 — Play with AI routing | Replace only the local Play with AI move-provider call. Preserve existing color/turn guards, stop/reset behavior, display delay, legal application path, and current non-room behavior. Keep online-room requests excluded. | DONE | `usePlayAiEngine` now requests through Maia; existing move application, side/turn checks, room exclusion, and 2800 ms minimum display delay remain. `stopAi` cancels pending work and disposes the worker on stop, reset, level/color/room changes, game end, and unmount. Play no longer imports `playEngineService.js`; no Firebase or shared Stockfish worker path changed. Production build and browser inference passed; Phase 5 regression and Hosting-emulator review are recorded below. |
| 5 — Regression and performance review | Verify existing Play interactions and Firebase sync, confirm Admin/Tactics/Training still use Stockfish, record model load and move latency on desktop/mobile, and update architecture/wiring/debug docs. | DONE | Isolated production build passed; 6 focused Playwright tests passed against the local app (legal move, no Stockfish logs, Elo labels, reset recovery, stop/late-result cancellation, and rapid toggles). Firebase Hosting Emulator served `/play`, the 93,238,685-byte model, production worker, and ONNX WASM with HTTP 200. iPhone 13 browser emulation at 390 px had no horizontal overflow and generated legal moves at Levels 0, 10, and 20. Play AI selector labels show both Level and Maia Elo. Source review confirms room exclusion and unchanged Stockfish consumers; no Firebase sync code changed. Live production Hosting, physical-device/mobile-network timing, and live Firebase sync were not exercised (no deploy or live-data tests). |
| 6 — Maia level selector and temperature settings | Keep the Maia-only 0–10 selector, direct 1100–2100 labels, and approved per-level temperature schedule. | IN PROGRESS | Source and documentation updates are present. The plan records that runtime acceptance checks for this phase remain pending; do not treat this as verified. |
| 7 — Local rating-matched opening book | Stream the approved Lichess CC0 rated-standard dump locally, retain Rapid games with closely matched player ratings, build a compact book for Maia Levels 4–10, and use it for the first five full moves before falling back to Maia. | DONE | At the user's direction, stopped the source scan at the 24,100,000-record committed checkpoint. It contains 1,981,459 qualifying games across buckets (1500: 400,538; 1600: 393,156; 1700: 368,147; 1800: 321,868; 1900: 248,816; 2000: 161,364; 2100: 87,570). Generated 7 assets with 57,080 positions total, 8,790,013 bytes (8.38 MiB). Every JSON parsed and every stored UCI move validated legal against its FEN. `npm run build` passed and copied all seven assets to `dist/books/`. This is an intentionally partial scan of the October dump (`completeSource:false`); no raw PGN is in the app bundle. |

### Phase 1 decision checklist

- [x] Runtime runs in an actual desktop browser on localhost and a production build preview using the selected 93 MB model. Firebase Hosting deployment-path confirmation is reserved for Phase 5; no deploy was run.
      (Phase 5 gate, before routing Play or deployment).
- [x] No always-on Maia server or external move API is required (the selected runtime is
      browser-side ONNX Runtime Web/WASM; serverless Node was not selected).
- [x] Selected model and inference code have a documented license path for this project and its
  deployment/distribution model; preserve the package/model notices.
- [x] Pin the package/runtime and produce/hash the approved 93 MB rapid fp32 model. The compact int8-fp16 variant is no longer the selected artifact.
  model export is currently blocked by Application Control denying NumPy's native DLL.
- [ ] Measure model download/cache behavior and first/repeat-use latency on a physical mobile device and mobile network; browser emulation was checked in Phase 5, but it does not represent device performance or a real network.
- [x] Maia-2 is position-conditioned (FEN plus self/opponent rating categories), not a
      multi-position-history model. Play can pass the current FEN; model-level game-history
      conditioning is not available.
- [x] User approved Maia-2, browser WASM, and the 93 MB model/download tradeoff on 2026-11-23.

### Final acceptance checklist

- [x] Maia is called only for local Play with AI.
- [x] Online friends, invite links, Admin, Tactics Trainer, and training evaluation retain
  their existing engine and sync paths.
- [x] No Maia code imports Firebase or writes Firebase data.
- [x] The same Play move-application path and existing live-board mirror handle the AI move.
- [x] Illegal, stale, cancelled, duplicate, and late engine responses cannot move the board.
- [x] Stop, Reset, side/level changes, page teardown, and game end clean up the Maia request
  and worker safely.
- [x] Stockfish worker, analysis consumers, `window.__engineLogs`, and their contracts are
  unchanged.
- [x] Maia runtime/model asset paths work on localhost and the Firebase Hosting Emulator; no `file://`
  requirement is introduced.
- [x] Performance, model size, loading behavior, and known limitations are documented.

## Resume and automatic progress detection

Use this section whenever work resumes after a pause, compaction, new session, or interrupted
tool call. The plan file and working tree are the source of truth; conversation memory is not.

1. Read this whole plan, then read the current Play README, architecture, wiring, data flow,
   debug guide, and the relevant engine docs before changing production code.
2. Inspect the current source and working-tree diff for the Maia paths listed in this plan.
   Record pre-existing dirty files before editing; do not assume a prior edit or phase
   survived an interruption, and do not revert the user's unrelated work.
3. For each phase, compare actual files and recorded verification with its exit evidence:
   - all evidence present: `DONE`;
   - some work/evidence present: `IN PROGRESS`;
   - no phase artifacts: `PENDING`;
   - blocked on a concrete outside dependency or user decision: `BLOCKED` or
     `NEEDS USER DECISION`, with the exact blocker recorded.
4. Reconcile the phase table with the source before doing new work. Never repeat a `DONE`
   phase unless new evidence invalidates it. Never mark a phase complete because code merely
   exists; its acceptance evidence must also exist.
5. Before ending an implementation turn, update the phase status, files changed, verification
   performed, remaining work, and next concrete action in the progress log below. If the turn
   ends unexpectedly, reconstruct these fields from the working-tree diff and verification
   artifacts before continuing.
6. Stop at a user-decision gate. Do not choose a model/runtime, licensing approach, rating
   mapping, or server deployment by assumption.
7. Keep work phase-sized. A later phase must not start while its prerequisite is pending or
   awaiting user approval.

## Progress log

### Phase 6 — Maia level selector and temperature settings (IN PROGRESS)

- The selector now contains only Maia Levels 0–10 with direct 1100–2100 labels. The previously considered Very Easy/Easy options were removed from the UI and their unused custom handler was deleted at the user's direction.
- Saved legacy 0–20 levels migrate to the new 0–10 range. Older saved Very Easy/Easy values fall back to Level 10. The default is Maia Level 10.
- The current per-level temperature schedule is 10.0, 8.0, 5.0, 1.3, 0.6, 1.5, 1.0, 0.8, 0.5, 0.25, 0.0 (Levels 0–10). The user-approved Play-only profile update changes Levels 3 and 4 to 1.3 and 0.6; all other levels are unchanged. Maia self-Elo and opponent Elo both match the selected level (1100–2100), and minimum probability remains 0.01 with all legal moves available and random sampling.
- For Levels 4–10, the opening book remains first priority through plies 0–9. If lookup misses and Maia supplies the move, that fallback alone uses temperature 0; book sampling is unchanged, and the selected level temperature resumes at ply 10.
- Updated the root Readme, Play README, architecture, wiring, data flow, debug guide, and this plan.
- No build or browser checks were run for this phase; source/runtime acceptance evidence remains pending.
- Next: perform the approved runtime acceptance checks and record results before marking this phase done.

### Phase 7 — Local rating-matched opening book (DONE)

- Historical record: Approved source was Lichess October 2026 rated standard PGN dump, CC0. The local compressed source was downloaded exactly (30,982,323,881 bytes); the user approved using records through the 24.1 million-record committed checkpoint rather than waiting for the entire dump to be parsed. The compressed source is a local build input only.
- Builder filters Rated Rapid games, rejects games where player ratings differ by more than 200, maps the average rating to the nearest 1500–2100 bucket (within 50 Elo), and aggregates the first 10 plies. Positions require at least 25 games in that bucket. It writes one compact JSON per Elo bucket so a browser only requests the selected level's book.
- Play Levels 4–10 consult the exact four-field FEN and sample a move by observed game frequency; selected UCI moves are checked against `chess.js` legal moves. During plies 0–9, knight moves back to their own original home square are excluded. On the AI's first move (ply 0 or 1), a- and h-pawn pushes are excluded in both book selection and Maia sampling. If no eligible book move remains, or on any miss/load/parse/legality error, Maia is used. Levels 0–3 and ply 10+ use Maia.
- The book handler is separate under `src/engine/maia/handlers/`; it does not touch Firebase, shared Stockfish, room sync, or the board move application path. Stale/cancelled requests are discarded before a Maia fallback worker can be created.
- Historical implementation added a builder, pinned Python requirements, and CC0 notice. The lookup handler, builder, requirements, and notice have since been removed. Generated book files and ignored build inputs remain locally because recursive workspace deletion was blocked by command policy; see Phase 8.
- Historical rebuild command (no longer available after removing the builder): `python scripts/build-maia-opening-book.py ...`.
- Builder smoke check: generated and parsed seven bucket assets from a local 30-game compressed PGN fixture; the 1500 bucket contained 10 positions and the initial `e2e4` count was 30. Python compile check and Vite production build passed. An invalid JSON closing delimiter discovered by this check was corrected before processing the source.
- User-approved runtime rules: during plies 0–9, exclude a knight move back to its side-specific original home square (b1/g1 or b8/g8); on the AI's first move, exclude an a- or h-pawn push from both book and Maia choices. Frequency-weight the remaining book moves; if none remain, fall back to Maia. This prevents the observed 1600-bucket Nf6–g8 retreat and rook-pawn first moves.
- Validation: parsed all 7 final assets and checked every stored UCI move for legality against its FEN. `npm run build` passed; Vite copied all assets to `dist/books/`. A local Vite preview returned HTTP 200 / `application/json` for a per-level book file. Total book size is 8,790,013 bytes (8.38 MiB), each per-level file is 0.40–1.66 MiB. This is below Firebase Hosting's 2 GB per-file and 10 GB storage limits; no deployment was performed.

| Date | Phase | Status | Evidence / files | Next action |
|---|---|---|---|---|
| 2026-11-23 | 0 | DONE | This plan created; Play AI hook, adapter, worker factory, and Maia official source reviewed. No production code changed. | Complete Phase 1 feasibility for the selected Maia-2 candidate. |
| 2026-11-23 | 1 | DONE | Pinned `@indiefoundry/maia2-onnx@0.1.0` and `onnxruntime-web@1.30.0`. Feasibility first used a 93 MB fp32 Maia-2 rapid ONNX probe in Node-hosted WASM. User then approved this model size for local app delivery; the exact source artifact is recorded in Phase 2. | Phase 2 implemented and verified in browser. |
| 2026-11-23 | 2 | DONE | Added separate Maia runtime, request protocol, worker client, shared worker core, dev and production worker entries, and Maia-only inference metrics. Added `public/models/maia2-rapid.onnx` (93,238,685 bytes, SHA-256 `7b46936e13ae0adb8758805f983b2161e7de9ee48c4eb63c626e3cb682b0b655`) from `ChessWaveIO/maia2-uci` commit `05d51ac73ca3ad006882f8956c848fe2411ce718`; added the source MIT license, Maia-2 MIT model notice and `@indiefoundry/maia2-onnx` MIT license. Node and headless Chromium inference returned 20 legal moves; production preview first model initialization was ~3.0 s, first inference ~62 ms, and a second worker reused Cache API data (~0.47 s load). Dev preview first model initialization was ~0.97 s, inference ~59 ms, cache reuse ~0.48 s. Worker cancellation, stale-result suppression, pending settlement and termination passed a browser harness. Isolated Vite production build passed with a 14,239,897-byte ONNX Runtime WASM asset. No Play, Firebase, Stockfish, UI or existing synchronization source was changed. | Phase 3 mapping decision received; implement the adapter and local Play routing. |
| 2026-11-23 | 3–4 | DONE | Added the Maia strength profile and Play consumer adapter. Previous Levels 0–20 mapping was revised in Phase 6 to direct 1100–2100 Elo levels. Opponent Elo remains 1500; temperature range remains 1.25 to 0.8. No shared Stockfish/Firebase/sync routing changed. | Phase 5 regression review completed. |
| 2026-11-29 | 6 | IN PROGRESS | Applied the user-approved Play profile temperatures for Levels 3/4 (1.3/0.6); all other profile values and the existing Stockfish first-five-AI-moves route remain unchanged. Added `tests/play-strength-profile.test.js`; its focused Node tests passed (2/2), and a temporary-directory Vite production build passed. Direct Node import of the adapter is unsupported because its worker client imports an ONNX `?url` asset; the production Vite build validates that integration path. | Runtime/device acceptance remains pending; no deployment performed. |
| 2026-11-23 | 5 | DONE | Added combined `Level N · Elo` labels to all 21 options. App production build passed (451 modules); existing multi-megabyte lesson chunks still emit Vite's >500 kB warning. Six focused local Playwright tests passed. Firebase Hosting Emulator served `/play` SPA fallback, the 93,238,685-byte model, production worker, and 14,239,897-byte WASM with HTTP 200. iPhone 13 emulation at 390 px had no horizontal overflow; Levels 0/10/20 each returned legal moves. First model initialization was ~2.94 s and three level searches were ~37–61 ms after load; desktop browser validation measured ~3.07 s initialization and ~79 ms inference. Reviewed room guard, AI cleanup dependencies, and separate Stockfish consumers; no Firebase synchronization source was changed. Not tested: live deployment, physical mobile devices/networks, or live Firebase sync. | Completed. A real-device or live deployment review requires a separate request. |
| 2026-11-23 | 7 | IN PROGRESS | Downloaded the official October 2026 Lichess dump (30,982,323,881 bytes). Stopped processing at the user's requested 24.1M-record checkpoint, with 1,981,459 accepted Rapid games. Generated seven Elo buckets totaling 8,790,013 bytes and 57,080 positions; bucket position counts are recorded above. Every JSON parsed and all stored moves were legal for their FEN. `npm run build` passed and emitted all assets under `dist/books/`. A local preview served a selected bucket with HTTP 200. Runtime filters exclude knight home-square returns during the book window and rook-pawn pushes on the AI's first move, including Maia fallback. Hosting quotas are met by a wide margin. No deploy or browser runtime session was performed. The filter changes built successfully with npm run build; browser and live Hosting verification remain pending. | Build and check the Play with AI first move, then deploy the Hosting build.

## Decisions and unresolved questions

- **Approved scope:** Maia opponent moves for Play with AI only; Stockfish remains the
  analysis engine for every existing Stockfish consumer.
- **Runtime:** Maia-2 in a separate browser worker using ONNX Runtime Web. No hosted Maia
  service or new server.
- **Model:** 93,238,685-byte rapid fp32 ONNX from `ChessWaveIO/maia2-uci` commit
  `05d51ac73ca3ad006882f8956c848fe2411ce718`, approved by the user. Its SHA-256 is stored
  in `public/models/maia2-rapid.onnx.sha256`. The 93 MB first download is cached locally
  using the Cache API.
- **Attribution:** preserve the ChessWaveIO MIT license, the Maia-2/CSSLab MIT notice, and
  the `@indiefoundry/maia2-onnx` MIT license for the encoding/decoding code.
- **Maia mapping:** Play levels 0–10 map both Maia self-Elo and opponent Elo to 1100–2100 in 100-point steps. Current per-level temperatures are `[10.0, 8.0, 5.0, 1.3, 0.6, 1.5, 1.0, 0.8, 0.5, 0.25, 0.0]`. The Play consumer keeps minimum probability 0.01, all legal moves, and random sampling.
- Maia-2's package has 11 rating categories: below 1100, 1100–1199, …, 1900–1999, and 2000+. Therefore displayed 2000 and 2100 both use its top category; the gradually lower sampling temperature still differentiates those Play levels.
- **UI:** selector contains Maia levels only, with labels `Level N – E` where E is the displayed self-Elo. The previously proposed Very Easy/Easy options are not part of the current requirement.
- **Opening book (approved, implemented):** use the processed portion of Lichess CC0 October 2026 rated-standard source data, filter Rapid, bucket by average player rating at 1500–2100 (±50; maximum player gap 200), require 25 game appearances per position, and cover plies 0–9 for Levels 4–10. The scan intentionally stopped at 24.1 million records, producing 1,981,459 accepted games. Exclude knight moves back to their own home square during plies 0–9 and a-/h-pawn pushes on the AI's first move (also in Maia fallback); frequency-weight remaining moves, validate legality, then fall back to Maia if no eligible book move exists. No Lichess runtime API or server is involved. `completeSource:false` in asset metadata makes the partial corpus explicit.
- **Deployment:** no deployment is authorized by this plan.


### Phase 8 - Stockfish opening moves (IN PROGRESS)

- Scope: Levels 3-10 use Stockfish for the first five moves made by the AI side; no opening-book lookup is used. After the AI's fifth move, Maia resumes. Levels 0-2 stay Maia-only. Maia self-Elo and opponent Elo both match the selected level (1100-2100).
- Skill Level follows the selected Play level. Exact depth/time caps: L3 1/50 ms; L4 1/100 ms; L5 2/100 ms; L6 3/200 ms; L7 4/300 ms; L8 10/1000 ms; L9 15/1500 ms; L10 20/2000 ms. Stockfish ends search when either cap is reached.
- Added separate `playOpeningConfig.js` and `playOpeningAdapter.js`; the adapter logs through the existing engine log shape, bounds initialization/search, and owns its worker. A Stockfish failure falls back to Maia and suppresses repeated failed attempts for the current AI session. After the AI's fifth move, the opening worker is disposed.
- Existing Play turn/FEN guards, first-move rook-pawn restriction, move application, room exclusion, Firebase sync, UI, and other Stockfish consumers remain unchanged.
- The user's updated Maia temperatures are documented in `Readme` and `playStrengthProfile.js`: `[10.0, 8.0, 5.0, 1.3, 0.6, 1.5, 1.0, 0.8, 0.5, 0.25, 0.0]` for Levels 0-10. Levels 3-10 retain the existing first-five-AI-moves Stockfish opening route.
- Production build passed after the integration and failure-handling edits. No browser runtime or Hosting deployment was performed; those remain unverified.
