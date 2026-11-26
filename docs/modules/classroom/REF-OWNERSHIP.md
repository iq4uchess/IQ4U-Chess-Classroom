Module: Classroom
Document: REF-OWNERSHIP
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, STATE-OWNERSHIP.md, EVENT-FLOW.md, DEBUG-GUIDE.md, ../CODE-OWNERSHIP.md
Owner: Docs System

# Classroom — Ref Ownership

## Ref Table

| Ref | Purpose | Declared |
|---|---|---|
| `boardRef` | Chessground mount node | `:51` |
| `groundRef` | Chessground API handle | `:52` |
| `savedTeachingRef` | teaching restore happened | `:47` |
| `savedAssessmentRef` | assessment restore happened | `:48` |
| `lastTeachingPageRef` | last rendered teaching page | `:49` |

## Notes

Classroom uses far fewer refs than Play/Tactics. Most interaction state is `useState`. The
only ref mirrors are `savedTeachingRef` / `savedAssessmentRef` (guard against double
restore) and `lastTeachingPageRef` (detect page change to reset transient teaching state,
`:535`–`:550`).

## Related Documents

- README.md
- STATE-OWNERSHIP.md
- EVENT-FLOW.md
- DEBUG-GUIDE.md
- ../CODE-OWNERSHIP.md
