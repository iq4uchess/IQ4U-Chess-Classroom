Module: Lessons
Document: DATA-FLOW
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, DEBUG-GUIDE.md, ../classroom/DATA-FLOW.md
Owner: Docs System

# Lessons — Data Flow

## Authoring → Registry → Classroom

1. A lesson content file (`lessonN_*.jsx`) is created with a default export.
2. The registry generator appends `export { default as lessonN_name }` to
   `src/lessons/index.js` (AUTO-GENERATED).
3. Classroom imports the barrel (`classroom.jsx:6`), filters by `meta.id`, and looks up the
   requested `lessonId`.
4. `teaching`/`assessment` arrays drive the Classroom render and quiz.

## No Firebase path owned here

The Lessons module is pure content; it owns no Firebase paths. Progress is written by
Classroom via `saveLessonProgress` to `users/{uid}/progress/...` (see
`../classroom/DATA-FLOW.md`, `firebase/SCHEMA.md`).

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- DEBUG-GUIDE.md
- ../classroom/DATA-FLOW.md
