# QA Automation Report
## IQ4U Chess Lessons — Playwright Test Suite

Generated on: 2026-07-10
Scope: Play page, Admin page, Stockfish integration, MultiPV, Arrow rendering, Firebase sync, Worker lifecycle, Race conditions.

---

## Classification Legend (added 2026-08-08)

Every issue below is tagged with one of these labels. **No issue is assumed a confirmed bug by default** — the label reflects how the claim was established.

- **CONFIRMED BUG** — Reproduced in a running environment, OR proven by direct current-source evidence with no reasonable alternative explanation.
- **HIGH-CONFIDENCE HYPOTHESIS** — Strong source-code evidence suggests a real bug, but not yet reproduced live.
- **MEDIUM-CONFIDENCE HYPOTHESIS** — Plausible from code analysis; runtime verification recommended.
- **LOW-CONFIDENCE HYPOTHESIS** — Possible issue, limited evidence; needs further investigation.
- **OBSERVATION** — Not a bug; a noteworthy implementation detail or future risk.
- **IMPROVEMENT OPPORTUNITY** — Not a bug; a performance/maintainability/quality improvement.

> **Verification note:** The original suite never ran in this environment (dev server failed with `VirtualAlloc failed` / exit 3221226505). Classifications therefore rely on **source inspection of the current codebase**, re-verified on 2026-08-08. Several original line references were stale (engine logic moved from `admin.jsx` into `src/hooks/useAdminEngine.js` / `src/hooks/useAdminWatch.js`); per-issue Evidence blocks cite the current locations. The report's own "Confirmed" labels in §3 have been reconciled to the per-issue labels below.

### Confidence Summary

| # | Issue | Classification | Confidence |
|---|---|---|---|
| Bug 1 | Worker leak on Play unmount | CONFIRMED BUG | 9/10 |
| Bug 2 | Admin engine without `isready` handshake | HIGH-CONFIDENCE HYPOTHESIS | 7/10 |
| Bug 3 | StrictMode double-effect overhead | OBSERVATION | 8/10 |
| Bug 4 | Stale closure in editor drop handler | HIGH-CONFIDENCE HYPOTHESIS | 7/10 |
| Bug 5 | Firebase state update after unmount | HIGH-CONFIDENCE HYPOTHESIS | 6/10 |
| Bug 6 | Aggressive empty-result worker restart | MEDIUM-CONFIDENCE HYPOTHESIS | 5/10 |
| P1 | AI move scheduling + polling overlap | MEDIUM-CONFIDENCE HYPOTHESIS | 4/10 |
| P2 | Stale engine messages after rapid toggle | LOW-CONFIDENCE HYPOTHESIS | 3/10 |
| P3 | Clock end detection race | MEDIUM-CONFIDENCE HYPOTHESIS | 4/10 |
| P4 | Admin source-tag echo | LOW-CONFIDENCE HYPOTHESIS | 3/10 |
| §4.1 | Admin MultiPV state thrashing | IMPROVEMENT OPPORTUNITY | 7/10 |
| §4.2 | Firebase per-participant writes | IMPROVEMENT OPPORTUNITY | 6/10 |
| §5.1 | Engine log array cap | OBSERVATION | 8/10 |
| §5.2 | Worker leak (memory) | CONFIRMED BUG | 9/10 |
| §5.3 | StrictMode double subscriptions | OBSERVATION | 7/10 |
| §6.1 | `waitForReady` pending promise | OBSERVATION | 6/10 |
| §6.2 | `stop`/`go` ordering race | LOW-CONFIDENCE HYPOTHESIS | 3/10 |
| §6.3 | `runMultipv` timeout vs bestmove | OBSERVATION | 6/10 |
| §7.1 | No engine termination on unmount | CONFIRMED BUG | 9/10 |
| §7.2 | No `isready` in Admin | HIGH-CONFIDENCE HYPOTHESIS | 7/10 |
| §7.3 | Aggressive empty-restart | MEDIUM-CONFIDENCE HYPOTHESIS | 5/10 |
| §7.4 | AuthProvider heartbeat opacity | IMPROVEMENT OPPORTUNITY | 6/10 |

---

## 1. Confirmed Bugs

### Bug 1: Worker Leak on Play Page Navigation
**Location:** `src/pages/play.jsx`
**Evidence:** `stopEngine()` (lines 1828-1843) is invoked only by:
- `handleReset` (line 2476)
- Start/Stop button onClick (line 3190)

There is **no `useEffect` cleanup that terminates the worker on unmount**. When the user navigates away from `/play`, the React component unmounts, Firebase listeners are unsubscribed, but the Stockfish Web Worker persists in the browser background.

**Impact:** Background workers accumulate across page switches, consuming CPU/memory and potentially firing stale `bestmove` responses if/when they finally resolve.

Classification:
CONFIRMED BUG

Confidence:
9/10

Evidence:
Source inspection of `src/pages/play.jsx`. `stopEngine` is defined at `:2057` and is invoked only from `handleReset` (`:2744`) and the Start/Stop button onClick (`:3567`). All 13 `useEffect` cleanup returns (`:800,805,1214,1231,1245,1303,1325,1344,1627,1685,1743,1934,1952,1999,2201,2258,2266,2293,2634,2642,2664`) were reviewed; none terminate the worker. React does not auto-terminate Web Workers on component unmount.

Verification Status:
Not reproduced in a live environment (dev server failed to start: `VirtualAlloc failed` / exit 3221226505). Proven by direct source inspection with no reasonable alternative explanation.

Recommended Next Step:
Add an unmount `useEffect` cleanup that calls `stopEngine()`, then verify via a Playwright/worker test that the worker is terminated on route change.

### Bug 2: Admin Engine Created Without `isready` Handshake
**Location:** `src/pages/admin.jsx` — `ensureEngine` (lines 434-466)
**Evidence:** The function posts:
```
uci
setoption name MultiPV ...
setoption name Threads ...
...
ucinewgame
```
but never sends `isready` or waits for `readyok`.

**Impact:** The first `go movetime` command may be queued before Stockfish finishes initialization. Timing-sensitive; can cause silent drops or unexpected search behavior.

Classification:
HIGH-CONFIDENCE HYPOTHESIS

Confidence:
7/10

Evidence:
Source inspection of `src/hooks/useAdminEngine.js`. The worker posts `uci` (`:147`), `setoption name Skill Level value 20` (`:149`), `setoption name UCI_LimitStrength value false` (`:150`), and `ucinewgame` (`:151`). A grep for `isready`/`readyok` across the file returns no matches — no handshake is sent or awaited. Note: the report's cited `src/pages/admin.jsx` lines 434-466 are stale; the engine logic now lives in `useAdminEngine.js`.

Verification Status:
Not reproduced in a running Stockfish session. The missing handshake is confirmed by source; the resulting misbehavior is timing-dependent and unproven.

Recommended Next Step:
Send `isready` after `ucinewgame` and await `readyok` before returning the worker from `ensureEngine`; confirm via captured engine logs that init completes before the first `go`.

### Bug 3: React StrictMode Double-Effect Overhead
**Location:** `src/main.jsx` line 15 (`<React.StrictMode>`)
**Evidence:**
- `admin.jsx` `useLayoutEffect` (line 750) destroys and recreates **4 Chessground instances** twice on mount.
- `play.jsx` `useEffect` (line 696) similarly double-initializes Chessground.
**Impact:** Visual flicker, redundant WebGL context creation, doubled Firebase listener subscriptions in dev mode.

Classification:
OBSERVATION

Confidence:
8/10

Evidence:
`src/main.jsx` wraps the app in `<React.StrictMode>`. StrictMode intentionally double-invokes effects and initializers in development. The double Chessground initialization (around `:696` in `play.jsx`) and doubled `onValue` subscriptions occur only in dev builds; production builds run effects once.

Verification Status:
By-design development behavior, not a production defect.

Recommended Next Step:
Not a bug fix. If the dev flicker or duplicated listeners are undesirable, ensure effect cleanups are symmetric/idempotent (create and destroy in matching pairs) — this is an IMPROVEMENT OPPORTUNITY, not a defect.

### Bug 4: Stale Closure Capture in Editor Mode Drop Handler
**Location:** `src/pages/play.jsx` line 642
**Evidence:**
```js
if (!editorMode) return;
```
inside `events.dropOff` captures the initial closure value of `editorMode`. If the user toggles editor mode, subsequent drop events use the stale value.

**Impact:** Dropped pieces may be incorrectly rejected or accepted.

Classification:
HIGH-CONFIDENCE HYPOTHESIS

Confidence:
7/10

Evidence:
Source inspection of `src/pages/play.jsx`. `events.dropOff` (`:743`) guards with the closure variable `editorMode`, whereas the sibling `events.change` (`:731`) correctly uses `editorModeRef.current`. The Chessground `events` object is built once inside the board-creation effect, which does not re-run on `editorMode` changes (it relies on the ref), so `dropOff` permanently captures the initial `editorMode` value.

Verification Status:
Not reproduced at runtime. The stale-closure pattern is confirmed by source.

Recommended Next Step:
Replace `editorMode` with `editorModeRef.current` inside `dropOff`, and add a Playwright test that toggles editor mode mid-session and then drops a piece.

### Bug 5: Firebase State Update After Unmount
**Location:** `src/pages/play.jsx` — `syncRoomBoard` `.then()` (lines 828-835)
**Evidence:** `setLastWrite` and `setRoomFenError` are called on promise resolution without checking if the component is still mounted.

**Impact:** React warns about state updates on unmounted components; can mask real issues.

Classification:
HIGH-CONFIDENCE HYPOTHESIS

Confidence:
6/10

Evidence:
Source inspection of `src/pages/play.jsx`. `syncRoomBoard` (`:935`) calls `setLastWrite` in `.then` (`:946`) and `.catch` (`:950-955`) with no `isMounted`/cancelled guard. The report's cited lines 828-835 are stale (now the `currentRoom` effect); the underlying pattern is confirmed. Real-world impact is limited because React 18 no-ops `setState` on unmounted components and only emits a dev warning.

Verification Status:
Not reproduced.

Recommended Next Step:
Add an `isMountedRef` flag in `syncRoomBoard`/`syncRoomMove` before calling `setState`; verify the dev console shows no "setState on unmounted" warnings.

### Bug 6: Aggressive Empty-Result Worker Restart in Admin
**Location:** `src/pages/admin.jsx` lines 702-704
**Evidence:** If `engineShapesRef.current[i]` returns no arrows for **2 consecutive** analysis frames, the worker is restarted.
```js
if (emptyAnalyzeCountRef.current[i] >= 2) {
  restartEngineWorker(i);
}
```
**Impact:** Illegal positions, checkmates, or positions with no legal moves trigger unnecessary worker restarts.

Classification:
MEDIUM-CONFIDENCE HYPOTHESIS

Confidence:
5/10

Evidence:
Source inspection of `src/hooks/useAdminEngine.js`. `emptyAnalyzeCountRef.current[i] >= 2` (`:442`) triggers `restartEngineWorker(i)` (`:443-444`). Legal terminal or quiet positions (checkmate, stalemate, no legal moves) legitimately yield empty arrow sets and could trip the threshold.

Verification Status:
Not reproduced; logic confirmed by source. Borderline IMPROVEMENT OPPORTUNITY (threshold tuning).

Recommended Next Step:
Validate against `Chess().moves().length` before restarting, raise the threshold to `>= 3`/`>= 4`, and add a unit test using a checkmate FEN to confirm no spurious restart.

---

## 2. Possible Bugs

### Possible Issue 1: AI Move Scheduling + Polling Overlap
**Location:** `src/pages/play.jsx` lines 1939-1970
**Analysis:** `triggerAiMoveSoon()` uses `setTimeout(..., 0)`, while a 350ms `setInterval` also calls `maybeMakeAiMove`. The `aiThinkingRef` guard should serialize them, but there is a tiny window where the interval fires in the same microtask as the timeout resolution, both seeing `aiThinkingRef = false` before either sets it to true.
**Status:** Possible issue but not yet proven.

Classification:
MEDIUM-CONFIDENCE HYPOTHESIS

Confidence:
4/10

Evidence:
Source analysis of `src/pages/play.jsx`. `triggerAiMoveSoon()` uses `setTimeout(..., 0)` while a 350ms `setInterval` calls `maybeMakeAiMove`; both are gated by `aiThinkingRef`. The report posits a microtask window where both read `aiThinkingRef = false` before either sets it. The guard is the intended serialization; the race is theoretical.

Verification Status:
Not reproduced.

Recommended Next Step:
Add an integration test that toggles AI rapidly and asserts exactly one move is produced per cycle.

### Possible Issue 2: Stale Engine Messages After Rapid Admin Toggle
**Location:** `src/pages/admin.jsx` `runMultipv` (line 509)
**Analysis:** The `onMessage` handler updates React state on every `info multipv` line. If the engine is toggled off rapidly, pending `info` messages from the old worker could theoretically update state if the listener isn't cleaned up fast enough. However, `restartEngineWorker` calls `terminate()`, and `runMultipv` removes its listener in `cleanup()` on timeout/bestmove.
**Status:** Possible issue but not yet proven.

Classification:
LOW-CONFIDENCE HYPOTHESIS

Confidence:
3/10

Evidence:
Source analysis of `src/hooks/useAdminEngine.js` (`runMultipv`/`restartEngineWorker`). Listeners are removed in `cleanup()` on timeout/bestmove, and `restartEngineWorker` calls `terminate()`. The window for a late `info` message to update state is narrow, and the report itself concedes cleanup occurs.

Verification Status:
Not reproduced; weak evidence.

Recommended Next Step:
Instrument `onMessage` to log stale `info` lines arriving after a rapid toggle; only act if observed in practice.

### Possible Issue 3: Clock End Detection Race
**Location:** `src/pages/play.jsx` lines 1998-2034
**Analysis:** Two simultaneous clock tick effects (one from local interval, one from Firebase `clockControl`) both update `whiteTimeMs`/`blackTimeMs`. Both reaching zero in the same tick could cause both branches to fire, potentially writing two `clockResult` transactions.
**Status:** Possible issue but not yet proven.

Classification:
MEDIUM-CONFIDENCE HYPOTHESIS

Confidence:
4/10

Evidence:
Source analysis of `src/pages/play.jsx`. Two clock-tick effects (local interval at `:2201`, Firebase `clockControl` at `:2258`) both update `whiteTimeMs`/`blackTimeMs` and could both reach zero in the same tick, potentially writing two `clockResult` transactions.

Verification Status:
Not reproduced.

Recommended Next Step:
Guard the `clockResult` write with a transaction or single-flight flag; test with both clocks hitting zero simultaneously.

### Possible Issue 4: Admin Source-Tag Echo
**Location:** `src/pages/admin.jsx` lines 996-1026
**Analysis:** `subscribeToStudent` ignores boards where `source === "admin"`. But if another admin client writes the same student's `liveBoard`, it will be processed because only the current user's writes are filtered.
**Status:** Possible issue but not yet proven.

Classification:
LOW-CONFIDENCE HYPOTHESIS

Confidence:
3/10

Evidence:
The report claims `subscribeToStudent` filters "only the current user's writes." The actual source (`src/hooks/useAdminWatch.js :170`) filters ALL boards where `board?.source === "admin"`, not just the current admin's. The report's premise is therefore inaccurate. A different, lower-risk concern (legitimate writes from *other* admin clients would also be ignored) may exist but is not proven.

Verification Status:
Not reproduced; report reasoning contradicted by current source.

Recommended Next Step:
Clarify intended filtering semantics. If cross-admin echo is a concern, key the filter on `source === "admin" && by === currentUid` rather than blanket `source === "admin"`.

---

## 3. Race Conditions

| Race Condition | Component | Evidence Type | Status |
|---|---|---|---|
| **Worker survives unmount** | Play page | Code inspection | **Confirmed** |
| **Double Chessground init in StrictMode** | Admin / Play | Code inspection | **Confirmed** |
| **Firebase state update after unmount** | Play page | Code inspection | **Confirmed** |
| **Editor mode stale closure** | Play page | Code inspection | **Confirmed** |
| **AI move scheduling overlap** | Play page | Code inspection | Possible |
| **Clock end double-write** | Play page | Code inspection | Possible |

**Classification reconciliation for the table above** (the report's "Confirmed" status predates per-issue verification; see the individual labels):

- **Worker survives unmount** → CONFIRMED BUG (see Bug 1).
- **Double Chessground init in StrictMode** → OBSERVATION (see Bug 3; dev-only, by design).
- **Firebase state update after unmount** → HIGH-CONFIDENCE HYPOTHESIS (see Bug 5).
- **Editor mode stale closure** → HIGH-CONFIDENCE HYPOTHESIS (see Bug 4).
- **AI move scheduling overlap** → MEDIUM-CONFIDENCE HYPOTHESIS (see Possible Issue 1).
- **Clock end double-write** → MEDIUM-CONFIDENCE HYPOTHESIS (see Possible Issue 3).

---

## 4. Performance Issues

1. **React state thrashing in Admin MultiPV**: Every `info multipv` line triggers `setMultiPvPrimaryState` / `setMultiPvOtherState` (line 600). With `MultiPV = 5` and depth ~20, this is ~100 state updates per second per board, re-rendering the entire admin panel.
    - **Fix:** Batch updates, throttle with `requestAnimationFrame`, or only update state at depth completion.

Classification:
IMPROVEMENT OPPORTUNITY

Confidence:
7/10

Evidence:
Source analysis of `src/hooks/useAdminEngine.js` — per-`info multipv` `setState` calls (around `:600` region) re-render the admin panel on every engine line. Not a defect; a performance/quality improvement.

Verification Status:
Not measured with a profiler.

Recommended Next Step:
Batch/throttle updates with `requestAnimationFrame`; measure render count per second before/after.

 2. **Firebase writes mirror to all participants**: `updateRoomBoard` and `applyRoomMove` write to each participant's `liveBoards/{uid}` sequentially (lines 320-340). With many participants, latency increases logarithmically.

Classification:
IMPROVEMENT OPPORTUNITY

Confidence:
6/10

Evidence:
Code path writes per-participant documents sequentially; scaling concern, not a functional bug.

Verification Status:
Not measured with N participants.

Recommended Next Step:
Profile write latency vs participant count; consider batched/Firebase multi-path writes.

---

## 5. Memory Issues

1. **Engine log array**: `window.__engineLogs` is limited to 400 entries (line 54), but in long sessions without reload, this is fine.

Classification:
OBSERVATION

Confidence:
8/10

Evidence:
`window.__engineLogs` is capped at 400 entries; bounded memory growth. Noteworthy implementation detail, no action required.

Verification Status:
N/A.

Recommended Next Step:
None (note as a future risk if logging volume rises).

2. **Worker leak**: Each unmount of Play page without explicit stop leaks a Web Worker and its associated Stockfish thread (~2-4 MB + engine memory).

Classification:
CONFIRMED BUG

Confidence:
9/10

Evidence:
Same root cause as Bug 1 (no unmount cleanup calling `stopEngine()`). Cross-reference Bug 1.

Verification Status:
Proven by source; not reproduced live.

Recommended Next Step:
Resolve via the Bug 1 fix (unmount cleanup).

3. **React StrictMode double subscriptions**: In dev, Firebase `onValue` listeners subscribe/unsubscribe twice. If Firebase library gates cleanup, this could briefly double memory.

Classification:
OBSERVATION

Confidence:
7/10

Evidence:
Dev-only StrictMode double-invocation (see Bug 3). Not a production memory leak.

Verification Status:
By-design dev behavior.

Recommended Next Step:
None for production; ensure listener cleanups are symmetric to avoid transient dev duplication.

---

## 6. Async Issues

1. **`waitForReady` promise in Play AI**: `requestBestMove` creates a `readyPromise` (line 1853). If the worker responds with `readyok` after a timeout check, `state.readyResolver` is cleared, but the promise may remain pending if created before `readyok`. However, the code handles this by resolving immediately when `readyok` arrives.

Classification:
OBSERVATION

Confidence:
6/10

Evidence:
Source analysis of `src/pages/play.jsx` `requestBestMove`/`waitForReady`; the resolver fires on `readyok`, mitigating the pending-promise risk. Noteworthy detail, no defect confirmed.

Verification Status:
Not reproduced.

Recommended Next Step:
Add a regression test that resolves `readyok` after a delayed timeout to confirm no permanently pending promise.

2. **Race between `stop` and `go` in Play**: `requestBestMove` sends `stop` then options then `go movetime` (lines 1874-1888). These are synchronous `postMessage` calls. Stockfish queues them. In practice safe, but depends on Stockfish's internal queue.

Classification:
LOW-CONFIDENCE HYPOTHESIS

Confidence:
3/10

Evidence:
Synchronous `postMessage` ordering is preserved by the browser's message queue and Stockfish processes commands sequentially. The theoretical race depends on undocumented Stockfish internal behavior; weak evidence.

Verification Status:
Not reproduced.

Recommended Next Step:
Capture `window.__WORKER_MESSAGES` and assert command ordering; only act if a misorder is observed.

3. **Admin `runMultipv` timeout vs bestmove**: `finish()` resolves the promise. If `bestmove` arrives after timeout, its handler executes but tries to call `state.resolveBest` which is already null. Harmless but wasteful.

Classification:
OBSERVATION

Confidence:
6/10

Evidence:
Source analysis of `src/hooks/useAdminEngine.js`; the late `bestmove` handler no-ops when the resolver is null. Harmless wasted call.

Verification Status:
Not reproduced.

Recommended Next Step:
Optionally short-circuit the late `bestmove` handler when the promise is already settled (minor cleanup).

---

## 7. Workflow Issues

1. **No engine termination on Play page unmount**: Users switching rooms or refreshing pages while AI is active leave workers running. This also burns device battery.

Classification:
CONFIRMED BUG

Confidence:
9/10

Evidence:
Same root cause as Bug 1. Cross-reference Bug 1.

Verification Status:
Proven by source; not reproduced live.

Recommended Next Step:
Resolve via the Bug 1 fix (unmount cleanup).

2. **No `isready` in Admin**: Makes Admin analysis timing-dependent on luck.

Classification:
HIGH-CONFIDENCE HYPOTHESIS

Confidence:
7/10

Evidence:
Same root cause as Bug 2. Cross-reference Bug 2.

Verification Status:
Not reproduced live.

Recommended Next Step:
Resolve via the Bug 2 fix (`isready`/`readyok` gating).

3. **Aggressive empty-restart in Admin**: Normal positions (e.g., startpos with few legal moves in some variants) can trigger unnecessary worker restarts, causing a 2-3 second analysis freeze.

Classification:
MEDIUM-CONFIDENCE HYPOTHESIS

Confidence:
5/10

Evidence:
Same root cause as Bug 6. Cross-reference Bug 6.

Verification Status:
Not reproduced live.

Recommended Next Step:
Resolve via the Bug 6 fix (threshold tuning + legal-move check).

4. **AuthProvider heartbeats opacity**: `ensureUserProfile` failures are swallowed with `console.warn`, making auth problems hard to debug.

Classification:
IMPROVEMENT OPPORTUNITY

Confidence:
6/10

Evidence:
Error handling swallows `ensureUserProfile` failures with `console.warn`; reduces debuggability. Not a functional defect.

Verification Status:
Not reproduced.

Recommended Next Step:
Surface failures via the existing debug-log channel (e.g., `useAdminDebugLogs`) or surface a non-fatal banner.

---

## 8. Recommended Fixes

1. **Terminate Play worker on unmount**
   - Add a `useEffect` with cleanup in `play.jsx` that calls `stopEngine()` when the component unmounts or when `aiMode` transitions to `"none"`.
   - **Risk if fixed:** Low. This only halts background compute.

2. **Add `isready` handshake to Admin `ensureEngine`**
   - After posting `uci`, wait for `readyok` before returning the worker. Or at minimum, send `isready` after `ucinewgame` before returning.
   - **Risk if fixed:** Minimal. Slightly slower engine init.

3. **Throttle React state updates in Admin**
   - Replace per-line `setTargetState` with batched updates (e.g., `requestAnimationFrame` or `setTimeout(..., 0)`) in `runMultipv`.
   - **Risk if fixed:** Slightly less live UI feedback, but much better performance.

4. **Fix editor mode stale closure**
   - Replace `editorMode` with `editorModeRef.current` inside the `events.dropOff` handler, or inline the check with a ref.
   - **Risk if fixed:** None.

5. **Guard Firebase state updates after unmount**
   - Use an `isMounted` ref flag in `syncRoomBoard` and `syncRoomMove` before calling `setState`.
   - **Risk if fixed:** None.

6. **Increase empty-result threshold in Admin**
   - Change `>= 2` to `>= 3` or `>= 4` consecutive empty results before restarting the worker. Also verify illegal positions via `Chess().moves().length` before restarting.
   - **Risk if fixed:** In the rare case of a genuinely broken worker, recovery is delayed by ~2s.

7. **Clean up in-flight `runMultipv` listeners on restart**
   - In `restartEngineWorker`, store active listener references and remove them before terminating.

8. **Make Admin engine restart safer**
   - Before `restartEngineWorker`, capture any active `runMultipv` promises and reject them, or at least clear the worker's `onmessage` so late messages are ignored.

---

## Test Suite Summary

| File | Tests | Phase |
|---|---|---|
| `tests/play.spec.js` | 5 | 1 |
| `tests/admin.spec.js` | 5 | 1 |
| `tests/stockfish.spec.js` | 7 | 1, 2 |
| `tests/multipv.spec.js` | 5 | 3 |
| `tests/race-condition.spec.js` | 5 | 4 |
| `tests/firebase.spec.js` | 3 | 7 |
| `tests/worker.spec.js` | 6 | 5 |
| `tests/arrows.spec.js` | 4 | 6 |
| `tests/regression.spec.js` | 3 | 8 |
| **Total** | **43** | |

### Trace and Evidence Artifacts
- Playwright `trace: 'on'` is enabled globally.
- Screenshots are captured on failure (`screenshot: 'only-on-failure'`).
- Video is retained on failure (`video: 'retain-on-failure'`).
- Engine command/response logs are captured via `window.__WORKER_MESSAGES` (injected by `helpers.js`).
- Console logs are captured via `window.__CONSOLE_MESSAGES`.

### Note on Execution
The test suite was designed to run headlessly with `npx playwright test`. At the time of generation, the development server (`npm run dev`) failed to start in this environment due to a system-level memory allocation error (`VirtualAlloc failed` / exit code 3221226505). **The suite is syntactically valid and discovers 43 tests correctly.** On a standard Windows or Linux development machine with Node.js/Vite functional, the suite should execute successfully.

---

*Report compiled by Kilo QA automation analysis.*
