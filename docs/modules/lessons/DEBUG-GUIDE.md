Module: Lessons
Document: DEBUG-GUIDE
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, EVENT-FLOW.md, ARCHITECTURE.md, ../CODE-OWNERSHIP.md, ../classroom/DEBUG-GUIDE.md
Owner: Docs System

# Lessons — Debug Guide

## High-Risk Areas

1. **AUTO-GENERATED registry.** `src/lessons/index.js:1` is marked
   `AUTO-GENERATED — DO NOT EDIT MANUALLY`. Hand-editing it is overwritten on regeneration
   and breaks the build's lesson enumeration. Always edit the generator, not the file.
2. **`meta.id` is the real key, not the export name.** Classroom filters
   `Object.values(lessons).filter(l => l?.meta?.id)` (`classroom.jsx:27`) and looks up by
   `meta.id` (`:28`). If a lesson module lacks `meta.id`, it is silently dropped from the
   registry.
3. **Orphaned `beginnerLevel1.js`.** This file exports a level object with shape
   `{ id, title, lessons: { "lesson-1": { chapters: [...] } } }` (`beginnerLevel1.js:1`),
   which does **not** match the per-lesson `meta/teaching/assessment` contract and is **not**
   re-exported by `index.js`. It is dead content — do not wire Classroom to it.

## Never-Edit List

- `src/lessons/index.js` — AUTO-GENERATED.

## Known Traps

- **Stub vs real lessons.** Of the 135 lesson modules, the majority are ~190–270 byte
  stubs; only a handful carry substantive `teaching`/`assessment` content. A lesson that
  renders blank usually is a stub (no `teaching`/`assessment` arrays).

## Related Documents

- README.md
- EVENT-FLOW.md
- ARCHITECTURE.md
- ../CODE-OWNERSHIP.md
- ../classroom/DEBUG-GUIDE.md
