Module: Play
Document: Bug History
Version: 1.17
Last Updated: 2026-08-11
Last Verified: 2026-08-11
Verified Against: 7a41472c20ee9fe94d65bd5bbdf57bf793ed4948
Parent SHA (phase C7 baseline): 9a7f5c999d796b7af0d3e66134da7242dff02f86
Lifecycle: Current
Priority: 4
Related Documents: README.md, DEBUG-GUIDE.md, CHANGE-IMPACT.md, ../ARCHITECTURE.md, ../INDEX.md, ../../tests/bugs/undo-next-move-sync.spec.js, ../../tests/worker.spec.js
Owner: Docs System

# Play Bug History

Seeded from `QA_REPORT.md` (generated 2026-07-10) plus the `tests/bugs/*` and `tests/*.spec.js`
guards. Every anchor below was re-verified against the current `play.jsx` monolith at commit
`c661a7b`. Per §6 each entry carries a date, symptom, root cause, fix, and the test that
guards it.

> Anchors are `file` + `symbol` for the duration of the refactor
> (`.kilo/plans/play-refactor-plan.md`); `:line` anchors return at phase F2. Unless stated
> otherwise, every Play symbol named below lives in `src/pages/play.jsx`.

## Confirmed Bugs

### B1 — Stockfish worker leaks on navigation away from /play
- **Date:** 2026-07-10 (QA_REPORT §1 Bug 1)
- **Symptom:** The Stockfish Web Worker persists in the browser background after the user leaves
  `/play`; workers accumulate across page switches and can fire stale `bestmove` responses.
- **Root cause:** `stopEngine` only terminates the worker from `handleReset` and the AI
  Start/Stop button handler in the Play-with-AI card. There is **no `useEffect` unmount
  cleanup** that terminates the worker when the component unmounts.
- **Fix (QA_REPORT §8 #1):** add a `useEffect` cleanup that calls `stopEngine()` on unmount (or
  when `aiMode` transitions to `"none"`). Risk if fixed: Low — only halts background compute.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect B1).
  Do **not** fix during the Play refactor.
- **Guarding test:** `tests/worker.spec.js` (test 2 "Stopping AI logs termination activity";
  test 5 "Rapid AI start/stop does not accumulate workers"),
  `tests/bugs/startpos-fen-proof.spec.js`.

### B3 — React StrictMode double-initializes the board (dev only)
- **Date:** 2026-07-10 (QA_REPORT §1 Bug 3)
- **Symptom:** In dev, `initBoard` runs twice on mount; doubled Firebase listeners, visual
  flicker, redundant WebGL/context creation.
- **Root cause:** `<React.StrictMode>` (`src/main.jsx:15`) double-invokes effects; `initBoard`
  is invoked inside the `[]` mount `useEffect`. The init is idempotent
  (`groundRef.current?.destroy?.()` at the top of `initBoard`) so it is dev-only noise.
- **Fix:** Dev-only artifact of StrictMode; intentionally not "fixed". Mitigated by the
  destroy-before-create guard.
- **Guarding test:** none (dev-only; not reproduced in CI by design).

### B4 — Editor-mode stale closure in `events.dropOff`
- **Date:** 2026-07-10 (QA_REPORT §1 Bug 4)
- **Symptom:** After toggling editor mode, dropped pieces may be incorrectly accepted or
  rejected.
- **Root cause:** the `dropOff` handler wired in `initBoard` guards on the *closure-captured*
  `editorMode` state — `if (!editorMode) return;` — instead of the live `editorModeRef.current`.
  Note the sibling `change` handler was hardened to `editorModeRef.current`, but `dropOff`
  was not.
- **Fix (QA_REPORT §8 #4):** use `editorModeRef.current` inside `dropOff`. Risk if fixed: None.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect B4).
- **Guarding test:** `tests/bugs/state-move-instrumentation.spec.js` (instrumented
  `state.events.move`), `tests/bugs/dbg-undo-local.spec.js`.

### B5 — Firebase state update after unmount
- **Date:** 2026-07-10 (QA_REPORT §1 Bug 5)
- **Symptom:** React warning "can't perform a React state update on an unmounted component".
- **Root cause:** `syncRoomBoard` calls `setLastWrite` in its `.then` and `.catch` without an
  `isMounted` guard.
- **Fix (QA_REPORT §8 #5):** guard with an `isMounted` ref before calling `setState`.
  Risk if fixed: None.
- **Guarding test:** `tests/firebase.spec.js` (Phase 7 — room board updates / rapid moves / reset
  without console errors), `tests/bugs/undo-next-move-sync.spec.js`.

### B7 — Fixed 2800 ms AI movetime floor (by design, documented not a defect)
- **Date:** 2026-08-08 (documentation note; see `engine/UCI-PROTOCOL.md`)
- **Symptom:** The AI spends exactly `AI_TARGET_MOVE_MS` (2800 ms) at every level.
- **Root cause:** `AI_TARGET_MOVE_MS` is used as both the `go movetime` value in
  `requestBestMove` and a hard floor in `maybeMakeAiMove`.
- **Fix:** By design — fixed 2800 ms floor per `engine/UCI-PROTOCOL.md`. Documented, not a bug.
- **Guarding test:** `tests/stockfish.spec.js`.

### D5 — Status badge glow ring ignores the "Invite pending" state (cosmetic)
- **Date:** 2026-08-08 (found while extracting `StatusBadge`, refactor phase S1.3)
- **Symptom:** While an invite is pending, the chip reads `Invite pending` with an amber dot,
  but the dot's glow ring is red (the "disconnected" glow). If `paired` has already flipped
  true for the same room (participants ≥ 2 while `roomStatus` is still `"pending"`), the amber
  dot instead gets the green "paired" glow.
- **Root cause:** in `StatusBadge` (`src/components/play/StatusBadge.jsx`) the text colour and
  the dot `background` each use a 3-way ternary (`currentRoom && roomStatus === "pending"` →
  `paired && currentRoom` → else), but `boxShadow` uses only a 2-way ternary
  (`paired && currentRoom ? green : red`) with no pending branch.
- **Fix:** none applied. Cosmetic only; no state, listener or sync behavior involved.
  A fix would add the pending branch to the `boxShadow` ternary.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect D5).
  Phase S1.3 SSR-diffed all 80 `(currentRoom, roomStatus, paired)` combinations against the
  original inline JSX: byte-identical, quirk included. Do **not** fix during the Play refactor.
- **Guarding test:** none (no spec asserts badge colours; the phase S1.3 DOM-order oracle
  covers the default `Disconnected` state).

### D6 — Clock `Reset` restores the minutes input to 40, not the 10-minute default (cosmetic)
- **Date:** 2026-08-09 (found while extracting `ChessClockPanel`, refactor phase S1.4)
- **Symptom:** Pressing `Reset` in the Chess Clock panel clears `clockState`, so both times
  fall back to `formatClock(DEFAULT_CLOCK_MS)` = `10:00`, but the minutes input is set to
  `"40"`. The panel then shows `10:00` next to an input reading `40`; the next `Set` jumps
  the clock to `40:00` unless the user retypes the value.
- **Root cause:** the reset `onClick` arrow (now `onReset` in `play.jsx`, passed to
  `ChessClockPanel`) hardcodes `setClockMinutesInput("40")`, while the display fallback uses
  the module constant `DEFAULT_CLOCK_MS` derived from `DEFAULT_CLOCK_MINUTES = 10`. The two
  defaults were never reconciled.
- **Fix:** none applied. A fix would use `String(DEFAULT_CLOCK_MINUTES)` instead of `"40"`.
  Note this also changes what the session-persist payload stores, so it is not purely
  cosmetic to change.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect D6).
  The arrow was moved intact into the `onReset` prop; phase S1.4 confirmed the
  `Reset → 10:00 / input 40` sequence is byte-identical before and after extraction.
- **Guarding test:** none (no spec drives the clock panel).

### D7 — Clock `Start` is enabled but inert outside a room
- **Date:** 2026-08-09 (found while extracting `ChessClockPanel`, refactor phase S1.4)
- **Symptom:** In local (offline / no-room) play the `Set` button works — both clocks show the
  configured time — but pressing `Start` does nothing: the clock never ticks and the button
  never becomes disabled.
- **Root cause:** `handleClockStartPause` returns early on `if (!currentRoom || !user?.uid)`,
  and it is the only place that ever writes `status: "running"` into `clockState`. The
  clock-tick effect only runs while `clockState.status === "running"`, so a local clock can
  never run. The button's `disabled` expression does not include the no-room case, so it
  stays enabled.
- **Fix:** none applied. Either disable the button when `!currentRoom`, or add a local
  start path that sets `status: "running"` without Firebase.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect D7).
  `handleClockStartPause` stays in `play.jsx` and is passed as the `onStartPause` prop; the
  `disabled` expression moved with the markup unchanged.
- **Guarding test:** none (`tests/bugs/timer-sync.spec.js` covers the in-room clock only).

### D8 — `Board Size` label is not associated with the range input (accessibility)
- **Date:** 2026-08-09 (found while extracting `BoardSizeSlider`, refactor phase S1.5)
- **Symptom:** Clicking the `Board Size` text does not focus or activate the slider, and
  assistive technology announces the range input as unlabeled. The other Play inputs behave
  the same way or worse (the clock minutes input has only a `title`), so this is consistent
  with the page, not a visible regression.
- **Root cause:** in `src/components/play/BoardSizeSlider.jsx` (previously the inline JSX in
  `play.jsx`) the `<label>` carries neither an `htmlFor` nor a wrapped child, and the
  `<input type="range">` has no `id` or `aria-label`. The two are plain siblings inside
  `.board-wrapper`.
- **Fix:** none applied. A fix would add an `id` to the input plus a matching `htmlFor`, or
  wrap the input in the label. Both change the DOM, so neither is permitted during the
  refactor (the `.board-wrapper` child count is part of the Playwright selector contract in
  `tests/helpers.js`).
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect D8).
  Phase S1.5 SSR-diffed all 548 `boardSize` values (260–800 plus `0`, `1`, `259`, `801`,
  `420.5`, `-5`, `1000`) against the original inline JSX: byte-identical, quirk included.
  Do **not** fix during the Play refactor.
- **Guarding test:** none (no spec drives the board-size slider; the phase S1.5 DOM-order
  oracle covers its rendered markup at 420/700/260/800).

### D9 — `Undo` / `Redo` stay enabled but are inert after the game ends
- **Date:** 2026-08-09 (found while extracting `BoardControls`, refactor phase S1.6)
- **Symptom:** Once the game has ended (clock flag-fall, or a room whose
  `clockState.status === "ended"`), the `Undo` and `Redo` buttons in `.board-controls`
  still look clickable, but pressing either does nothing — no board change, no Firebase
  request, no feedback. The `Editor Mode` button inside the same settings popover *does*
  grey out in exactly that state, so the row is internally inconsistent.
- **Root cause:** `handleUndo` and `handleRedo` (`src/pages/play.jsx`) each open with
  `if (gameEndedRef.current) return;`, but the buttons' `disabled` expressions never mention
  `gameEnded`: `Undo` is `disabled={undoLocked}` only, and `Redo` has no `disabled` at all.
  `gameEnded` **is** wired to the sibling `Editor Mode` button (`disabled={gameEnded}`) and
  to the three clock buttons, so the omission is limited to Undo/Redo.
- **Fix:** none applied. A fix would widen the two `disabled` expressions to include
  `gameEnded` (e.g. `disabled={undoLocked || gameEnded}` / `disabled={gameEnded}`), matching
  the `Editor Mode` button. Note that after a game ends the move list becomes navigable
  (`handleNotationSelect` requires `gameEndedRef.current`), so replaying is the intended
  post-game affordance.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect D9).
  Both handlers stay in `play.jsx` and are passed as the `onUndo` / `onRedo` props; the
  `disabled`/`title` expressions moved with the markup unchanged. Phase S1.6 SSR-diffed all
  864 `(undoLocked, showSettings, showGuides, editorMode, gameEnded)` combinations against
  the original inline JSX: byte-identical, quirk included. Do **not** fix during the Play
  refactor.
- **Guarding test:** none (no spec reaches the `gameEnded` state on the board controls;
  `tests/play.spec.js` and `tests/flip-regression.spec.js` only drive `Reset`/`Flip` in the
  live state).

### D10 — Settings gear button is announced as `⚙`, not `Settings` (accessibility)
- **Date:** 2026-08-09 (found while extracting `BoardControls`, refactor phase S1.6)
- **Symptom:** The settings toggle shows a `Settings` tooltip on hover, but assistive
  technology announces it as the gear character (or nothing useful), because the tooltip is
  not its accessible name.
- **Root cause:** the button in `src/components/play/BoardControls.jsx` (previously the
  inline JSX in `play.jsx`) renders `{"\u2699"}` as its text content and carries
  `title="Settings"`. For a `button`, *name from content* wins over `title`, which is only
  the last-resort name source — so the accessible name is `⚙`. There is no `aria-label`.
- **Fix:** none applied. A fix would add `aria-label="Settings"` (keeping the glyph and the
  tooltip). That changes the DOM, which the `tests/helpers.js` selector contract forbids
  during the refactor.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D10). The button's text, `title` and prop order were relocated unchanged; the phase S1.6
  SSR matrix and DOM-order oracle both confirm byte-identical markup.
- **Guarding test:** none (no spec asserts accessible names; the phase S1.6 DOM-order oracle
  covers the button's rendered markup open and closed).

### D11 — Both editor `X` buttons are announced as `X`, not `Remove piece` (accessibility)
- **Date:** 2026-08-09 (found while extracting `EditorPaletteSet`, refactor phase S1.7)
- **Symptom:** The remove-piece button shows a `Remove piece` tooltip on hover, but assistive
  technology announces it as `X`. Worse, editor mode renders **two** of them — one per palette
  row — so the accessibility tree contains two indistinguishable `button "X"` entries, and any
  name-based locator (`getByRole("button", { name: "Remove piece" })`) matches neither.
- **Root cause:** the button in `src/components/play/EditorPaletteSet.jsx` (previously the
  inline JSX in `play.jsx`, twice) renders the literal text `X` and carries
  `title="Remove piece"`. For a `button`, *name from content* wins over `title` — the same
  root cause as D10. There is no `aria-label`. The twelve piece buttons are **not** affected:
  their only child is an empty `<piece>` element, so content contributes no name and `title`
  is used, giving `Place bP` … `Place wK` (verified with an aria snapshot in phase S1.7).
- **Fix:** none applied. A fix would add `aria-label="Remove piece"` (keeping the `X` glyph and
  the tooltip), and ideally distinguish the two rows. That changes the DOM, which the
  `tests/helpers.js` selector contract forbids during the refactor.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D11). The button's text, `title` and prop order were relocated unchanged; because both rows
  now render the same component, the duplication is expressed once instead of twice, but the
  emitted DOM is unchanged — the phase S1.7 SSR matrix and DOM-order oracle both confirm it.
- **Guarding test:** none (no spec asserts accessible names; the phase S1.7 DOM-order oracle
  covers both rows' rendered markup).

### D12 — Editor palette selection is CSS-only and can highlight two buttons at once
- **Date:** 2026-08-09 (found while extracting `EditorPaletteSet`, refactor phase S1.7)
- **Symptom:** The palette behaves like a radio group — exactly one piece is "armed" for
  click-to-place — but the selected button is indicated **only** by a CSS `active` class. No
  `aria-pressed`, `aria-checked`, `aria-label` or `role` is set on any of the 14 buttons, so
  assistive technology cannot tell which piece is selected. Additionally, selecting the
  remover marks **both** `X` buttons `active` simultaneously (one per row), while selecting a
  piece marks exactly one — so the visual selection count changes between one and two.
- **Root cause:** `editorPiece` is a single shared string for both rows and each button's
  class is `` `editor-piece … ${editorPiece === code ? "active" : ""}` ``. Both rows contain a
  button whose code is `"x"`, so both match. Nothing exposes the selection to the
  accessibility tree.
- **Fix:** none applied. A fix would add `aria-pressed={editorPiece === code}` (or a
  `radiogroup`/`radio` structure) to the buttons; the duplicate `X` highlight is arguably
  correct since both buttons denote the same selection. Both change the DOM, which the
  `tests/helpers.js` selector contract forbids during the refactor.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D12). The `active` class expression moved with the markup unchanged. Phase S1.7 SSR-diffed
  all 42 `(color, editorPiece)` combinations — the 12 codes plus `"x"`, `""`, `null`,
  `undefined`, `"zz"`, `"WP"`, `"X"`, `0`, `false` — against the original inline JSX:
  byte-identical, quirk included. The DOM-order oracle also confirms the two-`active` state
  after clicking `Remove piece`. Do **not** fix during the Play refactor.
- **Guarding test:** none (no spec drives the editor palettes; the phase S1.7 DOM-order oracle
  clicks all 13 buttons and records the resulting `active` set).

### D13 — The Positions `<select>` has no accessible name (accessibility)
- **Date:** 2026-08-09 (found while extracting `PositionsCard`, refactor phase S1.10)
- **Symptom:** Assistive technology announces the position dropdown as a bare `combobox` with
  no name. The visible `Positions` heading above it is not conveyed, so a screen-reader user
  hears only the currently selected option text.
- **Root cause:** the `<select>` in `src/components/play/PositionsCard.jsx` (previously the
  inline JSX in `play.jsx`) carries no `id`, `name`, `aria-label`, `aria-labelledby` or
  `title`, is not wrapped in a `<label>`, and has no `<label htmlFor>` pointing at it
  (`select.labels.length === 0`). The sibling `<h3>Positions</h3>` has no `id`, so it cannot
  be referenced. Same family as D8 (`Board Size` label not associated) and D10/D11
  (`title` is not an accessible name), but here there is no label element at all.
- **Fix:** none applied. A fix would add `aria-label="Positions"`, or give the `<h3>` an `id`
  and the `<select>` a matching `aria-labelledby`. Both change the DOM, which the
  `tests/helpers.js` selector contract forbids during the refactor — this `<select>` is the
  **first** one in the page and therefore the anchor for `select` `nth(2)`/`nth(3)`.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D13). Phase S1.10 SSR-diffed 70 `(positionsList, selectedPositionIndex)` combinations —
  the real `src/assets/positions.js`, empty/`null`/`undefined`/non-array/string lists, the
  `id` and `"Position"` label fallbacks, special characters and mixed entries, crossed with
  indices `-1`, `0`, `1`, `4`, `999`, `"0"`, `"-1"` — against the original inline JSX:
  byte-identical. The unnamed-combobox state was confirmed with an aria snapshot.
  Do **not** fix during the Play refactor.
- **Guarding test:** none (no spec asserts accessible names; the phase S1.10 DOM-order oracle
  covers the card's rendered markup and its `outerHTML` across eight interaction steps).

### D14 — The `-- Select position --` sentinel is inert and desynchronizes the dropdown
- **Date:** 2026-08-09 (found while extracting `PositionsCard`, refactor phase S1.10)
- **Symptom:** After loading a position, re-selecting `-- Select position --` changes the
  dropdown label back to the placeholder but leaves the loaded position on the board, in the
  FEN input and in the move list. The card then advertises "no position selected" while a
  non-default position is being played.
- **Root cause:** the `onChange` arrow (now the `onSelectPosition` prop, still declared in
  `play.jsx`) always runs `setSelectedPositionIndex(idx)` but guards the load with
  `if (idx >= 0) loadPosition(idx)`. The sentinel's value is `-1`, so the state — and hence
  the controlled `<select>` — updates while the four sources of truth are left untouched.
  Note the asymmetry with `Reset`, which *does* clear both (`resetPositionPlayState` sets
  `selectedPositionIndex` back to `-1` **and** restores `DEFAULT_FEN`).
- **Fix:** none applied. A fix would either restore `DEFAULT_FEN` when the sentinel is chosen
  or make the sentinel non-selectable once a position is loaded. Both are behavioral changes
  and are out of scope for the refactor.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D14). The arrow was moved intact into the `onSelectPosition` prop and is handed straight to
  the `<select>`'s `onChange`. The phase S1.10 DOM-order oracle captured the sequence
  *position 0 → position 3 → sentinel* before and after extraction: in both runs the FEN
  input stayed at `8/7B/8/3k4/8/B7/8/4K3 w - - 0 1` while the dropdown fell back to the
  placeholder — identical, quirk included.
- **Guarding test:** none (no spec drives the Positions dropdown; the phase S1.10 DOM-order
  oracle records the sentinel step explicitly).

### D15 — Online-player checkboxes have no accessible name and no clickable label
- **Date:** 2026-08-09 (found while extracting `PlayOnlineCard`, refactor phase S1.11)
- **Symptom:** In the `Play Online` card, each online player is a bare checkbox followed by a
  plain text node. Clicking the player's name does **nothing** — only the ~13 px checkbox
  itself toggles the selection. Assistive technology announces N indistinguishable `checkbox`
  controls with no name, and the player names arrive as loose text siblings, so there is no
  way to tell which box belongs to which player.
- **Root cause:** the per-player row in `src/components/play/PlayOnlineCard.jsx` (previously
  the inline JSX in `play.jsx`) renders
  `<input type="checkbox" …/><span>{emailToName(u.email)}</span>` inside a plain `<div>`. The
  `<input>` has no `id`, `name`, `aria-label`, `aria-labelledby` or `title`; the `<span>` is
  not a `<label>` and there is no `htmlFor`, and the input is not wrapped in a `<label>`
  (`input.labels.length === 0` for every row). Same family as D8/D13 (no label association)
  and D10/D11 (`title` is not an accessible name), but here the visible name text exists and
  is simply not wired to the control.
- **Fix:** none applied. A fix would wrap each row in a `<label>` or add
  `id` + `<label htmlFor>` / `aria-label`. Both change the DOM, which the `tests/helpers.js`
  selector contract forbids during the refactor.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D15). Phase S1.11 SSR-diffed 3024 prop combinations (`onlineUsers` × `selectedPlayers` ×
  `playOnlineMode` × `liveGames` × `incomingChallenges`) against the original inline JSX:
  byte-identical. Observed directly in the phase S1.11 gate — an aria snapshot returned
  `- checkbox` / `- text: arjun` / `- checkbox` / `- text: shreya`, every row reported
  `labels: 0` with no `aria-label`/`id`, clicking the name text left `[false,false]`
  unchanged, and only clicking the box produced `[true,false]`.
  Do **not** fix during the Play refactor.
- **Guarding test:** none (no spec drives the online-players list; the phase S1.11 DOM-order
  oracle captures the card's full `outerHTML` across nine interaction steps).

### D16 — Neither AI `<select>` has an accessible name (accessibility)
- **Date:** 2026-08-09 (found while extracting `AiCard`, refactor phase S1.12)
- **Symptom:** In the `Play with AI` card, the colour dropdown and the level dropdown are both
  announced as a bare `combobox`. Nothing in the accessible name tells the user which one picks
  the side and which one picks the engine strength; sighted users infer it only from the
  option text (`White`/`Black` vs `Level 0`…`Level 20`) and the position of the controls.
- **Root cause:** both `<select>`s in `src/components/play/AiCard.jsx` (previously the inline
  `.card-row` JSX in `play.jsx`) carry no `id`, `name`, `aria-label`, `aria-labelledby` or
  `title`, and neither is wrapped in nor referenced by a `<label>` (`labels.length === 0` for
  both). The sibling `<h3>Play with AI</h3>` has no `id`, so it does not name them either.
  Same family as D8/D13/D15 (no label association).
- **Fix:** none applied. A fix adds an `aria-label` or `id` + `<label htmlFor>`, which changes
  the DOM — forbidden by the `tests/helpers.js` selector contract during the refactor.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D16). Phase S1.12 SSR-diffed 2880 prop combinations against the original inline JSX:
  byte-identical. Observed directly in the phase S1.12 gate — the aria snapshot of the card
  returned `- heading "Play with AI" [level=3]`, then `- combobox:` with `option "White"
  [selected]` / `option "Black"`, then a second `- combobox:` with `option "Level 0"` …
  `option "Level 20" [selected]`, and the DOM probe reported `labels: 0`, `id: null`,
  `aria-label: null`, `title: null` for both. Do **not** fix during the Play refactor.
- **Guarding test:** indirectly `tests/helpers.js` — because these two controls have no
  accessible name, the whole Playwright suite must address them positionally as `select`
  `nth(2)` (colour) and `nth(3)` (level). That positional contract is exactly why every Stage-1
  extraction has to preserve element order.

### D17 — `Live Chat` button is enabled but inert outside a room (and silent when signed out)
- **Date:** 2026-08-09 (found while extracting `AiCard`, refactor phase S1.12)
- **Symptom:** The `Live Chat` button in the `Play with AI` card is always clickable, even when
  the user is in no room — and the same card renders the hint `Join Play Online room to enable
  real-time voice.` directly beneath it. Signed out, clicking the button does literally
  nothing: no call, no alert, no state change, no console output.
- **Root cause:** `startRoomVoiceCall` in `src/pages/play.jsx` early-returns on `!user?.uid`
  **with no feedback at all**, and on `!currentRoom` with an `alert`. The button in
  `src/components/play/AiCard.jsx` (previously the inline JSX in `play.jsx`) has no `disabled`
  expression of any kind, so the UI advertises an action the handler refuses. Same family as
  D7 (clock `Start` is enabled but `handleClockStartPause` early-returns outside a room) and
  D9 (`Undo`/`Redo` stay enabled after the game ends).
- **Fix:** none applied. A fix would add `disabled={!currentRoom}` (or surface the guard) —
  a DOM change, and a behavior change, both out of scope for the refactor.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D17). The handler is unchanged and is passed straight through as `onStartVoice`. Observed
  directly in the phase S1.12 gate with no signed-in user (the identity pill read
  `No email found`): the button reported `disabled === false`, and clicking it produced zero
  dialogs and no DOM change across the oracle snapshot. Do **not** fix during the Play
  refactor.
- **Guarding test:** none (no spec exercises the voice controls; the phase S1.12 DOM-order
  oracle captures the card's full `outerHTML` — including the Live Chat block — across nine
  interaction steps, one of which clicks this button).

### D18 — The `winner-pop` celebration glyph renders the literal text `????`
- **Date:** 2026-08-09 (found while extracting `TimeOverModal`, refactor phase S1.14)
- **Symptom:** When the clock flags, the `TIME OVER` modal shows the winning side's cell with
  an animated element that reads `????` instead of a celebration emoji. `.play-page
  .winner-pop` (`src/pages/styles/play.css`) gives it `animation: winnerPop 0.9s ease-in-out
  infinite` plus a white `drop-shadow`, so four question marks bounce beside the word
  `Winner`. Screen readers announce the four characters as part of the dialog text (confirmed
  by aria snapshot: `text: TIME OVER White Lost Black Winner ???? Board locked until Reset.`).
- **Root cause:** the JSX text node is literally four ASCII question marks — verified by
  dumping the code points of both source lines: `…winner-pop">` is followed by `63,63,63,63`
  (`U+003F ×4`), not a surrogate pair. It is mojibake: the emoji was lost in an encoding
  round-trip when the block was first written (`git log -S "winner-pop"` → commit `40f0f07`,
  "Phase 1 - Extract Tooltip"), long before the Play refactor started. Both occurrences (the
  black-wins cell and the white-wins cell) are affected.
- **Fix:** none applied. A fix restores the intended emoji (or removes the element). That is a
  visible text change, so it is out of scope for a structural refactor.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D18). Phase S1.14 relocated the two text nodes byte-for-byte and proved it twice: the SSR
  prop matrix (56 `(activeColor, clockState-shape)` combinations) and a real client-render
  comparison in Chromium both returned markup identical to the original inline JSX, `????`
  included. Do **not** fix during the Play refactor.
- **Guarding test:** none (no spec reaches flag-fall; the phase S1.14 interactive oracle
  asserts the literal `winner-pop">????<` string in the rendered markup).

### D19 — The `TIME OVER` modal is not a dialog: no role, no name, no focus handling, no Escape
- **Date:** 2026-08-09 (found while extracting `TimeOverModal`, refactor phase S1.14)
- **Symptom:** The flag-fall modal visually blocks the page (fixed backdrop at z-index 9996)
  but behaves like ordinary page content for keyboard and assistive-technology users: nothing
  announces that a dialog opened, focus is not moved into it, `Tab` walks straight back out to
  the page behind the backdrop, and `Escape` does not close it. The only two ways to dismiss
  it are a mouse click on the backdrop or on the `OK` button.
- **Root cause:** neither the backdrop `<div>` nor the card `<div>` in
  `src/components/play/TimeOverModal.jsx` (previously the inline JSX in `play.jsx`) carries
  `role="dialog"`, `aria-modal`, `aria-label`, `aria-labelledby` or `tabindex`, and the
  component registers no `keydown` handler — dismissal is wired only to the backdrop's
  `onClick` and the button's `onClick`. The `TIME OVER` heading is a plain styled `<div>`, not
  a heading element, so it cannot even be referenced as a name. Same family as
  D10/D11/D13/D15/D16 (missing accessible names), extended to dialog semantics.
- **Fix:** none applied. A fix adds `role="dialog"` + `aria-modal="true"` + a name, an initial
  focus target and an Escape handler. All of those change the DOM and/or add behavior, both
  forbidden during the refactor (the `tests/helpers.js` selector contract and the Global
  Behavior Preservation Rule).
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D19). Observed directly in the phase S1.14 interactive oracle, which mounts the component
  with `react-dom/client` in Chromium: `role`, `aria-modal`, `aria-label`, `aria-labelledby`
  and `tabindex` all `null`; `document.activeElement` still `BODY` after mount; the aria
  snapshot collapses the whole dialog to `- text: TIME OVER White Lost Black Winner ????
  Board locked until Reset.` plus `- button "OK"`; pressing `Escape` fired zero callbacks and
  left the modal mounted; and two `Tab` presses from a control outside the modal moved focus
  through `OK` and then back out of the dialog (no trap). The same probe confirms the
  click-outside guard still works: a click on the card fires nothing, the backdrop and `OK`
  each fire exactly once. Do **not** fix during the Play refactor.
- **Guarding test:** none (no spec reaches flag-fall).

### D20 — Clicking the backdrop of the incoming invite DECLINES it (destructive click-outside)
- **Date:** 2026-08-09 (found while extracting `IncomingChallengeModal`, refactor phase S1.16)
- **Symptom:** While a `Play Online Invite` prompt is open (z-index 9997), a click anywhere on
  the dimmed area outside the dialog does not merely dismiss the prompt — it runs the full
  reject path: the challenge is written back as `rejected` (or `expired`) under
  `challenges/{uid}/{challengeId}` and, when the challenge carries a `roomId`, the room is
  transitioned out of `pending`. There is no confirmation step and no undo, so a stray click
  next to the dialog permanently refuses the invitation. Every other Play modal treats a
  backdrop click as a cancel: `TimeOverModal`'s backdrop only clears local `clockState`
  (`BUG-HISTORY` D19 context) and `InviteSetupModal`'s backdrop runs the non-destructive
  `closeInviteSetup`.
- **Root cause:** the backdrop `<div>` and the `Reject` button are wired to the very same
  reference, `handleRejectChallengePrompt` (`play.jsx`), which calls
  `setPendingChallengePrompt(null)` and then `await declineChallenge(challengeId)`;
  `declineChallenge` performs the `set(challenges/{uid}/{id}, {…status})` write and the
  `transitionRoomStatus(roomId, ["pending"], …)` follow-up. The dialog has no separate
  "dismiss without answering" path.
- **Fix:** none applied. A fix means either giving the backdrop its own non-destructive
  handler or removing the backdrop handler entirely — both are behavior changes, forbidden by
  the Global Behavior Preservation Rule (`.kilo/plans/play-refactor-plan.md` §0).
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D20). Phase S1.16 passed the single `onReject` prop to **both** the backdrop and the
  `Reject` button precisely to reproduce the shared reference. The phase S1.16 interactive
  oracle (both variants mounted with `react-dom/client` in Chromium, per case) recorded the
  identical click matrix on each: card click → 0 callbacks (the `stopPropagation` guard),
  `Approve` → 1 approve, `Reject` → 1 reject, **backdrop → 1 reject**. Do **not** fix during
  the Play refactor.
- **Guarding test:** none (no spec opens the incoming-invite prompt; the phase S1.16
  interactive oracle asserts the click matrix above for all five prop cases).

### D21 — The incoming invite modal is not a dialog: no role, no name, no focus handling, no Escape
- **Date:** 2026-08-09 (found while extracting `IncomingChallengeModal`, refactor phase S1.16)
- **Symptom:** The invite prompt visually blocks the page (fixed backdrop at z-index 9997) but
  behaves like ordinary page content for keyboard and assistive-technology users: nothing
  announces that a dialog opened, focus is not moved into it, and `Escape` does not close it.
  The only ways to answer or dismiss it are mouse clicks on `Approve`, on `Reject`, or on the
  backdrop (which declines — see D20).
- **Root cause:** neither the backdrop `<div>` nor the card `<div>` in
  `src/components/play/IncomingChallengeModal.jsx` (previously the inline JSX in `play.jsx`)
  carries `role="dialog"`, `aria-modal`, `aria-label`, `aria-labelledby` or `tabindex`, no
  `keydown` handler exists, and the `Play Online Invite` header and the
  `… invited you to a game` line are styled `<div>`s rather than heading elements, so there is
  nothing to reference as an accessible name. Same family as D10/D11/D13/D15/D16 (missing
  accessible names) and identical in shape to D19 (the `TIME OVER` dialog).
- **Fix:** none applied. A fix adds `role="dialog"` + `aria-modal="true"` + a name, an initial
  focus target and an Escape handler — all DOM and/or behavior changes, forbidden during the
  refactor (`tests/helpers.js` selector contract + Global Behavior Preservation Rule).
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D21). Observed directly in the phase S1.16 interactive oracle: `role`, `aria-modal`,
  `aria-label`, `aria-labelledby` and `tabindex` all `null` on both the backdrop and the card,
  0 heading elements, `document.activeElement` still `BODY` after mount, pressing `Escape`
  fired zero callbacks and left the modal mounted, and the aria snapshot collapses the dialog
  to one loose text run plus `- strong: White` / `- strong: 5 minutes` and
  `- button "Approve"` / `- button "Reject"`. Do **not** fix during the Play refactor.
- **Guarding test:** none (no spec opens the incoming-invite prompt).

### D22 — Clicking the backdrop of the `Action Approval` prompt REJECTS the request (destructive click-outside)
- **Date:** 2026-08-09 (found while extracting `ActionApprovalModal`, refactor phase S1.17)
- **Symptom:** While an Undo/Redo `Action Approval` prompt is open (z-index 9998), a click
  anywhere on the dimmed area outside the dialog does not merely dismiss the prompt — for an
  `undo` request it runs the full reject path, writing the rejection to the room under
  `rooms/{roomId}/requests/undo` and cancelling the opponent's pending undo. There is no
  confirmation step and no undo, so a stray click next to the dialog permanently refuses the
  request. Every other Play modal except the incoming invite treats a backdrop click as a
  cancel: `TimeOverModal`'s backdrop only clears local `clockState` and `InviteSetupModal`'s
  backdrop runs the non-destructive `closeInviteSetup`.
- **Root cause:** the backdrop `<div>` and the `Reject` button are wired to the very same
  reference, `handleRejectPendingAction` (`play.jsx`), which calls
  `setPendingActionPrompt(null)` and then `await rejectAction(prompt.roomId, prompt.type,
  user?.uid)`. The dialog has no separate "dismiss without answering" path. Identical in shape
  to D20 (the incoming-invite backdrop declines).
- **Extra asymmetry:** `handleRejectPendingAction` early-returns with
  `if (prompt.type !== "undo") return;` *after* clearing the prompt, so the very same backdrop
  click is **destructive for `undo`** (Firebase write) and **purely local for `redo`** (prompt
  dismissed, request left pending on the server). The two prompt types are visually identical,
  so nothing tells the user which of the two behaviours a backdrop click will produce.
- **Fix:** none applied. A fix means either giving the backdrop its own non-destructive
  handler or removing the backdrop handler entirely — both are behavior changes, forbidden by
  the Global Behavior Preservation Rule (`.kilo/plans/play-refactor-plan.md` §0).
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D22). Phase S1.17 passed the single `onReject` prop to **both** the backdrop and the
  `Reject` button precisely to reproduce the shared reference. The phase S1.17 interactive
  oracle (both variants mounted with `react-dom/client` in Chromium, per case) recorded the
  identical click matrix on each: card click → 0 callbacks (the `stopPropagation` guard),
  `Approve` → 1 approve, `Reject` → 1 reject, **backdrop → 1 reject**. Do **not** fix during
  the Play refactor.
- **Guarding test:** none (no spec opens the approval prompt; the phase S1.17 interactive
  oracle asserts the click matrix above for all five prop cases).

### D23 — The `Action Approval` modal is not a dialog: no role, no name, no focus handling, no Escape
- **Date:** 2026-08-09 (found while extracting `ActionApprovalModal`, refactor phase S1.17)
- **Symptom:** The approval prompt visually blocks the page (fixed backdrop at z-index 9998)
  but behaves like ordinary page content for keyboard and assistive-technology users: nothing
  announces that a dialog opened, focus is not moved into it, and `Escape` does not close it.
  The only ways to answer or dismiss it are mouse clicks on `Approve`, on `Reject`, or on the
  backdrop (which rejects — see D22).
- **Root cause:** neither the backdrop `<div>` nor the card `<div>` in
  `src/components/play/ActionApprovalModal.jsx` (previously the inline JSX in `play.jsx`)
  carries `role="dialog"`, `aria-modal`, `aria-label`, `aria-labelledby` or `tabindex`, no
  `keydown` handler exists, and the `Action Approval` header and the `… requested UNDO` line
  are styled `<div>`s rather than heading elements, so there is nothing to reference as an
  accessible name. Same family as D10/D11/D13/D15/D16 (missing accessible names) and
  identical in shape to D19 (`TIME OVER`) and D21 (incoming invite). It matters most here:
  this dialog is the only gate on a destructive, room-wide action, and the keyboard-reachable
  dismissal path (D22's backdrop) is the destructive one.
- **Fix:** none applied. A fix adds `role="dialog"` + `aria-modal="true"` + a name, an initial
  focus target and an Escape handler — all DOM and/or behavior changes, forbidden during the
  refactor (`tests/helpers.js` selector contract + Global Behavior Preservation Rule).
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D23). Observed directly in the phase S1.17 interactive oracle: `role`, `aria-modal`,
  `aria-label`, `aria-labelledby` and `tabindex` all `null` on both the backdrop and the card,
  0 heading elements, `document.activeElement` still `BODY` after mount, pressing `Escape`
  fired zero callbacks and left the modal mounted, and the aria snapshot collapses the dialog
  to `- text: Action Approval shreya requested REDO Approve to apply this action for all
  participants.` plus `- button "Approve"` / `- button "Reject"`. Do **not** fix during the
  Play refactor.
- **Guarding test:** none (no spec opens the approval prompt).

### D24 — The promotion picker is not a dialog: no role, no name, no focus handling, no Escape
- **Date:** 2026-08-09 (found while extracting `PromotionModal`, refactor phase S1.18)
- **Symptom:** The `Choose Promotion` picker visually blocks the page (fixed backdrop at
  z-index 9999, the topmost Play modal) but behaves like ordinary page content for keyboard
  and assistive-technology users: nothing announces that a dialog opened, focus is not moved
  into it, and `Escape` does not close it. The only ways to answer or dismiss it are mouse
  clicks on one of the four piece buttons or on the backdrop (which abandons the move — see
  D25). This one blocks the game while it is open: until it is answered the move is neither
  applied nor cancelled.
- **Root cause:** neither the backdrop `<div>` nor the card `<div>` in
  `src/components/play/PromotionModal.jsx` (previously the inline JSX in `play.jsx`) carries
  `role="dialog"`, `aria-modal`, `aria-label`, `aria-labelledby` or `tabindex`, no `keydown`
  handler exists, and the `Choose Promotion` line is a styled `<div>` rather than a heading
  element, so there is nothing to reference as an accessible name. Same family as
  D10/D11/D13/D15/D16 (missing accessible names) and identical in shape to D19 (`TIME OVER`),
  D21 (incoming invite) and D23 (`Action Approval`) — all five Play modals share it.
- **Fix:** none applied. A fix adds `role="dialog"` + `aria-modal="true"` + a name, an initial
  focus target and an Escape handler — all DOM and/or behavior changes, forbidden during the
  refactor (`tests/helpers.js` selector contract + Global Behavior Preservation Rule).
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D24). Observed directly in the phase S1.18 interactive oracle, which mounts both variants
  with `react-dom/client` in Chromium: `role`, `aria-modal`, `aria-label`, `aria-labelledby`
  and `tabindex` all `null` on both the backdrop and the card, 0 heading elements,
  `document.activeElement` still `BODY` after mount, pressing `Escape` fired zero callbacks
  and left the picker mounted, and the aria snapshot collapses the dialog to
  `- text: Choose Promotion` plus `- button "Queen"` / `"Rook"` / `"Bishop"` / `"Knight"`.
  Do **not** fix during the Play refactor.
- **Guarding test:** none (no spec promotes a pawn; the phase S1.18 runtime oracle drives a
  real a7–a8 promotion three times and captures the picker's full `outerHTML`).

### D26 — `promotionRequest.color` is computed and stored but never read (dead state)
- **Date:** 2026-08-09 (found while extracting `PromotionModal`, refactor phase S1.18)
- **Symptom:** None visible — but the promotion picker gives no indication of *which side* is
  promoting: it renders four text buttons (`Queen`, `Rook`, `Bishop`, `Knight`) with no piece
  glyph and no colour, even though the information needed to show it is already in state.
- **Root cause:** `handlePlayerMove` stores
  `setPromotionRequest({ orig, dest, color: chess.turn() === "w" ? "white" : "black" })`, but
  `color` has no readers anywhere in the codebase. The only reads of `promotionRequest` in
  `src/pages/play.jsx` are `.orig`/`.dest` inside the button handler and three truthiness
  checks (`maybeMakeAiMove`'s `if (promotionRequest) return;` guard and the two AI effect
  dependency lists). Same family as D4 (dead code: `getDestsBothTurns`, `aiProcessedSeqRef`,
  unused imports). Note `src/pages/tactics.jsx` has its own, separate promotion state.
- **Fix:** none applied. A fix either deletes the field or uses it (e.g. rendering coloured
  piece glyphs). Deleting it changes the persisted state shape; using it changes the DOM —
  both out of scope for a structural refactor.
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D26). The field is still written by `handlePlayerMove`, and **no** field of
  `promotionRequest` is passed into `PromotionModal` — the component takes only its two
  callbacks — precisely because the markup reads none. The phase S1.18 SSR matrix proves it:
  13 different `promotionRequest` shapes (including `{}`, all-`null` and all-`undefined`
  fields) render byte-identical markup, so no field could have leaked into the DOM.
- **Guarding test:** none (dead state; nothing observable).

### D25 — Dismissing the promotion picker leaves the board showing a pawn on the 8th rank
- **Date:** 2026-08-09 (found while extracting `PromotionModal`, refactor phase S1.18)
- **Symptom:** Start a promotion (drag a pawn to the last rank), then dismiss the picker by
  clicking the backdrop. The move is correctly *not* applied — the move list stays empty, the
  FEN input is unchanged and nothing is written to Firebase — but the board keeps rendering
  the pawn **on the promotion square**, an impossible position. The board and chess.js stay
  out of sync until something calls `updateGround()` again (Flip, Undo, Reset, a room/admin
  push, or the AI poll), at which point the pawn silently snaps back one square.
- **Root cause:** Chessground moves the piece in its own state *before* it fires
  `events.move`, so by the time `handlePlayerMove` runs and takes its
  `if (needsPromotion) { setPromotionRequest(...); return; }` early-return, the pawn is
  already drawn on the destination square. The picker's backdrop handler is
  `() => setPromotionRequest(null)` — it clears the request and nothing else. Unlike the
  piece buttons (which call `applyMove`, and `applyMove` always ends with `updateGround()`),
  the dismissal path never re-renders the board from `chessRef`, so Chessground's optimistic
  move is left standing. This is the 4-sources-of-truth reconciliation gap described in
  `ARCHITECTURE.md`, reached through the one path that deliberately does nothing.
- **Fix:** none applied. A fix calls `updateGround()` (or restores the piece) when the
  promotion request is cleared. That is a behavior change, forbidden by the Global Behavior
  Preservation Rule (`.kilo/plans/play-refactor-plan.md` §0).
- **Refactor status:** preserved verbatim (`.kilo/plans/play-refactor-plan.md` §24, defect
  D25). The backdrop's arrow is passed as `onDismiss` and is kept **distinct** from
  `onSelectPiece` (which applies the move first), exactly as the two separate arrows were in
  the inline JSX. Observed directly in the phase S1.18 runtime oracle **on the pre-phase
  code** and reproduced byte-identically after: with `7k/P7/8/8/8/8/8/K7 w - - 0 1` loaded,
  the pawn renders at `transform: translate(0px, 52px)` (a7); after dragging a7→a8 the picker
  opens and the pawn is already at `translate(0px, 0px)` (a8); after the backdrop click the
  picker is gone, the move list is still empty — and the pawn is **still** at
  `translate(0px, 0px)`; one `Flip` (which calls `updateGround`) moves it back to a7
  (`translate(364px, 312px)` in black orientation), and flipping back shows
  `translate(0px, 52px)`. Do **not** fix during the Play refactor.
- **Guarding test:** none (no spec promotes a pawn).

### D27 — Online promotion is silently forced to a queen (the picker never opens in a room)
- **Date:** 2026-08-09 (found while extracting `PromotionModal`, refactor phase S1.18)
- **Symptom:** In local play, promoting a pawn opens the `Choose Promotion` picker and
  under-promotion works (verified in phase S1.18: `a8=N` appears in the move list). In a
  Play Online room the picker never appears and the pawn always becomes a queen, with no
  message and no way to choose.
- **Root cause:** `handlePlayerMove` (`src/pages/play.jsx`) takes the room branch —
  `const activeRoom = currentRoomRef.current; if (activeRoom) { … syncRoomMove(orig, dest,
  "q"); return; }` — **before** it computes `needsPromotion`, so the promotion check is
  unreachable while a room is active. The `"q"` handed to `syncRoomMove` is the value it
  forwards as `applyRoomMove(roomId, { from, to, promotion }, …)`, so the queen is what gets
  written to `rooms/{id}/board`.
- **Fix:** none applied. A fix moves the promotion detection above the room branch and feeds
  the chosen piece into `syncRoomMove`. That is a behavior change (and a room-protocol
  change), forbidden by the Global Behavior Preservation Rule.
- **Refactor status:** untouched by phase S1.18 — no line of `handlePlayerMove` or
  `syncRoomMove` was changed; only the picker's markup moved. **Evidence level:**
  source-traced only (the code path above), *not* runtime-reproduced, because it needs two
  live room clients; the local counter-example (`a8=N`) *was* reproduced. Recorded in
  `.kilo/plans/play-refactor-plan.md` §24 as defect D27.
- **Guarding test:** none (no spec plays an online promotion).

### D28 — A player's name is cached on first resolution and never refreshed for that room
- **Date:** 2026-08-10 (found while auditing the call sites of `getPlayerDisplayName`, refactor
  phase C6)
- **Symptom:** In a Play Online room, an Undo/Redo `Action Approval` prompt can read
  `<raw firebase uid> requested UNDO` instead of the opponent's name — and once it does, every
  later prompt from that opponent shows the same raw uid for the rest of the room session.
  Leaving and re-entering a room fixes it; re-rendering, the profile finishing loading, or a
  participant list update do not.
- **Root cause:** `resolvePlayerDisplayName` (`src/pages/play.jsx`) is memoised by
  `requesterNameCacheRef` (a `useRef(new Map())`): it returns `cache.get(uid)` on any hit and
  only ever `cache.set(uid, name)` — there is no TTL, no invalidation and no re-resolution.
  Its lookup chain is `roomParticipants` → `profilesMap` → `get(profiles/{uid}/email)` →
  `get(presence/{uid}/email)` → `getPlayerDisplayName(uid, roomParticipants, profilesMap)`, and
  **every** one of those can miss early in a room's life, because the `reqR` room-requests
  listener (which triggers `maybePromptApproval` → `resolvePlayerDisplayName`) is not ordered
  after the `profiles` listener. When they all miss, both the inline fallback and
  `getPlayerDisplayName` bottom out at the raw `uid`, and that raw uid is what gets cached.
  The only writer that clears the map is the `currentRoom` reset effect
  (`requesterNameCacheRef.current.clear()`), which is why the staleness is scoped to one room.
- **Fix:** none applied. A fix would either skip caching a result that equals the raw uid, or
  invalidate the entry when `profilesMap` / `roomParticipants` change. Both change what the
  prompt renders and when Firebase is re-read — a behavior change, forbidden by the Global
  Behavior Preservation Rule.
- **Refactor status:** untouched by phase C6 — `resolvePlayerDisplayName`, the cache, the
  `reqR` listener and the `currentRoom` clear are all unchanged; only the fallback helper
  `getPlayerDisplayName` moved to `src/utils/playFormat.js`, and it returns identical values
  (607-case behavior oracle vs the pre-phase source, 0 fails). **Evidence level:**
  source-traced only, *not* runtime-reproduced — it needs two live room clients plus a
  `profiles` read that resolves after the first `requests/undo` snapshot. Recorded in
  `.kilo/plans/play-refactor-plan.md` §24 as defect D28.
- **Guarding test:** none.

### D29 — `getRoomMovePermission` returns a `configured` flag that nothing reads
- **Date:** 2026-08-10 (found while auditing the call sites of `getRoomMovePermission`,
  refactor phase C7)
- **Symptom:** No user-visible symptom. The room move gate advertises a three-field contract,
  `{ allowed, configured, color }`, but only two of the three fields are ever consumed, so a
  reader of the code (or a future hook that trusts the shape) is told a room's "configured"
  state is available when in practice it is write-only.
- **Root cause:** `configured` is computed on **all six** return paths of
  `getRoomMovePermission` (`src/utils/playRoomPerm.js` since C7; the component scope of
  `src/pages/play.jsx` before that) — `!!config?.locked` on the last three, a hard-coded
  `false` on the three early returns — but a repo-wide search finds no reader: `updateGround`
  destructures nothing and uses `roomPermission.allowed` and `roomPermission.color`;
  `handlePlayerMove` and `syncRoomMove` use `getRoomMovePermission().allowed`. Nothing in
  `src/`, and nothing in `tests/`, touches `.configured`.
  Worth noting if a reader is ever added: the flag is **not** a faithful "is this room
  configured" signal. The three early returns hard-code `configured: false`, so a locked
  `gameConfig` still reports `false` while the config is loading
  (`!roomGameConfigLoadedRef.current`), while `roomStatus !== "active"`, while the user is a
  spectator or not yet a participant, and whenever there is no room at all.
- **Fix:** none applied. Deleting the field is a public-shape change to the gate's return
  value, and "fixing" the three early returns to report the real locked state would change the
  contract for any future reader — both are behavior changes, forbidden by the Global Behavior
  Preservation Rule while the refactor is active.
- **Refactor status:** relocated verbatim in phase C7 — all six `return` statements moved
  byte-for-byte with the rest of the body (29-line text oracle, 0 diffs), and both behavior
  oracles compare the **whole** returned object (`JSON.stringify` of `{ allowed, configured,
  color }`), so the dead field is proven identical too: 28,000 Node matrix cases + 8 call-time
  ref-mutation cases + 5,184 served-module cases in Chromium, 0 fails. **Evidence level:**
  source-traced and statically proven (repo-wide search for `.configured` and `roomPermission`
  returns only the definition sites). Same family as D26 (`promotionRequest.color` is written
  but never read) and D4 (dead code kept verbatim). Recorded in
  `.kilo/plans/play-refactor-plan.md` §24 as defect D29.
- **Guarding test:** none.

| Race Condition | Status | Maps to |
|---|---|---|
| Worker survives unmount | Confirmed | B1 |
| Double Chessground init in StrictMode | Confirmed (dev) | B3 |
| Firebase state update after unmount | Confirmed | B5 |
| Editor mode stale closure | Confirmed | B4 |

## Possible / Unproven (QA_REPORT §2)
### P1 — AI move scheduling + polling overlap
- **Location:** `triggerAiMoveSoon` (`setTimeout(..., 0)`) plus the 350 ms `setInterval` AI poll
  effect. The `aiThinkingRef` guard is set **synchronously** at the start of `maybeMakeAiMove`,
  so the overlap window is effectively closed.
- **Status:** Possible, not proven.

### P3 — Clock end detection race
- **Location:** the clock-tick effect updates `whiteTimeMs`/`blackTimeMs`; both reaching zero in
  the same tick could write two `clockResult` transactions.
- **Status:** Possible, not proven.
- **Guarding test:** `tests/bugs/timer-sync.spec.js` (Scenarios 1–6, incl. drift ≤ 100 ms).

> These are documented as known/historical. Do not "fix" by editing docs — verify against
> current code before changing behavior. While the Play refactor is active, every entry above
> is **preserved, not fixed** (see `.kilo/plans/play-refactor-plan.md` §0 and §24).

## Related Documents
- README.md
- DEBUG-GUIDE.md
- CHANGE-IMPACT.md
- ../ARCHITECTURE.md
- ../INDEX.md
- ../../tests/bugs/undo-next-move-sync.spec.js
- ../../tests/worker.spec.js
