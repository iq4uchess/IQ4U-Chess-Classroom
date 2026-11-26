Module: Classroom
Document: EVENT-FLOW
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, STATE-OWNERSHIP.md, DEBUG-GUIDE.md, ARCHITECTURE.md
Owner: Docs System

# Classroom — Event Flow

## Chessground events

- `events.move(from, to)` (`:438`) — records pgn answer while `assessmentStatus ===
  "in_progress"` and question type is `pgn`.
- `events.select(sq)` (`:456`) — toggles square-selection answers for teaching and
  assessment.

## Keyboard

- `ArrowRight` / `ArrowLeft` step `teachingPgnIndex` for `pgn-sequence` pages
  (`:596`–`:608`).

## Click handlers

| Handler | Declared | Trigger |
|---|---|---|
| `validateTeaching` | `:612` | Submit (idle) |
| `submitAssessment` | `:631` | Submit (in_progress) |
| `nextAssessment` | `:669` | Next |
| `completeAssessment` | `:690` | final question / Next |
| `handlePrevious` | `:760` | Previous |
| unlock passcode | `:799` | Unlock button |
| `getTeachingPgnPosition` | `:491` | pgn-sequence board |

## Lifecycle effects (subscriptions)

- Passcode restore (`:277`).
- Assessment persist (`:291`).
- Teaching persist (`:307`, gated on `assessmentStatus === "idle"`).
- Restore teaching (`:334`) and assessment (`:367`) from `sessionStorage`.
- Board init effect (`:531`) keyed on `pageIndex`, `assessmentStatus`, `assessmentIndex`,
  `teachingPgnIndex`.

## Related Documents

- README.md
- STATE-OWNERSHIP.md
- DEBUG-GUIDE.md
- ARCHITECTURE.md
