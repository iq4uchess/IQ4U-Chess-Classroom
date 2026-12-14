Module: Play
Document: Training
Version: 2.3
Last Updated: 2026-11-29
Last Verified: 2026-11-29
Verified Against: current working-tree source
Lifecycle: Current
Priority: 2
Related Documents: README.md, ARCHITECTURE.md, FILE-MAP.md, DATA-FLOW.md, WIRING.md, DEBUG-GUIDE.md, ../admin/DATA-FLOW.md, ../../engine/UCI-PROTOCOL.md
Owner: Docs System

# Play Opportunity Training

This document records the Play training rules, score ownership, and Stockfish decision evaluation. Source anchors use `file:line` and were checked against the working tree on 2026-11-25.

## Opportunity analysis and scoring

- `src/services/opportunityRuleEngine.js` dispatches topic rules; `src/utils/opportunityRules/developmentRule.js:431-476` implements Development analysis.
- Development returns at most one opportunity per position. Priority 1 considers safe, quiet moves by sleeping home-square pieces and quiet pawn moves that unlock sleeping Queen/Rook/Bishop activity. If any Priority 1 candidate exists, Priority 2 is not considered. Otherwise Priority 2 considers safe activity improvements by developed Knights/Bishops and pawn moves that improve active sliders. Candidates are ranked by safe legal-square gain, piece-specific tie breaks, SEE safety margin, then deterministic UCI order (`developmentRule.js:407-476`).
- The detector uses FEN for current placement/side-to-move and `moveHistory` only to avoid treating a home-square piece as sleeping when history shows it previously moved (`developmentRule.js:83-99`). FEN by itself cannot establish whether a piece moved earlier.
- Development eligibility uses home squares, Queen ray/activity thresholds, Rook file activity, Knight forward-rank/central-square constraints, Bishop diagonal gains, and safety checks (`developmentRule.js:6-14, 33-78, 89-99, 178-212, 320-405`). Captures, promotions, and castling are not Development candidates (`developmentRule.js:427-429`).
- Search Accuracy excludes `development` and `pawn-spacing-advantage`; therefore Development submissions/misses do not change its numerator, denominator, or penalties (`src/hooks/play/usePlayTraining.js:17-18, 77-83, 112-128`; Admin equivalent: `src/components/admin/EnginePanel.jsx:8-9, 277-329`).
- Development remains in Missed Opportunity analysis. The Missed list excludes only Pawn Spacing (`usePlayTraining.js:17-18, 39-75`; Admin: `EnginePanel.jsx:8-9, 240-260, 329-343`).
- Submissions match within their selected topic. A move entered under a different topic is not credited as finding that topic's opportunity (`EnginePanel.jsx:25-47`; Play submission validation: `usePlayTraining.js:596-647`).

## Capture and Capture & Exchange

`src/utils/opportunityRules/captureRule.js` is shared by Capture and Capture & Exchange (`captureRule.js:203-280`). For each legal capture, it calculates initial material gain and inspects every immediate legal opponent reply. Reply SEE is measured on each reply's capture target, so a discovered attack on another piece is considered rather than only a recapture on the student's landing square (`captureRule.js:78-105`).

A candidate is excluded if an immediate reply checkmates or if the strongest immediate capture reply makes net SEE negative; otherwise it qualifies (`captureRule.js:108-166`). This guards captures that appear safe on their destination but expose higher-value material elsewhere, such as opening a line to the Queen. It is a one-reply material filter, not a full engine search.

## Turn capture, validation, and Missed list

`src/hooks/play/usePlayTraining.js` captures each student's `activeTurn.originalFen` and uses that position as the stable basis for validation, opportunity analysis, and decision evaluation (`usePlayTraining.js:35-37, 547-550, 596-647, 797-817`). Board previews made while entering opportunities do not redefine the submitted move's source position.

Opportunity submissions and engine decision scoring are separate results. Search Accuracy tracks found opportunities, wrong legal attempts, and illegal attempts; Development and Pawn Spacing are excluded from that score. The Missed list independently calculates opportunities and removes moves actually submitted for the matching topic; Development can appear there (`usePlayTraining.js:39-75`; Admin: `EnginePanel.jsx:240-343`).

## Winning Accuracy, Decision Making Quality, and engine details

- The evaluation service derives scores from Stockfish UCI `info score cp|mate` lines and reported depth, not from the Admin board evaluation (`src/engine/stockfish/consumers/trainingAdapter.js`; `src/services/playTrainingEvaluationService.js`). Each worker completes the UCI readiness handshake before searching.
- Play explicitly selects the isolated CPL-based Winning Accuracy mode (`src/pages/play.jsx:611`). Its best-move and student-move evaluations are both from the exact original FEN, normalized to the student's perspective, and required to complete at depth 18. It reuses the turn-start unrestricted root search. If the student's canonical UCI move differs from Stockfish's best UCI, the adapter searches only that move with `go searchmoves <studentUCI> depth 18`; the result must match the same FEN, depth, one-move restriction, and evaluation request id (`playTrainingEvaluationService.js:367-450`; `trainingAdapter.js:31-36, 49-52`; `usePlayTraining.js:294-316, 905-920`). If the move exactly matches the validated best UCI, the restricted search is skipped and CPL is 0. In addition to the precomputed root search, a non-best choice uses one after-move search for Decision Making Quality and one restricted root search for Winning Accuracy; an exact-best choice needs only the after-move search.
- Each UCI request has a 60-second failure watchdog across engine readiness and search. This watchdog does not send `go movetime` and never accepts an incomplete depth-18 result. On timeout, the adapter reports `DM_EVAL_TIMEOUT` with phase `handshake` or `search`, sends `stop`, and terminates an undrained worker so later requests do not remain queued (`trainingAdapter.js:5-8, 49-57, 124-198, 206-240`).
- While a request is running, the Training panel shows the latest completed depth and whether Stockfish is searching the root, the student's restricted move, or the after-move position (`trainingAdapter.js`, `usePlayTraining.js`, `TrainingPanel.jsx`).
- Play Winning Accuracy calculates `CPL = max(0, BestEval - StudentEval)` using raw student-perspective CP values, without a CP clamp or Win% conversion, then `100 * exp(-CPL / 250)`. The percentage remains full precision internally and the existing UI formats it to one decimal. Expected display values: CPL 0 → 100.0%; 20 → 92.3%; 50 → 81.9%; 100 → 67.0%; 200 → 44.9%; 250 → 36.8%; 500 → 13.5%; 1000 → 1.8%. This is a custom CPL formula, not a claim to reproduce Lichess's algorithm (`playTrainingEvaluationService.js:137-185, 436-475`).
- Move notation uses the same CPL accuracy formula and displays a rounded whole-number percentage beside the move. Only `Mistake` and `Blunder` appear as accompanying quality labels; other quality tags stay hidden. Play and Admin use the same annotation display. Their Copy PGN action exports complete SAN movetext, adding a standard PGN comment such as `{79% Mistake}` after a scored move. The existing per-ply score mirror carries the quality tag to Admin and offline saved games (`src/components/chess/MoveNotation.jsx`; `src/components/play/MoveList.jsx`; `src/hooks/play/usePlayTraining.js`; `src/services/playTrainingService.js`; `src/utils/gamePgn.js`). This notation display is separate from the one-decimal Winning Accuracy summary described above.
- Mate scores are not converted to ordinary CP. The dedicated comparison uses `mateDistanceCplPerMove = 100` and `mateOutcomeLossCpl = 1000`; unresolved CP/mate transitions or invalid mate values make Winning Accuracy unavailable rather than fabricating a score (`playTrainingEvaluationService.js:137-181`).
- `PlayOnline` does not opt into CPL mode and retains the legacy Win-Probability calculation. The shared evaluator branches by explicit mode so this Play-only change does not alter PlayOnline (`usePlayTraining.js:186`; `src/pages/playOnline.jsx:114-127`).
- Decision Making Quality remains independent of Winning Accuracy. It uses the existing root/after-move shared analysis. Priority is: one legal move → `Forced`; exact canonical student UCI equals Stockfish best UCI → `Best`; otherwise classify raw CP CPL as 0–20 `Excellent`, 21–50 `Good`, 51–100 `Inaccuracy`, 101–200 `Mistake`, and above 200 `Blunder`. Mate scores are compared separately (`playTrainingEvaluationService.js:129-153, 225-258, 460-480`).
- The evaluator rebuilds the move UCI from chess.js's legal move result. This removes a stray promotion suffix from a non-promotion move (for example, `f3h4q` becomes `f3h4`) while preserving a real promotion choice (`playTrainingEvaluationService.js:88-114, 324-335`). Thus exact move matching uses canonical legal UCI rather than SAN display text alone.
- Play's local decision record and `liveBoards/{uid}/playTraining/session.scores` carry Winning Accuracy, its CPL and best-move flag, Decision Making Quality, the existing quality analysis, best/student moves, actual depths, and evaluation status (`usePlayTraining.js:105-150, 939-981, 1275-1305`). Win% diagnostic fields are not populated by Play's CPL mode; the legacy path remains for PlayOnline.
- Admin's **Move Assessment** shows Winning Accuracy, a highlighted Decision Making Quality, and Best Move by default. The remaining engine diagnostics, including canonical Best/Student UCI, are inside a closed `Show analysis details` disclosure. Play keeps its compact primary-score/quality view and hides the engine details (`TrainingScoreResult.jsx:99-165`; `PlayLayout.jsx:294-297`; `EnginePanel.jsx:493-647`).
- The mirrored session includes `enabled` and `opportunityValidationEnabled`. When both are true, Admin automatically opens the independent Student Opportunity Moves panel, including before the first student turn is recorded.
- A legal student choice is executed immediately; scoring continues asynchronously and updates the completed turn after the required searches finish. Invalid, incomplete, stale, mismatched, or unresolved results are unavailable rather than fabricated (`usePlayTraining.js:886-920, 1038-1070`; `playTrainingEvaluationService.js:429-475`).
- While the student is deciding, a depth-18 root search starts for that turn. Its request id combines the turn key and original FEN and is reused for scoring. After a non-best move, the restricted root search uses the same id. Turn invalidation, reset, or replacement can cancel the outstanding search (`usePlayTraining.js:284-316, 326, 898-920`).

## Play and Admin relationship

Play owns analysis and score calculation locally in the browser. It writes the current training session and score details to `liveBoards/{uid}/playTraining/session` via `writePlayTrainingMirror`; Admin receives that live-board data and renders the diagnostic details there. Admin also writes its derived score snapshot through `writeAdminSearchAccuracyMirror` and independently recalculates opportunity/missed-list presentation for its current board (`usePlayTraining.js`; `src/services/playTrainingService.js`; `src/components/admin/EnginePanel.jsx`). The Admin page does not need to be open for Play's local training calculation. Admin and Play keep matching Search Accuracy and Missed-list exclusions (`usePlayTraining.js`; `EnginePanel.jsx`).

## Diagnostics and limits

- For a rule mismatch, inspect the captured `originalFen`, topic id, submission UCI/SAN, and `analysis.topics` before changing matching or score code.
- For capture reports, inspect `initialCaptureGain`, `opponentBestReply`, `opponentReplyGain`, `immediateMate`, `netSee`, and `reason` (`captureRule.js:142-166`).
- For Play Winning Accuracy, inspect the unrestricted and restricted-root UCI requests, request id, FEN, searchMoves, student-perspective raw scores, actual depths, `winningAccuracyCpl`, and `winningAccuracyStatus`. For Decision Making Quality, inspect the existing root/after-move evaluations and `qualityTagStatus`. Win% diagnostics apply only to the legacy PlayOnline path.
- Runtime speed and engine quality vary by browser/device and position. If depth 18 is not reached within the 60-second failure watchdog, Winning Accuracy is unavailable rather than based on a partial search.

## Related Documents

- README.md
- ARCHITECTURE.md
- FILE-MAP.md
- DATA-FLOW.md
- WIRING.md
- DEBUG-GUIDE.md
- ../admin/DATA-FLOW.md
- ../../engine/UCI-PROTOCOL.md
