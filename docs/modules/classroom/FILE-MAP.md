Module: Classroom
Document: FILE-MAP
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, DEBUG-GUIDE.md, ../lessons/FILE-MAP.md
Owner: Docs System

# Classroom — File Map

## Files

| File | Lines | Owns |
|---|---|---|
| `src/pages/classroom.jsx` | 1172 | entire Classroom UI + state machine |
| `src/lessons/index.js` | 134 | lesson registry (AUTO-GENERATED) |
| `src/lessons/metadata.js` | 120 | lightweight `lessonTitleById` map for dashboard |
| `src/lessons/lessonN_*.jsx` | ~135 files | individual lesson content (`meta`/`teaching`/`assessment`) |

## Key exports / symbols

| Symbol | File:line | Purpose |
|---|---|---|
| `Classroom` | `classroom.jsx:9` | page component |
| `initBoard` | `classroom.jsx:411` | (re)create Chessground |
| `getChessInstanceForFen` | `classroom.jsx:170` | tolerant FEN parser |
| `getDefaultShapesForQuestion` | `classroom.jsx:232` | hardcoded q31–q35 arrows |
| `validateTeaching` | `classroom.jsx:612` | teaching answer check |
| `submitAssessment` | `classroom.jsx:631` | grade one question |
| `completeAssessment` | `classroom.jsx:690` | finalize + save score |
| `saveLessonProgress` | `src/services/firebase.js` | persist progress |

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- DEBUG-GUIDE.md
- ../lessons/FILE-MAP.md
