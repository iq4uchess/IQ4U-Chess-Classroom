Module: Ops
Document: DEPLOY
Version: 1.3
Last Updated: 2026-11-29
Last Verified: 2026-11-29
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
| `deploy:gh` | `gh-pages -d dist` | legacy GitHub Pages script; **not the production host** and does NOT build first |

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
4. Production hosting is Firebase Hosting (`.firebaserc` project `iq-4u-chess-classroom`);
   GitHub Pages is not used for production. If `dist/` contains pre-existing work, build to a
   temporary directory and point a temporary Firebase config's `hosting.public` to that absolute
   directory rather than overwriting `dist/`.

## Lichess Functions secret prerequisite

The Lichess Functions reference `LICHESS_TOKEN_ENCRYPTION_KEY` via `defineSecret`. Before the
first Functions deploy, enable the Secret Manager API for the Firebase project if needed, then
create the secret with `firebase functions:secrets:set LICHESS_TOKEN_ENCRYPTION_KEY`. Use a
cryptographically random 32-byte value (64 hexadecimal characters or base64) entered through the
CLI prompt/stdin; never commit it, put it in `.env`, or print it into a shared log. The Functions
bind the secret in `functions/src/index.js`. Keep the key stable while encrypted
`serverSecrets/lichessTokens/{uid}` records exist; rotating it makes those records undecryptable.

Deploy this backend with `firebase deploy --only functions`. If the project reports that
`secretmanager.googleapis.com` is disabled, enable it using Google Cloud Console or
`gcloud services enable secretmanager.googleapis.com --project <project-id>`; this requires
`serviceusage.services.enable`. Secret Manager and Functions deployment are independent of the
Hosting-only frontend release.

## RTDB Retention Automatic Deletion

The scheduled cleanup function `cleanupRtdbRetentionScheduled` runs every two days at 08:00
Asia/Kolkata (anchor 2026-12-06). Automatic deletion is controlled by the environment variable
`RTDB_RETENTION_DELETE_ENABLED` on the Cloud Run service.

**To activate automatic deletion:**
```bash
gcloud run services update cleanuprtdbretentionscheduled \
  --region=asia-southeast1 \
  --set-env-vars=RTDB_RETENTION_DELETE_ENABLED=true \
  --project=iq-4u-chess-classroom
```

**To disable automatic deletion (emergency rollback):**
```bash
gcloud run services update cleanuprtdbretentionscheduled \
  --region=asia-southeast1 \
  --set-env-vars=RTDB_RETENTION_DELETE_ENABLED=false \
  --project=iq-4u-chess-classroom
```

The variable is read as `process.env.RTDB_RETENTION_DELETE_ENABLED === "true"` in
`functions/src/rtdbRetention.js:29`. When false, the scheduler runs in dry-run mode only
(logging candidates without deleting). When true, it processes up to 10,000 queue entries per
run with 25 concurrent workers, using conditional transactions and generation checks.

Current schedule status can be inspected at `/retentionRuns/control` in RTDB.

## Teacher Lesson Access Permissions deployment

New callable `setTeacherLessonPermissionsCallable` (asia-southeast1) requires first-time deployment.
Previously deployed functions with source changes also require re-deployment.

**Deploy changed/new functions:**
```bash
firebase deploy --only functions:setTeacherLessonPermissionsCallable,functions:setTeacherControlCallable,functions:setTeacherAssignmentCallable,functions:cleanupRtdbRetentionScheduled,functions:listAuthorizationAccountsCallable,functions:setTrustedRoleCallable --project iq-4u-chess-classroom
```

**Deploy Security Rules:**
```bash
firebase deploy --only database --project iq-4u-chess-classroom
```

**Deploy Hosting (frontend enforcement):**
```bash
npm run deploy:hosting --project iq-4u-chess-classroom
```

Do NOT redeploy previously deployed storage hygiene Functions unless their source or dependencies changed. `RTDB_RETENTION_DELETE_ENABLED=true` must remain active on `cleanuprtdbretentionscheduled`.

## Hosting asset cache

`firebase.json` gives fingerprinted Vite output under `/assets/**` a one-year browser/CDN cache
(`public, max-age=31536000, immutable`). The filenames include build hashes, so changed content
gets a new URL. The version-stable Stockfish files under `/engine/` get a one-day cache until
their URLs include the full engine version; this avoids keeping a replaced engine under the same
URL for a year. A Hosting-only deployment is required for header changes to take effect.

> `deploy:gh` still skips the build. If you changed source, run `npm run build` before it.

## Hosting targets

- Firebase Hosting is the production host (`firebase deploy --only hosting`); the current site is
  `https://iq-4u-chess-classroom.web.app`.
- `deploy:gh` remains in `package.json` for legacy use only and is not the production deployment.

## Related Documents

- DEV-SCRIPTS.md
- ../GETTING-STARTED.md
- ../README.md
- ../ARCHITECTURE.md
- ../engine/STOCKFISH.md
