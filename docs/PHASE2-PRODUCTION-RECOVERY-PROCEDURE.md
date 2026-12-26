Module: Root
Document: Phase 2 — Production Recovery Procedure (C1/C3 Wedged Sessions)
Version: 1.0
Last Updated: 2026-12-19
Last Verified: 2026-12-19 (design only — no production access)
Verified Against: functions/src/teachingSessions.js (post-Phase-2 fix), functions/src/assignments.js (post-Phase-2 fix)
Lifecycle: Current
Priority: 1
Related Documents: docs/PHASE1-IMPLEMENTATION-PLAN.md, docs/firebase/SCHEMA.md, database.rules.json
Owner: Kilo; product/tech-lead approval required before execution

# Phase 2 — Production Recovery Procedure: Wedged studentTeachingControl Records

## Purpose

Recover the 5 production `studentTeachingControl` records stuck on `pendingEvent: claim-primary` (claim-primary wedge) without disrupting legitimate active sessions, without bypassing authorization, and without stale operations overwriting newer sessions.

**This procedure must NOT be executed during Phase 2 implementation.** It is the approved one-time recovery to be performed as part of the Phase 2 deployment. No production database writes are permitted in Phase 2 itself.

---

## Preconditions (all must be satisfied before execution)

1. Phase 2 code fixes deployed to production:
   - `functions/src/teachingSessions.js` — `getActiveAccount`-based platformAdmin authz + TTL pendingEvent recovery + post-commit failure clearing
   - `functions/src/assignments.js` — `getActiveAccount`-based implicit student + RTDB platformAdmin
   - `src/hooks/useAdminWatch.js` — cached-false release
2. `npm run build` green on the deployment commit.
3. Read-only diagnosis complete (step below) confirms the 5 records and their stall causes.
4. A maintenance window is scheduled; admin operators are available to monitor.
5. Rollback plan tested in emulator/staging.

---

## Affected RTDB paths

| Path | Purpose | Access |
|---|---|---|
| `studentTeachingControl/{studentUid}` | Session control record (5 wedged records) | Read-only diagnosis; Admin SDK write for recovery |
| `authorization/sessionAudit/{studentUid}/{eventKey}` | Audit trail for session operations | Read-only |
| `authorization/sessionOperationReceipts/{callerUid}/{operationId}` | Idempotency receipts | Read-only |
| `authorization/teacherStudentPairs/{teacherUid}/{studentUid}` | Teaching pair (assignment + watch) | Read-only |
| `authorization/users/{uid}` | Account roles and status | Read-only |
| `boardControlsLocks/{studentUid}` | Board controls lock (cleared on session end) | Read-only; may be cleared by end-session |

---

## Step 1 — Read-only production diagnosis (no writes)

Execute against production RTDB (read-only, anonymized — no tokens/emails/UIDs retained):

### 1.1 List the 5 wedged records

```
GET /studentTeachingControl
```

Filter: `hasPendingEvent === true` AND `pendingEvent.action === "claim-primary"`.

Expected: 5 records, each with:
- `pendingEvent.operationId`
- `pendingEvent.requestHash`
- `pendingEvent.createdAt` (timestamp of the stall)
- `pendingEvent.result` (may be null if the operation never completed)

### 1.2 Inspect sessionAudit for each wedged record

```
GET /authorization/sessionAudit/{studentUid}/{eventKey}
```

where `eventKey = sha256({ callerUid, studentUid, operationId, "claim-primary" })`.

Check: does an audit record exist? Does its `requestHash` match `pendingEvent.requestHash`?

- If audit exists with matching hash → the claim completed but `pendingEvent` was not cleared (post-commit verification failure).
- If audit does not exist → the claim was interrupted before audit write (transaction commit succeeded but post-commit failed).

### 1.3 Inspect sessionOperationReceipts for each wedged record

```
GET /authorization/sessionOperationReceipts/{callerUid}/{sha256(operationId)}
```

Check: does a receipt exist? Does it match `pendingEvent`?

- If receipt exists → idempotent retry would return the cached result; `pendingEvent` should have been cleared but wasn't.
- If receipt does not exist → the operation never reached receipt write.

### 1.4 Inspect teacherStudentPairs and authorization/users

```
GET /authorization/teacherStudentPairs/{teacherUid}/{studentUid}
GET /authorization/users/{studentUid}
GET /authorization/users/{teacherUid}
```

Check: pair assignment active? watch enabled? leaseUntil > now? student `roles.student`? teacher `roles.teacher`?

### 1.5 Record findings

For each of the 5 records, document:
- `studentUid`, `teacherUid`, `operationId`
- `pendingEvent.createdAt` (age of the wedge)
- Whether `sessionAudit` exists and matches
- Whether `sessionOperationReceipts` exists and matches
- Whether pair assignment + watch are active
- Whether `boardControlsLocks/{studentUid}` exists and its session/sessionId/adminUid

---

## Step 2 — Recovery decision matrix

| Finding | Recovery action | Rationale |
|---|---|---|
| `pendingEvent` age > 24h AND no active session | Clear `pendingEvent` via conditional transaction | Stale wedge, no legitimate session to preserve |
| `pendingEvent` age <= 24h AND audit exists with matching hash AND pair/session active | Clear `pendingEvent` via conditional transaction | Post-commit failure only; session state is valid |
| `pendingEvent` age <= 24h AND no audit AND no receipt | Clear `pendingEvent` via conditional transaction | Interrupted before completion; safe to clear |
| `pendingEvent` age <= 24h AND receipt exists | Clear `pendingEvent` via conditional transaction | Receipt preserves idempotency; wedge is just un-cleared |
| `boardControlsLocks/{studentUid}` exists with matching sessionId/adminUid | Leave intact (cleared by end-session or releaseOwnedBoardControlsLock) | Preserves legitimate lock ownership |
| `boardControlsLocks/{studentUid}` exists with non-matching session | Leave intact | Belongs to another session/admin; do not touch |

**Never clear `pendingEvent` if:**
- `pendingEvent.age <= 24h` AND a different operation's `operationId` is in progress (concurrent claim)
- The record has `status === "active"` with a legitimate `primaryTeacherUid` that is currently teaching
- The pair's `watch.leaseUntil > now` and an active session exists

---

## Step 3 — Recovery execution (conditional transactions only)

For each record approved in Step 2, execute via Admin SDK (not client SDK, not production console manual edits):

```js
import { getDatabase } from "firebase-admin/database";
const db = getDatabase();

const controlRef = db.ref(`studentTeachingControl/${studentUid}`);

const result = await controlRef.transaction((current) => {
  if (!current || !current.pendingEvent) return; // already clear
  const pending = current.pendingEvent;
  // Only clear OUR pendingEvent, only if it matches the diagnosed operation
  if (pending.operationId !== EXPECTED_OPERATION_ID) return;
  if (pending.requestHash !== EXPECTED_REQUEST_HASH) return;
  // Optional TTL guard: only clear if older than 24h
  if (Date.now() - Number(pending.createdAt || 0) <= 24 * 60 * 60 * 1000 && !FORCE_CLEAR) return;
  const next = { ...current };
  delete next.pendingEvent;
  return next;
}, undefined, false);

if (!result.committed) {
  // Another operation modified the record concurrently; abort and re-diagnose
  throw new Error(`Recovery aborted: concurrent modification for ${studentUid}`);
}
```

**Safeguards:**
- Conditional transaction: only clears if `operationId` AND `requestHash` match the diagnosed values (prevents clearing a newer operation's pendingEvent)
- `aborted` on non-commit: if another write happened between read and transaction, abort and re-diagnose
- No `set()` or `update()` that would overwrite the entire record — only `transaction()` with targeted `pendingEvent` deletion
- No Security Rules changes
- No retention policy changes

---

## Step 4 — Verification (read-only)

After recovery, for each of the 5 records:

```js
const control = await db.ref(`studentTeachingControl/${studentUid}`).get();
assert.equal(control.val()?.pendingEvent, null, `pendingEvent cleared for ${studentUid}`);
```

Then verify the system functions correctly:
- `claimTeachingSessionCallable` for each student no longer returns HTTP 409
- `setTeacherWatchCallable` succeeds for implicit students (no 400)
- `setTeacherControlCallable` succeeds for authorized pairs (no 403)
- Admin can lock/unlock board controls end-to-end

**Do not clear any additional records beyond the 5 diagnosed.**

---

## Step 5 — Rollback procedure

If recovery causes any unintended effect:

1. Re-deploy the pre-Phase-2 versions of `teachingSessions.js` and `assignments.js` (Git revert of the function source).
2. The 5 `pendingEvent` records, if cleared, remain cleared (recovery is one-time and idempotent). This is acceptable because:
   - The records were wedged and blocking all operations
   - Clearing them restores the ability to claim/end sessions
   - No legitimate session data is lost (only the pendingEvent marker is removed)
3. If a `boardControlsLocks` record was inadvertently affected, restore it from the Step 1 diagnosis snapshot.

**Rollback does not re-create pendingEvent records.** The wedge is permanently resolved by clearing.

---

## Step 6 — Post-recovery monitoring

For 7 days after recovery, monitor Cloud Logging at `severity >= WARNING` for:
- `claimteachingsessioncallable` HTTP 409 (should be 0)
- `setteacherwatchcallable` HTTP 400 (should be 0)
- `setteachercontrolcallable` HTTP 403 (should be 0)

If any 409/400/403 recur, investigate immediately — it indicates a new wedge or a regression.

---

## Constraints (from Phase 2 approval)

- No production deployment during Phase 2 implementation (this procedure executes at deploy time)
- No production database writes during Phase 2 implementation (this procedure executes at deploy time)
- No manual clearing of the 5 stalled records outside this approved procedure
- No Security Rules weakening
- No Git commit during Phase 2
- Admin Reset remains deferred (BUG-06)
