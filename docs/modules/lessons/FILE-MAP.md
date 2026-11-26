Module: Lessons
Document: FILE-MAP
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, WIRING.md, DEBUG-GUIDE.md
Owner: Docs System

# Lessons — File Map

## Files

| File | Lines | Owns |
|---|---|---|
| `src/lessons/index.js` | 134 | AUTO-GENERATED registry barrel |
| `src/lessons/metadata.js` | 120 | `lessonTitleById` dashboard map |
| `src/lessons/lessonN_*.jsx` | ~135 files | lesson content (`meta`/`teaching`/`assessment`) |
| `src/lessons/beginnerLevel1.js` | 42 | orphaned level definition (NOT in registry) |

## Key symbols

| Symbol | File:line | Purpose |
|---|---|---|
| registry barrel | `index.js:1` | re-export all lesson modules |
| `lessonTitleById` | `metadata.js:2` | id → title map |
| `beginnerLevel1` | `beginnerLevel1.js:1` | orphaned level object |

## Related Documents

- README.md
- ARCHITECTURE.md
- WIRING.md
- DEBUG-GUIDE.md
