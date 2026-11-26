Module: Classroom
Document: RENDER-TREE
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 4
Related Documents: README.md, ARCHITECTURE.md, DEBUG-GUIDE.md, ../CODE-OWNERSHIP.md
Owner: Docs System

# Classroom — Render Tree

## Top-level regions

```
<div class="page classroom-page">                (:783)
 ├─ Passcode card (conditional)                  :784
 ├─ classroom-header (title / Q x of y / Result):822
 ├─ classroom-body
 │   ├─ card board-panel → <div ref={boardRef}>  :831  (:832)
 │   └─ card content-panel
 │       ├─ confirm_start block                  :840
 │       ├─ teaching page block (idle)           :864
 │       ├─ assessment question block            :996
 │       └─ result block (completed)             :1061
 └─ classroom-footer (Previous / Submit / Next / Go-to-page) :1089
```

## Notes

- No modal overlays; passcode input renders inline at the top.
- `content-panel` swaps between teaching / assessment / result based on
  `assessmentStatus` (`:864`, `:996`, `:1061`).
- "Go to" page input + button (`:1146`–`:1167`) jumps `pageIndex`.

## Related Documents

- README.md
- ARCHITECTURE.md
- DEBUG-GUIDE.md
- ../CODE-OWNERSHIP.md
