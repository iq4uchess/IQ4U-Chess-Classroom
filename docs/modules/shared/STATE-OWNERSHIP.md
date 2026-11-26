Module: Shared
Document: STATE-OWNERSHIP
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 3
Related Documents: README.md, ARCHITECTURE.md, DEBUG-GUIDE.md, ../admin/STATE-OWNERSHIP.md
Owner: Docs System

# Shared — State Ownership

## Overview

Shared infrastructure is stateless at the module level. Engine settings are persisted to
`localStorage` (not React state). Hooks carry their own state; see `../admin/STATE-OWNERSHIP.md`
for the admin hook state tables.

## Persisted (non-React) state

| Store | Key | Written by |
|---|---|---|
| `localStorage` | `iq4u_engine_settings` (`CENTRAL_SETTINGS_KEY`) | `saveEngineSettings` (`EngineSettings.js:106`) |
| `sessionStorage` | `iq4u_*` | various pages |

## Related Documents

- README.md
- ARCHITECTURE.md
- DEBUG-GUIDE.md
- ../admin/STATE-OWNERSHIP.md
