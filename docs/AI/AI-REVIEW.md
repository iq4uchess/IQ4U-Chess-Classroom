Module: AI
Document: AI Review
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 7496528f611cb93efaeb524c76aabbfd3a363c50
Lifecycle: Current
Priority: 4
Related Documents: AI-SCORING.md, AI-CHECKLIST.md, AI-RULES.md, ../README.md, ../ARCHITECTURE.md
Owner: Docs System

# AI Review (post-task documentation review)

Run this after every task. Its job: decide which docs are now stale/missing and produce
recommendations — WITHOUT editing documentation (blueprint §9: "AI recommends, never
auto-edits docs").

## Steps

1. **Score** the relevant doc set with `AI-SCORING.md` (7 metrics + Health).
2. **Detect stale docs:** any doc whose content contradicts the code you just touched.
   Cite the conflicting `file:line` as evidence. Set its `Lifecycle:` to `Needs Update`
   ONLY if you are the one editing docs (otherwise recommend it).
3. **Detect missing docs:** any source area you touched that has no doc entry.
4. **Verify headers:** confirm every in-scope doc has the §0.1.1 header and a
   `## Related Documents` block. Flag missing/blank `Verified Against` (Confidence cap 50,
   blueprint A-2).
5. **Produce recommendations** in the format below.

## Recommendation format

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

## Filing without editing

- List recommendations in your task report; do NOT modify the docs.
- Documentation edits are a separate, user-approved step (see `AI-CHECKLIST.md` AFTER).
- If a doc is `Needs Update`, recommend the owner re-verify and bump `Version` + `Last
  Verified` + `Verified Against` (blueprint §16 transition).

## Related Documents

- AI-SCORING.md
- AI-CHECKLIST.md
- AI-RULES.md
- ../README.md
- ../ARCHITECTURE.md
