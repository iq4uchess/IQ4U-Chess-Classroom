// Play clock state (extracted from src/pages/play.jsx in refactor phase H4).
//
// Declares the four clock/end-of-game `useState` and returns them so `Play()` can
// destructure the same local names. No logic, no behavior change — the initial values
// and the setters are byte-identical to the originals (src/pages/play.jsx:137,138,139,140).
// `gameEnded` is gated by the `gameEndedRef` mirror (owned by usePlayBoardRefs); both stay.
// `clockServerOffsetRef` is a ref (usePlayBoardRefs) and is not part of this hook.
import { useState } from "react";
import { DEFAULT_CLOCK_MINUTES } from "../../constants/playConstants.js";

export function usePlayClockState() {
  const [clockState, setClockState] = useState(null);
  const [clockMinutesInput, setClockMinutesInput] = useState(String(DEFAULT_CLOCK_MINUTES));
  const [clockStartedByUid, setClockStartedByUid] = useState("");
  const [gameEnded, setGameEnded] = useState(false);
  const [clockEnabledState, setClockEnabledState] = useState(() => {
    try { return window.localStorage.getItem("iq4u_play_clock_enabled") === "true"; }
    catch { return false; }
  });
  const setClockEnabled = (enabled) => {
    const next = Boolean(enabled);
    setClockEnabledState(next);
    try { window.localStorage.setItem("iq4u_play_clock_enabled", String(next)); } catch {}
  };
  return {
    clockState,
    setClockState,
    clockMinutesInput,
    setClockMinutesInput,
    clockStartedByUid,
    setClockStartedByUid,
    gameEnded,
    setGameEnded,
    clockEnabled: clockEnabledState,
    setClockEnabled
  };
}
