Module: Ops
Document: DEPLOY
Version: 1.2
Last Updated: 2026-11-23
Last Verified: 2026-11-23
Verified Against: working-tree source
Lifecycle: Current
Priority: 4
Related Documents: DEV-SCRIPTS.md, ../GETTING-STARTED.md, ../README.md, ../ARCHITECTURE.md, ../engine/STOCKFISH.md
Owner: Docs System

# Ops — Deploy

## npm scripts (evidence: `package.json:7`–`:17`)

| Script | Command | Notes |
|---|---|---|
| `dev` | `vite` | dev server; **predev** runs `node scripts/copy-engine.js` (`:9`) |
| `build` | `vite build` | **prebuild** runs `node scripts/copy-engine.js` (`:11`) — engine is copied before build |
| `preview` | `vite preview` | serves the `dist/` build |
| `predeploy` | `npm run build` | (`:13`) |
| `deploy` | `firebase deploy` | full Firebase deploy (hosting + any other deployed resources) |
| `predeploy:hosting` | `npm run build` | builds fresh `dist/` before Hosting deploy |
| `deploy:hosting` | `firebase deploy --only hosting` | Hosting-only deployment; npm runs `predeploy:hosting` first |
| `deploy:gh` | `gh-pages -d dist` | publishes `dist/` to GitHub Pages — **does NOT build first** |

## Engine staging

`scripts/copy-engine.js` (`:1`–`:13`) copies
`node_modules/stockfish/src/stockfish-17.1-asm-341ff22.js` → `public/engine/`. It runs on
both `predev` and `prebuild`, so the engine asset is always present locally and in `dist/`.
The version string is hardcoded here **and** in `src/shared/stockfish/StockfishWorker.js`
(see `../engine/STOCKFISH.md` — bump both).

## Deploy flow

1. `npm run deploy:hosting` (its predeploy hook runs `npm run build`, and prebuild copies the engine).
2. For raw `firebase deploy --only hosting`, run `npm run build` first.
3. The Admin match seat handler stores claims under the existing `rooms/$roomId/meta` rule, so
   this change needs a Hosting deploy only. Hosting does not publish Realtime Database rules;
   deploy database rules separately only when `database.rules.json` itself changes.

## Hosting asset cache

`firebase.json` gives fingerprinted Vite output under `/assets/**` a one-year browser/CDN cache
(`public, max-age=31536000, immutable`). The filenames include build hashes, so changed content
gets a new URL. The version-stable Stockfish files under `/engine/` get a one-day cache until
their URLs include the full engine version; this avoids keeping a replaced engine under the same
URL for a year. A Hosting-only deployment is required for header changes to take effect.

> `deploy:gh` still skips the build. If you changed source, run `npm run build` before it.

## Hosting targets

- Firebase Hosting via `firebase deploy` (`.firebaserc` is tracked — `git ls-files` shows
  it present).
- GitHub Pages via `deploy:gh`; `homepage` in `package.json:6` is set to
  `https://iq4uchess.github.io/IQ4U-Chess-Lessons`.

## Related Documents

- DEV-SCRIPTS.md
- ../GETTING-STARTED.md
- ../README.md
- ../ARCHITECTURE.md
- ../engine/STOCKFISH.md
