Module: Shared
Document: README
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 1
Related Documents: ARCHITECTURE.md, FILE-MAP.md, WIRING.md, DEBUG-GUIDE.md, ../README.md, ../ARCHITECTURE.md, ../INDEX.md, ../engine/STOCKFISH.md, ../firebase/FUNCTIONS.md, ../admin/README.md
Owner: Docs System

# Shared Module

## Overview

`Shared` groups the cross-cutting infrastructure reused across pages: the Stockfish worker
factory, the engine-settings model, the Firebase service layer, the admin hook library,
auth, and small utilities. The deep references for the engine and Firebase live in their
own top-level doc folders (`../engine/`, `../firebase/`); this module maps how the shared
code is organized and consumed.

## Responsibilities

- Stockfish worker creation/termination (`src/shared/stockfish/StockfishWorker.js`).
- Centralized engine settings model (`src/models/EngineSettings.js`).
- Firebase RTDB service layer (`src/services/firebase.js`).
- Admin hook library (`src/hooks/*`), auth (`src/auth/*`), utilities (`src/utils/*`).

## Entry Point

There is no single entry point — Shared is imported by Play, Admin, Tactics, and Classroom.

## Related Documents

- ARCHITECTURE.md
- FILE-MAP.md
- WIRING.md
- DEBUG-GUIDE.md
- ../README.md
- ../ARCHITECTURE.md
- ../INDEX.md
- ../engine/STOCKFISH.md
- ../firebase/FUNCTIONS.md
- ../admin/README.md
