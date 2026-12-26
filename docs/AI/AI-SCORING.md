Module: AI
Document: AI Scoring
Version: 1.1
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 2 working-tree changes and relevant regression checks
Lifecycle: Current
Priority: 4
Related Documents: AI-REVIEW.md, AI-RULES.md, AI-WORKFLOW.md, ../README.md, ../ARCHITECTURE.md
Owner: Docs System

# AI Scoring (documentation quality system)

After every task, score the doc set 0–100 per dimension and report the lowest. This drives
the documentation maintenance step in `AI-WORKFLOW.md` and the lifecycle transitions in
blueprint §16.

## Metrics

| Metric | What it measures |
|---|---|
| **Documentation Score** | Overall: are the relevant docs present and accurate? |
| **Navigation Score** | Can you reach any file in ≤3 doc hops from README? |
| **Search Score** | Are symbols/paths indexed in `AI-SEARCH.md` and `FILE-MAP.md`? |
| **Coverage Score** | Every source module has a corresponding doc entry. |
| **Architecture Score** | Cross-module interactions + 4-sources-of-truth explained. |
| **Debugging Score** | High-risk files, stale-closure hazards, "never edit" list present. |
| **Confidence Score** | How sure the AI is the docs match code (low = mismatch found). |

## Rollup + lists

- **Documentation Health** — overall rollup of the seven metrics.
- **Missing Documentation** — source areas with no doc.
- **Outdated Documentation** — docs that contradict current code (cite `file:line` evidence).

## Thresholds

- Confidence < 70 → re-read source before proceeding.
- Any dimension < 60 → file a doc-update recommendation.

## Lifecycle integration (blueprint §16)

Map each doc's `Lifecycle:` header to a confidence discount:

| Lifecycle | Confidence treatment |
|---|---|
| `Current` | Full trust. |
| `Verified` | Trustworthy; minor discount if `Verified Against` != current HEAD. |
| `Needs Update` | Treat as suspect; Confidence capped at **50**. |
| `Draft` | Hypothesis only; Confidence capped at **40**. |
| `Archived` | Do not use for current work. |

## Hard penalty (blueprint A-2)

If any doc referenced by the current task **lacks a `Verified Against` commit hash** (blank
or "latest"), the **Confidence Score is capped at 50** and a doc-update recommendation is
filed.

## Header check

`AI-REVIEW.md` verifies every doc in scope carries the §0.1.1 header (Module/Document/
Version/Last Updated/Last Verified/Verified Against/Lifecycle/Priority/Related Documents).
A missing/blank header lowers Confidence.

## Related Documents

- AI-REVIEW.md
- AI-RULES.md
- AI-WORKFLOW.md
- ../README.md
- ../ARCHITECTURE.md
