Module: Firebase
Document: Rules
Version: 1.6
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 3 source and RTDB rule review
Lifecycle: Current
Priority: 2
Related Documents: SCHEMA.md, FUNCTIONS.md, ../CODE-OWNERSHIP.md, ../ARCHITECTURE.md, ../INDEX.md
Owner: Docs System

# Firebase Security Rules

Source of truth: `database.rules.json`. For client Firebase paths, follow the repo checklist:
service function in `firebase.js` → update `database.rules.json` →
`firebase deploy --only database` → runtime-verify no `PERMISSION_DENIED` (see
`GETTING-STARTED.md`). Server-only operations use Cloud Functions/Admin SDK and require their own
authentication and role checks.

## What the rules enforce

- **Root:** `".read": false, ".write": false` — everything is denied unless
  explicitly allowed.
- **Lichess token vault:** `serverSecrets` explicitly denies RTDB client reads and writes. Only
  authenticated Cloud Functions access `serverSecrets/lichessTokens/{uid}` through the Admin SDK;
  the OAuth token is AES-256-GCM encrypted with a Secret Manager key before storage. Admin SDK
  access bypasses RTDB rules, so each callable scopes the record to the authenticated UID.
- **Auth required:** almost every subtree requires `auth != null` (e.g. `presence` write
  line 5; `rooms/$roomId` read/write lines 31-32; `profiles/$uid` lines 24-28).
- **Room creation** is gated: `rooms/$roomId` write requires `!data.exists() &&
  newData.child('meta').child('createdBy').val() === auth.uid` (line 34).
- **`gameConfig`** is the most restrictive: write requires the creator, `!data.exists()`, and
  `newData.locked === true` (line 49).
- **Legacy Answer/Undo locks** remain boolean projections with broad authenticated client
  writes. **Board Controls Lock is server-only:** `boardControlsLocks` has `.write: false`;
  scoped reads let the owning student and authorized teacher/platform admin observe the
  structured session/generation/lease projection. Writes and conditional release go through
  trusted Functions such as `setTeacherControlCallable` and teaching-session cleanup.
- **Tactics reviews** at `users/$uid/tacticsReview/$attemptId` can be read by the owner,
  assigned teacher or platform admin and cannot be written by clients. The compact
  `adminWatchIndex/tacticsReviews/$uid` is authenticated-readable and client-write denied;
  `recordTacticsReviewCallable` writes both via Admin SDK.
- Teacher/student assignment, teaching-session state, teacher-view projections, and operation
  receipts have no client-write grant beneath the root deny; trusted writes use Cloud Functions
  Admin SDK. `setTeacherControlCallable` validates the session and watch scope before it writes
  the server-owned Board Controls Lock. Legacy Answer/Undo locks still have broad writes.

## Critical caveat — rules are effectively OPEN

Despite the `auth != null` walls, the rules do NOT enforce per-user ownership on most
gameplay nodes. Concrete examples:

- `presence/$uid` write is `"$uid === auth.uid || auth != null"` (`database.rules.json:8`)
  — the `|| auth != null` makes it **always true**, so any signed-in user can write any
  presence node.
- `rooms/$roomId/board`, `/participants`, `/spectators`, `/history`, `/clockState`,
  `/voiceCall`, etc. are all `".write": "auth != null"` (lines 61, 65, 82, 85, ...).
- Admin match seats are stored under `rooms/$roomId/meta/matchSeats`, so they inherit the
  existing broad `meta` read/write rule. The join handler uses a transaction to avoid accidental
  double claims, but any authenticated modified client can still alter them.
- `liveBoards/$uid` write is `"$uid === auth.uid || auth != null"` (line 106) — also
  effectively any authenticated user.
- `boardControlsLocks` and review records have their own narrower server-write rules; `serverSecrets` is intentionally excluded from that client access: its explicit false rules and
  the root deny prevent clients from reading or writing credential records.

**Implication for AI assistants (per `AI-RULES.md` Hard DON'T #2):** client-side move
gating such as `getRoomMovePermission` (`src/utils/playRoomPerm.js` since Play-refactor
phase C7) is NOT a security boundary. `applyRoomMove` runs its callback in the client; its
transaction keeps concurrent board updates consistent, but broad RTDB write rules do not make
its color/turn checks authoritative against a modified client. Only deploy stronger RTDB
validation or trusted server-side code if these gameplay constraints must be security-enforced.
Never assume a hidden control is enforced server-side, and never add "security" by hiding a
control in the client.

Note on the ongoing Play refactor (`.kilo/plans/play-refactor-plan.md`):
`getRoomMovePermission` moved out of `src/pages/play.jsx` in phase C7 and now lives in
`src/utils/playRoomPerm.js`, which imports the colour resolver it depends on,
`getConfiguredPlayerColor`, from `src/utils/playFormat.js` (phase C6). `play.jsx` keeps only a
zero-argument wrapper of the same name that forwards the eight refs the gate reads, so its
three call sites (`updateGround`, `handlePlayerMove`, `syncRoomMove`) are unchanged. Neither
move changes the above — both are client-side and remain non-authoritative.

## Related Documents

- SCHEMA.md
- FUNCTIONS.md
- ../CODE-OWNERSHIP.md
- ../ARCHITECTURE.md
- ../INDEX.md
