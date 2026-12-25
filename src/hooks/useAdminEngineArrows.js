import { useEffect, useRef } from "react";
import { buildEngineArrows, combineEngineArrows } from "../utils/engineArrows.js";
import { ADMIN_MAX_BOARDS } from "../constants/adminConstants.js";
import { recordAdminMetric } from "../utils/adminPerformanceMetrics.js";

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

function setAdminAutoShapes(ground, boardIndex, shapes) {
  captureAutoShapes(boardIndex, shapes);
  recordAdminMetric("arrowSetAutoShapesCalls");
  ground.setAutoShapes(shapes);
}

export function shouldUpdateAdminArrowBoard(previous, current) {
  return !previous
    || previous.ground !== current.ground
    || previous.fen !== current.fen
    || previous.primaryState !== current.primaryState
    || previous.opponentState !== current.opponentState;
}

/**
 * Render engine arrows from the existing MultiPV state. This hook never starts
 * or communicates with Stockfish; useAdminEngine owns that pipeline.
 *
 * AutoShapes is applied exactly once per board per effect cycle. The previous
 * version could call setAutoShapes up to twice per board (clear then set),
 * causing redundant Chessground redraws on every MultiPV update.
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
  const lastInputsRef = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));

  useEffect(() => {
    for (let i = 0; i < ADMIN_MAX_BOARDS; i += 1) {
      recordAdminMetric("arrowBoardSlotsVisited");
      const ground = grounds?.current?.[i];
      const currentFen = games?.current?.[i]?.fen?.() || "";
      const primaryState = multiPvPrimaryState?.[i];
      const opponentState = multiPvOtherState?.[i];
      const currentInputs = { ground, fen: currentFen, primaryState, opponentState };
      if (!shouldUpdateAdminArrowBoard(lastInputsRef.current[i], currentInputs)) continue;
      lastInputsRef.current[i] = currentInputs;
      recordAdminMetric("arrowBoardsRecomputed");

      if (!ground || typeof ground.setAutoShapes !== "function") continue;

      const hasPrimary = hasPvEntries(primaryState);
      const hasOpponent = hasPvEntries(opponentState);
      const snapshot = snapshotRef.current[i];

      let shapes = [];

      if (snapshot.fen !== currentFen) {
        snapshot.fen = currentFen;
        snapshot.awaitingFreshCycle = true;
        snapshot.primaryCleared = false;
        snapshot.opponentCleared = false;
        primaryArrowsRef.current[i] = [];
        opponentArrowsRef.current[i] = [];
        shapes = [];
      }

      if (!hasPrimary || !hasOpponent) {
        snapshot.awaitingFreshCycle = true;
        if (!hasPrimary) snapshot.primaryCleared = true;
        if (!hasOpponent) snapshot.opponentCleared = true;
      }

      if (snapshot.awaitingFreshCycle) {
        if (!snapshot.primaryCleared || !snapshot.opponentCleared || !hasPrimary || !hasOpponent) {
          primaryArrowsRef.current[i] = [];
          opponentArrowsRef.current[i] = [];
          shapes = [];
        } else {
          snapshot.awaitingFreshCycle = false;
          snapshot.primaryCleared = false;
          snapshot.opponentCleared = false;
        }
      }

      if (!snapshot.awaitingFreshCycle) {
        const { primaryArrows, opponentArrows } = buildEngineArrows({
          primaryState,
          otherState: opponentState,
          currentFen
        });

        console.assert(primaryArrows.length <= 4, "Primary engine arrow bucket exceeded 4 arrows");
        console.assert(opponentArrows.length <= 4, "Opponent engine arrow bucket exceeded 4 arrows");

        primaryArrowsRef.current[i] = primaryArrows;
        opponentArrowsRef.current[i] = opponentArrows;

        shapes = combineEngineArrows(primaryArrowsRef.current[i], opponentArrowsRef.current[i]);
      }

      setAdminAutoShapes(ground, i, shapes);
    }
  }, [grounds, games, multiPvPrimaryState, multiPvOtherState]);

  return { primaryArrowsRef, opponentArrowsRef };
}
