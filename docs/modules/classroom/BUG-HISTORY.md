Module: Classroom
Document: BUG-HISTORY
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 4
Related Documents: README.md, DEBUG-GUIDE.md, EVENT-FLOW.md, ARCHITECTURE.md, ../CODE-OWNERSHIP.md
Owner: Docs System

# Classroom — Bug History

## Entries

### C1 — Rules-of-Hooks violation (early returns before hooks)
- **Symptom:** Potential "Rendered fewer hooks than expected" crash on unauthenticated or
  lesson-not-found renders.
- **Root cause:** early `return` at `classroom.jsx:13` and `:30` precede `useState`/`useRef`
  declarations at `:47`–`:164`; only `useAuth`/`useParams` run first.
- **Fix status:** Not fixed in source. Documented as high-risk (DEBUG-GUIDE).
- **Guard test:** none.

### C2 — q31–q35 arrows leak
- **Symptom:** Unrelated blue arrows appear on questions q31–q35.
- **Root cause:** `getDefaultShapesForQuestion` (`:232`) uses a hardcoded id→shape map.
- **Fix status:** Not fixed.
- **Guard test:** none.

### C3 — teaching:[] assessment unreachable
- **Symptom:** Lessons with empty `teaching` but a defined `assessment` mis-handle Next.
- **Root cause:** *Requires investigation* — `teachingPages.length - 1` (`:1130`).
- **Fix status:** *Requires investigation.*

### C4 — FEN repair silently mutates malformed FEN
- **Symptom:** Board shows pieces not in the lesson FEN.
- **Root cause:** `getChessInstanceForFen` injects king/King (`:217`–`:221`).
- **Fix status:** By-design tolerance; verify lesson FENs are valid.

## Related Documents

- README.md
- DEBUG-GUIDE.md
- EVENT-FLOW.md
- ARCHITECTURE.md
- ../CODE-OWNERSHIP.md
