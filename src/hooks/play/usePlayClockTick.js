// Play clock-tick effect (extracted from src/pages/play.jsx in refactor phase E16).
//
// Owns a single effect: E36 (100ms clock tick). Room clocks remain authoritative via
// room path/recordClockResult behavior (unchanged). Phase 6 additive fix: when not in a
// room (!currentRoom) a local/AI running clock now ticks locally so training overlays do
// not pause play and clock continuity works for local/AI games. No Firebase writes for
// local clocks; flag-fall ends local game state only.
//
// Effect-order contract (blueprint §4 / §7 / §12): E36 is an isolated effect in the original
// 42-effect sequence (right after E34/E35 of `usePlayAiDrivers`, immediately before E37 of
// `usePlayChallengePrompt`). This hook remains called exactly ONCE at the E36 source position.
import { useEffect, useRef } from "react";
import { recordClockResult } from "../../services/playClockService.js";

export function usePlayClockTick(deps) {
  const anchorRef = useRef(null);
  const {
    clockState,
    editorMode,
    gameEnded,
    currentRoom,
    user,
    clockServerOffsetRef,
    roomGameConfigRef,
    setClockState,
    setGameEnded
  } = deps;

  const signature = `${clockState?.status || ""}:${clockState?.revision ?? ""}:${clockState?.startedAt ?? ""}:${clockState?.activeColor || ""}`;

  useEffect(() => {
    anchorRef.current = clockState ? { ...clockState } : null;
  }, [signature]);

  useEffect(() => {
    if (!clockState || clockState.status !== "running" || editorMode || gameEnded) return;
    const isRoom = !!currentRoom;
    const tick = setInterval(() => {
      const now = Date.now() + (isRoom ? clockServerOffsetRef.current : 0);
      const anchor = anchorRef.current;
      if (!anchor || anchor.status !== "running" || anchor.clockMode === "unlimited" || !anchor.startedAt) return;
      const elapsed = Math.max(0, now - Number(anchor.startedAt));
      const activeColor = anchor.activeColor || "white";
      const key = activeColor === "white" ? "whiteMs" : "blackMs";
      const remaining = Math.max(0, Number(anchor[key] || 0) - elapsed);
      setClockState((prev) => {
        if (!prev || prev.status !== "running" || prev.revision !== anchor.revision || prev.startedAt !== anchor.startedAt) return prev;
        if (remaining <= 0) {
          if (isRoom) recordClockResult(currentRoom, user?.uid, activeColor === "white" ? "black" : "white");
          setGameEnded(true);
          return { ...prev, [key]: 0, status: "ended" };
        }
        return prev[key] === remaining ? prev : { ...prev, [key]: remaining };
      });
    }, 100);
    return () => clearInterval(tick);
  }, [clockState?.status, clockState?.revision, clockState?.startedAt, clockState?.activeColor, clockState?.clockMode, editorMode, gameEnded, currentRoom, user?.uid]);
}
