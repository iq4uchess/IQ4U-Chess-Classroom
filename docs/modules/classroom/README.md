Module: Classroom
Document: README
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 1
Related Documents: ARCHITECTURE.md, FILE-MAP.md, WIRING.md, DEBUG-GUIDE.md, DATA-FLOW.md, STATE-OWNERSHIP.md, REF-OWNERSHIP.md, EVENT-FLOW.md, RENDER-TREE.md, CHANGE-IMPACT.md, BUG-HISTORY.md, GLOSSARY.md, ../README.md, ../ARCHITECTURE.md, ../INDEX.md, ../lessons/README.md
Owner: Docs System

# Classroom Module

## Overview

`Classroom` is the lesson renderer driven by the `src/lessons/*` registry
(`src/pages/classroom.jsx`, 1172 lines). It presents teaching pages and a
practice/assessment quiz, persists progress to `sessionStorage` and (on completion) to
Firebase via `saveLessonProgress`.

## Responsibilities

- Resolve a lesson by `lessonId` from the registry (`classroom.jsx:27`–`:28`).
- Render `lesson.teaching` pages (mcq / square-selection / pgn-sequence) and a
  `lesson.assessment` quiz.
- Gate lessons behind a plaintext `lesson.meta.passcode` (`:784`, `:802`).
- Persist teaching/assessment state and save final score to `users/{uid}/progress/...`.

## Entry Point

- `src/pages/classroom.jsx:9` — `export default function Classroom()`.
- Lazy-loaded at `src/App.jsx:7`, routed at `src/App.jsx:22`
  (`/classroom/:levelId/:lessonId`).

## Public API (module-internal)

- `completeAssessment` (`:690`) → `saveLessonProgress` (`src/services/firebase.js`).
- `getChessInstanceForFen` (`:170`) — tolerant FEN parser/repair.
- `getDefaultShapesForQuestion` (`:232`) — hardcoded q31–q35 arrows.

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
- ../lessons/README.md
