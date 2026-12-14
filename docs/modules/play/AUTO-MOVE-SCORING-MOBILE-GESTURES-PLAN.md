---
Module: Play
Document: Independent Move Scoring and Mobile Board Gestures Plan
Version: 1.1
Last Updated: 2026-11-29
Last Verified: 2026-11-29
Verified Against: working-tree implementation; Vite production build to a temporary output directory
Lifecycle: Complete
Priority: 1
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, WIRING.md, DEBUG-GUIDE.md, DATA-FLOW.md, STATE-OWNERSHIP.md, REF-OWNERSHIP.md, EVENT-FLOW.md, TRAINING.md, ../admin/README.md, ../admin/DATA-FLOW.md, ../../firebase/SCHEMA.md, ../../AI/AI-RULES.md, ../../README.md
Owner: Project
---

# Independent Move Scoring and Mobile Board Gestures

## Goal and accepted behavior

1. The Play Settings **Move Scoring & Validation** toggle enables automatic scoring independently from Training Mode. When validation is on and Training Mode is off, score each committed legal move by the saved Training Side, including while the panel is closed.
2. Preserve the current Training Mode scoring flow, including when a student manually turns Opportunity Validation off inside that mode. Keep Opportunity Search, opportunity submissions, and move gating in their current Training Mode workflow. When both paths are active, do not evaluate a move twice.
3. Reuse the current depth-18 Play evaluator, Winning Accuracy/CPL and Decision Making Quality formulas, cancellation/error handling, completed-turn persistence, and live-board training mirror. Do not retune scoring formulas or add a new Firebase path without source evidence that the existing path cannot represent the result.
4. Display each student move's Winning Accuracy and Decision Making Quality beside its notation move, with pending/unavailable status when applicable. Keep the existing Latest Result view.
5. Add touch-only board annotation gestures. A double tap on the same square toggles its circle highlight; a press held for the configured delay and then dragged draws an arrow. Keep regular touch tap-to-move behavior.
6. Do not change PC mouse arrow/circle gestures or their behavior. New gesture handling must be gated to touch/pointer input and must not replace or intercept the existing desktop mouse path.
7. Feed touch-created arrows/circles through the existing `drawingsRef`, board-annotation write/sync path, and Admin mirror so they appear in Admin as ordinary Play annotations. Preserve room/student ownership and suppression behavior.

## Settings and gesture defaults

- Touch arrow hold duration choices: 250 ms, 350 ms, and 500 ms; default 350 ms.
- Double-tap interval: 300 ms; maximum movement between the two taps: 10 CSS px.
- Before the hold timer fires, movement beyond 10 CSS px cancels arrow intent and leaves Chessground's existing piece-drag behavior in charge. After the hold timer fires, touch drag is an annotation gesture.
- Persist the hold choice in user-scoped local storage. Invalid/missing values resolve to 350 ms. This setting only affects touch input.
- The saved Training Side remains the student-side source; its current default is White.

## Implementation rules

- Read `docs/AI/AI-RULES.md`, `docs/README.md`, this plan, and the Play module docs before production edits. Follow the mandatory module order in `docs/AI/AI-WORKFLOW.md`.
- This plan document is explicitly requested by the user. Keep this ledger current after every completed phase and meaningful blocker; record exact touched paths, commands/evidence, outcomes, and the next action.
- At every resume, inspect `git status` and targeted diffs before editing. The worktree already contains extensive pre-existing changes, including Play, docs, engine assets, and `dist`; preserve them. Never reset, clean, stash, or overwrite unrelated work.
- Resume from the first phase whose exit condition is not proven by current source/evidence. If a phase is partly applied, finish and document it before moving on. Recheck completed phases only when source/evidence has changed or conflicts with the ledger.
- Keep scoring requests tied to game identity, turn key, source FEN, and canonical move. A later turn must not silently discard a committed move's queued score; reset, undo, FEN replacement, or game replacement must prevent stale results from attaching to a new move.
- Keep touch and mouse event paths distinct. Do not alter desktop mouse handlers or their defaults. Use the Chessground instance's orientation-aware square mapping and public APIs where possible; do not patch `node_modules`.
- Keep annotation changes on the existing annotation callback/sync path. Do not create a second Firebase writer or bypass current room/student ownership and suppression rules.
- Do not access production Firebase/Hosting, deploy, or commit. Do not claim a check passed unless it was actually run and observed. Do not request intermediate approval; continue independent phases and record a blocker only when it prevents dependent work.

## Phase ledger

| Phase | Status | Exit condition |
| --- | --- | --- |
| 0. Plan and resume contract | COMPLETE | This plan exists with agreed behavior, defaults, phase ledger, and cross-assistant resume rules. |
| 1. Baseline and scoring decoupling | COMPLETE | Validation-on scoring is called after accepted student moves while Training Mode is off; the Training Mode gate skips the new callback and retains its existing single scoring path. |
| 2. Per-move score history and persistence | COMPLETE | Move-ply score badges, pending/error states, promotion handling, existing local/room completed-turn persistence, and the Admin live-board score mirror are wired. |
| 3. Touch-only annotations and Admin sync | COMPLETE | Touch-only double-tap circles and configurable hold-drag arrows use Chessground's orientation-aware mapping and existing annotation callback. No mouse event handler or PC gesture setting changed. Physical mobile interaction QA was not run. |
| 4. Regression review and closeout | COMPLETE | The production Vite build passed to a temporary directory; docs indexes and this ledger are updated. Automated/UI tests were not run. |

**Current phase:** COMPLETE.
**Next action:** none. If work resumes, read this ledger and start only if source changes invalidate a completed exit condition.
**Baseline evidence:** before this task's source edits, `git status` showed existing modifications in `src/pages/play.jsx`, `src/hooks/play/usePlayBoardCore.js`, `src/hooks/play/usePlayBoardRefs.js`, and the Play layout/control/board components; training and board annotation modules plus related tests are pre-existing untracked files. The current dirty diff already adds `BoardAnnotationSync` to `PlayLayout` and has `usePlayBoardCore` write board annotations. These are pre-existing working-tree changes and must be preserved. The plan document was created before this task changed production code.

## Completion evidence

- Independent scoring is enabled by the Play Settings validation switch. The scorer reuses the depth-18 CPL evaluator and records the saved Training Side's committed move, without activating Training Mode. Confirmed Training Mode moves continue through their original scoring flow once.
- `MoveList` maps each completed score to a specific ply and move; async results show pending, available, or unavailable state. The existing local snapshot and room completed-turn service retain per-move records; the `liveBoards/{uid}/playTraining/session` mirror sends the current score to Admin.
- Promotion moves use the same scorer after the selected piece is committed. Room moves score only after the room transaction accepts them.
- `usePlayTouchAnnotations` captures only touch events. Single taps select squares, same-square double taps toggle green circles, and a hold followed by a drag previews and commits arrows. The hold delay is user-scoped and offers 250, 350 (default), or 500 ms. Board square mapping follows Chessground orientation and DOM bounds.
- Touch annotations call the existing Chessground `drawable.onChange` callback, which updates `drawingsRef` and writes through `writeBoardAnnotations`; Admin's existing `BoardAnnotationSync` receives the same annotations. Desktop mouse listeners and their right-click/shift-draw behavior were not modified.
- Files updated: `src/hooks/play/usePlayTraining.js`, `src/hooks/play/usePlayBoardCore.js`, `src/hooks/play/usePlayBoardRefs.js`, `src/hooks/play/usePlayTouchAnnotations.js`, `src/pages/play.jsx`, `src/components/play/PlayLayout.jsx`, `src/components/play/BoardControls.jsx`, `src/components/play/MoveList.jsx`, `src/pages/styles/play.css`, `src/pages/admin.jsx`, `docs/README.md`, `docs/modules/play/README.md`, `docs/modules/admin/DATA-FLOW.md`, and `docs/firebase/SCHEMA.md`.
- `node node_modules/vite/bin/vite.js build --outDir C:\\Users\\Arjun\\AppData\\Local\\Temp\\iq4u-play-mobile-scoring-build-20261129-final --emptyOutDir` completed successfully after the final source change. It wrote to the temporary output directory and did not run the package `prebuild` script.
- No automated tests, browser interaction tests, or physical-device checks were run. The build verifies compilation; touch feel and recognition thresholds still need a manual phone/tablet check during product QA.

## Remaining product QA

### Reported regression follow-up (2026-11-30)

- Play, Play Online, Tactics, Admin board cards, Classroom, Openings, and AI Match Lab now expose a `Drawings On/Off` control and a `Clear drawings` action. In drawing mode, touch drag draws arrows and same-square double-tap toggles circles; multiple distinct shapes are retained. Existing annotation callbacks are used where configured; Admin and Tactics preserve their current annotation sync.
- Completed automatic move scores are written using the current completed-turn ref before the debounced snapshot runs. The opportunity position analysis now runs in a module worker; submissions remain gated until its result is ready, preventing the initial full analysis from blocking a move event.
- These changes compiled in an isolated Vite build. Physical-device checks across all surfaces remain pending; do not mark the full touch-annotation scope complete until those surfaces are checked.
- Online room move submissions now include the current board revision. Admin-created match rooms preserve `clockMode`, including unlimited mode at 0 minutes. `/play-online` waits for the room clock snapshot before displaying a time.
- Room move handling now stores automatic checkmate/stalemate/insufficient-material/75-move results. `claimRoomDrawCallable` verifies current-position threefold/50-move claims against room history and the expected board revision. Play and Play Online show result overlays; claim and animation behavior still needs end-to-end room verification.

**PENDING DEVICE QA:** on a phone/tablet, verify drawing mode off/on, same-square double-tap circles, direct drag arrows, clear drawings, both orientations, cancellation/multitouch, Admin annotation sync, and unchanged desktop mouse arrows/circles. No physical touch device or browser interaction run was available in this implementation pass.

## Acceptance scenarios

- Validation on + Training Mode off: a committed legal move by the saved Training Side gets exactly one asynchronous score; the move and clock proceed immediately.
- Validation off + Training Mode off: no new automatic score request starts. Existing completed scores remain visible. An evaluation already started for a move made while validation was on may finish and be saved.
- Training Mode on: current confirmed-move scoring continues regardless of the Opportunity Validation switch; only the opportunity checks/search respond to that switch.
- Training Mode on: Opportunity Search/submission rules remain intact; the chosen move uses the same scoring pipeline exactly once.
- Exercise local/AI and room moves; White and Black Training Side; validation toggles; evaluator errors/timeouts; rapid next turns; reset, undo, FEN load, room replacement, and stale owner/session cases.
- Score badges match the correct ply after refresh/restoration and show pending, complete, or unavailable without inventing values.
- Touch: drawing mode off retains normal piece movement; while on, double-tapping one square toggles its circle and dragging draws an arrow; clear drawings removes all current annotations; cancel, multitouch, leaving the board, edge squares, and both board orientations are handled.
- Desktop: existing mouse arrow/circle drawing, colors, clearing, and Admin sync remain unchanged.
- Admin: touch-created arrows and circles arrive through the same Play annotation sync flow as existing desktop-created shapes.

## Related Documents

- README.md
- ARCHITECTURE.md
- FILE-MAP.md
- WIRING.md
- DEBUG-GUIDE.md
- DATA-FLOW.md
- STATE-OWNERSHIP.md
- REF-OWNERSHIP.md
- EVENT-FLOW.md
- TRAINING.md
- ../../AI/AI-RULES.md
- ../../README.md
