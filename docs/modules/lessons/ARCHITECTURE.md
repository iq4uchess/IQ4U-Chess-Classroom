Module: Lessons
Document: ARCHITECTURE
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 2
Related Documents: README.md, FILE-MAP.md, WIRING.md, DEBUG-GUIDE.md, ../classroom/ARCHITECTURE.md
Owner: Docs System

# Lessons — Architecture

## Registry model

```
src/lessons/index.js  (AUTO-GENERATED)
  └─ export { default as lessonN_name } from "./lessonN_name"
       → aggregated by `import * as lessons`
            → filtered: Object.values(lessons).filter(l => l?.meta?.id)   (classroom.jsx:27)
            → looked up: lessonList.find(l => l.meta.id === lessonId)      (classroom.jsx:28)
```

## Lesson module contract (per file)

Each `lessonN_*.jsx` default-exports an object:

```
{
  meta:    { id, title, passcode?, ... },   // id is the real key
  teaching: [ { title, content, teachingQuestion?, ... } ],
  assessment: [ { type, question, correctAnswer/correctSquares/correctMoves, ... } ]
}
```

Classroom reads `lesson.teaching` (`classroom.jsx:73`) and `lesson.assessment`
(`:104`). **The export name (e.g. `lesson1_thechessboard`) is irrelevant; `meta.id` is
the lookup key.**

## Subsystems

- **Registry** — `index.js`, regenerated, never hand-edited.
- **Content** — 135 `lessonN_*.jsx`. The majority are short stubs (~190–270 bytes); a
  smaller set contains real teaching/assessment content (e.g. `lesson1_thechessboard`,
  `lesson2_thepawn`, `lesson3_therook`, `lesson4_thebishop`, `lesson5_thequeen`,
  `lesson14_checkmate`, `lesson22_development`, `lesson28_pawnstructure`,
  `lesson45_beginner_test`, `lesson51_attack1`).
- **Metadata** — `metadata.js` `lessonTitleById` is a lightweight title lookup used by the
  dashboard without pulling full lesson content.

## Related Documents

- README.md
- FILE-MAP.md
- WIRING.md
- DEBUG-GUIDE.md
- ../classroom/ARCHITECTURE.md
