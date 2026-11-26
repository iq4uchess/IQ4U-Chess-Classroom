Module: Classroom
Document: CHANGE-IMPACT
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, WIRING.md, DATA-FLOW.md, DEBUG-GUIDE.md, ARCHITECTURE.md, ../lessons/CHANGE-IMPACT.md
Owner: Docs System

# Classroom — Change Impact

## Blast-radius matrix

| If you change… | Also check… |
|---|---|
| Lesson content shape (`meta`/`teaching`/`assessment`) | `getDefaultShapesForQuestion` (`:232`), `validateTeaching` (`:612`), `submitAssessment` (`:631`); `../lessons/ARCHITECTURE.md` |
| `assessmentStatus` transitions | footer button-disable logic (`:1098`–`:1139`), board init effect (`:531`) |
| `getDefaultShapesForQuestion` q31–q35 map | any lesson using those question ids (arrows leak — see DEBUG-GUIDE) |
| `STORAGE_KEY` / `TEACHING_KEY` schema | restore effects (`:334`, `:367`) |
| `saveLessonProgress` payload | `firebase/SCHEMA.md` `users/{uid}/progress/...`; dashboard cache (`:717`) |
| `passcodeOk` gating | render guards at `:784`, `:836` |

## Cross-module coupling

- Lesson registry (`src/lessons/index.js`) is AUTO-GENERATED — adding a lesson requires
  regenerating the registry, not hand-editing (see `../lessons/DEBUG-GUIDE.md`).
- Progress path is shared with the dashboard via `metadata.js` + `localStorage` cache.

## Related Documents

- README.md
- WIRING.md
- DATA-FLOW.md
- DEBUG-GUIDE.md
- ARCHITECTURE.md
- ../lessons/CHANGE-IMPACT.md
