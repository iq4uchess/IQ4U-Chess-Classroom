// Play AI engine state + refs + functions (extracted from src/pages/play.jsx in refactor phase H6).
//
// Owns the AI React state (`aiMode`, `aiHumanColor`, `aiLevel`), its refs (including engine
// adapter lifecycles), the `levelOptions` list, and the Play AI request/cleanup/move-driver
// functions (`requestBestMove`, `stopAi`, `maybeMakeAiMove`, `triggerAiMoveSoon`,
// `getAiTurnStatus`). It is EFFECT-FREE and returns `triggerAiMoveSoon` for
// `usePlayBoardCore` (per blueprint §3/§4).
//
// The move-driver functions read values that are NOT owned by this hook and, in the original `Play()` body,
// were defined LATER in the closure than this hook's call site (`applyMove`, `requestBestMove`,
// `currentRoom`, `promotionRequest`, plus the board refs `chessRef`/`currentRoomRef`/`gameEndedRef`).
// Referencing them as arguments at the hook-call site would hit a temporal-dead-zone, so `Play()`
// binds them every render via `setAiDeps(...)` (after those identifiers exist). The functions read
// the bound object from `depsRef.current` at call time — identical to the original closure capture,
// since `setAiDeps` runs during the same render before any effect/timeout invokes the functions.
import { useCallback, useRef, useState } from "react";
import { createPlayWithAiAdapter } from "../../engine/maia/consumers/playWithAiAdapter.js";
import { createPlayOpeningAdapter } from "../../engine/stockfish/consumers/playOpeningAdapter.js";
import { getPlayOpeningStockfishConfig } from "../../engine/stockfish/consumers/playOpeningConfig.js";
import { isRookPawnOpeningPush } from "../../engine/maia/handlers/openingRules.js";
import { getPlayStrengthProfile } from "../../engine/maia/handlers/playStrengthProfile.js";
import { getMaiaMetrics, recordMaiaMetric } from "../../engine/maia/maiaMetrics.js";
import {
  AI_BOARD_MIN_DELAY_MS,
  DEFAULT_AI_VS_LEVEL,
} from "../../constants/playConstants.js";

const OPENING_STOCKFISH_LAST_LEVEL = 10;
const OPENING_STOCKFISH_MOVE_COUNT = 5;
const INITIAL_MAIA_PRELOAD_STATE = Object.freeze({ status: "idle", modelSource: null, modelLoadMs: null, bytesLoaded: null, bytesTotal: null, error: null });

export function usePlayAiEngine() {
  const [aiMode, setAiModeState] = useState("none"); // none | vs
  const [aiHumanColor, setAiHumanColor] = useState("white");
  const [aiLevel, setAiLevel] = useState(DEFAULT_AI_VS_LEVEL);
  const [maiaPreloadState, setMaiaPreloadState] = useState(INITIAL_MAIA_PRELOAD_STATE);
  const [stockfishStatus, setStockfishStatus] = useState(null);
  const aiSettingsTouchedRef = useRef(false);
  const aiThinkingRef = useRef(false);
  const aiMoveRequestSeqRef = useRef(0);
  const maiaAdapterRef = useRef(null);
  const openingStockfishAdapterRef = useRef(null);
  const openingStockfishFailedRef = useRef(false);
  const aiMoveTimerRef = useRef(null);
  const aiModeRef = useRef("none");
  const maiaPreloadGenerationRef = useRef(0);
  const maiaPreloadStateRef = useRef(INITIAL_MAIA_PRELOAD_STATE);
  const maiaSelectionStartedAtRef = useRef(null);
  const firstMaiaMoveRecordedRef = useRef(false);

  const updateMaiaPreloadState = (nextState) => {
    maiaPreloadStateRef.current = nextState;
    setMaiaPreloadState(nextState);
  };

  const stopAi = useCallback(() => {
    ++maiaPreloadGenerationRef.current;
    if (aiMoveTimerRef.current) {
      clearTimeout(aiMoveTimerRef.current);
      aiMoveTimerRef.current = null;
    }
    aiMoveRequestSeqRef.current += 1;
    aiThinkingRef.current = false;
    maiaAdapterRef.current?.dispose();
    maiaAdapterRef.current = null;
    openingStockfishAdapterRef.current?.dispose();
    openingStockfishAdapterRef.current = null;
    openingStockfishFailedRef.current = false;
    if (aiModeRef.current === "vs") {
      const previous = maiaPreloadStateRef.current;
      if (previous.status === "loading") recordMaiaMetric("preload-cancelled", { reason: "worker-disposed" });
      if (previous.status === "loading" || previous.status === "ready") {
        maiaPreloadStateRef.current = { ...INITIAL_MAIA_PRELOAD_STATE, status: "cancelled" };
      }
    }
  }, []);

  const startMaiaPreload = useCallback(() => {
    if (maiaPreloadStateRef.current.status === "loading" || maiaPreloadStateRef.current.status === "ready") return;
    if (!maiaAdapterRef.current) maiaAdapterRef.current = createPlayWithAiAdapter();
    const adapter = maiaAdapterRef.current;
    const generation = ++maiaPreloadGenerationRef.current;
    updateMaiaPreloadState({ ...INITIAL_MAIA_PRELOAD_STATE, status: "loading" });
    recordMaiaMetric("preload-start");
    adapter.preload().then((result) => {
      if (generation !== maiaPreloadGenerationRef.current) return;
      if (result?.cancelled) {
        const alreadyCancelled = maiaPreloadStateRef.current.status === "cancelled";
        updateMaiaPreloadState({ ...INITIAL_MAIA_PRELOAD_STATE, status: "cancelled" });
        if (!alreadyCancelled) recordMaiaMetric("preload-cancelled", { reason: "worker-disposed" });
        return;
      }
      const metrics = result?.metrics || {};
      updateMaiaPreloadState({
        ...INITIAL_MAIA_PRELOAD_STATE,
        status: "ready",
        modelSource: metrics.modelSource || null,
        modelLoadMs: Number.isFinite(metrics.modelLoadMs) ? metrics.modelLoadMs : null,
      });
      recordMaiaMetric("preload-ready", {
        modelSource: metrics.modelSource || null,
        modelLoadMs: Number.isFinite(metrics.modelLoadMs) ? metrics.modelLoadMs : null,
      });
      const summary = getMaiaMetrics();
      recordMaiaMetric("cache-hit-rate", {
        cacheHits: summary.cacheHits,
        modelLoads: summary.modelLoads,
        cacheHitRate: summary.cacheHitRate,
      });
    }).catch((error) => {
      if (generation !== maiaPreloadGenerationRef.current) return;
      updateMaiaPreloadState({
        ...INITIAL_MAIA_PRELOAD_STATE,
        status: "error",
        error: error?.message || String(error),
      });
      recordMaiaMetric("preload-error", { reason: error?.message || String(error), code: error?.code || null });
      console.error("Maia background preload failed; the next AI request can retry.", error);
      if (maiaAdapterRef.current === adapter) maiaAdapterRef.current = null;
      adapter.dispose();
    });
  }, []);

  const setAiMode = useCallback((mode) => {
    const sameMode = aiModeRef.current === mode;
    if (mode === "vs" && sameMode && ["loading", "ready"].includes(maiaPreloadStateRef.current.status)) return;
    setAiModeState(mode);
    aiModeRef.current = mode;
    ++maiaPreloadGenerationRef.current;
    if (mode === "vs") {
      setStockfishStatus(null);
      maiaSelectionStartedAtRef.current = performance.now();
      firstMaiaMoveRecordedRef.current = false;
      updateMaiaPreloadState({ ...INITIAL_MAIA_PRELOAD_STATE, status: "idle" });
      startMaiaPreload();
      return;
    }
    if (["loading", "cancelled"].includes(maiaPreloadStateRef.current.status)) {
      const wasLoading = maiaPreloadStateRef.current.status === "loading";
      updateMaiaPreloadState({ ...INITIAL_MAIA_PRELOAD_STATE, status: "cancelled" });
      if (wasLoading) recordMaiaMetric("preload-cancelled", { reason: "ai-mode-off" });
    } else {
      updateMaiaPreloadState({ ...INITIAL_MAIA_PRELOAD_STATE, status: "idle" });
    }
    stopAi();
  }, [startMaiaPreload, stopAi]);

  const retryMaiaPreload = useCallback(() => {
    if (maiaPreloadStateRef.current.status !== "error") return;
    recordMaiaMetric("preload-retry");
    startMaiaPreload();
  }, [startMaiaPreload]);

  const requestBestMove = async (fen, level, startedAt = Date.now(), aiMovesPlayed = 0) => {
    const profile = getPlayStrengthProfile(level);
    const requestSeq = aiMoveRequestSeqRef.current;
    const openingConfig = !openingStockfishFailedRef.current &&
      profile.level >= 3 && profile.level <= OPENING_STOCKFISH_LAST_LEVEL &&
      aiMovesPlayed < OPENING_STOCKFISH_MOVE_COUNT
      ? getPlayOpeningStockfishConfig(profile.level)
      : null;

    if (openingConfig) {
      let engineFailed = false;
      let failureMessage = "";
      try {
        if (!openingStockfishAdapterRef.current) {
          openingStockfishAdapterRef.current = createPlayOpeningAdapter();
        }
        const uci = await openingStockfishAdapterRef.current.requestBestMove(fen, openingConfig);
        if (requestSeq !== aiMoveRequestSeqRef.current || !aiThinkingRef.current) return null;
        if (uci) {
          if (!isRookPawnOpeningPush(fen, uci)) {
            return { uci, profile, provider: "stockfish-opening", startedAt };
          }
        } else {
          engineFailed = true;
          failureMessage = "Stockfish did not return a move.";
        }
      } catch (error) {
        // If the local Stockfish asset fails to load or search, keep Play usable with Maia.
        engineFailed = true;
        failureMessage = error?.message || String(error);
      }
      if (engineFailed) {
        openingStockfishFailedRef.current = true;
        const memoryFailure = /allocat|memory/i.test(failureMessage);
        setStockfishStatus({
          state: "error",
          message: memoryFailure
            ? "Stockfish Lite could not allocate the selected engine memory. Play continued with Maia for this move."
            : "Stockfish Lite opening analysis failed. Play continued with Maia for this move.",
        });
      }
      openingStockfishAdapterRef.current?.dispose();
      openingStockfishAdapterRef.current = null;
      if (requestSeq !== aiMoveRequestSeqRef.current || !aiThinkingRef.current) return null;
    }

    if (aiMovesPlayed >= OPENING_STOCKFISH_MOVE_COUNT) {
      openingStockfishAdapterRef.current?.dispose();
      openingStockfishAdapterRef.current = null;
    }

    if (!maiaAdapterRef.current) {
      maiaAdapterRef.current = createPlayWithAiAdapter();
    }
    const maiaMove = await maiaAdapterRef.current.requestBestMove(fen, level, {
      isMoveAllowed: (uci) => !isRookPawnOpeningPush(fen, uci),
    });
    if (maiaMove && !firstMaiaMoveRecordedRef.current && Number.isFinite(maiaSelectionStartedAtRef.current)) {
      firstMaiaMoveRecordedRef.current = true;
      recordMaiaMetric("first-maia-move", {
        selectionToMoveMs: Math.max(0, performance.now() - maiaSelectionStartedAtRef.current),
      });
    }
    return maiaMove;
  };

  const levelOptions = Array.from({ length: 11 }, (_, value) => {
    const { eloSelf } = getPlayStrengthProfile(value);
    return { value: String(value), label: `Level ${value} – ${eloSelf}` };
  });

  // Cross-hook dependencies (`applyMove`, `requestBestMove`, room/board state + refs) are bound by
  // `Play()` each render via `setAiDeps` so the functions read current values without a TDZ read.
  const depsRef = useRef(null);
  const setAiDeps = (deps) => {
    depsRef.current = deps;
  };

  const maybeMakeAiMove = async () => {
    const deps = depsRef.current;
    if (!deps) return;
    if (deps.gameEndedRef.current) return;
    if (aiMode === "none") return;
    if (deps.promotionRequest) return;
    if (aiThinkingRef.current) return;
    if (deps.currentRoomRef.current) return;
    const chess = deps.chessRef.current;
    if (!chess) return;
    if (chess.isGameOver()) return;
    const turn = chess.turn();
    const fen = chess.fen();
    if (!fen) return;

    if (aiMode === "vs") {
      const aiColor = aiHumanColor === "white" ? "black" : "white";
      if ((turn === "w" && aiColor !== "white") || (turn === "b" && aiColor !== "black")) {
        return;
      }
      const moveRequestSeq = ++aiMoveRequestSeqRef.current;
      aiThinkingRef.current = true;
      try {
        let best = null;
        let moveResult = null;
        let aiMovesPlayed = 0;
        const startedAt = Date.now();
        try {
          const aiColorCode = aiColor === "white" ? "w" : "b";
          aiMovesPlayed = chess.history({ verbose: true })
            .filter((move) => move.color === aiColorCode).length;
          moveResult = await deps.requestBestMove(fen, aiLevel, startedAt, aiMovesPlayed);
          best = typeof moveResult === "string" ? moveResult : moveResult?.uci || null;
        } catch {
          best = null;
        }
        if (moveRequestSeq !== aiMoveRequestSeqRef.current || !aiThinkingRef.current) return;
        const remain = Math.max(0, AI_BOARD_MIN_DELAY_MS - (Date.now() - startedAt));
        if (remain > 0) await new Promise((r) => setTimeout(r, remain));
        if (moveRequestSeq !== aiMoveRequestSeqRef.current || !aiThinkingRef.current) return;
        const currentChess = deps.chessRef.current;
        if (!currentChess || currentChess.fen() !== fen || deps.gameEndedRef.current || currentChess.isGameOver()) return;
        if (deps.currentRoomRef.current || aiMode !== "vs") return;
        if (best && best !== "(none)") {
          const from = best.slice(0, 2);
          const to = best.slice(2, 4);
          const promotion = best.length >= 5 ? best[4] : "q";
          const applied = deps.applyMove(from, to, promotion);
          if (
            applied &&
            moveResult?.provider === "stockfish-opening" &&
            aiMovesPlayed >= OPENING_STOCKFISH_MOVE_COUNT - 1
          ) {
            openingStockfishAdapterRef.current?.dispose();
            openingStockfishAdapterRef.current = null;
          }
        }
      } finally {
        if (moveRequestSeq === aiMoveRequestSeqRef.current) {
          aiThinkingRef.current = false;
        }
      }
      return;
    }
  };

  const triggerAiMoveSoon = () => {
    if (aiMoveTimerRef.current) {
      clearTimeout(aiMoveTimerRef.current);
    }
    aiMoveTimerRef.current = setTimeout(() => {
      aiMoveTimerRef.current = null;
      // eslint-disable-next-line no-console
      maybeMakeAiMove();
    }, 0);
  };

  const getAiTurnStatus = () => {
    const deps = depsRef.current;
    if (!deps) return "";
    if (aiMode !== "vs" || deps.currentRoom) return "";
    const chess = deps.chessRef.current;
    if (!chess) return "";
    const turn = chess.turn() === "w" ? "white" : "black";
    const aiColor = aiHumanColor === "white" ? "black" : "white";
    if (turn === aiColor) return `AI turn (${aiColor})`;
    return `Your turn (${turn})`;
  };

  return {
    aiMode,
    setAiMode,
    maiaPreloadState,
    stockfishStatus,
    retryMaiaPreload,
    preloadMaiaModel: startMaiaPreload,
    aiHumanColor,
    setAiHumanColor,
    aiLevel,
    setAiLevel,
    aiSettingsTouchedRef,
    aiThinkingRef,
    aiMoveRequestSeqRef,
    maiaAdapterRef,
    openingStockfishAdapterRef,
    aiMoveTimerRef,
    aiModeRef,
    levelOptions,
    requestBestMove,
    stopAi,
    maybeMakeAiMove,
    triggerAiMoveSoon,
    getAiTurnStatus,
    setAiDeps
  };
}
