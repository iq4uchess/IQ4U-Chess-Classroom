Module: Root
Document: Phase 5C and 5D Final Validation and Archival
Version: 1.0
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical main HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770; Phase 6 runner metadata; read-only Git/worktree and archive integrity checks
Lifecycle: Current
Priority: 1
Related Documents: PHASE5-WORKSPACE-CLEANUP-PLAN.md, PHASE5B-SOURCE-RECONCILIATION.md, AI/CENTRALIZED-MEMORY.md, ops/WORKSPACE-MANAGEMENT.md, tests/REGRESSION-REGISTRY.md
Owner: Project Owner

# Phase 5C and 5D â€” Final Validation and Archival

## Outcome

Phase 5E moved the Phase 6, ProdBaseline, GitHub Integration, old-Lessons `massive-origami`,
and independent nested Pages repositories into `Git-Recovery`. The canonical development
workspace remains `F:\VS Code\IQ4U-Chess-Classroom`, branch `main`, HEAD
`5b5f27b3dfc9339e869c8af761cd197a7ed89770`. The old Lessons shared store remains because
registered worktrees depend on it; ZIP-containing and dirty evidence roots remain untouched.

The Phase 6 regression runner passed under Node 22.24.0 in the previous phase. Phase 5E
completed the individually safe worktree and independent nested repository moves recorded
below. No application source, Firebase production data, GitHub state, deployment, or protected
archive was changed.

## Phase 5C validation

| Check | Result | Evidence |
|---|---|---|
| Canonical Git identity | PASS | `main` at `5b5f27b3dfc9339e869c8af761cd197a7ed89770`; origin is `https://github.com/iq4uchess/IQ4U-Chess-Classroom.git`. Existing Phase 5B documentation changes remained uncommitted; application source had no new changes. |
| Phase 6 regression runner | PASS | Ran `npm exec --yes --package=node@22 -- node scripts/run-phase6-regressions.mjs`; exit 0. Node was 22.24.0. Runner groups: 7 passed, 0 failed, 1 explicit skip; all 15 pillars passed. Admin Reset BUG-06 was skipped and remains OPEN / DEFERRED. |
| Isolated Auth/RTDB/Functions and browser coverage | PASS | Emulator suites, training/history E2E, annotation E2E, and bidirectional clearing E2E all passed. Emulators used the runner's demo project and temporary artifacts under `F:\IQ4U-Temporary`. No production deployment or intended production data write was run. |
| Phase 6 integrity gate | PASS | 11 integrity checks passed. Release readiness correctly reported BLOCKED because the canonical working tree contains documentation changes and no pinned clean candidate SHA. This is not an application regression. |
| Production build | PASS | Vite built successfully to the isolated Phase 6 temporary directory; runner removed that build output after completion. |
| Runtime assets | PASS | Canonical runtime profile selects Stockfish 19.0.1 Lite. `public/engine/stockfish-19-lite-single.js` (28,241 B), its WASM (1,845,971 B, SHA-256 `EE4F115BDB2D32CADF96CADA104A05B5EC257D7AD6F57582190B49BC71F096DE`), and NNUE (1,166,381 B, SHA-256 `61E7AF4BB97D51EEEB25D322916F86513B5CD3A827CE189C98C6E31946F99E5B`) exist. `public/models/maia2-rapid.onnx` exists at 93,238,685 B. The unadopted Full candidate was copied to `Experimental-Versions`; no historical engine asset was copied into the app. |
| Active workspace independence | PASS | Runtime app/config search found no references to old workspace roots. Historical-root references remain only in AI setup/history guidance and are intentional. Canonical Git has its own `.git` directory and no linked worktrees. |
| Central memory and watchdog | PASS | `ai-memory.ps1 status` registered the canonical root and current Phase 5C/5D task. The primary monitor reported Running with an advancing heartbeat; the watchdog was Ready, its last result was 0, and its next scheduled check was present. One active monitor session remained after stale session records expired. |
| Application source | PASS | No application source file was modified for Phase 5C/5D. Existing Phase 5B docs remain dirty and are included in the canonical task handover. |

The retained run record is `F:\IQ4U-Temporary\runs\phase6-2026-12-26T12-31-56.295Z-15756\run.json`.
It records exit code 0, all seven PASS groups, and 15/15 pillars. It is task evidence, not a
release approval. The runner explicitly skipped Admin Reset and both deployed-only audit
pillars; no production deploy or production DB write was performed.

## Archive structure

```text
F:\Project-Archives\IQ4U-Chess-Classroom\
  ARCHIVE-INVENTORY.md\n  Historical-Projects\
  Production-Releases\
    IQ4U-Chess-Lessons-Release-Phase7\
    .integrity\phase7-release-sha256.tsv
  Git-Recovery\
    IQ4U-Consolidated-Phase6-20261225\
    IQ4U-GitHub-Integration-20261225\
    IQ4U-Kilo-massive-origami-20261226\
    IQ4U-Nested-Pages-20261226\
    IQ4U-ProdBaseline-58aa-Verify-20261225\
    .integrity\
      integration-pathhash-sha256.tsv\
      phase6-pathhash-sha256.tsv\
      prodbaseline-pathhash-sha256.tsv\
  Experimental-Versions\
    Full-Stockfish-Candidate-20261205\
  Test-Evidence\
  Historical-Documentation\
  Old-Workspaces\ (Phase 5 preparation folder)
  Release-Candidates\ (Phase 5 preparation folder)
  Deployment-Reports\ (Phase 5 preparation folder)
  Investigation-Evidence\ (Phase 5 preparation folder)
```

The archive root also contains `ARCHIVE-INVENTORY.md` with original/archive paths, purpose, Git identity, integrity result, recovery instructions, and blocked moves. The earlier Phase 5 category folders are retained for compatibility. The six owner-requested
categories are authoritative for Phase 5D. Empty categories mean no folder was safe to move in
this pass; they do not mean the historical material is disposable.

## Archive inventory and recovery

| Original path | Archive path | Purpose | Git dependency and commit | Integrity verification | Recovery instructions |
|---|---|---|---|---|---|
| `F:\VS Code\IQ4U-Chess-Lessons-Release-Phase7` | `F:\Project-Archives\IQ4U-Chess-Classroom\Production-Releases\IQ4U-Chess-Lessons-Release-Phase7` | Independent Phase 7 release repository and retained release/test evidence. | Independent `.git`; branch `codex/phase7-release`; HEAD `572ecacb3d0020af736a026296f07855147d1299`; no linked worktree dependency. | Same-volume directory relocation. Before/after file count 1,411; aggregate bytes 375,741,566; Git status including ignored paths 796 entries; branch and HEAD unchanged; no missing files; `git fsck --full --no-reflogs` exit 0. Post-move SHA-256 manifest has 1,411 rows at sibling `.integrity\phase7-release-sha256.tsv`, manifest SHA-256 `90D1B5386F8C69E35A209AE92134370DF27D0A951F6A18838B50BC437A5D72D2`. | Use `git -C <archive-path> status`, `git worktree list`, and `git fsck --full --no-reflogs`. For a later approved return, move the complete independent repository directory to an approved path; do not copy only tracked files. |
| `F:\VS Code\IQ4U-GitHub-Integration-20261225` | `F:\Project-Archives\IQ4U-Chess-Classroom\Git-Recovery\IQ4U-GitHub-Integration-20261225` | Recovery worktree with the Admin BoardCard correction plus dirty documentation/instructions. | Linked to the old Lessons common Git store; branch `codex/main-workspace-20261225`; HEAD `e67697205e0b14f23a0258ec781750fc6085d980`; 22 dirty status entries retained. | Git-aware same-volume move; 1,744 files / 281,812,778 bytes; no ZIP files; status/branch/HEAD/common-dir retained; `git fsck` passed. Restart Manager found no process holding these files. A post-move path-hash/content-hash manifest using PowerShell 5.1 `Get-FileHash` with long-path prefix has 1,744 rows and SHA-256 `CA60FDAB1E0EAB9A87392AE810C43547677887C01DE338FB9025574A3829F430`. The initial comparison missed long paths because the normal provider path exceeded 260 characters. | Use the archive worktree with the shared old Lessons store at its original common directory. |
| `F:\VS Code\IQ4U-Chess-Classroom-upload\release-artifacts\full-app-candidate-20261205-reviewed\.codex-pages-push\public\engine` | `F:\Project-Archives\IQ4U-Chess-Classroom\Experimental-Versions\Full-Stockfish-Candidate-20261205` | Preserve the unadopted Full Stockfish JS/WASM candidate and license text. | Source belongs to the upload repository, HEAD `341da9926f7f334edc06d5175addb9220170aba7`; source was not modified. | Copied only `stockfish-19-Copying.txt`, `stockfish-19-single.js`, and `stockfish-19-single.wasm`; all three SHA-256 values matched source after copying. WASM is 99,169,054 bytes. Archive README identifies it as historical; not a runtime asset. | The canonical app remains on Stockfish 19.0.1 Lite. To recover the candidate, use the archived copy. The original repository copy remains untouched. |
| `F:\VS Code\IQ4U-Consolidated-Phase6-20261225` | `F:\Project-Archives\IQ4U-Chess-Classroom\Git-Recovery\IQ4U-Consolidated-Phase6-20261225` | Historical Phase 6 test evidence and release candidate checkout. | Linked to `release-artifacts/full-app-candidate-20261225-takeover-lifecycle/.git`; branch `codex/consolidated-phase6-20261225`; HEAD `960abafb846c73f7731e90949440abc1aca1b897`; no normal dirty entries and 18,563 ignored per-file entries after move. | Git-aware same-volume move. Before/after inventory 19,235 files and 1,016,419,760 bytes; branch/HEAD unchanged; `git fsck --full --no-reflogs` exit 0. No ZIP files were present. Earlier plain move denial was not reproduced with approved elevated filesystem access; no ACL or ownership changes were made. | Use `git -C <archive-path> status`, inspect the common store worktree list and run `git fsck --full --no-reflogs`. The shared store remains at the old Lessons root. |
| `F:\VS Code\IQ4U-ProdBaseline-58aa-Verify-20261225` | `F:\Project-Archives\IQ4U-Chess-Classroom\Git-Recovery\IQ4U-ProdBaseline-58aa-Verify-20261225` | Release baseline and checksum evidence. | Linked to the same takeover-lifecycle common store; detached HEAD `58aa25464cc19b5f1fdc434c91f6ad371cddca17`; four dirty status entries preserved. | Git-aware same-volume move. Before/after inventory 672 files and 148,749,901 bytes; four dirty status entries and HEAD unchanged; `git fsck --full --no-reflogs` exit 0. No ZIP files were present. | Use `git -C <archive-path> status`, inspect the common store worktree list and run `git fsck --full --no-reflogs`. The shared store remains at the old Lessons root. |
| `F:\VS Code\IQ4U-Chess-Lessons\.kilo\worktrees\massive-origami` | `F:\Project-Archives\IQ4U-Chess-Classroom\Git-Recovery\IQ4U-Kilo-massive-origami-20261226` | Historical linked Kilo worktree; branch `investigate-post-undo-move-callback-execution`; HEAD `c8e2a991bbfb47c5a258f1fb300a0e61a31438df`. | Git-aware same-volume move; 10,356 files / 170,522,481 bytes; two dirty evidence entries retained; no ZIP files; full before/after `Get-FileHash` and status comparison matched; `git fsck` passed. | Shared old Lessons store remains. |
| `F:\VS Code\IQ4U-Chess-Lessons\release-artifacts\full-app-candidate-20261205-reviewed\.codex-pages-push` | `F:\Project-Archives\IQ4U-Chess-Classroom\Git-Recovery\IQ4U-Nested-Pages-20261226` | Complete independent nested Pages repository; branch `codex/github-pages-jekyll-fix`; HEAD `fe96addd2a59e09c394725a981afbc23ef95858f`; three refs; one main worktree. | No ZIP filenames or linked worktree dependents. Same-volume complete repository move; 13,208 files / 1,418,416,931 bytes; 654 dirty entries retained; refs/branch/HEAD/status and full before/after `Get-FileHash` manifest matched; `git fsck` passed. | Recover the complete repository directory; do not copy only tracked files. |

## Remaining historical folders

| Location | Git identity / purpose | Reason it remains in place |
|---|---|---|
| `F:\VS Code\IQ4U-Chess-Lessons` | Shared repository, `main` at `36ecd7c3805c4685424a2f438347d48f3598a078`; also contains the nested takeover-lifecycle store. | Keep in place: Cleanup-BuildVerify and `succinct-jargon` remain registered worktrees, and the nested store is required by archived Phase 6 and ProdBaseline. Protected ZIPs and unique history also remain here. |
| `F:\VS Code\IQ4U-Cleanup-BuildVerify-20261225` | Linked old-Lessons worktree at `36ecd7c3805c4685424a2f438347d48f3598a078`, detached; one dirty Stockfish 17.1 JS file and 100 protected archive files. | Preserve modified historical engine asset and every ZIP. Do not move this tree independently from its shared Git-store plan. |
| `F:\VS Code\IQ4U-Chess-Classroom-upload` | Independent repository, `main` at `341da9926f7f334edc06d5175addb9220170aba7`; 233 status entries. | Contains 101 archive files plus dirty source/test evidence; no content was opened. Keep all protected archives untouched. |
| `.kilo/worktrees/succinct-jargon` | Linked old-Lessons worktree at `a5a04d048745750261aa543cb3f588f7fa245ffb`. | Contains 100 protected ZIP files and extensive dirty/untracked state; keep complete worktree in place. |
| `release-artifacts/full-app-candidate-20261225-takeover-lifecycle` | Nested shared Git store at branch `release/takeover-lifecycle`. | Retain at the old Lessons path because archived Phase 6 and ProdBaseline worktrees point to it. |
| `F:\VS Code\IQ4U-Chess-Lessons-Release-Phase7` | Independent repository; archived above. | Original path no longer exists after verified same-drive relocation. |
| Old nested takeover candidate | Unique linked worktree and shared Git store under the old Lessons root. | Shared store retained at its current path to keep archived Phase 6 and ProdBaseline recoverable. |

Sindrasu AI was completely excluded. PositionLab, `F:\VS Code\.git`, Maia temperature
research, and all ZIP/7z/RAR contents were not inspected or changed.

## Git and canonical workspace integrity

The canonical root remains `F:\VS Code\IQ4U-Chess-Classroom\.git`, `main` at `5b5f27b3dfc9339e869c8af761cd197a7ed89770`. The uncommitted canonical changes are documentation and instruction updates; application source and functionality were not changed. GitHub Integration and `massive-origami` remain linked to the old Lessons common store. Phase 6 and ProdBaseline remain linked to the nested takeover-lifecycle store. Both shared stores remain at their original paths because archived worktrees depend on them. The nested Pages repository was independently rooted with no linked dependents and moved complete.

No forced termination, force removal, history rewrite, garbage collection, ACL change, ownership change, Firebase operation, GitHub operation, or deployment occurred. BUG-06 remains OPEN / DEFERRED.

## Disk space

| Measurement | Free bytes on F: | Interpretation |
|---|---:|---|
| Final Phase 5E verification, C: | 10,476,961,792 free / 112,947,359,744 total | `System.IO.DriveInfo`, 2026-12-26. |
| Final Phase 5E verification, F: | 71,576,915,968 free / 141,904,834,560 total | `System.IO.DriveInfo`, 2026-12-26. Same-volume moves free no space. |

No disk-space recovery is claimed. The changed free-space value reflects temporary runner
records, the archive manifest, and the explicitly requested Full Stockfish preservation copy,
not deletion or cleanup. Historical sources and all ZIPs remain preserved locally.

## Permanent workspace policy

- Active IQ4U development: `F:\VS Code\IQ4U-Chess-Classroom` only.
- Central AI memory and monitoring: `F:\AI-WORKSPACE` only.
- Historical material: `F:\Project-Archives\IQ4U-Chess-Classroom`, under the six categories
  above, with an inventory and verified Git/content recovery route.
- Temporary tests, builds and task worktrees: `F:\IQ4U-Temporary\<task-id>\`; record owner,
  base commit, purpose, creation date, expiry or review date and cleanup eligibility. Follow the
  safe Git-aware cleanup procedure in `ops/WORKSPACE-MANAGEMENT.md`.
- Never move a shared Git repository parent while registered worktrees still depend on its
  current common-directory path. Move each linked worktree with `git worktree move`; relocate a
  common store only after the dependency graph and refs are recorded and all dependent worktree
  paths are safely handled.

## Remaining actions

All individually safe Phase 5E archival moves are complete. Keep the old Lessons and upload roots, Cleanup-BuildVerify, `succinct-jargon`, and nested takeover-lifecycle common store in place: protected ZIPs and registered Git dependencies prevent relocation under the strict rules. No owner decision is needed to preserve these items. BUG-06 remains OPEN / DEFERRED.
## Related Documents

- `PHASE5-WORKSPACE-CLEANUP-PLAN.md`
- `PHASE5B-SOURCE-RECONCILIATION.md`
- `AI/CENTRALIZED-MEMORY.md`
- `ops/WORKSPACE-MANAGEMENT.md`
- `tests/REGRESSION-REGISTRY.md`

