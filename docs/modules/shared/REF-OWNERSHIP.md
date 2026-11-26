Module: Shared
Document: REF-OWNERSHIP
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, STATE-OWNERSHIP.md, DEBUG-GUIDE.md, ../admin/REF-OWNERSHIP.md
Owner: Docs System

# Shared — Ref Ownership

## Overview

The Shared module itself holds no refs. The stale-closure ref pattern is implemented
inside the consuming pages/hooks (Play, Tactics, Admin hooks). See:
- `../play/REF-OWNERSHIP.md`
- `../tactics/REF-OWNERSHIP.md`
- `../admin/REF-OWNERSHIP.md`

## Related Documents

- README.md
- STATE-OWNERSHIP.md
- DEBUG-GUIDE.md
- ../admin/REF-OWNERSHIP.md
