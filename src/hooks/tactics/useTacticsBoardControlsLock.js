// Tactics board-controls-lock effects (delegated to shared realtime lock validator).
// Owns two contiguous effects inside `useRealtimeBoardControlsLock`:
//   E23 — `boardControlsLockedRef.current = boardControlsLocked`
//   E24 — reactive `listenBoardControlsLock`, Admin presence, teaching session,
//         watch pair & lease-expiry timer.
import { useRealtimeBoardControlsLock } from "../shared/useRealtimeBoardControlsLock.js";

export function useTacticsBoardControlsLock(deps) {
  useRealtimeBoardControlsLock(deps);
}
