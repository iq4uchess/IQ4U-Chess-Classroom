Module: Lessons
Document: EVENT-FLOW
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, DEBUG-GUIDE.md, ../classroom/EVENT-FLOW.md
Owner: Docs System

# Lessons — Event Flow

## Overview

The Lessons module contains no event handlers. Events are raised by Classroom when it
reads `teaching`/`assessment` content (see `../classroom/EVENT-FLOW.md`). The only
"flow" here is the registry enumeration performed at Classroom mount
(`classroom.jsx:6` → `:27` → `:28`).

## Related Documents

- README.md
- ARCHITECTURE.md
- DEBUG-GUIDE.md
- ../classroom/EVENT-FLOW.md
