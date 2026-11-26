Module: Classroom
Document: WIRING
Version: 1.0
Last Updated: 2026-08-08
Last Verified: 2026-08-08
Verified Against: 0e8f75aa307fe38c5b6ac90a4a9d74c8133cacfe
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, DATA-FLOW.md, DEBUG-GUIDE.md, firebase/SCHEMA.md, firebase/FUNCTIONS.md, ../lessons/WIRING.md
Owner: Docs System

# Classroom — Wiring

## Import Map

- `react` — `useEffect`, `useRef`, `useState` (`classroom.jsx:1`).
- `chess.js` — `Chess` (`:2`).
- `chessground` — `Chessground` (`:3`).
- `react-router-dom` — `useNavigate`, `useParams` (`:4`).
- `../auth/AuthProvider` — `useAuth` (`:5`).
- `../lessons` — `import * as lessons` (`:6`).
- `../services/firebase` — `saveLessonProgress` (`:7`).

## Export Map

- `export default function Classroom` (`:9`).

## Firebase Paths Used

- `users/{uid}/progress/{levelId}/{lessonId}` — written by `saveLessonProgress`
  (`:730`); see `firebase/SCHEMA.md`.
- Local cache: `localStorage["iq4u_progress_cache_{uid}"]` (`:717`).

## Chessground Config

- `initBoard` (`:411`): `movable.free` disabled for square-selection / pgn-sequence /
  assessment square-selection; `drawable.shapes` seeded from
  `getDefaultShapesForQuestion` (`:435`).
- `events.move` (`:438`) records pgn answers; `events.select` (`:456`) records
  square-selection answers.

## Related Documents

- README.md
- ARCHITECTURE.md
- FILE-MAP.md
- DATA-FLOW.md
- DEBUG-GUIDE.md
- firebase/SCHEMA.md
- firebase/FUNCTIONS.md
- ../lessons/WIRING.md
