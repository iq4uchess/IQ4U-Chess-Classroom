Module: Classroom
Document: STATE-OWNERSHIP
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, REF-OWNERSHIP.md, ARCHITECTURE.md, DEBUG-GUIDE.md, ../CODE-OWNERSHIP.md
Owner: Docs System

# Classroom — State Ownership

## State Table (useState)

| State | Concern | Declared | Mutated by |
|---|---|---|---|
| `pageIndex` | teaching page cursor | `:67` | Prev/Next, Go (`:1157`) |
| `selectedSquares` | square-selection answer | `:77` | `events.select` (`:461`) |
| `teachingValidation` | teaching check result | `:82` | `validateTeaching` (`:621`) |
| `teachingMcqAnswer` | mcq answer | `:89` | radio onChange (`:885`) |
| `teachingPgnIndex` | pgn-sequence step | `:95` | Prev/Next/Reset (`:952`) |
| `assessmentStatus` | `idle|confirm_start|in_progress|completed` | `:134` | multiple |
| `assessmentIndex` | current question | `:141` | Next/Prev |
| `assessmentAnswers` | per-question answer objects | `:149` | submit/select |
| `finalScore` | % score | `:159` | `completeAssessment` (`:700`) |
| `passed` | pass/fail | `:160` | `completeAssessment` (`:702`) |
| `showResult` | result screen flag | `:161` | `completeAssessment` |
| `passcodeInput` | passcode field | `:162` | input (`:794`) |
| `passcodeError` | error text | `:163` | unlock (`:809`) |
| `passcodeOk` | unlocked flag | `:164` | unlock (`:806`) |

## Derived values

- `lesson` (`:28`), `page` (`:74`), `teachingQuestion` (`:76`), `currentQuestion`
  (`:166`), `currentAnswer` (`:167`), `totalQuestions` (`:105`) are derived, not state.

## Related Documents

- README.md
- REF-OWNERSHIP.md
- ARCHITECTURE.md
- DEBUG-GUIDE.md
- ../CODE-OWNERSHIP.md
