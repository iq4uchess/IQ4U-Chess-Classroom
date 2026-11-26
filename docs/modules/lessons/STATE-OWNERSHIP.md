Module: Lessons
Document: STATE-OWNERSHIP
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, DEBUG-GUIDE.md, ../classroom/STATE-OWNERSHIP.md
Owner: Docs System

# Lessons — State Ownership

## Overview

The Lessons module is **static content**; it holds no React state of its own. All runtime
state lives in the Classroom consumer (see `../classroom/STATE-OWNERSHIP.md`).

## Content fields (not state)

- `meta` — `{ id, title, passcode? }`.
- `teaching[]` — page objects (`title`, `content`, optional `teachingQuestion`).
- `assessment[]` — question objects (`type`, `question`, correct-answer fields).

## Related Documents

- README.md
- ARCHITECTURE.md
- DEBUG-GUIDE.md
- ../classroom/STATE-OWNERSHIP.md
