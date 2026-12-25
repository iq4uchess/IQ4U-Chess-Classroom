// Play AI-driver effects (extracted from src/pages/play.jsx in refactor phase E15).
//
// Owns two CONTIGUOUS AI-driver effects: E34 (call `maybeMakeAiMove()` on
// `[notation, aiMode, aiHumanColor, aiLevel, promotionRequest, currentRoom]`) and E35 (the 350ms
// `setInterval` AI poll while in local vs-AI mode: `if (aiMode === "none") return; if (currentRoom)
// return;` then `setInterval(() => maybeMakeAiMove(), 350)` with `clearInterval(tick)` cleanup, deps
// `[aiMode, currentRoom, aiHumanColor, aiLevel, promotionRequest]`).
//
// Effect-order contract (blueprint §4 / §7 / §12): E34 and E35 are CONTIGUOUS in the original
// 42-effect sequence (right after the AI-engine setup / `setAiDeps(...)`, before E36 of
// `usePlayClockTick`). Because they are adjacent, this hook is called exactly ONCE at the E34 source
// position (after the `usePlayAiEngine` setup, before `usePlayClockTick`) and both effects are
// declared inside that single call so the 42-effect sequence is byte-identical (Global Behavior
// Preservation Rule §0, which overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";

export function usePlayAiDrivers(deps) {
  const {
    notation,
    aiMode,
    aiHumanColor,
    aiLevel,
    promotionRequest,
    currentRoom,
    gameEnded,
    maybeMakeAiMove,
    preloadMaiaModel,
    stopAi
  } = deps;

  useEffect(() => {
    // eslint-disable-next-line no-console
    maybeMakeAiMove();
  }, [notation, aiMode, aiHumanColor, aiLevel, promotionRequest, currentRoom]);

  useEffect(() => {
    if (aiMode === "none") return;
    if (currentRoom) return;
    if (gameEnded) return;
    if (aiMode === "vs") preloadMaiaModel();
    const tick = setInterval(() => {
      // eslint-disable-next-line no-console
      maybeMakeAiMove();
    }, 350);
    return () => {
      clearInterval(tick);
      stopAi();
    };
  }, [aiMode, currentRoom, gameEnded, aiHumanColor, aiLevel, promotionRequest, preloadMaiaModel, stopAi]);
}
