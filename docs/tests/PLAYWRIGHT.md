Module: Tests
Document: PLAYWRIGHT
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 7db9538333f2d445e2b83c7a7ca07998950526a0
Lifecycle: Current
Priority: 4
Related Documents: OVERVIEW.md, LOCAL-TOOLS.md, ../GETTING-STARTED.md, ../CODE-OWNERSHIP.md, ../AI/AI-RULES.md, ../firebase/RULES.md
Owner: Docs System

# Tests — Playwright Configs

## The three configs

| Aspect | `playwright.config.js` (default) | `playwright.bugs.config.js` | `playwright.repro.config.js` |
|---|---|---|---|
| testDir | `./tests` | `./tests/bugs` | `./tests` |
| testMatch | `/.*\.spec\.js/` | `/.*\.spec\.js/` | `'**/lastmove-repro.spec.js'` |
| Projects | `setup` + `playwright-tests` | `bugs` (single) | `repro` (single) |
| timeout | 60000 | 180000 | 60000 |
| retries | 1 | 0 | 0 |
| workers | 1 | 1 | 1 |
| storageState | `playwright/.auth/user.json` | none | none |
| setup project | runs `auth.setup.js` | none | none |
| webServer | `npm run dev` @ :5173 | `npm run dev` @ :5173 | `npm run dev` @ :5173 |

## How to run (working commands)

- Full default suite: `npx playwright test` (uses `playwright.config.js`) → runs **only**
  `tests/` (23 files). It does **not** include `tests/bugs/`.
- Bugs / live-Firebase suite: `npx playwright test --config=playwright.bugs.config.js` →
  runs `tests/bugs/`.
- Single repro: `npx playwright test --config=playwright.repro.config.js`.

## Broken `auth.setup.js` (filename mismatch)

`tests/auth.setup.js:5`–`:6` writes **`playwright/.auth/admin.json`** and
**`playwright/.auth/student.json`**. But the consuming `playwright-tests` project in
`playwright.config.js:25` requests `storageState: 'playwright/.auth/user.json'`. The setup
project creates `admin.json`/`student.json`; the test project looks for `user.json` → the
auth storage is effectively **not found** by the tests that depend on it.

The blueprint (§2.6, §15 R4) also notes `auth.setup.js` has "no `baseURL`". In practice
Playwright infers `baseURL` from `webServer.url`, so `page.goto('/')` resolves; the concrete,
confirmed defect is the **storage-state filename mismatch** above.

## LIVE-FIREBASE WARNING (critical)

The `tests/bugs/` suite is a **production RTDB regression suite**. Several specs write real
data:
- `live-puzzle-stats.spec.js:123` — every student writes a puzzle session to Firebase.
- `online-undo-presence-break.spec.js` — deletes live data + refresh.
- `startpos-fen-proof.spec.js`, `undo-next-move-sync.spec.js` — sync against live boards.

> **Never run the bugs suite against live Firebase without explicit user consent**
> (per `../AI/AI-RULES.md`). These specs mutate `profiles/{uid}`, `liveBoards/{uid}`, rooms,
> etc. on the configured (often production) RTDB.

Note on the blueprint claim: §2.6 states "default `npx playwright test` recursively pulls in
the bugs suite against production." **The current source contradicts this** — the default
config's `testDir` is `./tests`, which excludes `tests/bugs`. The danger is instead the
**bugs config** (and any spec in `tests/` that touches Firebase, e.g. `firebase.spec.js`).
Documented as a source-vs-blueprint mismatch; treat the live-Firebase risk as real for both
the bugs config and Firebase-writing specs.

## Related Documents

- OVERVIEW.md
- LOCAL-TOOLS.md
- ../GETTING-STARTED.md
- ../CODE-OWNERSHIP.md
- ../AI/AI-RULES.md
- ../firebase/RULES.md
