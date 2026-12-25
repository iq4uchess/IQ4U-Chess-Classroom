// Play board-controls-lock effects (delegated to shared realtime lock validator).
// Owns two contiguous effects inside `useRealtimeBoardControlsLock`:
//   E43 — `boardControlsLockedRef.current = boardControlsLocked`
//   E44 — reactive `listenBoardControlsLock`, Admin presence, teaching session,
//         watch pair & lease-expiry timer.
import { useRealtimeBoardControlsLock } from "../shared/useRealtimeBoardControlsLock.js";

export function usePlayBoardControlsLock(deps) {
  useRealtimeBoardControlsLock(deps);
}
