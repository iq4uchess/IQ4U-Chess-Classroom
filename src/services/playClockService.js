// Play clock Firebase orchestration (extracted from src/pages/play.jsx in refactor phase SVC3).
//
// No React. Owns the Firebase write/transaction side of the Play clock:
//
//   setClockFromInputSynced(ctx) -> Promise   (Set button: sync clock config to a room, or
//                                             apply locally when not in a room — replaces the
//                                             inline `setClockFromInputSynced` + `setClockFromInput`
//                                             pair)
//   handleClockStartPause(ctx)   -> Promise   (Start/Pause button: start a room clock)
//   recordClockResult(roomId, uid, winnerColor)  (flag-fall transaction, called from the clock tick)
//
// The effects that CALL these (E36 clock tick) stay in play.jsx; only the Firebase orchestration
// is relocated here, so the `off(ref)` + transaction semantics required by blueprint §21 are
// byte-identical. The React-owned `useState` setters and refs are passed in per call (same
// pattern as src/services/playEngineService.js) so nothing is captured from React.
//
// PRESERVED DEFECT D6 (Reset hardcodes setClockMinutesInput("40")): the Reset arrow lives in
// play.jsx and is untouched. D7 (Start enabled but inert outside a room) is preserved here:
// handleClockStartPause early-returns on !currentRoom/!user?.uid yet the button has no disabled
// branch (blueprint §24).

import { ref, set, runTransaction } from "firebase/database";
import { db, startRoomClock } from "./firebase";
import { DEFAULT_CLOCK_MS } from "../constants/playConstants.js";

// Set button handler. Outside a room it applies locally; inside a room it runs a `gameConfig`
// transaction (locked = true) then writes `clockState` + clears `clockResult`.
export const setClockFromInputSynced = async (ctx) => {
  const {
    mins,
    ms,
    clockState,
    currentRoom,
    user,
    setClockState,
    setClockStartedByUid,
    setGameEnded,
    clockServerOffsetRef
  } = ctx;

  if (!currentRoom || !user?.uid) {
    setClockState({
      status: "ready",
      activeColor: "white",
      whiteMs: ms,
      blackMs: ms,
      startedAt: null,
      revision: 1,
      startedBy: "",
      clockMode: "minutes"
    });
    setClockStartedByUid("");
    return;
  }
  if (clockState?.autoStartOnFirstMove) return;
  if (clockState?.status === "paused" && clockState.pauseReason === "undo") return;

  try {
    const cfgRef = ref(db, `rooms/${currentRoom}/gameConfig`);
    const tx = await runTransaction(
      cfgRef,
      (current) => {
        if (current && current.locked) return;
        return {
          locked: true,
          minutes: mins,
          ms,
          clockMode: "minutes",
          setBy: user.uid,
          setAt: Date.now()
        };
      },
      { applyLocally: false }
    );

    if (!tx.committed) return;
    setClockState({
      status: "ready",
      activeColor: "white",
      whiteMs: ms,
      blackMs: ms,
      startedAt: null,
      revision: 1,
      startedBy: "",
      clockMode: "minutes"
    });
    setClockStartedByUid(user.uid);
    setGameEnded(false);
    clockServerOffsetRef.current = 0;
    await set(ref(db, `rooms/${currentRoom}/clockState`), {
      status: "ready",
      activeColor: "white",
      whiteMs: ms,
      blackMs: ms,
      startedAt: null,
      revision: 1,
      startedBy: user.uid,
      clockMode: "minutes"
    });
    await set(ref(db, `rooms/${currentRoom}/clockResult`), null);
  } catch (err) {
    console.error("[play] failed to save room clock configuration", err?.code || err);
  }
};

// Start/Pause button handler. Starts a room clock via `startRoomClock`, rolling back to
// `status: "ready"` if the server call fails.
export const handleClockStartPause = async (ctx) => {
  const {
    clockState,
    gameEnded,
    currentRoom,
    user,
    chessRef,
    setClockState,
    setClockStartedByUid,
    roomGameConfigRef
  } = ctx;

  if (gameEnded) return;
  if (!currentRoom || !user?.uid) return;
  if (clockState?.autoStartOnFirstMove) return;
  if (clockState?.status === "paused" && clockState.pauseReason === "undo") return;
  const nextClockState = clockState;
  if (nextClockState && nextClockState.status === "running") return;
  const gameConfig = roomGameConfigRef?.current || {};
  const clockMode = nextClockState?.clockMode || gameConfig.clockMode || "minutes";
  const configuredMs = Number(gameConfig.ms) || (Number(gameConfig.minutes) > 0 ? Number(gameConfig.minutes) * 60000 : 0);
  const initialMs = nextClockState ? nextClockState.whiteMs : (configuredMs || DEFAULT_CLOCK_MS);
  const activeColor = chessRef.current?.turn?.() === "b" ? "black" : "white";
  setClockState((prev) => {
    if (prev && prev.status === "running") return prev;
    return {
      status: "running",
      activeColor,
      whiteMs: initialMs,
      blackMs: initialMs,
      startedAt: null,
      revision: 1,
      startedBy: user.uid,
      clockMode
    };
  });
  try {
    const result = await startRoomClock(currentRoom, user.uid, initialMs, activeColor, clockMode);
    if (!result) {
      setClockState((prev) => {
        if (!prev || prev.status !== "running") return prev;
        return { ...prev, status: "ready" };
      });
      return;
    }
    setClockState(result);
    setClockStartedByUid(result.startedBy || user.uid);
  } catch {
    setClockState((prev) => {
      if (!prev || prev.status !== "running") return prev;
      return { ...prev, status: "ready" };
    });
  }
};

// Flag-fall transaction. Called from the clock tick when a side's time hits zero. Idempotent:
// only writes if no result is already present (`current || {...}`).
export const recordClockResult = (roomId, uid, winnerColor) => {
  if (!roomId || !uid) return;
  runTransaction(
    ref(db, `rooms/${roomId}/clockResult`),
    (current) =>
      current || {
        winner: winnerColor,
        endedAt: serverTimestamp(),
        by: uid
      },
    { applyLocally: false }
  ).catch(() => {});
};
