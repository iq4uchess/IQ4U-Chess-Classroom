Module: Classroom
Document: GLOSSARY
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 4
Related Documents: README.md, ARCHITECTURE.md, ../GLOSSARY.md, ../lessons/GLOSSARY.md
Owner: Docs System

# Classroom — Glossary

## Module-specific terms

- **Teaching page** — an entry of `lesson.teaching`; types: `mcq`, `square-selection`,
  `pgn-sequence` (`classroom.jsx:73`).
- **Assessment question** — an entry of `lesson.assessment`; types: `mcq`,
  `square-selection`, `pgn` (`:104`).
- **Assessment status** — `idle | confirm_start | in_progress | completed`
  (`:134`–`:138`).
- **Passcode** — optional `lesson.meta.passcode`; gates the lesson UI in plaintext
  (`:784`, `:802`).
- **Progress entry** — `{ lessonTitle, score, completed, status, updatedAt }` saved by
  `completeAssessment` (`:707`) to `users/{uid}/progress/...`.
- **Registry** — `src/lessons/index.js`, AUTO-GENERATED; maps export name → lesson module.
  The real lookup key is `meta.id`, not the export name (`:27`–`:28`).

## Related Documents

- README.md
- ARCHITECTURE.md
- ../GLOSSARY.md
- ../lessons/GLOSSARY.md
