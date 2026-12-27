Module: Root
Document: Phase 5B Source Reconciliation and Archive Preparation
Version: 1.0
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical working tree HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770; read-only source, documentation, test-path and Git-ref inspection
Lifecycle: Current
Priority: 1
Related Documents: README.md, INDEX.md, PHASE5-WORKSPACE-CLEANUP-PLAN.md, AI/CENTRALIZED-MEMORY.md, AI/AI-RULES.md, AI/AI-WORKFLOW.md, modules/admin/README.md, modules/play/TRAINING.md, firebase/RULES.md, firebase/SCHEMA.md, AI/PHASE6-REGRESSION-GUARDRAILS.md, tests/REGRESSION-REGISTRY.md, ops/WORKSPACE-MANAGEMENT.md
Owner: Project Owner

# Phase 5B — Historical Source Reconciliation and Archive Preparation

## Decision summary

The permanent active workspace remains `F:\VS Code\IQ4U-Chess-Classroom` at
`5b5f27b3dfc9339e869c8af761cd197a7ed89770`. The requested Admin offline-game ReferenceError
fix is present in canonical source. No lesson or translation text difference was found in the
compared recovery copies after normalizing line endings and trailing whitespace. Current
training, board annotation, Board Controls Lock, teaching-session, retention, permission and
engine paths have canonical implementations and related test sources.

The three old Admin arrow files describe an older local rendering design plus a separate
Firebase-published engine-suggestion capability. Canonical source replaces the local arrow
implementation with `useAdminEngineArrows` and `buildEngineArrows`; it does not publish engine PVs
to rooms or student live boards. The historical plan describes the newer local-only boundary,
but the inspected owner requirements do not settle whether the old shared suggestion feature
should return. Keep that feature unresolved; do not revive its direct RTDB writes.

No historical code was merged. No repository or worktree was moved, deleted, reset, or rewritten.
No Firebase, production data, GitHub, deployment, ZIP backup, PositionLab, `F:\VS Code\.git`,
Sindrasu AI, or Maia temperature research was accessed or changed. The application test suites
were not run for this documentation-only reconciliation.

## Classification key

- **A — Present in canonical:** verified current implementation or content exists.
- **B — Superseded:** a newer canonical implementation owns the same behavior.
- **C — Obsolete or intentionally removed:** do not restore as active guidance or code.
- **D — Useful missing implementation:** a concrete, supported need is absent.
- **E — Experimental or potentially regressive:** preserve for provenance; do not adopt without review.
- **F — Unresolved:** current source or owner requirements do not settle the question.

## Functional reconciliation

| Area | Finding and evidence | Class |
|---|---|:---:|
| Admin saved offline games | `src/components/admin/BoardCard.jsx:107-119` declares `savedGameMatchesLiveSession` and uses the live session color only when its `gameId` matches the selected saved game. `tests/phase6-regression-contract.test.js:43-46` protects the declaration and guard. The Integration worktree’s one-line source correction matches canonical source. | A |
| Admin local MultiPV arrows | The old `useAnalysisArrows.js` combined remote drawings, local engine shapes and remote suggestions; `analysisArrows.js` supplied old brushes. Current `src/hooks/useAdminEngineArrows.js` consumes current MultiPV state and FEN, calls `src/utils/engineArrows.js`, and owns `setAutoShapes`. It leaves user `drawable.shapes` separate. Current arrow tests include `tests/arrows.spec.js`, `tests/engine-arrows-builder.test.js` and `tests/admin-engine-arrow-dirty.test.js`. | B |
| Shared engine suggestions | Historical `engineSuggestionsService.js` wrote an `engineSuggestions` payload to `rooms/{id}/board` or `liveBoards/{uid}`; old `useAdminWatch.js` rendered it when the FEN matched. Canonical source has no `engineSuggestions` writer, reader or RTDB field. The newer arrow rebuild plan explicitly isolates engine arrows from Firebase. No current approved requirement was found that requires cross-board PV publication. | F |
| Lessons and translation | Compared 120 tracked JS/JSX lesson paths from the old Lessons root and 121 from upload with canonical. All compared contents match after ignoring line endings and trailing whitespace. The current `src/lessons/translations/lesson-53.ta.js` also matches both recovery copies under that comparison. Upload’s modified `lesson53_kingcentre.jsx` is the canonical content in its working tree, despite differing from that repository’s older index. | A |
| Stockfish Lite and NNUE | Canonical `src/engine/stockfish/assetConfig.js` selects Stockfish 19.0.1 Lite. The recovery copies’ Lite WASM and `nn-61e7af4bb97d.nnue` hashes match canonical. The public Lite JS is 11 bytes shorter in raw recovery files, but its text matches canonical when line endings are ignored. | A |
| Maia | Canonical `public/models/maia2-rapid.onnx` and the old Lessons, upload and Integration app copies have matching SHA-256. This only covers the application model asset; no Maia temperature research was inspected. | A |
| Full Stockfish candidate | Upload contains a 99,169,054-byte full Stockfish JS/WASM candidate in release artifacts that is absent from canonical runtime assets. Its release provenance and device/performance compatibility were not established in this task. | E / F |
| Legacy Stockfish 17.1 | Old generated/deployment trees and the Cleanup-BuildVerify worktree contain Stockfish 17.1 assets. Canonical runtime config points to 19.0.1 Lite, so do not copy the 17.1 artifacts into current runtime. Keep them only as historical evidence if their archive privacy review allows it. | C |
| Play, Tactics and opportunity training | Canonical Play/Tactics modules, `src/services/playTrainingService.js`, `src/utils/opportunityRules/*`, and the current training docs contain the active workflows. Current tests include opportunity-rule/scoring, Play training session/evaluation/workflow, and Tactics validation coverage. The old monolithic/refactor variants do not establish a missing feature. | A / B |
| Board annotations | Canonical `writeBoardAnnotations` / `listenBoardAnnotations`, `BoardAnnotationSync`, and `src/utils/boardAnnotations.js` keep user drawings separate from engine shapes. Current sync and authz test sources are present. | A |
| Board Controls Lock | `boardControlsLocks` is client-write-disabled in `database.rules.json`; exported callables and Functions own structured lock/session state. Current focused/emulator and browser regression test sources are present. | A |
| Take Over and ownership | Local game activity and `takeOverLocalTrainingGame` are implemented in `src/services/playTrainingService.js`. Server session ownership, generations and takeover checks are implemented through Functions; `functions/test/localGameSessions.emulator.test.js` covers stale-owner rejection and takeover. | A |
| RTDB retention and emergency stop | Canonical Functions contain the 48-hour lifecycle, 30-legal-ply/15-full-move LEFT boundary, queue/fence cleanup and emergency deletion gate. Retention unit/emulator suites and the Phase 6 regression contract are present. The dated recovery-only retention investigation remains historical evidence and is not current policy. | A / B |
| Teacher/student permissions | Canonical callables and `studentTeachingControl/{studentUid}` enforce session/member generations and scoped teacher views; RTDB Rules restrict direct writes to server-owned state. Current authorization, teaching-session and rule-emulator suites are present. | A |
| BUG-06 Admin Reset | Remains **OPEN / DEFERRED**. Historical notes do not reactivate it, and this task did not change its status. | F (deferred by owner) |

### Regression coverage gap

The saved-game ReferenceError has a source-contract regression assertion, but the inspected tests
do not include a behavior-level Admin case that selects saved game A while live session B is
active and verifies that B’s training color is not attributed to A. This is a useful test-only
follow-up. It was not added because this task is restricted to documentation and memory updates.

For the other feature areas above, current focused tests are present. Their presence is inventory
evidence, not a claim that they passed in this task. The old worker/Stockfish tests in dirty Kilo
state are not a substitute for the canonical regression registry.

## Historical workspaces and Git evidence

The Phase 5 inventory remains the source for folder sizes and the original raw-hash counts. The
old Lessons common store has 219 commits across its refs; its `main` at `36ecd7c3` has no merge
base with canonical `main`, and 185 old-store commits were not reachable from the `e676972`
baseline used in that inventory. Preserve those refs and the common store. Other recorded
histories include the standalone Phase 7 release repository (23 commits), upload repository
(9 commits), nested takeover-lifecycle repository (13 commits) and nested Pages repository
(2 commits). Phase 5A removed four safe duplicate worktrees while retaining their refs.

| Historical location | Current read-only finding | Handling |
|---|---|---|
| `F:\VS Code\IQ4U-Chess-Lessons` | Shared Git store, old-only history and dirty tracked source/docs remain. The listed lesson contents match canonical after text normalization. | Preserve as a recovery repository; no blanket merge or bulk archive. |
| `F:\VS Code\IQ4U-Chess-Lessons-Release-Phase7` | Independent 23-commit release history; test/release evidence remains. | Preserve whole repository until a privacy-screened manifest is approved. |
| `F:\VS Code\IQ4U-Chess-Classroom-upload` | Independent 9-commit history; dirty source and test evidence remain. It contains 101 archive files recorded by Phase 5; none were opened. Its lesson working copies match canonical text under normalization. | Preserve. Review source/release assets and archive inventory separately; do not bulk copy or clean. |
| `F:\VS Code\IQ4U-Cleanup-BuildVerify-20261225` | Linked to old Lessons store; its historical arrow files remain in Git history. One tracked Stockfish 17.1 JS asset remains modified. | Preserve the worktree/ref until that asset’s provenance and dirty state are resolved. |
| `F:\VS Code\IQ4U-GitHub-Integration-20261225` | Linked to old Lessons store. Its BoardCard correction matches canonical. Seven changed docs/instruction files differ from current docs; its root `Readme` begins with stale deploy command lists. | Canonical docs and source are authoritative. Keep the old tree as evidence; do not use its `Readme` as deployment guidance. |
| `F:\VS Code\IQ4U-ProdBaseline-58aa-Verify-20261225` | Linked to nested takeover store; one checksum file is dirty. | Preserve the linked worktree and shared store until checksum provenance is reconciled. |
| `F:\VS Code\IQ4U-Consolidated-Phase6-20261225` | Retained after Phase 5A because ignored database/regression evidence exists; its approved generated dirs were handled separately. | Preserve whole worktree and nested shared store. |
| `.kilo/worktrees/massive-origami` | No tracked source diff was found; two untracked environment-file paths remain. Their contents were not read. | Preserve privately; do not include those files in an archive bundle. |
| `.kilo/worktrees/succinct-jargon` | Dirty worktree has 224 tracked diffs against its HEAD: 91 source/config paths, 34 docs, 90 generated paths, two test paths and other metadata; status also includes untracked/ignored material. | Preserve as unresolved experimental state. Do not infer that its many byte changes are feature improvements or overwrite canonical files. |
| `release-artifacts/full-app-candidate-20261205-reviewed` and nested Pages repository | Dirty candidate and nested Git history remain separate from canonical; prior inventory records 603 dirty candidate entries and a separate Pages store. | Preserve both repositories and their refs; no deployment path is authorized. |

The “unique commit” and raw file-difference counts identify preservation work, not functional
regressions. The detailed 91-file Kilo diff and the old main/upload source differences were not
all behaviorally adjudicated file by file. No claim is made that every historical diff is either
safe or valuable; they remain class E until an explicitly scoped review can compare each
meaningful source change with current behavior.

## Historical documentation reconciliation

The 46 `.kilo/plans` files group into the Admin refactor/locks/offline/watch/RTDB-management
plans, Play refactor phase ledgers and opportunity-training plans, Tactics refactor, lesson
multilingual/access plans, and Stockfish/engine-arrow migrations. The current project docs and
source are the operational authority for completed work. These plans stay historical; their
unfinished checklist items are not an active task queue.

The old root `Readme` with deploy command snippets is obsolete guidance. The Admin arrow and
shared-file maps were stale because they still named `useAnalysisArrows`, `analysisArrows.js` and
`engineSuggestionsService.js`. This task updates those canonical docs to point at the current
local arrow implementation. The Play module README also retains an old ?refactor in progress?
status and ~2,942-line monolith description despite the completed extraction summarized by the
root README; it is now labeled as historical phase-ledger material. The test overview had an
obsolete 35-file list and is replaced with current registry guidance. The prior Phase 3/5 lesson
differences are corrected as raw line-ending differences, not missing translated content. The old retention report, provisioning
record, release scope, private logs and test outputs are not copied into canonical docs. Any
relevant finding is stated here without reproducing sensitive content or treating a historical
claim as current policy.

The current Admin module documents and `docs/tests/OVERVIEW.md` still contain obsolete paths and
test names. Phase 5B updates these affected references and adds links from the documentation
index. Other historical plans remain at their recovery paths until separately approved archive
preparation.

## Final archive recommendations — preparation only

All destination folders already exist under `F:\Project-Archives\IQ4U-Chess-Classroom`. They
remain empty of archived workspace contents. A same-drive move frees no space. Do not include
credentials, auth state, private AI logs, student records, production exports, raw database
snapshots or unreviewed test/console output.

| Proposed destination | Source material | Recommendation |
|---|---|---|
| `Old-Workspaces\` | Old Lessons shared-store repository and its linked worktrees; GitHub Integration; Cleanup-BuildVerify; upload repository; Release-Phase7 repository; nested Pages repository. | Archive only after source/worktree and privacy manifests. Preserve the old shared `.git` store once as a single repository; do not copy each linked worktree as if it had an independent history. Keep the upload/Phase7 repositories’ independent `.git` stores with their own files. |
| `Release-Candidates\` | Nested `full-app-candidate-20261225-takeover-lifecycle` common repository, linked Phase6/ProdBaseline worktrees, and `full-app-candidate-20261205-reviewed`. | Preserve each repository’s refs and exact worktree relationship. The 2025-12-25 candidate cannot move as a common root while sibling linked worktrees remain. The 2025-12-05 candidate and its nested Pages repo require separate dirty-file manifests. |
| `Deployment-Reports\` | Reviewed release reports and sanitized deployment/build summaries only. | Exclude release-scope files, private provisioning records, raw logs, auth state, production exports and executable deployment scripts until individually screened. Mark historical reports “not current deployment instructions.” |
| `Historical-Documents\` | Sanitized copies of 46 Kilo plans, root technical reports, old Readme and dated investigation write-ups. | Preserve original dates and source refs. Add status labels (implemented, superseded, deferred, unresolved); never convert an old plan’s unchecked task into current work. Do not bulk-copy provisioning/retention investigations. |
| `Investigation-Evidence\` | Approved, privacy-reviewed regression reports, test manifests and non-sensitive evidence. | Keep `test-results-preserved`, emulator traces, logs and database-shaped files in place until data classification and owner disposition. Archive only sanitized manifests or evidence whose value and contents have been reviewed. |

### Dependency-safe archive sequence for a separately approved task

1. Record canonical HEAD, all repo roots/common dirs, every branch/ref, registered worktree,
   dirty path and nested repository. Do not inspect protected archive contents.
2. Produce a privacy-screened manifest for every tracked, untracked, ignored and generated item.
   Keep excluded private files at their current location unless the owner separately approves a
   safe disposition.
3. Reconcile or explicitly preserve all dirty linked worktrees. Use only `git worktree move` for
   a linked-tree relocation. Do not manually move a linked tree or delete `.git` files.
4. Relocate/retain sibling worktrees before changing a linked repository’s common-root path.
   Move an independent repository as a complete Git directory, or preserve its reviewed refs in
   a verified Git archive plus a separate manifest for approved dirty files; a Git bundle alone
   does not preserve uncommitted or untracked work.
5. For nested repositories, archive each Git root and its parent relationship separately. Verify
   each root’s refs, `git worktree list`, connectivity and content manifest after the move/copy.
6. Keep the original recovery locations until the archived copy is verified and the owner
   approves retirement. No source deletion or worktree removal is implied by this report.

## Exact owner decisions still needed

1. **Shared Admin engine PVs:** confirm whether teachers are still meant to publish engine
   suggestions to a watched student/room. If yes, authorize a separate design with server-side
   authorization, bounded schema, privacy review and regression coverage. The historical direct
   RTDB writer is not safe to restore as-is.
2. **Full Stockfish candidate:** decide whether the upload candidate remains an unadopted release
   artifact or merits a new provenance/licence/performance review. No canonical runtime change is
   recommended from this investigation alone.
3. **Saved-game score regression:** authorize a focused test-only follow-up for the selected-game
   versus live-session color fallback. The canonical source fix is present; only source-contract
   coverage was found in this inventory.
4. **Dirty old source:** decide whether to commission a file-by-file review of the 161 old-main,
   113 upload and 224 succinct-jargon tracked changes before any archive transfer. Until then,
   preserve their current worktrees and refs as unresolved historical state.
5. **Private and test evidence:** decide how ignored environment/auth files, private/debug logs,
   production-shaped records and saved test results should be retained. They cannot be bundled
   into the proposed archive without individual privacy disposition.
6. **Archive execution:** authorize a later itemized archive/move task after manifests and the
   above unresolved material are settled. This report does not authorize moves, deletes, pushes,
   deployments or application changes.

Admin Reset BUG-06 remains OPEN / DEFERRED. No historical task in this report is automatically
reactivated.

## Related Documents

- `PHASE5-WORKSPACE-CLEANUP-PLAN.md`
- `AI/CENTRALIZED-MEMORY.md`
- `AI/PHASE6-REGRESSION-GUARDRAILS.md`
- `tests/REGRESSION-REGISTRY.md`
- `ops/WORKSPACE-MANAGEMENT.md`
