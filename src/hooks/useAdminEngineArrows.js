import { useEffect, useRef } from "react";
import { buildEngineArrows, combineEngineArrows } from "../utils/engineArrows.js";
import { ADMIN_MAX_BOARDS } from "../constants/adminConstants.js";

function hasPvEntries(state) {
  return !!state && Object.values(state).some((entry) => entry && typeof entry.pv === "string" && entry.pv.trim());
}

function captureAutoShapes(boardIndex, shapes) {
  if (typeof window === "undefined" || !Array.isArray(window.__AUTO_SHAPES_LOG)) return;
  try {
    window.__AUTO_SHAPES_LOG.push({
      source: "useAdminEngineArrows",
      boardIndex,
      shapes: JSON.parse(JSON.stringify(shapes)),
      ts: Date.now()
    });
  } catch {}
}

/**
 * Render engine arrows from the existing MultiPV state. This hook never starts
 * or communicates with Stockfish; useAdminEngine owns that pipeline.
 */
export function useAdminEngineArrows({ grounds, games, multiPvPrimaryState, multiPvOtherState }) {
  const primaryArrowsRef = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => []));
  const opponentArrowsRef = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => []));
  const snapshotRef = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => ({
    fen: null,
    awaitingFreshCycle: false,
    primaryCleared: false,
    opponentCleared: false
  })));

  useEffect(() => {
    for (let i = 0; i < ADMIN_MAX_BOARDS; i += 1) {
      const ground = grounds?.current?.[i];
      if (!ground || typeof ground.setAutoShapes !== "function") continue;

      const currentFen = games?.current?.[i]?.fen?.() || "";
      const primaryState = multiPvPrimaryState?.[i];
      const opponentState = multiPvOtherState?.[i];
      const hasPrimary = hasPvEntries(primaryState);
      const hasOpponent = hasPvEntries(opponentState);
      const snapshot = snapshotRef.current[i];

      if (snapshot.fen !== currentFen) {
        snapshot.fen = currentFen;
        snapshot.awaitingFreshCycle = true;
        snapshot.primaryCleared = false;
        snapshot.opponentCleared = false;
        primaryArrowsRef.current[i] = [];
        opponentArrowsRef.current[i] = [];
        captureAutoShapes(i, []);
        ground.setAutoShapes([]);
      }

      // A MultiPV run clears each side before writing its fresh entries. Wait
      // for both clears and both fresh buckets so a new Primary result cannot
      // be rendered together with an Opponent result from an earlier cycle.
      if (!hasPrimary || !hasOpponent) {
        snapshot.awaitingFreshCycle = true;
        if (!hasPrimary) snapshot.primaryCleared = true;
        if (!hasOpponent) snapshot.opponentCleared = true;
      }

      if (snapshot.awaitingFreshCycle) {
        if (!snapshot.primaryCleared || !snapshot.opponentCleared || !hasPrimary || !hasOpponent) {
          primaryArrowsRef.current[i] = [];
          opponentArrowsRef.current[i] = [];
          captureAutoShapes(i, []);
          ground.setAutoShapes([]);
          continue;
        }
        snapshot.awaitingFreshCycle = false;
        snapshot.primaryCleared = false;
        snapshot.opponentCleared = false;
      }

      const { primaryArrows, opponentArrows } = buildEngineArrows({
        primaryState,
        otherState: opponentState,
        currentFen
      });

      console.assert(primaryArrows.length <= 4, "Primary engine arrow bucket exceeded 4 arrows");
      console.assert(opponentArrows.length <= 4, "Opponent engine arrow bucket exceeded 4 arrows");

      primaryArrowsRef.current[i] = primaryArrows;
      opponentArrowsRef.current[i] = opponentArrows;

      // Keep the side buckets separate. Concatenation is only the explicit
      // render payload; no cross-side dedupe or filtering is performed.
      const autoShapes = combineEngineArrows(
        primaryArrowsRef.current[i],
        opponentArrowsRef.current[i]
      );
      captureAutoShapes(i, autoShapes);
      ground.setAutoShapes(autoShapes);
    }
  }, [grounds, games, multiPvPrimaryState, multiPvOtherState]);

  return { primaryArrowsRef, opponentArrowsRef };
}
