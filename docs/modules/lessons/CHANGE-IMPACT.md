Module: Lessons
Document: CHANGE-IMPACT
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, WIRING.md, DEBUG-GUIDE.md, ARCHITECTURE.md, ../classroom/CHANGE-IMPACT.md
Owner: Docs System

# Lessons — Change Impact

## Blast-radius matrix

| If you change… | Also check… |
|---|---|
| Add a lesson file | regenerate `src/lessons/index.js` (AUTO-GENERATED) so it is exported |
| `meta.id` of a lesson | every link/bookmark and `users/{uid}/progress/{levelId}/{lessonId}` history |
| `meta.passcode` | Classroom passcode gate (`classroom.jsx:784`, `:802`) |
| `teaching`/`assessment` shape | Classroom `validateTeaching`/`submitAssessment`/`getDefaultShapesForQuestion` |
| `lessonTitleById` (metadata.js) | dashboard title rendering |

## Related Documents

- README.md
- WIRING.md
- DEBUG-GUIDE.md
- ARCHITECTURE.md
- ../classroom/CHANGE-IMPACT.md
