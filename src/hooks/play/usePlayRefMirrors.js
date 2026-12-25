// Play ref-mirror effects (extracted from src/pages/play.jsx in refactor phase E6).
//
// Owns three adjacent ref-mirror effects: E12 (`orientationRef.current = orientation`, deps
// `[orientation]`), E13 (`showGuidesRef.current = !!showGuides`, deps `[showGuides]`) and E14
// (`editorModeRef.current = !!editorMode`, deps `[editorMode]`).
//
// Effect-order contract (blueprint §4 / §7 / §12): E12/E13/E14 are CONTIGUOUS in the original
// 42-effect sequence (right after E10/E11 of `usePlayRoomCtx`, immediately before E15 of
// `usePlayEditorRoomGuard`). Because they are adjacent, this hook is called exactly ONCE at the
// E12 source position (right after the `usePlayRoomCtx` "partic" slot, before E15) and all three
// effects are declared inside that single call so the 42-effect sequence is byte-identical (Global
// Behavior Preservation Rule §0, which overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";

export function usePlayRefMirrors(deps) {
  const {
    orientationRef,
    orientation,
    showGuidesRef,
    showGuides,
    editorModeRef,
    editorMode
  } = deps;

  useEffect(() => {
    orientationRef.current = orientation;
  }, [orientation]);

  useEffect(() => {
    showGuidesRef.current = !!showGuides;
  }, [showGuides]);

  useEffect(() => {
    editorModeRef.current = !!editorMode;
  }, [editorMode]);
}
