Module: Root
Document: Index
Version: 1.3
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: canonical HEAD 5b5f27b3dfc9339e869c8af761cd197a7ed89770 plus Phase 5C/5D validation
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, AI/AI-WORKFLOW.md, AI/AI-DEBUGGING.md, modules/*/DEBUG-GUIDE.md, firebase/SCHEMA.md
Owner: Docs System

# Documentation Index (needs-based router)

Given an intent, read the docs in the listed order (Priority shown in parentheses).
Complements the per-doc `Related Documents` graph. Paths are verified to exist in this
knowledge base; if a referenced file is missing, treat it as a documentation gap (Phase
per `docs/README.md`).

## Intent → docs

```
Need: reconcile historical source or prepare workspace archives
  ? PHASE5B-SOURCE-RECONCILIATION.md (P1) ? PHASE5-WORKSPACE-CLEANUP-PLAN.md (P1)

Need: review final Phase 5 validation or archive inventory
  -> PHASE5C-5D-FINAL-VALIDATION-AND-ARCHIVAL.md (P1) -> ops/WORKSPACE-MANAGEMENT.md (P1)

Need: AI task guardrails
  → AI/AI-RULES.md (P1) → AI/AI-WORKFLOW.md (P1) → AI/AI-CHECKLIST.md (P4)

Need: understand the whole system
  → README.md (P1) → ARCHITECTURE.md (P1) → GLOSSARY.md (P4)

Need: set up the project / run tests / deploy
  → GETTING-STARTED.md (P2) → ops/DEPLOY.md (P2) → tests/PLAYWRIGHT.md (P2)

Need: manage the permanent workspace, isolated builds or archive evidence
  → ops/WORKSPACE-MANAGEMENT.md (P1) → AI/CENTRALIZED-MEMORY.md (P1)

Need: understand the engine / Stockfish
  → engine/STOCKFISH.md (P2) → engine/UCI-PROTOCOL.md (P3) → modules/admin/WIRING.md (P2)

Need: Answer Lock feature
  → modules/admin/FILE-MAP.md (P2) → firebase/SCHEMA.md (P2) → modules/admin/DEBUG-GUIDE.md (P3)

Need: Undo Lock feature
  → modules/play/FILE-MAP.md (P2) → firebase/SCHEMA.md (P2) → modules/play/DEBUG-GUIDE.md (P3)

Need: Board Controls Lock feature
  → modules/admin/FILE-MAP.md (P2) → firebase/SCHEMA.md (P2) → modules/play/FILE-MAP.md (P2) → modules/tactics/FILE-MAP.md (P2)

Need: fix a Play-page sync bug
  → modules/play/DEBUG-GUIDE.md (P3) → modules/play/FILE-MAP.md (P2)
  → modules/play/DATA-FLOW.md (P3) → firebase/SCHEMA.md (P2)

Need: understand Play opportunity training, Search Accuracy, Missed list, CPL or decision score
  → modules/play/TRAINING.md (P2) → modules/play/DATA-FLOW.md (P3)
  → modules/admin/DATA-FLOW.md (P3) → engine/UCI-PROTOCOL.md (P3)

Need: plan or resume Maia human-like AI for Play with AI
  → modules/play/MAIA-INTEGRATION-PLAN.md (P2) → modules/play/README.md (P1)
  → engine/STOCKFISH.md (P2) → engine/UCI-PROTOCOL.md (P3)

Need: add a Firebase path
  → firebase/SCHEMA.md (P2) → firebase/RULES.md (P2) → <module>/WIRING.md (P2)

Need: add a feature in module X
  → modules/X/README.md (P1) → modules/X/ARCHITECTURE.md (P1)
  → modules/X/FILE-MAP.md (P2) → modules/X/WIRING.md (P2)

Need: debug a bug in module X
  → modules/X/DEBUG-GUIDE.md (P3) → modules/X/FILE-MAP.md (P2)
  → modules/X/STATE-OWNERSHIP.md (P3) / REF-OWNERSHIP.md (P3) / EVENT-FLOW.md (P3)

Need: find who owns a file / what is locked
  → CODE-OWNERSHIP.md (P2)

Need: look up a term
  → GLOSSARY.md (P4)
```

## Why this helps

- Encodes the §17 task-type matrix in a scannable form; AI reads `INDEX.md` (P2) once, then
  loads only the listed P1–P3 docs.
- Surfaces cross-module jumps (e.g. Answer Lock → firebase) that a single module README
  would miss.
- Stays small and stable; it references paths, so it changes only when the doc tree
  restructures (update per `CODE-OWNERSHIP.md`).

## Phase 3 documentation consolidation and GitHub preparation

Read `PHASE3-GITHUB-PREPARATION-REPORT.md` for recovery-document dispositions, assistant
maintenance coverage, local Git readiness and old-workspace archival eligibility.

## Related Documents

- README.md
- ARCHITECTURE.md
- AI/AI-WORKFLOW.md
- AI/AI-DEBUGGING.md
- modules/play/DEBUG-GUIDE.md
- modules/admin/DEBUG-GUIDE.md
- firebase/SCHEMA.md

<!-- IQ4U-AI-MEMORY:START -->

Need: continue an IQ4U task across assistants or recover an interrupted session
  → AI/CENTRALIZED-MEMORY.md (P1) → AI/AI-MEMORY-MIGRATION-REPORT.md (P1)
  → central memory context, status and current checkpoint

Need: Manual RTDB Cleanup Management (replace scheduled retention cleanup with owner-controlled manual cleanup in Authorization Admin page)
  → AI/MANUAL-RTDB-CLEANUP-MASTER-PLAN.md (P1) → AI/CENTRALIZED-MEMORY.md (P1)
  → docs/INDEX.md (this document) → docs/ops/DEPLOY.md (scheduler deactivation)
<!-- IQ4U-AI-MEMORY:END -->
