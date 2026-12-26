Module: AI
Document: AI Review
Version: 1.2
Last Updated: 2026-12-26
Last Verified: 2026-12-26
Verified Against: e67697205e0b14f23a0258ec781750fc6085d980 plus Phase 3 source and RTDB rule review
Lifecycle: Current
Priority: 4
Related Documents: AI-SCORING.md, AI-CHECKLIST.md, AI-RULES.md, ../README.md, ../ARCHITECTURE.md
Owner: Docs System

# AI Review (post-task documentation review)

Run this after every task. Identify stale or missing docs, validate claims against current
source and update affected documentation as part of the authorized task. Changes to owner
requirements, security policies or approval boundaries need explicit owner permission.

## Steps

1. **Score** the relevant doc set with `AI-SCORING.md` (7 metrics + Health).
2. **Detect stale docs:** any doc whose content contradicts the code you just touched.
   Cite the conflicting `file:line` as evidence and update the factual description.
3. **Detect missing docs:** any source area you touched that has no doc entry.
4. **Verify headers:** confirm every in-scope doc has the §0.1.1 header and a
   `## Related Documents` block. Flag missing/blank `Verified Against` (Confidence cap 50,
   blueprint A-2).
5. **Update factual docs** and record each affected document. If none need changes, record
   a short reason with evidence. Preserve owner and security boundaries.

## Unresolved issue format

Use this format only when a factual difference cannot be resolved from current source, or
an owner/security/approval change needs explicit owner permission. Routine factual doc edits
do not wait for a separate approval step.

```
DOC-UPDATE: <path>
Status: Stale | Missing | Header-Invalid
Evidence: <file:line> (or blueprint §X)
Action: <what to change, with the new fact>
Priority: P1-P4
```

Example:

```
DOC-UPDATE: modules/play/WIRING.md
Status: Stale
Evidence: src/pages/play.jsx:2074 (requestBestMove now also writes clockState)
Action: Add `rooms/{id}/clockState` to "Firebase Paths Used".
Priority: 2
```

## Related Documents

- AI-SCORING.md
- AI-CHECKLIST.md
- AI-RULES.md
- ../README.md
- ../ARCHITECTURE.md
