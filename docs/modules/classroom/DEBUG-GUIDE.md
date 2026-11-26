Module: Classroom
Document: DEBUG-GUIDE
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, EVENT-FLOW.md, STATE-OWNERSHIP.md, BUG-HISTORY.md, ARCHITECTURE.md, ../CODE-OWNERSHIP.md, ../lessons/DEBUG-GUIDE.md
Owner: Docs System

# Classroom — Debug Guide

## High-Risk Areas

1. **Rules-of-Hooks crash risk (early returns before hooks).** `Classroom` performs two
   early `return`s *before* most `useState`/`useRef` declarations:
   - auth guard `if (!loading && !user) return` at `:13` (before hooks at `:67`–`:164`).
   - lesson-not-found `if (!lessonId || !lesson) return` at `:30`.
   Only `useAuth` (`:10`) and `useParams` (`:25`) run before those returns. On the
   not-found / unauthenticated path the component renders with **fewer hooks**, which can
   throw "Rendered fewer hooks than expected" depending on render order. **Treat these
   early returns as high risk** — any new hook added below line 30 must also be hoisted
   above the early returns.
2. **Passcode plaintext.** `lesson.meta.passcode` is compared in cleartext (`:802`) and the
   `"ok"` flag is stored in `sessionStorage` (`PASSCODE_KEY`, `:804`). Not a security
   boundary, just UI gating (see `firebase/RULES.md`).
3. **Hardcoded q31–q35 arrows leak.** `getDefaultShapesForQuestion` (`:232`–`:244`)
   returns fixed blue arrows for question ids `q31`–`q35` regardless of the actual lesson;
   these always render on matching ids.
4. **`shapes` ignored.** The board only seeds arrows from the hardcoded q31–q35 map
   (`:435`); a question's own `shapes` field (if any) is never read.

## Never-Edit List

- `src/lessons/index.js` — AUTO-GENERATED (line 1); hand edits are overwritten.
- `src/pages/classroom.jsx` early-return hooks ordering — see above.

## Known Traps

- **`teaching:[]` assessment unreachable.** Blueprint §6 flags that a lesson with an empty
  `teaching` array but a defined `assessment` can reach an inconsistent Next/Submit state
  (`teachingPages.length - 1` = `-1`, `:1130`). **Evidence:** `teachingPages =
  lesson.teaching` (`:73`); `totalQuestions = assessmentQuestions.length` (`:105`). Root
  cause path not fully confirmed — *requires investigation*.
- FEN repair in `getChessInstanceForFen` (`:170`–`:230`) injects a king/King on ranks 1/8
  when the FEN is malformed; this can silently alter a lesson FEN. Verify lesson FENs are
  valid before trusting board rendering.

## Related Documents

- README.md
- EVENT-FLOW.md
- STATE-OWNERSHIP.md
- BUG-HISTORY.md
- ARCHITECTURE.md
- ../CODE-OWNERSHIP.md
- ../lessons/DEBUG-GUIDE.md
