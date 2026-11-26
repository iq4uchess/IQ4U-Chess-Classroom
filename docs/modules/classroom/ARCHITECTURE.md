Module: Classroom
Document: ARCHITECTURE
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 2
Related Documents: README.md, FILE-MAP.md, WIRING.md, DATA-FLOW.md, DEBUG-GUIDE.md, ../lessons/README.md, ../lessons/ARCHITECTURE.md, firebase/SCHEMA.md
Owner: Docs System

# Classroom — Architecture

## Component Tree

```
Classroom (src/pages/classroom.jsx:9)
 ├─ (auth guard early-return)                :13
 ├─ (lesson-not-found early-return)         :30
 ├─ Passcode card (if locked)               :784
 ├─ classroom-header                         :822
 ├─ classroom-body
 │   ├─ board-panel  → <div ref={boardRef}> :832
 │   └─ content-panel
 │       ├─ confirm_start UI                 :840
 │       ├─ teaching page (idle)             :864
 │       ├─ assessment question (in_progress):996
 │       └─ result (completed)               :1061
 └─ classroom-footer (Prev/Submit/Next)      :1089
```

## Subsystems

- **Lesson resolution** — `import * as lessons` (`:6`); registry filtered to entries with
  `meta.id` (`:27`); looked up by `lessonId` (`:28`). Source of truth: `src/lessons/index.js`
  (AUTO-GENERATED, line 1).
- **Teaching engine** — `teachingPages = lesson.teaching` (`:73`); page types
  `mcq`, `square-selection`, `pgn-sequence` (see `canSubmitTeaching` `:266`).
- **Assessment engine** — `assessmentQuestions = lesson.assessment || []` (`:104`);
  statuses `idle | confirm_start | in_progress | completed` (`:134`–`:138`).
- **Persistence** — `sessionStorage` for in-session state; `localStorage` + Firebase for
  final score.
- **Board** — a single Chessground instance, re-initialized per page/question
  (`initBoard`, `:411`).

## Cross-Module Deps

- `src/lessons/*` (registry + content) — see `../lessons/`.
- `src/services/firebase.js` (`saveLessonProgress`) — `firebase/SCHEMA.md`
  path `users/{uid}/progress/{levelId}/{lessonId}`.
- `chess.js` + `chessground` for board rendering.

## Related Documents

- README.md
- FILE-MAP.md
- WIRING.md
- DATA-FLOW.md
- DEBUG-GUIDE.md
- ../lessons/README.md
- ../lessons/ARCHITECTURE.md
- firebase/SCHEMA.md
