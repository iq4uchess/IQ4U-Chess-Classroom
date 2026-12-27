Module: Root
Document: Phase 5 Workspace Organization and Safe Cleanup Preparation
Version: 1.0
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5C/5D validation
Lifecycle: Current
Priority: 1
Related Documents: README.md, AI/AI-RULES.md, AI/AI-WORKFLOW.md, AI/AI-MEMORY-MIGRATION-REPORT.md, PHASE3-GITHUB-PREPARATION-REPORT.md, ops/WORKSPACE-MANAGEMENT.md
Owner: Project Owner

# Phase 5 — Workspace Organization and Safe Cleanup Preparation

## Decision status

Phase 5 preparation and the approved Phase 5A subset are complete. The only permanent active workspace remains `F:\VS Code\IQ4U-Chess-Classroom` at `5b5f27b3dfc9339e869c8af761cd197a7ed89770`. Four clean duplicate worktrees and individually verified generated directories were removed as recorded below. Old workspace Git metadata, branches, unique files, unresolved logs and test evidence remain. No Firebase operation or GitHub push was performed.

The archive tree was created in Phase 5 preparation. Phase 5D moved and verified one
independent release repository; other historical work remains in place when dependencies or
privacy/safety checks prevented relocation. See the Phase 5C/5D final report for the current
folder structure, inventory, test evidence and blockers. The approved categories are:

```text
F:\Project-Archives\IQ4U-Chess-Classroom\
    Historical-Projects\
    Production-Releases\
    Git-Recovery\
    Experimental-Versions\
    Test-Evidence\
    Historical-Documentation\
```

A same-drive move frees no disk space. The earlier preparation categories remain as empty
compatibility folders.

## Inventory basis

The prior `24.62 GB` inventory file was not present in canonical documentation or centralized project records. The Phase 3 report contains a narrower generated-output inventory and remains useful evidence. This refresh covers the 11 named old roots directly under `F:\VS Code`; it is not directly comparable to the unavailable 24.62 GB scope.

The measured total is **18,376,563,572 bytes (17.115 GiB)** across those roots. The size scan skipped Maia-named paths and ZIP/7z/RAR files. It did not open archive contents; **316 archive files were skipped and their bytes are unknown**. `F:\VS Code\.git`, PositionLab, Maia research, and archive contents were not inspected or modified. Nested rows below are included in their parent workspace totals and must not be added again.

## What is already preserved

- The canonical workspace and GitHub `main` contain the Phase 1–4 application correction, reconciled documentation, provider instructions, privacy gate, and centralized AI-memory tooling at the verified commit above.
- The three old Admin analysis-arrow files are not present in the canonical source tree, but their local PV-rendering behavior is superseded by `src/utils/engineArrows.js` and `src/hooks/useAdminEngineArrows.js`. The old `engineSuggestionsService.js` also wrote PV data to room/live-board Firebase records; canonical has no equivalent remote-publish path. Phase 5B classifies local rendering as superseded and remote publication as unresolved owner scope, not an automatically missing feature.
- Raw byte comparisons made during the initial inventory over-counted lesson variants because recovery files use different line endings. Phase 5B compared 120 tracked lesson JS/JSX files in the old Lessons root and 121 in upload against canonical while ignoring line-ending and trailing-whitespace differences: **zero content differences**. `src/lessons/translations/lesson-53.ta.js` also matches canonical under the same comparison. No lesson or translation content is missing from canonical based on these checked paths.
- The NNUE file, Lite WASM, Maia-2 Rapid model, and listed license/source assets are already present in canonical; NNUE, WASM, and Maia model hashes match the recovery copies. The old public Lite JavaScript file is 11 bytes shorter in raw length, but its text matches canonical when line endings are ignored. The upload workspace has a 99,169,054-byte full Stockfish JS/WASM candidate absent from canonical. Preserve it as unverified release evidence; do not adopt it without provenance and compatibility review.
- Read-only raw source hash comparison found 254 of 392 old-root `src` files differ from canonical; all 23 old `functions/src` files differ. The old root has 102 test code files: 45 differ, 50 are absent from canonical, and 7 match. The upload workspace has 388 `src` files: 263 differ; its 61 test files include 36 differences and 20 paths absent from canonical. These byte-level counts include line-ending variation and are not functional conclusions or approval to merge/replace current source.
- The old Lessons Git store has 219 commits across its refs. Its `main` at `36ecd7c3` has no merge base with current `main`; 185 old-store commits are not reachable from the shared `e676972` baseline. Several clean linked worktrees point to that common store. Preserve the store and all refs.
- The recovery-only retention investigation is 26,837 bytes. Its production-count and deployed-source discussion is historical and was not revalidated against production in Phase 5. A pattern review found no personal home paths, emails, credential tokens, or private-key blocks. Preserve it as dated evidence and do not treat its recommendations as current implementation instructions.
- The old `.kilo/plans` directory contains 46 unique plan/checkpoint files totaling 755,184 bytes. The plans cover Admin, Play, Tactics, Stockfish and training work; current docs supersede some instructions. Archive only as dated history after a final privacy check.
- Five root technical reports total 77,120 bytes. `KILO_EXECUTION_STATE.md` contains a provisioning record and project metadata; keep it out of a bulk archive until the record is reviewed and sanitized. `PROJECT_CLEANUP_AUDIT.md` contains example cleanup commands; mark any archived copy historical and non-executable.
- `test-results-preserved` currently measures 16,367,851 bytes in each of two recovery roots. The earlier 321,896,001-byte figure is stale for these paths. Content identity was not verified; keep both until their evidence and privacy value are reviewed.

## Git-aware cleanup order

1. Before any approved action, verify canonical `main`, all candidate worktree statuses, common Git directories, checked-out branches, refs, nested repositories, and active processes again.
2. Preserve dirty and untracked paths until each one is reconciled by file hash against canonical or named in an approved archive manifest. Never use `git clean`, `reset --hard`, or recursive deletion on a recovery root.
3. Move a registered linked worktree only with `git worktree move`; remove a clean approved duplicate only with plain `git worktree remove`. Do not force removal. Retain the common Git store and unique branch refs.
4. Treat the separate upload, Phase 7, release-candidate, and Pages repositories as independent histories. Preserve their `.git` data when archiving. Nested release worktrees must be moved/removed before their common Git root.
5. Do not bundle `.env*`, auth state, student/production exports, private AI logs, or unreviewed database snapshots into an archive. Keep the existing ZIP backups, Maia research, PositionLab, and `F:\VS Code\.git` outside this plan.
6. Remove only measured reconstructible folders after test/build evidence and dependencies are confirmed. Copying or moving a workspace to the archive does not recover storage.

## AI-memory monitor check

Central memory reports the registered project root as `F:\VS Code\IQ4U-Chess-Classroom` at `5b5f27b`; dirty paths were zero before this documentation update. The primary `IQ4U AI Memory Monitor` scheduled task was `Running`, and its watchdog was `Ready` with a recent heartbeat. The central configuration names the canonical root. Both task scripts live under `F:\AI-WORKSPACE\SYSTEM`, independent of old project paths. This refresh did not stop, reinstall, or repoint the monitor.

## Approval table

`A` = essential; `B` = historical/archive; `C` = reconstructible generated output; `D` = verified duplicate candidate; `E` = unique or unresolved. Byte totals are the Phase 5 pre-cleanup inventory snapshot; GiB uses 1,073,741,824 bytes. Archive/move actions recover **0 bytes** until files are separately removed. Phase 5A execution status and newer free-space measurements are recorded below; this original table is not a current pending-approval list.

| Folder | Purpose and size | Unique content already preserved | Recommended action | Git dependency | Risk | Recoverable space if approved |
|---|---|---|---|---|---|---:|
| `F:\VS Code\IQ4U-Chess-Lessons` | Main recovery root; 12,274,866,809 B (11.432 GiB), excluding archives/Maia paths. | 185 old-only commits, 603 dirty entries, distinct source/tests, 46 `.kilo/plans`, env/data files and nested Git stores. | **E — Retain.** Later prepare a privacy-filtered archive manifest; do not move the live root while linked worktrees remain. | Common Git store for Fix, Publish, Consolidated-Root, Cleanup, Integration, OriginMain, and two hidden `.kilo` worktrees. | High: dirty source, private files, production-shaped JSON, nested worktrees. | 775,557,445 B (0.722 GiB) measured direct generated folders only; no root removal. |
| `F:\VS Code\IQ4U-Chess-Lessons-fix` | Clean worktree at `90b9de1e`; 148,738,007 B (0.139 GiB) in baseline snapshot. | Tracked commit remains available in canonical Git history. | **D — Removed in Phase 5A** with plain Git worktree tooling; branch and shared store retained. | Linked to old Lessons `.git`; shared objects were not in this size. | Completed after final clean/ref check. | See actual measured result below. |
| `F:\VS Code\IQ4U-Chess-Lessons-publish` | Clean historical worktree at `0f9d6fc5`; 148,665,180 B (0.138 GiB) in baseline snapshot. | Commit remains reachable from canonical history. | **D — Removed in Phase 5A** with plain Git worktree tooling; branch and shared store retained. | Linked to old Lessons `.git`. | Completed after final worktree/ref check. | See actual measured result below. |
| `F:\VS Code\IQ4U-Chess-Lessons-Release-Phase7` | Clean release checkout; 924,032,572 B (0.861 GiB). | Separate 23-commit Git history and release/test evidence. | **B — Archive** as a complete independent repository after privacy screening. | Standalone `.git`; no shared worktree dependency found. | Medium: release evidence and generated outputs. | 772,114,321 B (0.719 GiB) direct dependencies/build/test output only; moving frees 0. |
| `F:\VS Code\IQ4U-Chess-Classroom-upload` | Upload candidate; 1,979,898,470 B (1.844 GiB). | 9-commit history, lesson variants, translation, full Stockfish files, 12 changed/unique test paths, 7,341 untracked/status entries. | **E — Retain.** Review its release artifacts and 101 skipped archives before any archive/deletion decision. | Separate repository; preserve its own refs and objects. | High: large release artifacts, preserved test results, possible private data. | 25,862 B (0.000024 GiB) measured `.firebase`/test output only. |
| `F:\VS Code\IQ4U-Chess-Consolidated-Root-20261225` | Clean worktree at `960abafb`; 46,700,960 B (0.043 GiB) in baseline snapshot. | Same source commit as Consolidated-Phase6; commit remains in canonical history. | **D — Removed in Phase 5A** with plain Git worktree tooling; branch and shared store retained. | Linked to old Lessons `.git`. | Completed after ignored-file/process check. | See actual measured result below. |
| `F:\VS Code\IQ4U-Cleanup-BuildVerify-20261225` | Detached build verification worktree; 458,153,915 B (0.427 GiB). | Three tracked Admin analysis-arrow files and a changed engine JS file; one dirty path. | **E — Retain** until its engine change and source history are reconciled. | Linked to old Lessons `.git`. | Medium: unique source and dirty asset. | 396,132,879 B (0.369 GiB) dependencies/build only. |
| `F:\VS Code\IQ4U-Consolidated-Phase6-20261225` | Clean tracked commit at `960abafb`; 812,099,093 B (0.756 GiB) in baseline snapshot. | Tracked source commit is reachable from canonical history. | **E — Retained in Phase 5A** because ignored database and regression records made whole-worktree removal unsafe; approved generated subdirectories were checked separately. | Linked to `release-artifacts/full-app-candidate-20261225-takeover-lifecycle`; shared store and sibling worktree remain. | Medium: ignored private/regression records remain unresolved. | Generated outputs only, as measured below; worktree space not recovered. |
| `F:\VS Code\IQ4U-GitHub-Integration-20261225` | Phase 3 integration worktree; 812,264,818 B (0.757 GiB). | HEAD `e676972`; 22 changed entries, with 18 current file differences and one path not classified by the safe comparison. | **E — Retain** until the residual path is resolved and all edits are tied to the pushed canonical version. | Linked to old Lessons `.git`. | Medium: dirty docs, provider instructions and memory scripts. | 761,882,392 B (0.710 GiB) dependencies/build/test output only. |
| `F:\VS Code\IQ4U-OriginMain-ReadOnly-20261225` | Clean detached worktree at `90b9de1e`; 148,738,018 B (0.139 GiB) in baseline snapshot. | Same tracked commit as Fix; commit remains available in canonical history. | **D — Removed in Phase 5A** with plain Git worktree tooling; shared refs/store retained. | Linked to old Lessons `.git`. | Completed after final worktree/ref check. | See actual measured result below. |
| `F:\VS Code\IQ4U-ProdBaseline-58aa-Verify-20261225` | Release baseline worktree; 622,405,730 B (0.580 GiB). | Four local engine/lesson-manifest differences; distinct `58aa2546` baseline. | **E — Retain** until those four differences are reconciled. | Linked to nested takeover-lifecycle Git store. | Medium: dirty engine provenance and linked store. | 575,711,034 B (0.536 GiB) dependencies/build only. |
| Nested `.kilo/worktrees/massive-origami` and `succinct-jargon` | Hidden linked worktrees; 673,553,456 B combined (0.627 GiB); 2 and 3,252 dirty entries. | Branches `investigate-post-undo-move-callback-execution` and `succinct-jargon`; unique work in the shared old store. | **E — Retain** until both dirty trees are reviewed. | Linked to old Lessons `.git`; never remove either as a plain directory. | High for the 3,252-entry tree. | None verified. |
| Nested `F:\VS Code\IQ4U-Chess-Lessons\.codex-pages-push` | Historical Pages deployment repository; 1,214,169,635 B (1.131 GiB), 654 dirty entries. | Two refs and Pages-specific source/history not in canonical app. | **E — Retain, isolated.** Archive only after private/build content review; never run its deployment path. | Independent nested `.git`. | High: deployment outputs, generated files and unreviewed changes. | None verified. |
| Nested `release-artifacts/full-app-candidate-20261225-takeover-lifecycle` | Clean release candidate at `58aa2546`; 911,528,164 B (0.849 GiB). | 13-commit candidate repository; source snapshot and release evidence. | **B — Archive** only after its sibling linked worktrees are handled. | Common Git store for Consolidated-Phase6 and ProdBaseline. | High until linked worktrees are moved/removed safely. | 755,499,980 B (0.703 GiB) direct generated folders; moving frees 0. |
| Nested `release-artifacts/full-app-candidate-20261205-reviewed` | Older release candidate; 1,066,003,615 B (0.993 GiB), 603 dirty entries. | Separate historical candidate tree with nested Pages Git repository. | **E — Retain** until dirty files and nested repository are reviewed. | Its own Git store; nested `.codex-pages-push` store is separate (981,597,146 B). | High: dirty evidence and deployment artifacts. | None verified. |
| `.kilo/plans` plus five root technical reports | Plans 755,184 B; reports 77,120 B; nested in the old Lessons root. | 46 plan/checkpoint files, retention investigation, Admin/Firebase/Kilo/cleanup/release reports. | **B/E — Archive reviewed historical docs; keep provisioning and release scope files private until sanitized.** | Files belong to old root Git/working history; no separate repo. | Medium: stale directives, production evidence, provisioning metadata. | Negligible; archive/move frees 0. |
| `test-results-preserved` in Lessons and upload roots | 16,367,851 B in each location; nested in those roots. | Preserved test evidence; content identity and privacy value unresolved. | **E — Retain** pending review; do not classify as duplicate from equal byte totals. | Filesystem evidence, not an independent Git repository. | Medium/high: may include user or production-shaped test data. | 0 until reviewed. |

## Totals and limitations

- Pre-cleanup inventory identified clean duplicate candidates totaling **1,304,941,258 bytes (1.215 GiB)**. Four were removed in Phase 5A; the Phase 6 candidate was retained. Actual results supersede this inventory estimate below.
- Measured reconstructible outputs outside those full-worktree candidates: **4,036,898,051 bytes (3.760 GiB)**. This is conditional on reviewing each named directory and confirming no active process or required evidence. It excludes generated content not safely measured inside dirty release/Pages trees.
- The pre-cleanup combined conditional maximum across those two action groups was **5,341,839,309 bytes (4.975 GiB)**. It is superseded by Phase 5A measured results below and is not current free space. Archiving or moving files on `F:` recovers zero bytes; deleting ZIPs, private data, test evidence, or unique Git history was not authorized.
- No regression suite was rerun. Phase 5 did not alter application source or production data.

## Phase 5A execution results (2026-12-26)

The owner approved only the listed duplicate worktrees and individually verified generated
directories. No archive move, GitHub push, deployment, production-data operation, or application
source edit occurred.

### Git worktrees

Four approved worktrees were removed with plain `git worktree remove`:

| Removed worktree | HEAD preserved in canonical Git | Logical bytes observed before removal | F: free-space increase measured |
|---|---|---:|---:|
| `IQ4U-Chess-Lessons-fix` | `90b9de1ee3b907ce074430d71549265ab6475a8d` (ancestor of canonical `main`) | 250,854,021 B | Not separately sampled |
| `IQ4U-Chess-Lessons-publish` | `0f9d6fc598f26cd923fe44968afc907d4b223631` (ancestor of canonical `main`) | 250,779,864 B | 252,686,336 B |
| `IQ4U-Chess-Consolidated-Root-20261225` | `960abafb846c73f7731e90949440abc1aca1b897` (ancestor of canonical `main`) | 148,756,165 B | 150,065,152 B |
| `IQ4U-OriginMain-ReadOnly-20261225` | `90b9de1ee3b907ce074430d71549265ab6475a8d` (ancestor of canonical `main`) | 250,854,032 B | 252,760,064 B |

The worktree check found the expected shared Git directories, clean worktree status including
ignored-path listing, no nested Git stores, no archive files, and no running executable located
inside each removed path. Branches and shared Git stores were retained. The old Lessons store
still contains its root and both hidden Kilo worktrees, plus the Cleanup-BuildVerify and GitHub
Integration worktrees. The nested release store still contains its root and ProdBaseline.

`IQ4U-Consolidated-Phase6-20261225` was skipped. Its ignored `database-debug.log` and
`.phase6-regression-tmp` contain unresolved private/regression records. The worktree and its Git
metadata remain. Its safe `node_modules` and `dist` directories were evaluated separately under
the generated-output rule and are now absent. Both the old Lessons and nested release Git stores
passed `git fsck --connectivity-only --no-dangling`; removed commits remain present in canonical
Git and their old branch refs remain in the shared stores.

### Generated outputs

The obsolete Lessons root `node_modules` was untracked and ignored, with a lockfile present. Its
scan found no ZIP/7z/RAR archive, log or test evidence, environment/credential file, nested Git
store, reparse point, or active executable. It contained 528,251,127 logical bytes; the F: volume
free-space sample increased by 546,840,576 bytes after removal.

The following 15 exact targets were assessed individually under the same gate. All are absent in
the post-cleanup check; any target that failed a safety gate would have been retained. The
aggregate F: free-space sample increased from 3,683,581,952 to 7,320,064,000 bytes during this
batch, a measured increase of 3,636,482,048 bytes (3.387 GiB):

- `IQ4U-Chess-Lessons\functions\node_modules`, `IQ4U-Chess-Lessons\dist`
- `IQ4U-Chess-Lessons-Release-Phase7\node_modules`, `functions\node_modules`, `dist`
- `IQ4U-Cleanup-BuildVerify-20261225\node_modules`, `dist`
- `IQ4U-GitHub-Integration-20261225\node_modules`, `functions\node_modules`, `dist`
- `IQ4U-ProdBaseline-58aa-Verify-20261225\node_modules`, `dist`
- `IQ4U-Chess-Lessons\release-artifacts\full-app-candidate-20261225-takeover-lifecycle\node_modules`,
  `functions\node_modules`, `dist`

The separate observed free-space increases for Publish, Consolidated-Root, OriginMain, the old
Lessons dependency tree, and the 15-target generated batch total **4,838,834,176 bytes (4.507
GiB)**. This sum excludes the Fix worktree because its before-removal volume sample was not
captured; its observed logical file bytes were 250,854,021. The volume sample is a practical
observed recovery measure and can include small concurrent filesystem activity. The original
Phase 5 size figures were inventory snapshots and differ from the logical sizes observed during
this cleanup.

### Preserved and skipped material

- Both Kilo hidden worktrees, all Git stores and refs, the Phase 6 worktree, the Cleanup-BuildVerify
  source change, and the GitHub Integration recovery worktree remain.
- `.phase6-regression-tmp`, `database-debug.log`, Firebase/auth state, all `test-results` and
  `test-results-preserved` directories, release evidence, source, documentation, lesson/engine
  assets, ZIP backups, and unresolved historical content were left in place.
- The upload workspace was not cleaned because its independent source, test evidence, archive
  inventory, and Firebase state remain unresolved.
- `F:\AI-WORKSPACE`, `F:\VS Code\.git`, Maia research, PositionLab, and Sindrasu AI were not
  inspected or changed.
- Canonical HEAD remains `5b5f27b3dfc9339e869c8af761cd197a7ed89770`. Its nine
  documentation paths remain the only working-tree changes; obsolete-workspace cleanup did not
  alter canonical files, and this report was updated as requested.
  No build/regression suite, Firebase command, deployment, or push was run.

Central AI memory still registers the canonical root and reports the primary monitor Running.
The watchdog is Ready with a recent heartbeat and successful last result. The Phase 5A task
checkpoint records the cleanup decisions and exact measured storage samples.

## Phase 5B recommendations — not executed

1. Keep the old Lessons root and all shared Git stores until the two dirty hidden Kilo worktrees,
   185 old-only commits, dirty source, unique tests, Admin analysis-arrow files, private logs and
   production-shaped data have a reviewed preservation manifest.
2. Keep the upload repository, its independent refs, changed lesson variants, 101 skipped
   archives, Stockfish candidate assets and preserved test output. Do not bulk archive it yet.
3. Keep Release-Phase7 history and its test evidence. Prepare a privacy-screened archive manifest
   before moving the independent repository.
4. Keep the nested Pages repository and older release candidate untouched until their dirty files,
   deployment artifacts and refs are individually reviewed.
5. Only after a separate approval, archive eligible historical documentation and reports into the
   prepared `F:\Project-Archives\IQ4U-Chess-Classroom\` structure. Same-drive moves free zero
   bytes. Preserve original Git stores and recovery references until archive verification is
   complete.
6. Retain the old Admin arrow modules as historical implementation evidence. Resolve separately
   whether Admin engine PVs should be published to student/room boards; do not restore the old
   Firebase writes or copy the helper files automatically. Lesson/translation text checked in
   Phase 5B matches canonical after line-ending normalization. Keep the unverified full Stockfish
   candidate and other engine provenance material in release evidence until separately reviewed.

## Related Documents

- `AI/AI-RULES.md`
- `AI/AI-WORKFLOW.md`
- `AI/AI-MEMORY-MIGRATION-REPORT.md`
- `PHASE3-GITHUB-PREPARATION-REPORT.md`
- `ops/WORKSPACE-MANAGEMENT.md`
