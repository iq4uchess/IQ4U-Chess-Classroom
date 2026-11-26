Module: Classroom
Document: DATA-FLOW
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, STATE-OWNERSHIP.md, WIRING.md, DEBUG-GUIDE.md, ARCHITECTURE.md, firebase/SCHEMA.md
Owner: Docs System

# Classroom — Data Flow

## Lesson → UI

1. `useParams` gives `levelId`/`lessonId` (`classroom.jsx:25`).
2. Registry lookup `lessonList.find(l => l.meta.id === lessonId)` (`:28`).
3. `teachingPages = lesson.teaching` (`:73`) and `assessmentQuestions = lesson.assessment`
   (`:104`) feed the render.

## State → sessionStorage (local truth)

- Assessment state persisted to `sessionStorage[STORAGE_KEY]` on every change
  (`:291`–`:304`).
- Teaching state persisted to `sessionStorage[TEACHING_KEY]` while `assessmentStatus ===
  "idle"` (`:307`–`:331`).

## Local cache → Firebase (remote truth, on completion only)

- `completeAssessment` (`:690`) writes `localStorage["iq4u_progress_cache_{uid}"]`
  (`:717`) **and** calls `saveLessonProgress` (`:730`) →
  `users/{uid}/progress/{levelId}/{lessonId}`.
- On a completed saved attempt, the restore effect removes both session keys (`:373`–`:387`).

## Board → UI

- `initBoard` rebuilds Chessground from `page.fen` / `currentQuestion.fen`
  (`:531`–`:568`).
- `getTeachingPgnPosition` (`:491`) replays `teachingQuestion.moves` for pgn-sequence pages.

## Related Documents

- README.md
- STATE-OWNERSHIP.md
- WIRING.md
- DEBUG-GUIDE.md
- ARCHITECTURE.md
- firebase/SCHEMA.md
