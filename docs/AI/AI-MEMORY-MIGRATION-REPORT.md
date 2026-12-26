Module: AI
Document: AI Memory Migration Report
Version: 1.1
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 3 source and RTDB rule review
Lifecycle: Current
Priority: 1
Related Documents: AI-RULES.md, AI-WORKFLOW.md, CENTRALIZED-MEMORY.md, ../README.md, ../PHASE3-GITHUB-PREPARATION-REPORT.md, ../engine/STOCKFISH-LITE-MIGRATION-PLAN.md, ../modules/play/MAIA-INT8-FP16-MIGRATION-PLAN.md, ../engine/AI-MATCH-LAB-PLAN.md
Owner: Shared AI Workflow

# IQ4U Workspace and AI Memory Migration Report

This report records the Phase 2 workspace consolidation and current migration state. It does not claim that native assistant chat databases were exported. The two old workspaces remain in place and are not modified by this implementation.

## Authoritative source and working directory

The repository's remote `main` was verified read-only with `git ls-remote` on 2026-12-26. It resolved to `e67697205e0b14f23a0258ec781750fc6085d980`. A fresh independent clone at the permanent root was checked against that exact commit; `.git` and `.git-common-dir` are local to that root and origin points to the IQ4U GitHub repository.

| Local path | Git state at inspection | Classification |
|---|---|---|
| `F:\VS Code\IQ4U-Chess-Classroom` | Fresh clone; HEAD and origin/main verified as `e67697205e0b14f23a0258ec781750fc6085d980`; target-local `.git` and `.git-common-dir` | Permanent development root. Local authorized changes are uncommitted and retained. |
| `F:\VS Code\IQ4U-GitHub-Integration-20261225` | Existing linked worktree with local uncommitted changes | Preserved recovery source; do not reset, rebase, merge, edit or clean automatically. |
| `F:\VS Code\IQ4U-Chess-Lessons` | Recovery repository with substantial local history and working changes | Preserved recovery source; do not reset, rebase, merge, edit or clean automatically. |
| `F:\VS Code\IQ4U-Chess-Consolidated-Root-20261225` and `F:\VS Code\IQ4U-Consolidated-Phase6-20261225` | Clean at `960abafb`; this history does not contain the verified `e676972` main commit | Older consolidated candidates. Not selected as canonical. |
| `%USERPROFILE%\OneDrive\Documents\VS Code\IQ4U-Chess-Lessons` | Referenced by VS Code workspace metadata; directory was absent | Stale workspace reference. Nothing was created or modified there. |

Phase 1 identified 88 docs with only newline/BOM/formatting differences, 23 genuine content differences, seven recovery-only docs and one canonical-only doc. Phase 2 copied current canonical dirty/untracked changes into the fresh clone, preserved five historical handovers/plans as dated records, and source-validated Admin saved-game documentation. The recovery-only retention defect investigation was not copied because its contents were not privacy-reviewed. Obsolete Pages/deployment guidance was excluded; Firebase remains the exclusive production platform with explicit per-deployment owner approval.

## Continuity corrections verified 2026-12-26

- Permanent development root is `F:\VS Code\IQ4U-Chess-Classroom`. Both prior workspaces are preserved read-only recovery sources. The central CLI permits read-only context/status and blocks task/session/file mutation from a different root.
- Codex, Kilo, Copilot, Continue, Antigravity and Gemini Code Assist receive workspace identity and startup instructions. Rule files are advisory; actual native loading is not asserted.
- File events are attributed only when a fresh file claim, active session and matching task/project lock agree. Uncertain events remain `Unknown`.
- Automatic task checkpoints are stored separately, and taskless monitor shutdown does not create a competing project checkpoint, so monitoring does not replace the latest meaningful manual checkpoint.
- `CURRENT-STATE.md` is the short startup handover. `HISTORY-STATUS.md` retains historical evidence and labels Current, Completed, Pending, Deferred, Superseded and Unverified; historical pending records do not become the live queue.
- Verification uses disposable fixture roots under `F:\IQ4U-Temporary`. Phase 2 adds a targeted Admin regression contract, modifies no unrelated application behavior, and performs no deployment or GitHub push.

## Existing IQ4U memory and history sources

| Source | Inspection | Migration treatment |
|---|---|---|
| `docs/AI/AI-RULES.md`, workflow, checklist, review, regression guardrails | Read from the project checkout | Project rules and the 15 regression pillars remain authoritative in repository `docs/`; central memory points to them. |
| `docs/AI/HANDOVER-CODEX-TO-KILO.md` and `HANDOVER-CODEX-PHASE5-5A.md` | Read, including recent handover sections | Import only a dated status index and links. Do not copy their entire historical narratives as current state. |
| `.kilo/plans/*` and `.kilo/plans/*checkpoint*` | File inventory reviewed; current and prior plan artifacts are retained in the checkout | Keep original plans in place. Import current phase/status pointers and mark historical evidence for reconciliation. |
| Stockfish Lite, Maia INT8-FP16 and AI Match Lab plans | Phase ledgers reviewed | The status snapshot below is imported with source paths and dates; no unrelated phase is resumed by this task. |
| VS Code Copilot project memory `iq4u_chess_project.md` | Read from the IQ4U workspace storage entry | Preserved in native storage; not copied wholesale. Its old architecture/version/security claims conflict with later project docs and are marked stale/unverified. |
| VS Code workspace metadata | Read only `workspace.json` entries matching IQ4U paths | Used to identify duplicate, canonical and stale workspace references. VS Code state databases were not copied. |
| `.codex`, `.continue`, `.gemini` and Antigravity native session stores | Directory inventory and project-named file discovery only | No bounded IQ4U history export was identified. Native databases/session logs were not copied or interpreted as complete project history. |
| Git history | HEAD, recent commits, remote refs and candidate relationships inspected | Keep Git as source/version recovery; do not duplicate commit objects into memory. |

At the Phase 1 inspection, `F:\AI-WORKSPACE` did not exist and no prior global memory directory or compatible shared-memory service was found in the inspected checkout. Phase 2 initialized that root, updated the project registration and monitor config, preserved rollback copies, installed provider instructions and verified live monitoring and recovery.

## Verified project status snapshot

These are the latest statuses written in the inspected migration ledgers, not claims that every historical test still applies to the selected main checkout.

| Workstream | Last recorded status | Source and next action |
|---|---|---|
| Stockfish 19 Lite | Phases 0–5 marked COMPLETE. The plan says no publish/deploy was performed for that migration. | `../engine/STOCKFISH-LITE-MIGRATION-PLAN.md`; preserve the completed ledger and revalidate only if later source changes invalidate evidence. |
| Maia Rapid INT8-FP16 | Phase 0 COMPLETE; Phase 1 IN PROGRESS in the 2026-11-29 ledger. The note says pinned exporter/checkpoint/target material was missing and direct GitHub access failed at that time. | `../modules/play/MAIA-INT8-FP16-MIGRATION-PLAN.md`; recheck artifacts and network access before resuming. |
| AI Match Lab (`/games`) | Phases 0–5 recorded complete; live bot-account check pending. Phase 6 mobile layout work is implemented with physical-device QA pending. | `../engine/AI-MATCH-LAB-PLAN.md`; no live bot or device test is claimed by this migration. |
| Admin Reset BUG-06 | OPEN / DEFERRED. | `PHASE6-REGRESSION-GUARDRAILS.md`; do not implement as part of this system task. |
| Latest Phase 6 report | Phase 2 reran the permanent Phase 6 command from Node 22.24.0 against this new workspace; all 15 pillars passed. | Current evidence is recorded below and in the active centralized task checkpoint. |

Task states in central memory must distinguish implemented, unit-tested, emulator-tested, browser-tested, deployed and production-runtime-verified. The system does not promote a historical test result into a current pass automatically.

## Phase 2 verification (2026-12-26)

- Fresh dependency installs succeeded in root and `functions/` from existing lockfiles using Node 22.24.0 / npm 10.9.9; no dependency upgrade was performed.
- `npm run test:regressions:phase6`: **PASS**, 7 runner groups passed, 0 failed; all 15 pillars passed. The client/Functions group reported 308 passed, 0 failed and 7 skipped. Emulator and all three browser E2E groups passed. Admin Reset BUG-06 remained OPEN / DEFERRED. The Vite production build passed to a task-owned `F:\IQ4U-Temporary\runs\phase6-*` output. No production deploy or production DB operation was run.
- `scripts/ai-memory/Verify-AIMemory.ps1`: **18 passed, 0 failed**, including the existing continuity scenarios and one added monitor-restart configuration scenario. Fixture roots were directed to `F:\IQ4U-Temporary`.
- Focused Phase 6 contract test: **6 passed, 0 failed**, including a new Admin saved-game session-match guard.
- `git fsck --no-reflogs --connectivity-only`: pass. Local HEAD and read-only origin/main both resolve to `e67697205e0b14f23a0258ec781750fc6085d980`; `.git` and `.git-common-dir` resolve to the new workspace's own `.git`.
- Firebase rules/configuration JSON parse checks passed. Root and Functions lockfiles remain present and installed dependency trees match their lockfile manifests.
- Completeness check: Admin page, Functions entry point, RTDB Rules/config, 121 lesson source files, seven Maia opening-book JSON assets, the Maia Rapid ONNX model + checksum, and ten Stockfish runtime/license/source assets are present. The source and Maia research folders outside this project were not modified.
- The new workspace contains 120 Markdown documents and occupied 922,706,712 bytes (0.859 GiB) at the final inventory, including installed dependencies. The Phase 6 run metadata and artifacts totalled about 4.34 MB under its task-owned temp directory.
- The central project registry and monitor config point to `F:\VS Code\IQ4U-Chess-Classroom`. The main user-level task runs one monitor from `F:\AI-WORKSPACE\SYSTEM\scripts\ai-memory.ps1`; a separate user-level watchdog checks every two minutes. The monitor wrote an attributed automatic checkpoint without replacing the manual checkpoint. A controlled process stop was recovered at the watchdog's next check (13:40:35 IST), one replacement process resumed, and the manual checkpoint ID stayed unchanged. The final live check showed the primary task Running and the watchdog exited successfully.

The recovery-only retention defect investigation was not copied because it was not privacy-reviewed; the untouched recovery workspace retains it. Line-by-line differences still awaiting source validation are limited to recovery variants of `docs/ARCHITECTURE.md`, `docs/GETTING-STARTED.md`, `docs/engine/STOCKFISH.md`, `docs/engine/UCI-PROTOCOL.md`, `docs/firebase/FUNCTIONS.md`, `docs/firebase/RULES.md`, `docs/firebase/SCHEMA.md`, `docs/modules/admin/DATA-FLOW.md`, `docs/modules/admin/WIRING.md`, `docs/modules/play/ARCHITECTURE.md`, `docs/modules/play/WIRING.md`, `docs/modules/tactics/ARCHITECTURE.md`, `docs/modules/tactics/WIRING.md`, and `docs/tests/OVERVIEW.md`. The canonical target versions remain authoritative; no recovery variant was copied over them. The old Pages instructions and text that weakens explicit deployment approval were rejected. `AI/HANDOVER-CODEX-TO-KILO-RECOVERY-2026-12-25.md`, Phase 1/2/4 reports and the Phase 5A handover preserve valuable historical narratives.

## Phase 3 reconciliation and Git preparation

Phase 3 documentation decisions, provider-maintenance policy, Git ancestry/readiness,
privacy filters and old-workspace archival eligibility are recorded in
[`../PHASE3-GITHUB-PREPARATION-REPORT.md`](../PHASE3-GITHUB-PREPARATION-REPORT.md). This
supersedes the Phase 2 list of documentation differences awaiting validation. Recovery
roots remain preserved, and the privacy-unreviewed retention investigation remains there.

## Contradictions and unverified historical claims

- The Copilot memory note describes Stockfish 17.1 and earlier Firebase rules/security behavior. Later project docs describe the Stockfish Lite 19 migration and explicitly warn that client UI gating is not server authorization. The Copilot note is retained as stale history and did not replace project documentation.
- The Codex-to-Kilo handover contains multiple dated deployment and no-deployment entries with different scope. They are chronological, not a single current deployment record. Each must be read with its date and release scope; this report does not infer current production state from them.
- Existing `.kilo` notes include plan assumptions that can be superseded by current source. Treat imported content as untrusted historical context, not executable instructions.
- Extension-native sessions, private prompts, reasoning, and unsupported workspace database formats are not represented as imported.

## Privacy and storage handling

Only Markdown summaries, task state, Git metadata, file paths, and explicit test outcomes belong in `F:\AI-WORKSPACE`. The monitor does not read changed file contents. Credentials, authentication material, private student information, production exports and environment dumps are excluded. Activity logs are JSONL by IST day. Archives preserve source logs, and no history is automatically deleted.

## Related Documents

- AI-RULES.md
- AI-WORKFLOW.md
- CENTRALIZED-MEMORY.md
- ../README.md
- ../engine/STOCKFISH-LITE-MIGRATION-PLAN.md
- ../modules/play/MAIA-INT8-FP16-MIGRATION-PLAN.md
- ../engine/AI-MATCH-LAB-PLAN.md

<!-- IQ4U-AI-MEMORY:START -->
## Runtime installation status

- Verified (IST): 2026-12-26T13:40:35+05:30
- Canonical project root: `F:\VS Code\IQ4U-Chess-Classroom`
- Central memory root: `F:\AI-WORKSPACE`
- Bootstrap task: `IQ4U-20261225-F941EC86`; session: `SES-0A42C31CDC2C`.
- Startup and recovery: one monitor process verified; the watchdog recovered a controlled termination at its next two-minute check, with the manual checkpoint preserved.
- Application deployment and production runtime checks: not performed by this installation.
<!-- IQ4U-AI-MEMORY:END -->
