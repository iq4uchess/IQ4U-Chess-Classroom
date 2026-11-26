Module: Lessons
Document: BUG-HISTORY
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 4
Related Documents: README.md, DEBUG-GUIDE.md, ARCHITECTURE.md
Owner: Docs System

# Lessons — Bug History

## Entries

### L1 — beginnerLevel1.js orphaned
- **Symptom:** Level content in `beginnerLevel1.js` never appears in Classroom.
- **Root cause:** file shape (`id/title/lessons/chapters`) differs from the registry
  contract (`meta/teaching/assessment`) and it is not exported by `index.js`.
- **Fix status:** Not fixed; documented as orphaned (DEBUG-GUIDE).
- **Guard test:** none.

### L2 — Missing `meta.id` drops a lesson
- **Symptom:** A lesson file exists but is unreachable from Classroom.
- **Root cause:** Classroom filters on `meta.id` (`classroom.jsx:27`); modules without it
  are excluded.
- **Fix status:** By-design; ensure every lesson sets `meta.id`.
- **Guard test:** none.

## Related Documents

- README.md
- DEBUG-GUIDE.md
- ARCHITECTURE.md
