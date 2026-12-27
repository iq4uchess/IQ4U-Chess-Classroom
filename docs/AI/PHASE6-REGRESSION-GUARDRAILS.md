Module: AI
Document: Phase 6 Regression Guardrails
Version: 1.1
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 2 working-tree changes and relevant regression checks
Lifecycle: Current
Priority: 1
Related Documents: AI-RULES.md, AI-WORKFLOW.md, AI-CHECKLIST.md, ../PHASE1-IMPLEMENTATION-PLAN.md, ../ARCHITECTURE.md, ../firebase/SCHEMA.md, ../tests/REGRESSION-REGISTRY.md
Owner: Shared AI Workflow

# Phase 6 Regression Guardrails

This is the shared regression contract for Codex, Kilo, Copilot, Gemini,
Antigravity, and other project assistants. It turns the Phase 1 plan's 15
prevention pillars into a protected-feature registry, change-impact map, test
registry, and one isolated regression command.

## Single command

Run from the repository root:

```powershell
npm run test:regressions:phase6
```

The package script selects Node 22, rejects a conflicting `GCLOUD_PROJECT`,
uses only `demo-iq4u-admin` Auth/RTDB/Functions emulators for emulator and browser
tests, disables scheduled retention deletion, and writes the build to a temporary
directory. It does not deploy or write production data. It runs client/Functions
unit tests, the Auth+RTDB+Functions matrix, authenticated Student/Admin browser
Training/history browser tests, annotation sync and clear tests in fresh
emulator sessions, the integrity gate, and a Vite production build under a
unique `F:\IQ4U-Temporary\runs\phase6-*` directory. The run metadata records
purpose, task attribution, source commit, start time and cleanup eligibility.
Temporary run records are not automatically deleted. Separate
browser sessions prevent cross-suite account and asynchronous mirror state from
leaking between Training and annotation scenarios. Admin Reset BUG-06 is
reported **RESOLVED � Owner-verified in production**. The runner prints
**PASS/FAIL/SKIPPED** group and pillar totals.

The runner's release-readiness result is separate from regression success. A
dirty tree or missing source-SHA-pinned `RELEASE-SCOPE.json` is a release block;
it does not make local regression tests unsafe to run. Post-deployment Cloud
Logging, Hosting hash comparison, and `firebase functions:list` checks are
**SKIPPED** in this phase and remain Phase 7 work. Do not run them as a substitute
for the isolated tests.

## Change-impact matrix

| Change touches | Required suites / command | Extra evidence before release |
|---|---|---|
| Shared schema, Admin Watch Index, or Teacher View | `tests/adminWatchIndex-parity.test.js`, `functions/test/adminWatchIndex.test.js`, `functions/test/teacherViews.emulator.test.js`; full Phase 6 runner | Client/server projection fields and teacher generation payload preserved |
| Teaching session, account role, callable, or RTDB rule | authorization, teaching session, Board Lock, local-game, and rule emulator tests; authenticated browser E2E | Auth persona matrix: implicit student, explicit student, teacher, platformAdmin-only, disabled account |
| Board Lock or session cleanup | `tests/board-controls-lock.regression.test.js`, `functions/test/boardControlsLock.emulator.test.js`, authenticated Board Lock E2E | Lock defaults unlocked and conditionally releases on disconnect, switch, end, or expiry |
| Board annotations/drawings | annotation unit/authz tests, RTDB rule emulator tests, `draw-sync-e2e.spec.js` | Both directions, add/remove/clear, exact SVG state, denied caller, fence and writer-gate safety |
| Training candidates or Opportunity Detection | authenticated candidate add/remove and ON/OFF E2E | Student, live mirror, watch index, projection, and Admin rendered row agree; no cross-student writes |
| Student Decision, notation, local/online score path | score unit tests plus exact-best, Black perspective, Be3→h3, online room and historical E2E | Move, turn key, ply, color, CPL, and displayed notation remain aligned; Stockfish depth stays 18 |
| Move history or game lifecycle | authenticated 13/14/15/29/30/31/54/100-ply E2E and retention emulator suites | Played SAN/UCI/FEN equals persisted history through reload, reconnect, resume, and finalization |
| Retention, cleanup, archive, score write, or fences | `rtdbRetention.emulator.test.js`, `rtdbRetention.test.js`, `localGameSessions.emulator.test.js`, all remaining retention/Rules emulator suites, authenticated cleanup-concurrency E2E | Coverage discovers finished reviews beyond the first 25 `liveBoards` owners; orphan review queues are removed without source resurrection; emergency switch blocks scheduled and immediate destructive paths; 15-full-move boundary, 48-hour review, delayed score grace, race protection, deletion fences, active board/training/score/notation/lock remain unchanged during cleanup |
| Release metadata, imports, Functions exports, region, or build wiring | integrity gate and temporary production build | Clean source SHA, pinned release scope, rules parity, callable exports, built asset hashes |
| Shared utility, cross-module hook, or broad documentation contract | full Phase 6 runner | Update this matrix/registry and permanent checkpoint with actual results |

## Protected feature registry

| Feature | Protected invariant | Release-blocking regression |
|---|---|---|
| Shared client/server schemas | Canonical field names and validated values match | Missing or divergent projection field |
| Admin Watch Index | Client and trigger projections preserve all current live Training fields | Field dropped, stale generation, or student data mixed |
| Teacher View | Sanitizer preserves move submissions, scores, student color, turn identity, and phase | Any protected field omitted/serialized as invalid `undefined` |
| Teaching ownership | Session generation, owner IDs, takeover, and pending-event recovery reject stale writers | Old owner writes, unapproved takeover, or unrecoverable pending event |
| Board Lock | Defaults unlocked; matching ownership release is automatic; fail-open behavior preserved | Stale lock traps a student or an unrelated lease is cleared |
| Annotations | Student↔Admin publication, engine-shape merge, add/remove/clear and authz | Missing direction, unauthorized publish, malformed shape, or resurrection |
| Candidate moves | Student draft reaches Student, room/local persistence, watch index, and Admin | Wrong/missing move, stale update, removal not mirrored, cross-student mix |
| Opportunity Detection | ON/OFF state belongs to the current student/turn and does not fabricate results | OFF data appears as detected opportunities or state leaks across turn/student |
| Decision scores | Actual played move, decision turn key, score, color and notation ply agree | Previous turn score appears on another move or wrong perspective |
| Local/online scoring | Same CPL formula and depth 18, persisted live and historical scores | Local/online divergence or a score is lost after completion/compaction |
| Move history | Verified legal SAN/UCI and FEN survive refresh/reconnect/resume/finalization through 100 plies | Truncation, duplicate, reorder, or unverified history silently archived |
| Retention | Existing 15-full-move boundary, 48-hour lifetime, delayed score grace, CAS/fences and cleanup stay intact; overdue finished reviews beyond the first owner page are discovered; orphan queues are stale-removed; emergency switch is authoritative for every deletion path | Premature deletion, missed cleanup page, emergency-switch bypass, resurrection, score race loss, or policy drift |
| Authorization and Rules | Callable and RTDB rules enforce owner, role, generation, and retention contracts | Client-only authorization, broadened access, or protected write accepted |
| Release source | Candidate is tied to a clean source SHA and generated from that source | Dirty/unpinned candidate, source mismatch, untracked import, or asset mismatch |
| Cross-feature impact | A change updates every dependent test/doc in the registry | An affected suite omitted or a protected dependency lacks an owner/test |

## Regression test registry

The complete file-by-file registry, including Phase 1 plan pillar crosswalk and
the exact command grouping, lives in [`../tests/REGRESSION-REGISTRY.md`](../tests/REGRESSION-REGISTRY.md).
The entries below are the 15 user-facing acceptance areas enforced by the runner.

| # | Pillar | Primary automated coverage |
|---:|---|---|
| 1 | Shared client/server schema consistency | `adminWatchIndex-parity`, retention schema, callable/export integrity checks |
| 2 | Admin Watch Index projection parity | client/server parity unit and Functions projection tests |
| 3 | Teacher View field preservation | teacher sanitizer unit/emulator and authenticated Admin rendering |
| 4 | Teaching ownership and recovery | local-game, teaching-session, takeover and authorization emulator suites |
| 5 | Board Lock default/release | client lock regression, callable emulator, authenticated disconnect/switch/end E2E |
| 6 | Bidirectional annotations | annotation logic/authz tests and isolated 30-operation drawing E2E |
| 7 | Candidate publication/removal | authenticated 30-operation Student→Admin E2E |
| 8 | Opportunity Detection ON/OFF | visible Student toggle and Admin projection E2E |
| 9 | Decision and notation score alignment | exact-best, Black, Be3→h3 and historical notation E2E |
| 10 | Local/online scoring consistency | local and Admin-room actual-move score E2E plus score service tests |
| 11 | History through 100 plies | actual browser move history at 13/14/15/29/30/31/54/100 plies |
| 12 | Retention/deletion safeguards | all retention emulator suites, coverage pagination beyond 25 owners, orphan queue, scheduled and immediate emergency-switch tests, authenticated cleanup-concurrency E2E, delayed score and race tests |
| 13 | Authorization and RTDB Rules | Auth persona, Rules emulator, ownership, annotation and room-write tests |
| 14 | Release candidate/source integrity | source/callable/region gate; dirty or unpinned candidate blocks release |
| 15 | Cross-feature dependencies/change impact | registry completeness test, full runner, build and architecture/schema maps |

## Mandatory pre-deployment checks

1. Run `npm run test:regressions:phase6` on Node 22. All non-skipped local and
   emulator suites must pass.
2. Build from the exact intended source and inspect build output. The regression
   command uses a temporary output; it is evidence for buildability, not an
   authorization to deploy.
3. Require a clean Git tree, record the exact source SHA in `RELEASE-SCOPE.json`,
   and verify the candidate was generated from that SHA. Do not copy dirty root
   files onto a candidate skeleton.
4. Compare production Rules with `database.rules.json`; verify all client callable
   names have exported Functions, Functions regions agree, and all imports/assets
   resolve from the pinned source.
5. For an authorized deployment only, run the Phase 7 read-only runtime checks:
   warning-and-higher Cloud Logging review, signed-in smoke check, deployed
   Functions list, and Hosting/asset hash comparison. These checks were not run
   for Phase 6.

No Phase 6 command deploys, writes production RTDB, changes cleanup configuration,
or performs Admin Reset.

## Failure recovery procedure

1. Preserve the complete runner output and per-command exit code. Do not clean,
   reset, restore, or overwrite an expected dirty working tree.
2. Identify the failed pillar and exact suite. Reproduce the failure in the
   isolated emulator or local unit test named in the registry.
3. Compare the writer, reader, projection, Rules, retention cleanup, and source
   ownership entries for that path before changing code.
4. Make the smallest fix that preserves authorization, score formula/depth,
   retention policy/fences, Board Lock fail-open behavior, and unrelated features.
5. Rerun the failed suite plus every directly affected suite; then rerun the
   complete single command before marking the pillar PASS.
6. If a check is intentionally unavailable (for example post-deployment logs
   without a deployment), report **SKIPPED** with the reason. A genuine test
   failure remains FAIL; never change assertions or suppress the failure to get
   a green run.

## Permanent checkpoint and handover rules

Update the active handover and this registry when suite names or contracts change.
Each checkpoint records date, source tree/SHA state, changed paths, test command,
per-suite PASS/FAIL/SKIPPED and counts, emulator project/namespace, build result,
release gate result, known limits, and prohibited operations not performed. A
new assistant must continue from that checkpoint and must not repeat passed
unaffected suites.

## Release-blocking criteria

- Any required suite or pillar is FAIL, or required coverage is missing.
- A test failure was hidden by a skip, relaxed assertion, direct RTDB injection,
  or weakened permission/retention validation.
- The deployed source candidate is dirty, lacks a pinned SHA, or differs from
  its source/build inputs.
- Client/server schema, callable export, rules, region, asset, or field-parity
  checks fail.
- Any score uses a changed formula/depth, live state is coupled to fenced archive
  writes, or cleanup can delete an active/protected record.
- Required post-deployment runtime evidence is absent for a proposed deployment.

**Admin Reset BUG-06 is RESOLVED � Owner-verified in production.** Permanent automated regression test added (tests/admin-reset-bug06.spec.js). Manual verification distinguished from automated regression evidence.
Permanent automated regression test added (tests/admin-reset-bug06.spec.js). Manual verification distinguished from automated regression evidence.

## Related Documents

- AI-RULES.md
- AI-WORKFLOW.md
- AI-CHECKLIST.md
- ../PHASE1-IMPLEMENTATION-PLAN.md
- ../ARCHITECTURE.md
- ../firebase/SCHEMA.md
- ../tests/REGRESSION-REGISTRY.md
