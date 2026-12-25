Module: Root
Document: Getting Started
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 7496528f611cb93efaeb524c76aabbfd3a363c50
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, CODE-OWNERSHIP.md, firebase/SCHEMA.md, tests/PLAYWRIGHT.md, tests/OVERVIEW.md, ops/DEPLOY.md
Owner: Docs System

# Getting Started

## Prerequisites

- Node.js (version compatible with Vite 7 / React 19 — see `package.json`).
- Firebase project credentials are compiled into `src/services/firebase.js:27-36` (hard-coded apiKey — do NOT treat as a secret to protect by obscurity; see `CODE-OWNERSHIP.md`).

## Install

```
npm install
```

## Environment variables

`.env.example` documents ONLY `PLAYWRIGHT_ADMIN_EMAIL` / `PLAYWRIGHT_ADMIN_PASSWORD`
(evidence: `.env.example:1-2`).

> WARNING — split env naming: `tests/auth.setup.js` and `scripts/answer-lock-runtime.mjs`
> read `VITE_ADMIN_EMAIL` / `VITE_ADMIN_PASSWORD` / `VITE_STUDENT_EMAIL` /
> `VITE_STUDENT_PASSWORD` (evidence: `tests/auth.setup.js:10-11`, `:20-21`). These are NOT
> documented in `.env.example`. When adding test/CI credentials, set BOTH the `PLAYWRIGHT_*`
> and `VITE_*` families or the auth setup will fail.

## Develop

```
npm run dev
```

`predev` runs `node scripts/copy-engine.js` (evidence: `package.json:9`), which copies
`stockfish-17.1-asm-341ff22.js` from `node_modules/stockfish/src/` into `public/engine/`
(evidence: `scripts/copy-engine.js`). **If you skip this, the engine worker 404s.** Vite
serves on `http://localhost:5173`.

## Build

```
npm run build
```

`prebuild` also runs `scripts/copy-engine.js` (evidence: `package.json:11`). Output → `dist/`.

## Test (Playwright)

```
npx playwright test                                                 # main suite
npx playwright test --config=playwright.bugs.config.js              # online-play bug suite
npx playwright test --config=playwright.repro.config.js            # last-move repro only
```

> WARNING — known breakage (do NOT rely on the default command yet):
> - `tests/auth.setup.js` calls `page.goto('/')` (evidence: `tests/auth.setup.js:9`, `:19`),
>   but none of the three Playwright configs define `use.baseURL` (verified: no `baseURL`
>   anywhere in `playwright.config.js`, `playwright.bugs.config.js`, `playwright.repro.config.js`).
>   Relative navigation therefore fails; the setup project is currently broken.
> - The default `npx playwright test` recursively includes `tests/bugs/*`, which runs against
>   the **live production Firebase RTDB** and mutates real data. Run it ONLY with explicit
>   user consent. See `tests/PLAYWRIGHT.md` (Phase 5) for the full warning.

There is no `test` script, no lint, and no typecheck in `package.json`. See `tests/OVERVIEW.md`
(Phase 5) for the spec inventory.

## Deploy

```
npm run deploy          # predeploy builds, then `firebase deploy`
npm run deploy:hosting  # builds first, then firebase deploy --only hosting
```

GitHub is source control only; GitHub Pages publishing is disabled. Firebase is the
exclusive production platform. Every production deploy requires explicit owner approval
for the verified source and scope. See `docs/ops/DEPLOY.md`.

## Firebase feature checklist

When adding a new Firebase feature, follow this sequence (from the repo-root `Readme`):

1. Add the service function in `src/services/firebase.js`.
2. Update `database.rules.json`.
3. `firebase deploy --only database`.
4. Runtime-verify the write succeeds with no `PERMISSION_DENIED`.

## Related Documents

- README.md
- ARCHITECTURE.md
- CODE-OWNERSHIP.md
- firebase/SCHEMA.md
- tests/PLAYWRIGHT.md
- tests/OVERVIEW.md
- ops/DEPLOY.md
