Module: Lessons
Document: GLOSSARY
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 4
Related Documents: README.md, ARCHITECTURE.md, ../GLOSSARY.md, ../classroom/GLOSSARY.md
Owner: Docs System

# Lessons — Glossary

## Module-specific terms

- **Registry** — `src/lessons/index.js`, AUTO-GENERATED barrel of all lesson modules.
- **Lesson module** — a `lessonN_*.jsx` file whose default export is
  `{ meta, teaching, assessment }`.
- **`meta.id`** — the authoritative lesson identifier used by Classroom lookup (not the
  export/function name).
- **Stub lesson** — a lesson module with minimal/empty `teaching`/`assessment` content.
- **`lessonTitleById`** — lightweight id→title map in `metadata.js` for dashboard rendering
  without loading full content.
- **Orphan (`beginnerLevel1.js`)** — a level-definition file with an incompatible shape that
  is not part of the registry.

## Related Documents

- README.md
- ARCHITECTURE.md
- ../GLOSSARY.md
- ../classroom/GLOSSARY.md
