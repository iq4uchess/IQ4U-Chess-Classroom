// Play Chessground board lifecycle + redraw effects (extracted from src/pages/play.jsx in
// refactor phase E2).
//
// Owns the Chessground construction/destroy effect (E02) and the three redraw effects
// (E21, E22, E23).
//
// Effect-order contract (blueprint §4 / §7 / §12): this hook is called at TWO non-adjacent
// slots in play.jsx because its effects are non-adjacent in the original 42-effect sequence
// (E02 is the mount/init effect near the top; E21/E22/E23 are redraw effects that run after
// E03–E20). §7 explicitly permits — and here requires — the two-slot pattern for a hook that
// owns effects from two non-adjacent runs. `slot: "init"` registers ONLY E02 at the E02
// source position; `slot: "redraw"` registers E21, E22, E23 contiguously at the E21 source
// position. Because `slot` is a literal constant at each call site, the same set of useEffect
// calls runs on every render, so the Rules of Hooks hold and the original mount/cleanup
// sequence is byte-identical (this also satisfies the Global Behavior Preservation Rule §0,
// which overrides the single-listing in §4).
//
// All effect bodies, dep arrays, and closure captures are relocated byte-for-byte from the
// original inline effects. No runtime behavior is changed.
import { useEffect } from "react";

export function usePlayChessground(deps) {
  const { slot } = deps;

  if (slot === "init") {
    useEffect(() => {
      deps.initBoard();
      return () => {
        deps.groundRef.current?.destroy?.();
      };
    }, []);
  }

  if (slot === "redraw") {
    useEffect(() => {
      deps.updateGround();
      const id = setTimeout(() => {
        deps.groundRef.current?.state?.dom?.bounds?.clear?.();
        deps.groundRef.current?.redrawAll?.();
        if (deps.groundRef.current?.set) {
          deps.groundRef.current.set({
            coordinates: true,
            drawable: { enabled: true, visible: true }
          });
        }
      }, 0);
      return () => clearTimeout(id);
    }, [deps.editorMode, deps.orientation, deps.currentRoom, deps.gameEnded]);

    useEffect(() => {
      const id = setTimeout(() => {
        try {
          deps.groundRef.current?.set?.({ movable: { showDests: !!deps.showGuides } });
        } catch {}
        deps.groundRef.current?.state?.dom?.bounds?.clear?.();
        deps.groundRef.current?.redrawAll?.();
        if (deps.groundRef.current?.set) {
          deps.groundRef.current.set({
            coordinates: true,
            drawable: { enabled: true, visible: true }
          });
        }
      }, 0);
      return () => clearTimeout(id);
    }, [deps.showGuides]);

    useEffect(() => {
      const id = setTimeout(() => {
        deps.groundRef.current?.state?.dom?.bounds?.clear?.();
        deps.groundRef.current?.redrawAll?.();
        if (deps.groundRef.current?.set) {
          deps.groundRef.current.set({
            coordinates: true,
            drawable: { enabled: true, visible: true }
          });
        }
      }, 0);
      return () => clearTimeout(id);
    }, [deps.boardSize]);
  }
}
