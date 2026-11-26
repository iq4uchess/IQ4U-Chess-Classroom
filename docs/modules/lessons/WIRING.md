Module: Lessons
Document: WIRING
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, DATA-FLOW.md, DEBUG-GUIDE.md, ../classroom/WIRING.md
Owner: Docs System

# Lessons — Wiring

## Import Map (consumer side)

- `src/pages/classroom.jsx:6` — `import * as lessons from "../lessons"`.
- `src/lessons/index.js` re-exports each `lessonN_*.jsx` default.

## Export Map

- `src/lessons/index.js` — `export { default as lessonN_name } from "./lessonN_name"` for
  135 modules. Auto-generated; do not edit by hand.

## Data shape contract

- `meta.id` (string) — authoritative lesson key (classroom.jsx:27–28).
- `meta.passcode` (optional) — plaintext gate (classroom.jsx:784).
- `teaching[]` / `assessment[]` — content arrays.

## Related Documents

- README.md
- ARCHITECTURE.md
- FILE-MAP.md
- DATA-FLOW.md
- DEBUG-GUIDE.md
- ../classroom/WIRING.md
