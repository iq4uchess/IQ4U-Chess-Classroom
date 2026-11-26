import { useEffect } from "react";
import { parseCsv, findColumnIndex } from "../../components/tactics/puzzleUtils.js";
import { LICHESS_KEY } from "../../constants/tacticsConstants.js";

// Tactics page — E13: load, parse and filter the selected puzzle CSV (effect-owning).
// Extracted verbatim from src/pages/tactics.jsx (phase K8 of
// .kilo/plans/tactics-refactor-plan.md, §10/§12), the eighth Stage-4 phase. By far the largest
// single effect on the page (~115 lines). Not flagged in the §21 risk table, but it is the widest
// state writer: it resets the entire queue/puzzle surface synchronously and then repopulates it
// asynchronously.
//
// OWNS (effect, §10):
//   E13 — CSV load → `parseCsv` → theme extraction (lichess only) → theme filter (lichess only)
//         → row mapping → `setPuzzles` → auto rating floor. Deps `[selectedSet, selectedTheme]`.
//         Cleanup: `cancelled = true`.
//
// EFFECT-SLOT CONTRACT (§12, the load-bearing invariant): called from the orchestrator at slot 8
// — "after queue state — 2nd" — i.e. immediately after `useTacticsUnmountCleanup` (K7, E12) and
// before the admin board listener (E14, still inline until K9). E13 therefore remains the 13th
// effect of the 22-effect sequence, with the same dependency array and the same cleanup.
//
// TWO-PHASE BEHAVIOR (why the synchronous prologue matters): before awaiting the loader, the
// effect synchronously clears `puzzles`, `queue`, `queueIndex`, `currentPuzzle`, `currentMoves`
// and `moveIndex` (both state AND the matching refs), and cancels the pending auto-move timer.
// Only then does it kick off the async parse. This ordering is what prevents a stale puzzle from
// remaining playable while a new set loads, and it is preserved exactly. It also means every set
// change tears down the active puzzle even if the load later fails.
//
// ORDER COUPLING: `autoLoadSignatureRef.current = ""` is reset at the very top so that E16
// (auto-load, K11) treats the new set as un-loaded and re-fires. E20 (session restore, K14) also
// depends on `puzzles` being repopulated here before it can validate a restore payload. Moving
// E13 relative to those effects would change the load/restore interleaving.
//
// PRESERVED DEFECTS (§22, byte-for-byte — NOT fixed):
//   B1 — "All Puzzle file" (LICHESS_KEY) is broken. The asset
//        `../assets/lichess_db_puzzle.csv` does not exist (only 56 themed CSVs live in
//        `src/assets/tactics/`), so selecting that option cannot load puzzles. Relocated as-is.
//
// PRESERVED DEAD CODE (do NOT remove — it is the visible half of B1): the effect returns early
// for `selectedSet === LICHESS_KEY` at the top (`setPuzzles([]); setIsSetLoading(false); return;`),
// which makes the SECOND `if (selectedSet === LICHESS_KEY)` block below — the one building the
// `new URL(... lichess_db_puzzle.csv ...)` fetch loader — permanently unreachable. Both the early
// return and the unreachable loader are relocated verbatim. Deleting the dead branch would be a
// tidy-up that erases the evidence of B1 and changes the module's shape; §0 forbids it. For the
// same reason the downstream `selectedSet === LICHESS_KEY` theme-extraction and theme-filter
// branches are also effectively unreachable today, and are likewise preserved untouched.
//
// KNOWN CAVEAT OF THIS MOVE (recorded, not acted on): the dead loader builds its URL with
// `new URL("../assets/lichess_db_puzzle.csv", import.meta.url)`. `import.meta.url` is now this
// hook file rather than `src/pages/tactics.jsx`, so the string would resolve one directory
// differently IF the branch could ever execute. It cannot — the identical `selectedSet ===
// LICHESS_KEY` condition returns above it — so runtime behavior is unchanged either way, and the
// literal is kept byte-for-byte per §0 rather than being silently "corrected". Whoever fixes B1
// must re-derive this path from the file that ends up owning the fetch. Flagged for BUG-HISTORY
// at F2.
//
// PRESERVED QUIRKS (do NOT "fix"):
//   - `if (!loader) return;` bails AFTER `autoLoadSignatureRef` was already cleared but BEFORE
//     `setIsSetLoading(true)`, and without registering the `cancelled` cleanup's effect on
//     anything — an unknown set key silently leaves the previous puzzles in place.
//   - The `cancelled` flag is checked at four points (`.then` entry, mid-`.then`, `.catch`,
//     `.finally`) but the fetch/import itself is never aborted.
//   - `id` and `name` both fall back to `${idx + 1}`, where `idx` is the index within the
//     (possibly theme-filtered) `dataRows`, not the raw CSV row number. Per §22 B4 this is NOT a
//     defect — the earlier doc claim was downgraded — but the index semantics are preserved.
//   - The auto rating floor only applies when `minRatingAuto || minRating === ""`, and
//     `Number("")` is 0 (not NaN), so blank rating cells can drag the computed minimum to 0.
//     Preserved as written.
//   - Theme extraction runs only for the lichess source, so themed CSVs never populate `themes`.
//   - `catch (e) {}` around theme extraction silently ignores failures (empty block preserved).
//
// CROSS-HOOK ARGUMENTS (§12/§32 — passed, never captured out of order). All are in scope at the
// call site because §12 fixes the six effect-free hooks above this hook:
//   queue   (H4): selectedSet, selectedTheme, setPuzzles, setIsSetLoading, setQueue, queueRef,
//                 queueIndexRef, setQueueIndex, setCurrentPuzzle, currentPuzzleRef,
//                 setCurrentMoves, movesRef, setMoveIndex, moveIndexRef, setThemes,
//                 minRating, minRatingAuto, setMinRating, setMinRatingAuto
//   board   (H2): autoTimerRef
//   session (H5): autoLoadSignatureRef
//   page module scope: PUZZLE_SOURCES — the `import.meta.glob` map stays in `tactics.jsx` per §14
//                 (the glob must be evaluated at page-module import time) and is passed in.
// `LICHESS_KEY` is imported directly from the constants module (C1) rather than passed, matching
// how the other extracted hooks consume constants.
//
// OWNS NO STATE and NO REFS.
export function useTacticsCsvLoad({
  PUZZLE_SOURCES,
  selectedSet,
  selectedTheme,
  autoLoadSignatureRef,
  setPuzzles,
  setIsSetLoading,
  setQueue,
  queueRef,
  queueIndexRef,
  setQueueIndex,
  setCurrentPuzzle,
  currentPuzzleRef,
  setCurrentMoves,
  movesRef,
  setMoveIndex,
  moveIndexRef,
  autoTimerRef,
  setThemes,
  minRating,
  minRatingAuto,
  setMinRating,
  setMinRatingAuto
}) {
  useEffect(() => {
    if (!selectedSet) return;
    autoLoadSignatureRef.current = "";
    // The large lichess DB is fetched by the auto-load flow below.
    if (selectedSet === LICHESS_KEY) {
      setPuzzles([]);
      setIsSetLoading(false);
      return;
    }
    let cancelled = false;
    let loader = PUZZLE_SOURCES[selectedSet];
    // special-case lichess db which is large and not part of the tactics folder
    if (selectedSet === LICHESS_KEY) {
      const url = new URL(/* @vite-ignore */ "../assets/lichess_db_puzzle.csv", import.meta.url).href;
      loader = () => fetch(url).then((r) => r.text());
    }
    if (!loader) return;
    setIsSetLoading(true);
    setPuzzles([]);
    setQueue([]);
    queueRef.current = [];
    queueIndexRef.current = 0;
    setQueueIndex(0);
    setCurrentPuzzle(null);
    currentPuzzleRef.current = null;
    setCurrentMoves([]);
    movesRef.current = [];
    setMoveIndex(0);
    moveIndexRef.current = 0;
    clearTimeout(autoTimerRef.current);
    loader()
      .then((raw) => {
        if (cancelled) return;
        const rows = parseCsv(raw);
        if (!rows.length) {
          setPuzzles([]);
          return;
        }
        const headers = rows[0];
        const themesIdx = findColumnIndex(headers, ["themes", "theme"]);
        // if this is the lichess source, extract available theme tokens once
        if (selectedSet === LICHESS_KEY && themesIdx >= 0 && !cancelled) {
          try {
            const themeSet = new Set();
            const dataRowsForThemes = rows.slice(1);
            for (const r of dataRowsForThemes) {
              const val = r[themesIdx] || "";
              if (!val) continue;
              // split on commas and whitespace
              const parts = val.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
              for (const p of parts) themeSet.add(p);
            }
            const list = Array.from(themeSet).sort();
            setThemes(list);
          } catch (e) {
            // ignore theme extraction errors
          }
        }
        const fenIdx = findColumnIndex(headers, ["fen"]);
        const movesIdx = findColumnIndex(headers, ["moves", "line", "solution"]);
        const ratingIdx = findColumnIndex(headers, ["rating", "elo"]);
        const nameIdx = findColumnIndex(headers, ["name", "title", "id", "puzzle"]);
        let dataRows = rows.slice(1);
        // if lichess and a theme is selected, filter data rows by theme token
        if (selectedSet === LICHESS_KEY && selectedTheme) {
          if (themesIdx >= 0) {
            dataRows = dataRows.filter((r) => {
              const val = (r[themesIdx] || "").toString();
              if (!val) return false;
              const parts = val.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
              return parts.includes(selectedTheme);
            });
          }
        }
        const parsed = dataRows
          .map((row, idx) => {
            const fen = fenIdx >= 0 ? row[fenIdx] : row[0];
            const moves = movesIdx >= 0 ? row[movesIdx] : row[1];
            if (!fen || !moves) return null;
            return {
              id: row[nameIdx] || `${idx + 1}`,
              name: row[nameIdx] || `${idx + 1}`,
              fen,
              moves,
              rating: ratingIdx >= 0 ? row[ratingIdx] : "",
              sourceSet: selectedSet
            };
          })
          .filter(Boolean);
        if (cancelled) return;
        setPuzzles(parsed);
        const ratings = parsed
          .map((p) => Number(p.rating))
          .filter((n) => !Number.isNaN(n));
        if (ratings.length) {
          const min = Math.min(...ratings);
          if (minRatingAuto || minRating === "") {
            setMinRating(String(min));
            setMinRatingAuto(true);
          }
        }
      })
      .catch(() => {
        if (cancelled) return;
        setPuzzles([]);
      })
      .finally(() => {
        if (cancelled) return;
        setIsSetLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSet, selectedTheme]);
}
