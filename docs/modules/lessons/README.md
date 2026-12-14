Module: Lessons
Document: README
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 1
Related Documents: ARCHITECTURE.md, FILE-MAP.md, WIRING.md, DEBUG-GUIDE.md, DATA-FLOW.md, STATE-OWNERSHIP.md, REF-OWNERSHIP.md, EVENT-FLOW.md, RENDER-TREE.md, CHANGE-IMPACT.md, BUG-HISTORY.md, GLOSSARY.md, MULTILINGUAL.md, ../README.md, ../ARCHITECTURE.md, ../INDEX.md, ../classroom/README.md
Owner: Docs System

# Lessons Module

## Overview

The `lessons` module is the **content registry** consumed by the Classroom page. It has
three parts:

1. `src/lessons/index.js` — AUTO-GENERATED barrel that re-exports all 135 lesson modules.
2. `src/lessons/lessonN_*.jsx` — individual lesson content modules (default export =
   `{ meta, teaching, assessment }`).
3. `src/lessons/metadata.js` — lightweight `lessonTitleById` map for the dashboard.

Note: `src/lessons/beginnerLevel1.js` exists but is **orphaned** (see DEBUG-GUIDE).

## Responsibilities

- Provide a stable registry so Classroom can resolve a lesson by `meta.id`.
- Keep lesson content declarative and separate from rendering logic (Classroom owns UI).
- Support multilingual Teaching/Assessment content via the centralized language system
  (see `MULTILINGUAL.md`); English is the default and mandatory fallback.

## Entry Point

- Registry: `src/lessons/index.js:1` (AUTO-GENERATED).
- Consumed by Classroom via `import * as lessons` (`src/pages/classroom.jsx:6`) and
  filtered by `meta.id` (`:27`–`:28`).

## Related Documents

- ARCHITECTURE.md
- FILE-MAP.md
- WIRING.md
- DEBUG-GUIDE.md
- DATA-FLOW.md
- STATE-OWNERSHIP.md
- REF-OWNERSHIP.md
- EVENT-FLOW.md
- RENDER-TREE.md
- CHANGE-IMPACT.md
- BUG-HISTORY.md
- GLOSSARY.md
- ../README.md
- ../ARCHITECTURE.md
- ../INDEX.md
- ../classroom/README.md
