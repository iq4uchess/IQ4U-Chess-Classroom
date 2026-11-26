// Play live-games list effect (extracted from src/pages/play.jsx in refactor phase E12).
//
// Owns a single effect: E28 (live games list loader — `loadLiveGames(setLiveGames)`, deps `[]`).
//
// Effect-order contract (blueprint §4 / §7 / §12): E28 is a single, isolated effect in the original
// 42-effect sequence (right after E27 of `usePlayChallenges`, immediately before E29 of
// `usePlayAutoAttach`). Because it stands alone, this hook is called exactly ONCE at the E28 source
// position (after `usePlayChallenges`, before `usePlayAutoAttach`) and the effect is declared inside
// that call so the 42-effect sequence is byte-identical (Global Behavior Preservation Rule §0, which
// overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";
import { loadLiveGames } from "../../services/playPresenceService.js";

export function usePlayLiveGames(deps) {
  const { setLiveGames } = deps;

  useEffect(() => {
    loadLiveGames(setLiveGames);
  }, []);
}
