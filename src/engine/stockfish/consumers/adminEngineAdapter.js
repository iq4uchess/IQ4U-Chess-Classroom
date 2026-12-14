import { useRef, useState, useEffect } from "react";
import {
  loadEngineSettings,
  sanitizeEngineSettings,
  saveEngineSettings,
  getUCIOptionCommands
} from "../../../models/EngineSettings.js";
import {
  createWorkerConfig,
  parseStockfishInfoLine
} from "./adminUciAdapter.js";
import {
  createStockfishWorker,
  terminateStockfishWorker
} from "../workerFactory.js";
import {
  ENGINE_RETRY_MS,
  ENGINE_ANALYZE_SCHEDULE_MS,
  ENGINE_KEEPALIVE_MS,
  ADMIN_MAX_BOARDS
} from "../../../constants/adminConstants.js";
import {
  parsePvToSan,
  convertPvToSanLine
} from "../../../utils/pvSan.js";
import { defaultScheduler } from "../searchScheduler.js";

const BOARD_COUNT = ADMIN_MAX_BOARDS;

// P24a: engine refs + engine state extraction only. No effects and no engine
// functions yet — those are added in P24b (helpers), P24c (lifecycle + E1),
// P24d (analysis pipeline) and P24e (control). The local helper functions in
// admin.jsx keep reading the refs/state returned from this hook.
export function useAdminEngine({ games }) {
  const engineWorkersRef = useRef(Array.from({ length: BOARD_COUNT }, () => null));
  const analyzeTimersRef = useRef(Array.from({ length: BOARD_COUNT }, () => null));
  const keepAliveTimersRef = useRef(Array.from({ length: BOARD_COUNT }, () => null));
  const analyzeInFlightRef = useRef(Array.from({ length: BOARD_COUNT }, () => false));
  const analyzeQueuedRef = useRef(Array.from({ length: BOARD_COUNT }, () => false));
  const analysisOwnerSeqRef = useRef(Array.from({ length: BOARD_COUNT }, () => 0));
  const lastAnalyzedFenRef = useRef(Array.from({ length: BOARD_COUNT }, () => null));
  const lastAnalyzeOkRef = useRef(Array.from({ length: BOARD_COUNT }, () => false));
  const emptyAnalyzeCountRef = useRef(Array.from({ length: BOARD_COUNT }, () => 0));
  const engineOnRef = useRef(Array.from({ length: BOARD_COUNT }, () => false));
  const analyzeSeqRef = useRef(Array.from({ length: BOARD_COUNT }, () => 0));
  const analysisIdSeqRef = useRef(0);
  const activeRunRef = useRef({});
  const engineWorkerFailureRef = useRef(Array.from({ length: BOARD_COUNT }, () => null));

  const [engineOn, setEngineOn] = useState(Array.from({ length: BOARD_COUNT }, () => false));
  const [engineSettings, setEngineSettings] = useState(() => loadEngineSettings());
  const engineSettingsRef = useRef(engineSettings);
  engineSettingsRef.current = engineSettings;

  const updateEngineSettings = (updates) => {
    setEngineSettings((prev) => {
      const next = sanitizeEngineSettings({ ...prev, ...updates });
      saveEngineSettings(next);
      return next;
    });
  };

  const [bestMoves, setBestMoves] = useState(Array.from({ length: BOARD_COUNT }, () => []));
  const [bestMovesOther, setBestMovesOther] = useState(Array.from({ length: BOARD_COUNT }, () => []));
  // MultiPV state per board for primary and other sides
  const multiPvPrimaryRef = useRef(Array.from({ length: BOARD_COUNT }, () => ({})));
  const multiPvOtherRef = useRef(Array.from({ length: BOARD_COUNT }, () => ({})));
  const [multiPvPrimaryState, setMultiPvPrimaryState] = useState(Array.from({ length: BOARD_COUNT }, () => ({})));
  const [multiPvOtherState, setMultiPvOtherState] = useState(Array.from({ length: BOARD_COUNT }, () => ({})));

  const [showMultiPv, setShowMultiPv] = useState(Array.from({ length: BOARD_COUNT }, () => false));
  const [enginePanelStatus, setEnginePanelStatus] = useState(Array.from({ length: BOARD_COUNT }, () => "stopped"));
  const [enginePanelBusy, setEnginePanelBusy] = useState(Array.from({ length: BOARD_COUNT }, () => false));

  // P24b: pure engine helper functions — no effects; operate on the refs/state
  // owned by this hook so runtime behavior is identical to the previous local
  // definitions in admin.jsx.
  const clearMultiPvSide = (boardIndex, side) => {
    const targetRef = side === "primary" ? multiPvPrimaryRef : multiPvOtherRef;
    const setTargetState = side === "primary" ? setMultiPvPrimaryState : setMultiPvOtherState;
    targetRef.current[boardIndex] = {};
    setTargetState((prev) => {
      const next = [...prev];
      next[boardIndex] = {};
      return next;
    });
  };

  const clearMultiPvForBoard = (boardIndex) => {
    clearMultiPvSide(boardIndex, "primary");
    clearMultiPvSide(boardIndex, "other");
  };

  const setBoardEngineUiState = (boardIndex, status) => {
    setEnginePanelStatus((prev) => {
      const next = [...prev];
      next[boardIndex] = status;
      return next;
    });
    setEnginePanelBusy((prev) => {
      const next = [...prev];
      next[boardIndex] = status === "analyzing";
      return next;
    });
  };

  const handleEngineWorkerFailure = (boardIndex, worker, event) => {
    if (engineWorkersRef.current[boardIndex] !== worker) return;
    const allocationFailure = event?.error?.name === "StockfishMemoryAllocationError";
    const status = allocationFailure ? "memory-error" : "error";
    engineWorkerFailureRef.current[boardIndex] = status;
    engineOnRef.current[boardIndex] = false;
    setEngineOn((prev) => {
      if (!prev[boardIndex]) return prev;
      const next = [...prev];
      next[boardIndex] = false;
      return next;
    });
    if (analyzeTimersRef.current[boardIndex]) clearTimeout(analyzeTimersRef.current[boardIndex]);
    analyzeTimersRef.current[boardIndex] = null;
    stopKeepAlive(boardIndex);
    restartEngineWorker(boardIndex);
    setBoardEngineUiState(boardIndex, status);
  };

  const stopEngineAnalysis = (boardIndex) => {
    // Invalidate the async analyzeBoard finally block as well as the worker
    // run. Without this owner token, Stop -> ON can let the old run clear the
    // in-flight flag belonging to the new run.
    analysisOwnerSeqRef.current[boardIndex] += 1;
    const runKeys = Object.keys(activeRunRef.current).filter((key) => key.startsWith(`${boardIndex}-`));
    runKeys.forEach((key) => {
      try {
        activeRunRef.current[key]?.();
      } catch {}
    });
    analyzeQueuedRef.current[boardIndex] = false;
    analyzeInFlightRef.current[boardIndex] = false;
    setBoardEngineUiState(boardIndex, "stopped");
  };

  // P24c: engine lifecycle (worker creation/restart) + E1 (engineSettings sync).
  const ensureEngine = (i) => {
    const settings = engineSettingsRef.current;
    if (engineWorkersRef.current[i]) {
      try {
        const worker = engineWorkersRef.current[i];
        createWorkerConfig(worker, settings);
      } catch (e) {}
      return engineWorkersRef.current[i];
    }
    let worker = null;
    try {
      worker = createStockfishWorker();
    } catch (err) {
      console.error("Failed to create Stockfish worker", err);
      throw err;
    }

    engineWorkersRef.current[i] = worker;
    if (typeof worker.addEventListener === "function") {
      const onWorkerError = (event) => handleEngineWorkerFailure(i, worker, event);
      worker.__adminWorkerErrorHandler = onWorkerError;
      worker.addEventListener("error", onWorkerError);
    }

    try {
      worker.postMessage("uci");
      createWorkerConfig(worker, settings);
      worker.postMessage("setoption name Skill Level value 20");
      worker.postMessage("setoption name UCI_LimitStrength value false");
      worker.postMessage("ucinewgame");
    } catch (e) {
      // ignore postMessage errors here; caller will handle retries
    }

    return worker;
  };

  const restartEngineWorker = (i) => {
    const worker = engineWorkersRef.current[i];
    if (worker?.__adminWorkerErrorHandler) {
      try { worker.removeEventListener("error", worker.__adminWorkerErrorHandler); } catch {}
      worker.__adminWorkerErrorHandler = null;
    }
    try {
      terminateStockfishWorker(worker);
    } catch {}
    engineWorkersRef.current[i] = null;
  };

  // E1 — Sync settings and trigger re-analysis when engineSettings change.
  // `analyzeBoard` now lives in this hook (P24d), so it is referenced directly.
  useEffect(() => {
    saveEngineSettings(engineSettings);

    if (typeof window !== "undefined") {
      if (!window.__DEPTH_DEBUG__) {
        window.__DEPTH_DEBUG__ = { engineDepth: 0, refDepth: 0, stateDepth: 0 };
      }
      const effectiveDepth = engineSettings.mode === "time" ? (engineSettings.searchTime / 1000) : engineSettings.depthLimit;
      window.__DEPTH_DEBUG__.engineDepth = effectiveDepth;

      if (!window.__DEPTH_DIAG__) {
        window.__DEPTH_DIAG__ = { active: false, sliderChangeTs: null, sliderNewDepth: null, queuedTs: {}, runMultipvResolveTs: {}, queuedStartTs: {} };
      }
      window.__DEPTH_DIAG__.active = true;
      window.__DEPTH_DIAG__.sliderChangeTs = Date.now();
      window.__DEPTH_DIAG__.sliderNewDepth = effectiveDepth;
    }

    for (let i = 0; i < BOARD_COUNT; i++) {
      if (engineOnRef.current[i]) {
        ensureEngine(i);
        analyzeSeqRef.current[i] += 1;
        lastAnalyzedFenRef.current[i] = null;
        lastAnalyzeOkRef.current[i] = false;
        const activeRunKeys = Object.keys(activeRunRef.current);
        for (const key of activeRunKeys) {
          if (key === `${i}-primary` || key === `${i}-other`) {
            const cancel = activeRunRef.current[key];
            if (typeof cancel === "function") {
              try { cancel(); } catch {}
            }
          }
        }
        analyzeBoard(i, true);
      }
    }
  }, [engineSettings]);

  // P24d: analysis pipeline (runMultipv / analyzeBoard / scheduleAnalyze /
  // startKeepAlive / stopKeepAlive).
  const runMultipv = (worker, fen, boardIndex, side = "primary") =>
    new Promise((resolve) => {
      const analysisId = ++analysisIdSeqRef.current;
      const runKey = `${boardIndex}-${side}`;
      const targetRef = side === "primary" ? multiPvPrimaryRef : multiPvOtherRef;
      const setTargetState = side === "primary" ? setMultiPvPrimaryState : setMultiPvOtherState;
      const runEntries = {};
      let highestInfoDepth = 0;
      let done = false;
      let cancelRun = null;
      let searchStarted = false;
      let resolvePendingCancellation = null;
      let timeoutId = null;
      let timeoutGraceId = null;

      // Never reuse a PV/depth from an earlier FEN or search.
      clearMultiPvSide(boardIndex, side);

      if (typeof window !== "undefined" && window.__DEPTH_DIAG__) {
        console.log("[DIAG] START", JSON.stringify({ analysisId, boardIndex, side, event: "START", ts: Date.now() }));
      }

      const cleanup = () => {
        if (timeoutId) clearTimeout(timeoutId);
        if (timeoutGraceId) clearTimeout(timeoutGraceId);
        try {
          worker.removeEventListener("message", onMessage);
        } catch {}
        try {
          worker.removeEventListener("error", onWorkerError);
        } catch {}
        if (activeRunRef.current[runKey] === cancelRun) {
          delete activeRunRef.current[runKey];
        }
        if (typeof window !== "undefined" && window.__DEPTH_DIAG__) {
          console.log("[DIAG] CLEANUP", JSON.stringify({ analysisId, boardIndex, side, event: "CLEANUP", ts: Date.now() }));
        }
      };

      const finish = (completed = false, error = null) => {
        if (done) return;
        done = true;
        cleanup();
        const panelEntries = targetRef.current[boardIndex] || {};
        const list = [];
        // The board-arrow cap is intentionally not applied to analysis data.
        // Keep every requested MultiPV entry (including PV5) for the panel and
        // publish payload; MAX_RENDERED_PVS is board-only.
        const analysisPvCount = Math.max(1, Math.trunc(Number(engineSettingsRef.current.multiPV) || 1));
        for (let idx = 1; idx <= analysisPvCount; idx += 1) {
          const entry = panelEntries[idx];
          if (entry?.sanFirst) {
            list.push(entry.sanFirst);
          }
        }

        // BOARD ARROW POLICY (see buildBoardArrows): the primary side draws the
        // PV1 continuation (4 plies, Green → Blue×3), the opponent side draws
        // the PV1–PV4 candidate first moves (Red → Yellow×3). PV5 never draws.
        // `list` (and the MultiPV state/panel) still carry every candidate.
        if (typeof window !== "undefined" && window.__DEPTH_DIAG__) {
          window.__DEPTH_DIAG__.runMultipvResolveTs = window.__DEPTH_DIAG__.runMultipvResolveTs || {};
          window.__DEPTH_DIAG__.runMultipvResolveTs[boardIndex] = Date.now();
          console.log("[DIAG] RESOLVE", JSON.stringify({ analysisId, boardIndex, side, event: "RESOLVE", completed, depth: highestInfoDepth, ts: Date.now() }));
        }
        resolve({ list, completed, depth: highestInfoDepth, ...(error ? { error } : {}) });
      };

      // Arm the timeout for this MultiPV search. There is no second Stockfish
      const armTimeout = (ms) => {
        if (timeoutId) clearTimeout(timeoutId);
        if (timeoutGraceId) clearTimeout(timeoutGraceId);
        timeoutId = setTimeout(() => {
          if (done) return;
          try { worker.postMessage("stop"); } catch {}
          timeoutGraceId = setTimeout(() => finish(false), 1000);
        }, ms);
      };

      // A stop command also produces a bestmove asynchronously. If a new
      // listener is attached before that response arrives, it can otherwise
      // be mistaken for the new search's bestmove and finalize the run early.
      // Complete the UCI stop/ready barrier before sending this run's `go`.
      const startSearch = () => {
        if (done || searchStarted) return;
        searchStarted = true;
        worker.postMessage("ucinewgame");
        getUCIOptionCommands(engineSettingsRef.current).forEach((cmd) => worker.postMessage(cmd));
        worker.postMessage(`position fen ${fen}`);

        const searchCommand = engineSettingsRef.current.mode === "depth"
          ? `go depth ${engineSettingsRef.current.depthLimit}`
          : `go movetime ${engineSettingsRef.current.searchTime}`;
        worker.postMessage(searchCommand);
        const timeout = engineSettingsRef.current.mode === "depth"
          ? engineSettingsRef.current.depthLimit * 3 * 1000
          : Math.max((engineSettingsRef.current.searchTime / 1000) * 8 * 1000, 5000);
        armTimeout(timeout);
      };

      const onMessage = (e) => {
        const line = typeof e.data === "string" ? e.data : "";
        if (!line) return;

        if (line.trim() === "readyok") {
          if (done) {
            // A cancelled run that had not crossed its ready barrier must
            // consume that readyok before the next run can attach its listener.
            // Otherwise the next run may start on the old barrier response.
            const resolveCancellation = resolvePendingCancellation;
            resolvePendingCancellation = null;
            resolveCancellation?.();
            return;
          }
          startSearch();
          return;
        }

        const parsedInfo = parseStockfishInfoLine(line);
        if (parsedInfo) {
          if (!searchStarted) return;
          const { idx, depth, pv, score, evalStr } = parsedInfo;

          if (typeof window !== "undefined" && window.__DEPTH_DIAG__?.active) {
            console.log("[DIAG] INFO_DEPTH", JSON.stringify({ analysisId, boardIndex, side, event: "INFO_DEPTH", multipvIndex: idx, depth, ts: Date.now() }));
          }
          highestInfoDepth = Math.max(highestInfoDepth, depth);

          const parsed = parsePvToSan(fen, pv);
          if (!parsed?.san || !parsed.from || !parsed.to) return;

          // Decide whether this `info multipv` line should overwrite the stored
          // entry for its candidate. The board-arrow contract requires a STABLE,
          // FINAL state that is never degraded by intermediate Stockfish depth
          // updates:
          //   * The PRIMARY side must show a full 4-ply PV1 continuation (Green
          //     ply 1, then Blue plies 2–4). Stockfish re-search / aspiration
          //     windows can emit a HIGHER-depth line whose principal variation is
          //     SHORTER than an earlier one; blindly keeping the higher depth
          //     clobbers the 4-ply continuation down to 2 plies — the observed
          //   * We therefore keep the LONGEST PV the engine has produced for each
          //     candidate, tie-broken by depth. This makes the committed PV
          //     monotonic (never shrinks) across asynchronous `info` updates, so
          //     the final state, once the engine reaches the target depth, is the
          //     full, deepest, longest continuation — matching the spec exactly.
          const newPlyLen = pv.trim().split(/\s+/).filter(Boolean).length;
          const previous = runEntries[idx];
          const prevPlyLen = previous
            ? previous.pv.trim().split(/\s+/).filter(Boolean).length
            : 0;
          const replace =
            !previous ||
            newPlyLen > prevPlyLen ||
            (newPlyLen === prevPlyLen && depth > previous.depth);
          if (!replace) return;

          const entry = {
            pv,
            pvSanLine: convertPvToSanLine(fen, pv),
            sanFirst: parsed.san,
            from: parsed.from,
            to: parsed.to,
            eval: score,
            evalStr,
            depth,
            rank: idx,
            sideToMove: fen.split(" ")[1] === "b" ? "black" : "white"
          };
          runEntries[idx] = entry;
          targetRef.current[boardIndex] = targetRef.current[boardIndex] || {};
          targetRef.current[boardIndex][idx] = entry;

          if (typeof window !== "undefined" && window.__DEPTH_DEBUG__ && side === "primary" && idx === 1) {
            window.__DEPTH_DEBUG__.refDepth = depth;
          }
          setTargetState((prev) => {
            const next = [...prev];
            next[boardIndex] = { ...targetRef.current[boardIndex] };
            if (typeof window !== "undefined" && window.__DEPTH_DEBUG__ && side === "primary" && boardIndex === 0 && idx === 1) {
              window.__DEPTH_DEBUG__.stateDepth = depth;
            }
            return next;
          });

          return;
        }

        if (line.startsWith("bestmove")) {
          // Ignore the bestmove generated by the stop that precedes the ready
          // barrier. Only the bestmove after this run's `go` may resolve it.
          if (!searchStarted) return;
          finish(true);
        }
      };

      const onWorkerError = (event) => {
        if (done) return;
        finish(false, {
          allocationFailure: event?.error?.name === "StockfishMemoryAllocationError",
          message: event?.error?.message || event?.message || "Stockfish worker failed",
        });
      };

      cancelRun = () => {
        if (done) return;
        done = true;
        try { worker.postMessage("stop"); } catch {}
        if (!searchStarted) {
          // Keep this listener alive until the stop/ready barrier is consumed;
          // resolving immediately would let the next run steal this readyok.
          resolvePendingCancellation = () => {
            cleanup();
            resolve({ list: [], completed: false, cancelled: true, depth: highestInfoDepth });
          };
          return;
        }
        cleanup();
        resolve({ list: [], completed: false, cancelled: true, depth: highestInfoDepth });
      };
      activeRunRef.current[runKey] = cancelRun;
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onWorkerError);
      worker.postMessage("stop");
      worker.postMessage("isready");
      // If a worker fails before readyok, resolve instead of leaving the
      // analysis permanently busy. Normal searches replace this timer in
      // startSearch() via armTimeout().
      timeoutId = setTimeout(() => {
        if (done) {
          const resolveCancellation = resolvePendingCancellation;
          resolvePendingCancellation = null;
          resolveCancellation?.();
          return;
        }
        if (searchStarted) return;
        try { worker.postMessage("stop"); } catch {}
        finish(false);
      }, 5000);
    });

  const analyzeBoard = async (i, force = false) => {
    if (!engineOnRef.current[i]) {
      setBoardEngineUiState(i, "stopped");
      return;
    }
    if (analyzeInFlightRef.current[i]) {
      analyzeQueuedRef.current[i] = true;
      setBoardEngineUiState(i, "waiting");
      if (typeof window !== "undefined" && window.__DEPTH_DIAG__) {
        window.__DEPTH_DIAG__.queuedTs = window.__DEPTH_DIAG__.queuedTs || {};
        window.__DEPTH_DIAG__.queuedTs[i] = Date.now();
         console.log("[DIAG] QUEUE_SET", JSON.stringify({ analysisId: null, boardIndex: i, side: null, event: "QUEUE_SET", ts: Date.now() }));
      }
      return;
    }
    analyzeInFlightRef.current[i] = true;
    const analysisOwnerSeq = ++analysisOwnerSeqRef.current[i];
    setBoardEngineUiState(i, "analyzing");
    const chess = games.current[i];
    if (!chess) {
      analyzeInFlightRef.current[i] = false;
      setBoardEngineUiState(i, engineOnRef.current[i] ? "ready" : "stopped");
      return;
    }
    const fen = chess.fen();
    if (!force && lastAnalyzedFenRef.current[i] === fen && lastAnalyzeOkRef.current[i]) {
      analyzeInFlightRef.current[i] = false;
      setBoardEngineUiState(i, engineOnRef.current[i] ? "ready" : "stopped");
      return;
    }
    lastAnalyzeOkRef.current[i] = false;
    try {
      const worker = ensureEngine(i);

      analyzeSeqRef.current[i] += 1;
      const seq = analyzeSeqRef.current[i];
      const primary = await defaultScheduler.schedule(
        () => runMultipv(worker, fen, i, "primary"),
        { boardIndex: i, side: "primary", priority: 10 }
      );
      if (primary.error) {
        const status = primary.error.allocationFailure ? "memory-error" : "error";
        engineWorkerFailureRef.current[i] = status;
        engineOnRef.current[i] = false;
        setEngineOn((prev) => {
          if (!prev[i]) return prev;
          const next = [...prev];
          next[i] = false;
          return next;
        });
        if (analyzeTimersRef.current[i]) clearTimeout(analyzeTimersRef.current[i]);
        analyzeTimersRef.current[i] = null;
        stopKeepAlive(i);
        restartEngineWorker(i);
        setBoardEngineUiState(i, status);
        return;
      }
      if (primary.cancelled || !engineOnRef.current[i] || analyzeSeqRef.current[i] !== seq) return;

      setBestMoves((prev) => {
        const next = [...prev];
        next[i] = primary.list;
        return next;
      });
      let otherFen = null;
      try {
        const parts = fen.split(" ");
        if (parts.length >= 2) {
          parts[1] = parts[1] === "w" ? "b" : "w";
          otherFen = parts.join(" ");
        }
      } catch {}
      if (!otherFen) return;

      const other = await defaultScheduler.schedule(
        () => runMultipv(worker, otherFen, i, "other"),
        { boardIndex: i, side: "other", priority: 5 }
      );
      if (other.error) {
        const status = other.error.allocationFailure ? "memory-error" : "error";
        engineWorkerFailureRef.current[i] = status;
        engineOnRef.current[i] = false;
        setEngineOn((prev) => {
          if (!prev[i]) return prev;
          const next = [...prev];
          next[i] = false;
          return next;
        });
        if (analyzeTimersRef.current[i]) clearTimeout(analyzeTimersRef.current[i]);
        analyzeTimersRef.current[i] = null;
        stopKeepAlive(i);
        restartEngineWorker(i);
        setBoardEngineUiState(i, status);
        return;
      }
      if (other.cancelled || !engineOnRef.current[i] || analyzeSeqRef.current[i] !== seq) return;

       setBestMovesOther((prev) => {
         const next = [...prev];
         next[i] = other.list;
         return next;
       });
      const ok = primary.list.length > 0 || other.list.length > 0;
      lastAnalyzeOkRef.current[i] = ok;
      lastAnalyzedFenRef.current[i] = fen;
      emptyAnalyzeCountRef.current[i] = ok ? 0 : emptyAnalyzeCountRef.current[i] + 1;
      if (emptyAnalyzeCountRef.current[i] >= 2) {
        emptyAnalyzeCountRef.current[i] = 0;
        restartEngineWorker(i);
      }
      if (!ok && engineOnRef.current[i] && analyzeSeqRef.current[i] === seq) {
        if (analyzeTimersRef.current[i]) clearTimeout(analyzeTimersRef.current[i]);
        analyzeTimersRef.current[i] = setTimeout(() => analyzeBoard(i), ENGINE_RETRY_MS);
      }
    } finally {
      if (analysisOwnerSeqRef.current[i] !== analysisOwnerSeq) return;
      analyzeInFlightRef.current[i] = false;
      if (engineWorkerFailureRef.current[i]) {
        setBoardEngineUiState(i, engineWorkerFailureRef.current[i]);
      } else if (analyzeQueuedRef.current[i] && engineOnRef.current[i]) {
        analyzeQueuedRef.current[i] = false;
        setBoardEngineUiState(i, "waiting");
        if (typeof window !== "undefined" && window.__DEPTH_DIAG__) {
          window.__DEPTH_DIAG__.queuedStartTs = window.__DEPTH_DIAG__.queuedStartTs || {};
          window.__DEPTH_DIAG__.queuedStartTs[i] = Date.now();
           console.log("[DIAG] QUEUE_START", JSON.stringify({ analysisId: null, boardIndex: i, side: null, event: "QUEUE_START", ts: Date.now() }));
        }
        scheduleAnalyze(i);
      } else if (engineOnRef.current[i]) {
        setBoardEngineUiState(i, "ready");
      } else {
        setBoardEngineUiState(i, "stopped");
      }
    }
  };

  const scheduleAnalyze = (i) => {
    if (!engineOnRef.current[i]) return;
    if (analyzeTimersRef.current[i]) {
      clearTimeout(analyzeTimersRef.current[i]);
    }
    analyzeTimersRef.current[i] = setTimeout(() => {
      analyzeBoard(i);
    }, ENGINE_ANALYZE_SCHEDULE_MS);
  };

  const startKeepAlive = (i) => {
    if (keepAliveTimersRef.current[i]) clearInterval(keepAliveTimersRef.current[i]);
    keepAliveTimersRef.current[i] = setInterval(() => {
      if (!engineOnRef.current[i]) return;
      const fen = games.current[i]?.fen?.();
      if (!fen) return;
      const unchanged = fen === lastAnalyzedFenRef.current[i];
      if (unchanged && lastAnalyzeOkRef.current[i]) return;
      analyzeBoard(i, false);
    }, ENGINE_KEEPALIVE_MS);
  };

  const stopKeepAlive = (i) => {
    if (!keepAliveTimersRef.current[i]) return;
    clearInterval(keepAliveTimersRef.current[i]);
    keepAliveTimersRef.current[i] = null;
  };

  // P24e: engine control.
  const toggleEngine = (i) => {
    setEngineOn((prev) => {
      const next = [...prev];
      const nextVal = !next[i];
      next[i] = nextVal;
      engineOnRef.current[i] = nextVal;
      if (!nextVal) {
        engineWorkerFailureRef.current[i] = null;
        analysisOwnerSeqRef.current[i] += 1;
        analyzeSeqRef.current[i] += 1;
        lastAnalyzedFenRef.current[i] = null;
        lastAnalyzeOkRef.current[i] = false;
        emptyAnalyzeCountRef.current[i] = 0;
        clearMultiPvForBoard(i);
        restartEngineWorker(i);
        stopKeepAlive(i);
        setBoardEngineUiState(i, "stopped");
        setBestMoves((prevMoves) => {
          const nextMoves = [...prevMoves];
          nextMoves[i] = [];
          return nextMoves;
        });
        setBestMovesOther((prevMoves) => {
          const nextMoves = [...prevMoves];
          nextMoves[i] = [];
          return nextMoves;
        });
      } else {
        engineWorkerFailureRef.current[i] = null;
        lastAnalyzedFenRef.current[i] = null;
        lastAnalyzeOkRef.current[i] = false;
        emptyAnalyzeCountRef.current[i] = 0;
        ensureEngine(i);
        startKeepAlive(i);
        setBoardEngineUiState(i, "ready");
      }
      return next;
    });
  };

  return {
    engineWorkersRef,
    analyzeTimersRef,
    keepAliveTimersRef,
    analyzeInFlightRef,
    analyzeQueuedRef,
    lastAnalyzedFenRef,
    lastAnalyzeOkRef,
    emptyAnalyzeCountRef,
    engineOnRef,
    analyzeSeqRef,
    analysisIdSeqRef,
    activeRunRef,
    engineOn,
    setEngineOn,
    engineSettings,
    setEngineSettings,
    engineSettingsRef,
    updateEngineSettings,
    bestMoves,
    setBestMoves,
    bestMovesOther,
    setBestMovesOther,
    multiPvPrimaryRef,
    multiPvOtherRef,
    multiPvPrimaryState,
    setMultiPvPrimaryState,
    multiPvOtherState,
    setMultiPvOtherState,
    showMultiPv,
    setShowMultiPv,
    enginePanelStatus,
    setEnginePanelStatus,
    enginePanelBusy,
    setEnginePanelBusy,
    clearMultiPvSide,
    clearMultiPvForBoard,
    setBoardEngineUiState,
    stopEngineAnalysis,
    ensureEngine,
    restartEngineWorker,
    scheduleAnalyze,
    analyzeBoard,
    startKeepAlive,
    stopKeepAlive,
    toggleEngine
  };
}
