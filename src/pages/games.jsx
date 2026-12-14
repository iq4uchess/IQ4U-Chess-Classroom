import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Chess } from "chess.js";
import { Chessground } from "chessground";
import { createMaiaMatchAdapter } from "../engine/matchLab/maiaMatchAdapter.js";
import {
  DEFAULT_MATCH_CONFIG,
  MATCH_ENGINE,
  defaultMaiaSettingsForLevel,
  getLocalEngineSide,
  getPairingMode,
  getLichessSide,
  sanitizeMatchConfig,
} from "../engine/matchLab/config.js";
import { clearActiveMatchSnapshot, createMatchRecord, loadActiveMatchSnapshot, loadMatchLabState, saveActiveMatchSnapshot, saveMatchLabState } from "../engine/matchLab/localStore.js";
import { moveFromUci, runLocalEngineMatch } from "../engine/matchLab/localMatchRunner.js";
import { createStockfishMatchAdapter } from "../engine/matchLab/stockfishMatchAdapter.js";
import { createLichessAuthorizationUrl, createLichessBotClient, disconnectLichess, getLichessAccount, hasLichessToken, loadLichessAccount } from "../engine/matchLab/lichessBotClient.js";
import MatchEngineSettings from "../components/games/MatchEngineSettings.jsx";
import { usePlayTouchAnnotations } from "../hooks/play/usePlayTouchAnnotations.js";
import "./styles/play.css";
import "./styles/games.css";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = ["1", "2", "3", "4", "5", "6", "7", "8"];

function getDests(chess) {
  const dests = new Map();
  const squares = chess.SQUARES || Chess.SQUARES || FILES.flatMap((file) => RANKS.map((rank) => `${file}${rank}`));
  for (const square of squares) dests.set(square, []);
  for (const square of squares) {
    const moves = chess.moves({ square, verbose: true });
    if (moves.length) dests.set(square, moves.map((move) => move.to));
  }
  return dests;
}

function createMatchId() {
  return globalThis.crypto?.randomUUID?.() || `match-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getEngineLabel(engine) {
  return ({ [MATCH_ENGINE.STOCKFISH]: "Stockfish Lite 19", [MATCH_ENGINE.MAIA]: "Maia-2", [MATCH_ENGINE.LICHESS]: "Lichess AI" })[engine] || engine;
}

export default function Games() {
  const navigate = useNavigate();
  const boardRef = useRef(null);
  const chessRef = useRef(null);
  const groundRef = useRef(null);
  const drawingsRef = useRef([]);
  const redoRef = useRef([]);
  const generationRef = useRef(0);
  const runningRef = useRef(false);
  const stockfishProbeRef = useRef(null);
  const activeAdaptersRef = useRef({});
  const activeLichessAbortRef = useRef(null);
  const activeLichessGameRef = useRef(null);
  const activeKindRef = useRef("manual");
  const activeConfigRef = useRef(null);
  const savedActiveSnapshot = useRef(loadActiveMatchSnapshot());
  const autoResumeDoneRef = useRef(false);
  const savedInitial = useRef(loadMatchLabState());
  const [matchConfig, setMatchConfig] = useState(() => savedActiveSnapshot.current && savedActiveSnapshot.current.kind !== "manual"
    ? sanitizeMatchConfig(savedActiveSnapshot.current.config)
    : savedInitial.current.config || sanitizeMatchConfig(DEFAULT_MATCH_CONFIG));
  const [matches, setMatches] = useState(() => savedInitial.current.matches || []);
  const [boardSize, setBoardSize] = useState(420);
  const [orientation, setOrientation] = useState("white");
  const [moveList, setMoveList] = useState([]);
  const [status, setStatus] = useState("Choose engines and settings, then start a match.");
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState("");
  const [running, setRunning] = useState(false);
  const [stockfishOptions, setStockfishOptions] = useState([]);
  const [stockfishLoading, setStockfishLoading] = useState(false);
  const [stockfishLoadError, setStockfishLoadError] = useState("");
  const [gameUrl, setGameUrl] = useState("");
  const [lastResult, setLastResult] = useState("");
  const [lastMoveInfo, setLastMoveInfo] = useState(null);
  const [lichessAccount, setLichessAccount] = useState(() => getLichessAccount());
  const [lichessReady, setLichessReady] = useState(false);

  usePlayTouchAnnotations({ boardRef, groundRef, drawingsRef, userUid: "games-local" });

  const syncBoard = (chess, lastMove = null) => {
    setMoveList(chess.history());
    const moves = chess.history({ verbose: true }).map((move) => move.lan);
    if (activeLichessGameRef.current) {
      saveActiveMatchSnapshot({ kind: "lichess", moves, config: activeConfigRef.current, gameId: activeLichessGameRef.current.gameId, gameUrl: activeLichessGameRef.current.gameUrl });
    } else if (runningRef.current && activeKindRef.current === "local") {
      saveActiveMatchSnapshot({ kind: "local", moves, config: activeConfigRef.current });
    } else if (!runningRef.current) {
      saveActiveMatchSnapshot({ kind: "manual", moves, config: matchConfig });
    }
    groundRef.current?.set({
      fen: chess.fen(),
      turnColor: chess.turn() === "w" ? "white" : "black",
      lastMove: lastMove ? [lastMove.from, lastMove.to] : undefined,
      movable: { color: runningRef.current ? null : "both", dests: getDests(chess) },
    });
  };

  useEffect(() => {
    const chess = new Chess();
    const initialSnapshot = savedActiveSnapshot.current;
    if (initialSnapshot) {
      for (const uci of initialSnapshot.moves) {
        const candidate = moveFromUci(uci);
        if (!candidate) break;
        try { if (!chess.move(candidate)) break; } catch { break; }
      }
      if (initialSnapshot.kind !== "manual") activeKindRef.current = initialSnapshot.kind;
    }
    chessRef.current = chess;
    const ground = Chessground(boardRef.current, {
      fen: chess.fen(),
      turnColor: "white",
      orientation: "white",
      coordinates: true,
      draggable: { enabled: true, deleteOnDropOff: false },
      movable: { free: false, color: "both", dests: getDests(chess), showDests: true },
      selectable: { enabled: true },
      drawable: { enabled: true, visible: true, shapes: [], onChange: (shapes) => { drawingsRef.current = shapes || []; } },
      events: {
        move: (orig, dest) => {
          const currentChess = chessRef.current;
          if (runningRef.current) {
            groundRef.current?.set({ fen: currentChess.fen(), movable: { color: null, dests: getDests(currentChess) } });
            return;
          }
          let move;
          try { move = currentChess.move({ from: orig, to: dest, promotion: "q" }); } catch { move = null; }
          if (!move) {
            groundRef.current?.set({ fen: currentChess.fen(), movable: { dests: getDests(currentChess) } });
            return;
          }
          redoRef.current = [];
          setLastResult("");
          setGameUrl("");
          syncBoard(currentChess, move);
        },
      },
    });
    groundRef.current = ground;
    setMoveList(chess.history());
    return () => {
      generationRef.current += 1;
      runningRef.current = false;
      activeLichessAbortRef.current?.abort();
      for (const adapter of Object.values(activeAdaptersRef.current)) adapter?.dispose?.();
      activeAdaptersRef.current = {};
      stockfishProbeRef.current?.dispose?.();
      stockfishProbeRef.current = null;
      ground.destroy?.();
      groundRef.current = null;
    };
    // The board owns its first chess instance. Game handlers access the refs above.
  }, []);

  useEffect(() => {
    const size = `min(${boardSize}px, calc(100vw - 48px))`;
    if (boardRef.current) {
      boardRef.current.style.width = size;
      boardRef.current.style.height = size;
      requestAnimationFrame(() => {
        groundRef.current?.state?.dom?.bounds?.clear?.();
        groundRef.current?.redrawAll?.();
      });
    }
  }, [boardSize]);

  useEffect(() => {
    try {
      saveMatchLabState({ config: matchConfig, matches });
      setStorageError("");
    } catch (saveError) {
      setStorageError(saveError?.message || "Could not save Match Lab history/settings in this browser.");
    }
  }, [matchConfig, matches]);

  useEffect(() => {
    let active = true;
    loadLichessAccount().then((account) => {
      if (active) setLichessAccount(account);
    }).catch((accountError) => {
      if (active) setError(accountError?.message || "Could not check the saved Lichess connection.");
    }).finally(() => {
      if (active) setLichessReady(true);
    });
    return () => { active = false; };
  }, []);

  const stockfishSelected = matchConfig.whiteEngine === MATCH_ENGINE.STOCKFISH || matchConfig.blackEngine === MATCH_ENGINE.STOCKFISH;
  useEffect(() => {
    if (!stockfishSelected) {
      stockfishProbeRef.current?.dispose?.();
      stockfishProbeRef.current = null;
      setStockfishOptions([]);
      setStockfishLoading(false);
      setStockfishLoadError("");
      return undefined;
    }
    if (stockfishProbeRef.current) return undefined;
    const adapter = createStockfishMatchAdapter();
    stockfishProbeRef.current = adapter;
    let active = true;
    setStockfishLoading(true);
    setStockfishLoadError("");
    adapter.initialize().then(({ options }) => {
      if (active) setStockfishOptions([...options.values()].sort((a, b) => a.name.localeCompare(b.name)));
    }).catch((loadError) => {
      if (active) setStockfishLoadError(loadError?.message || "Could not read Stockfish UCI options.");
    }).finally(() => {
      if (active) setStockfishLoading(false);
    });
    return () => {
      active = false;
      if (stockfishProbeRef.current === adapter) {
        adapter.dispose();
        stockfishProbeRef.current = null;
      }
    };
  }, [stockfishSelected]);

  const updateEngineSelection = (side, engine) => {
    const otherSide = side === "white" ? "black" : "white";
    setMatchConfig((previous) => {
      const next = { ...previous, [side === "white" ? "whiteEngine" : "blackEngine"]: engine };
      const otherKey = otherSide === "white" ? "whiteEngine" : "blackEngine";
      if (engine === MATCH_ENGINE.LICHESS && next[otherKey] === MATCH_ENGINE.LICHESS) next[otherKey] = MATCH_ENGINE.MAIA;
      else if (engine !== MATCH_ENGINE.LICHESS && next[otherKey] === engine) next[otherKey] = engine === MATCH_ENGINE.MAIA ? MATCH_ENGINE.STOCKFISH : MATCH_ENGINE.MAIA;
      return sanitizeMatchConfig(next);
    });
  };

  const updateSideSettings = (side, engineKey, field, value) => {
    setMatchConfig((previous) => {
      const sideSettings = previous[side];
      let nextEngineSettings;
      if (engineKey === "maia") {
        nextEngineSettings = field === "levelPreset"
          ? defaultMaiaSettingsForLevel(value)
          : { ...sideSettings.maia, [field]: value };
      } else if (field === "option") {
        nextEngineSettings = { ...sideSettings.stockfish, options: { ...sideSettings.stockfish.options, [value.name]: value.value } };
      } else {
        nextEngineSettings = { ...sideSettings.stockfish, [field]: value };
      }
      return sanitizeMatchConfig({ ...previous, [side]: { ...sideSettings, [engineKey]: nextEngineSettings } });
    });
  };

  const createAdapter = (engine) => {
    if (engine === MATCH_ENGINE.STOCKFISH) {
      if (stockfishProbeRef.current) {
        const adapter = stockfishProbeRef.current;
        stockfishProbeRef.current = null;
        return adapter;
      }
      return createStockfishMatchAdapter();
    }
    if (engine === MATCH_ENGINE.MAIA) return createMaiaMatchAdapter();
    throw new Error("Lichess AI does not run as a local engine.");
  };

  const saveFinishedMatch = (config, recordStatus, result, remoteUrl = "") => {
    const chess = chessRef.current;
    if (!chess) return;
    chess.header("Event", "IQ4U AI Match Lab");
    chess.header("White", getEngineLabel(config.whiteEngine));
    chess.header("Black", getEngineLabel(config.blackEngine));
    chess.header("Result", result || "*");
    const record = createMatchRecord({ id: createMatchId(), config, chess, status: recordStatus, result: result || "*", gameUrl: remoteUrl });
    setMatches((previous) => [record, ...previous].slice(0, 100));
    setLastResult(result || "*");
  };

  const teardownActiveAdapters = async () => {
    const adapters = Object.values(activeAdaptersRef.current);
    activeAdaptersRef.current = {};
    await Promise.all(adapters.map((adapter) => Promise.resolve(adapter?.dispose?.()).catch(() => {})));
  };

  const startLocalMatch = async (runId, config, resumeSnapshot = null) => {
    const chess = chessRef.current;
    if (!resumeSnapshot || resumeSnapshot.kind !== "local") {
      chess.reset();
      chess.header("Event", "IQ4U AI Match Lab");
    } else {
      chess.reset();
      for (const uci of resumeSnapshot.moves || []) {
        const candidate = moveFromUci(uci);
        if (!candidate) break;
        try { if (!chess.move(candidate)) break; } catch { break; }
      }
    }
    activeKindRef.current = "local";
    activeConfigRef.current = config;
    redoRef.current = [];
    syncBoard(chess);
    setLastResult("");
    setGameUrl("");

    const adapters = {
      white: createAdapter(config.whiteEngine),
      black: createAdapter(config.blackEngine),
    };
    activeAdaptersRef.current = adapters;
    setStatus("Loading engines and Maia model…");
    await Promise.all(Object.values(adapters).map((adapter) => adapter.initialize()));
    if (generationRef.current !== runId) return;
    setStatus("Engines ready. Match running.");
    const settingsByColor = {
      white: config.whiteEngine === MATCH_ENGINE.STOCKFISH ? config.white.stockfish : config.white.maia,
      black: config.blackEngine === MATCH_ENGINE.STOCKFISH ? config.black.stockfish : config.black.maia,
    };
    const result = await runLocalEngineMatch({
      chess,
      adapters,
      settingsByColor,
      isCurrent: () => generationRef.current === runId && runningRef.current,
      onThinking: ({ color, turnCount }) => setStatus(`${getEngineLabel(config[`${color}Engine`])} thinking as ${color} · move ${Math.floor(turnCount / 2) + 1}…`),
      onMove: ({ move, color, turnCount, result: positionResult }) => {
        syncBoard(chess, move);
        setLastMoveInfo({ color, san: move.san, turnCount });
        if (positionResult !== "*") setStatus(positionResult === "1/2-1/2" ? "Game drawn." : `${getEngineLabel(config[`${color}Engine`])} wins.`);
      },
    });
    if (generationRef.current !== runId || result.status === "aborted") return;
    runningRef.current = false;
    setRunning(false);
    const winner = result.result === "1-0" ? getEngineLabel(config.whiteEngine) : result.result === "0-1" ? getEngineLabel(config.blackEngine) : "Draw";
    setStatus(`Match complete · ${winner} · ${result.result}`);
    clearActiveMatchSnapshot();
    saveFinishedMatch(config, result.status, result.result);
    await teardownActiveAdapters();
    syncBoard(chess);
  };

  const startLichessMatch = async (runId, config, resumeSnapshot = null) => {
    const localSide = getLocalEngineSide(config);
    const lichessSide = getLichessSide(config);
    const localEngine = config[`${localSide}Engine`];
    const botColor = localSide;
    const chess = new Chess();
    if (resumeSnapshot?.kind === "lichess") {
      for (const uci of resumeSnapshot.moves || []) {
        const candidate = moveFromUci(uci);
        if (!candidate) break;
        try { if (!chess.move(candidate)) break; } catch { break; }
      }
    }
    chessRef.current = chess;
    activeKindRef.current = "lichess";
    activeConfigRef.current = config;
    redoRef.current = [];
    syncBoard(chess);
    setLastResult("");
    setGameUrl(resumeSnapshot?.gameUrl || "");

    const adapter = createAdapter(localEngine);
    activeAdaptersRef.current = { [localSide]: adapter };
    setStatus(`Loading ${getEngineLabel(localEngine)} before creating the Lichess game…`);
    await adapter.initialize();
    if (generationRef.current !== runId || !runningRef.current) return;

    const client = createLichessBotClient();
    const abortController = new AbortController();
    activeLichessAbortRef.current = abortController;
    setStatus(resumeSnapshot ? "Reconnecting to the saved Lichess game…" : `Starting Lichess AI level ${config.lichessLevel}…`);
    const challenge = resumeSnapshot?.kind === "lichess"
      ? { gameId: resumeSnapshot.gameId, gameUrl: resumeSnapshot.gameUrl, botColor }
      : await client.createAiGame({ level: config.lichessLevel, botColor, signal: abortController.signal });
    if (generationRef.current !== runId || !runningRef.current) {
      if (!resumeSnapshot) await client.abortGame(challenge.gameId).catch(() => {});
      return;
    }
    activeLichessGameRef.current = { ...challenge, client, finalized: false, pendingMove: false, lastSubmittedTurn: -1 };
    saveActiveMatchSnapshot({ kind: "lichess", moves: chess.history({ verbose: true }).map((move) => move.lan), config, gameId: challenge.gameId, gameUrl: challenge.gameUrl });
    setGameUrl(challenge.gameUrl);
    setStatus(`Connected to Lichess AI level ${config.lichessLevel}. Waiting for the first position…`);

    const finishRemoteMatch = async (recordStatus, result) => {
      const activeGame = activeLichessGameRef.current;
      if (!activeGame || activeGame.finalized || generationRef.current !== runId) return;
      activeGame.finalized = true;
      runningRef.current = false;
      setRunning(false);
      const label = result === "1-0" ? getEngineLabel(config.whiteEngine) : result === "0-1" ? getEngineLabel(config.blackEngine) : "Draw";
      setLastResult(result || "*");
      setStatus(recordStatus === "aborted" ? "Lichess game aborted." : `Lichess match complete · ${label} · ${result}`);
      saveFinishedMatch(config, recordStatus, result || "*", challenge.gameUrl);
      syncBoard(chessRef.current);
      clearActiveMatchSnapshot();
      activeLichessGameRef.current = null;
      activeLichessAbortRef.current = null;
      await teardownActiveAdapters();
    };

    const processGameEvent = async (event) => {
      if (generationRef.current !== runId || !runningRef.current) return;
      const activeGame = activeLichessGameRef.current;
      if (!activeGame || activeGame.finalized) return;
      const gameState = event?.type === "gameFull" ? event.state : event?.type === "gameState" ? event : null;
      if (!gameState) return;
      const moveStrings = typeof gameState.moves === "string" ? gameState.moves.trim().split(/\s+/).filter(Boolean) : [];
      const current = new Chess();
      const appliedMoves = [];
      for (const uci of moveStrings) {
        const candidate = moveFromUci(uci);
        if (!candidate) throw new Error(`Lichess sent an invalid move (${uci}).`);
        let move;
        try { move = current.move(candidate); } catch { move = null; }
        if (!move) throw new Error(`Lichess move could not be applied (${uci}).`);
        appliedMoves.push(move);
      }
      chessRef.current = current;
      syncBoard(current, appliedMoves.at(-1) || null);
      if (gameState.status && gameState.status !== "started") {
        const result = gameState.winner === "white" ? "1-0" : gameState.winner === "black" ? "0-1" : "1/2-1/2";
        await finishRemoteMatch(gameState.status === "aborted" ? "aborted" : result === "1/2-1/2" ? "draw" : "complete", result);
        return;
      }
      const turnSide = current.turn() === "w" ? "white" : "black";
      if (turnSide !== botColor) {
        setStatus(`Lichess AI thinking as ${lichessSide} · move ${Math.floor(moveStrings.length / 2) + 1}…`);
        return;
      }
      if (activeGame.pendingMove || activeGame.lastSubmittedTurn === moveStrings.length) return;
      activeGame.pendingMove = true;
      activeGame.lastSubmittedTurn = moveStrings.length;
      setStatus(`${getEngineLabel(localEngine)} thinking as ${localSide} · move ${Math.floor(moveStrings.length / 2) + 1}…`);
      const settings = localEngine === MATCH_ENGINE.STOCKFISH ? config[localSide].stockfish : config[localSide].maia;
      const uci = await adapter.requestBestMove(current.fen(), settings);
      if (generationRef.current !== runId || !runningRef.current || !uci) return;
      const candidate = moveFromUci(uci);
      const verification = new Chess(current.fen());
      let legalMove;
      try { legalMove = candidate && verification.move(candidate); } catch { legalMove = null; }
      if (!legalMove) throw new Error(`${getEngineLabel(localEngine)} returned an illegal Lichess move (${uci}).`);
      await client.sendMove(challenge.gameId, uci);
      activeGame.pendingMove = false;
      setStatus(`${getEngineLabel(localEngine)} played ${legalMove.san}; waiting for Lichess…`);
    };

    try {
      await client.streamGame(challenge.gameId, { signal: abortController.signal, onEvent: processGameEvent });
      if (generationRef.current === runId && runningRef.current && activeLichessGameRef.current && !activeLichessGameRef.current.finalized) {
        throw new Error("Lichess game stream ended before a result arrived.");
      }
    } finally {
      if (activeLichessAbortRef.current === abortController) activeLichessAbortRef.current = null;
    }
  };

  const startMatch = async (resumeSnapshot = null) => {
    if (runningRef.current) return;
    const config = sanitizeMatchConfig(resumeSnapshot?.config || matchConfig);
    if (resumeSnapshot) setMatchConfig(config);
    const mode = getPairingMode(config);
    if (mode === "lichess" && !hasLichessToken()) {
      setError("Connect the dedicated Lichess Bot account before starting.");
      return;
    }
    if (config.whiteEngine === config.blackEngine) {
      setError("Choose two different local engines.");
      return;
    }
    const runId = ++generationRef.current;
    runningRef.current = true;
    setRunning(true);
    setError("");
    setStatus("Starting engines…");
    groundRef.current?.set({ movable: { color: null } });
    try {
      if (mode === "lichess") await startLichessMatch(runId, config, resumeSnapshot);
      else await startLocalMatch(runId, config, resumeSnapshot);
    } catch (matchError) {
      if (generationRef.current === runId) {
        const remoteGame = activeLichessGameRef.current;
        activeLichessAbortRef.current?.abort();
        activeLichessAbortRef.current = null;
        if (remoteGame) {
          saveActiveMatchSnapshot({ kind: "lichess", moves: chessRef.current?.history({ verbose: true }).map((move) => move.lan) || [], config, gameId: remoteGame.gameId, gameUrl: remoteGame.gameUrl });
        }
        activeLichessGameRef.current = null;
        runningRef.current = false;
        setRunning(false);
        setError(matchError?.message || "The match could not start.");
        setStatus("Match stopped because an engine or API request failed.");
        await teardownActiveAdapters();
        if (!remoteGame) syncBoard(chessRef.current);
      }
    }
  };

  useEffect(() => {
    if (autoResumeDoneRef.current) return;
    const snapshot = savedActiveSnapshot.current;
    if (!snapshot || snapshot.kind === "manual") return;
    if (snapshot.kind === "lichess" && !lichessReady) return;
    if (snapshot.kind === "lichess" && !lichessAccount) return;
    autoResumeDoneRef.current = true;
    void startMatch(snapshot);
  }, [lichessReady, lichessAccount]);

  const stopMatch = async () => {
    if (!runningRef.current) return;
    const remoteGame = activeLichessGameRef.current;
    const wasLichess = Boolean(remoteGame);
    const config = sanitizeMatchConfig(matchConfig);
    runningRef.current = false;
    generationRef.current += 1;
    setRunning(false);
    activeLichessAbortRef.current?.abort();
    activeLichessAbortRef.current = null;
    for (const adapter of Object.values(activeAdaptersRef.current)) adapter?.cancelSearch?.();
    if (remoteGame) activeLichessGameRef.current = null;
    await teardownActiveAdapters();
    if (remoteGame) {
      try { await remoteGame.client.abortGame(remoteGame.gameId); } catch (abortError) { setError(abortError?.message || "The remote game could not be aborted through Lichess."); }
    }
    clearActiveMatchSnapshot();
    setStatus(wasLichess ? "Lichess game stopped." : "Match stopped.");
    saveFinishedMatch(config, "aborted", "*", gameUrl);
    syncBoard(chessRef.current);
  };

  const resetBoard = () => {
    if (runningRef.current) return;
    const chess = chessRef.current;
    chess?.reset();
    redoRef.current = [];
    setLastResult("");
    setLastMoveInfo(null);
    syncBoard(chess);
    setStatus("Board reset. Ready for a match.");
  };

  const undoMove = () => {
    if (runningRef.current) return;
    const chess = chessRef.current;
    const move = chess?.undo();
    if (!move) return;
    redoRef.current.push(move);
    syncBoard(chess, move);
  };

  const redoMove = () => {
    if (runningRef.current || !redoRef.current.length) return;
    const chess = chessRef.current;
    const move = redoRef.current.pop();
    try { chess.move(move); } catch { return; }
    syncBoard(chess, move);
  };

  const copyCurrentPgn = async () => {
    const chess = chessRef.current;
    if (!chess) return;
    const headers = chess.getHeaders?.() || {};
    if (!headers.Event) chess.header("Event", "IQ4U Match Lab");
    chess.header("Result", lastResult || "*");
    const pgn = chess.pgn({ maxWidth: 80, newline: "\n" });
    try {
      await navigator.clipboard.writeText(pgn);
      setStatus("PGN copied. Paste it into Game Analysis.");
    } catch {
      const field = document.createElement("textarea");
      field.value = pgn;
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      const copied = document.execCommand("copy");
      field.remove();
      setStatus(copied ? "PGN copied. Paste it into Game Analysis." : "Could not copy PGN from this browser.");
    }
  };

  const flipBoard = () => {
    const next = orientation === "white" ? "black" : "white";
    setOrientation(next);
    groundRef.current?.set({ orientation: next });
  };

  const openSavedMatch = (record) => {
    if (runningRef.current) return;
    const chess = new Chess();
    for (const uci of record.moves || []) {
      const candidate = moveFromUci(uci);
      if (!candidate) break;
      try { if (!chess.move(candidate)) break; } catch { break; }
    }
    chessRef.current = chess;
    setMatchConfig(sanitizeMatchConfig(record.settings || DEFAULT_MATCH_CONFIG));
    setGameUrl(record.gameUrl || "");
    setLastResult(record.result || "");
    setStatus(`Loaded saved ${record.status} match · ${record.result || "*"}`);
    syncBoard(chess);
  };

  const exportPgn = (record) => {
    const blob = new Blob([record.pgn || ""], { type: "application/x-chess-pgn;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `iq4u-match-${record.id}.pgn`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const requestUciButton = async (name) => {
    let temporaryAdapter = null;
    try {
      let adapter = stockfishProbeRef.current;
      if (!adapter) {
        temporaryAdapter = createStockfishMatchAdapter();
        adapter = temporaryAdapter;
        const { options } = await adapter.initialize();
        setStockfishOptions([...options.values()].sort((a, b) => a.name.localeCompare(b.name)));
      }
      await adapter.triggerButton(name);
    } catch (buttonError) {
      setError(buttonError?.message || `Could not run ${name}.`);
    } finally {
      temporaryAdapter?.dispose();
    }
  };

  const mode = getPairingMode(matchConfig);
  const lichessSide = getLichessSide(matchConfig);
  const localSide = mode === "lichess" ? getLocalEngineSide(matchConfig) : null;

  return <div className="match-lab-page">
    <header className="match-lab-header">
      <div><h1>AI Match Lab</h1><p>Tune Stockfish Lite and Maia-2, then run one engine match at a time.</p></div>
      <button type="button" className="match-lab-back" onClick={() => navigate("/")}>Back to Dashboard</button>
    </header>

    <div className="match-lab-layout">
      <section className="match-lab-card match-lab-board-card" aria-label="Match board">
        <div className="match-lab-status" data-running={running} role="status" aria-live="polite">{status}</div>
        {error && <div className="match-lab-error" role="alert">{error}</div>}
        {lastResult && <div className="match-lab-status">Result: {lastResult}{lastMoveInfo ? ` · Last move ${lastMoveInfo.san}` : ""}</div>}
        {gameUrl && <a href={gameUrl} target="_blank" rel="noreferrer">Open Lichess game</a>}
        <div ref={boardRef} className="chessboard-container match-lab-board" style={{ "--match-board-size": `${boardSize}px` }} />
        <label className="match-lab-size"><span>Board size · {boardSize}px</span><input type="range" min="260" max="900" step="10" value={boardSize} onChange={(event) => setBoardSize(Number(event.target.value))} /></label>
        <div className="match-lab-board-actions">
          <button type="button" onClick={undoMove} disabled={running || moveList.length === 0}>Undo</button>
          <button type="button" onClick={redoMove} disabled={running || redoRef.current.length === 0}>Redo</button>
          <button type="button" onClick={flipBoard}>Flip board</button>
          <button type="button" onClick={resetBoard} disabled={running}>Reset</button>
          <button type="button" onClick={copyCurrentPgn} disabled={moveList.length === 0}>Copy PGN</button>
        </div>
        <ol className="match-lab-moves" aria-label="Moves">
          {Array.from({ length: Math.ceil(moveList.length / 2) }, (_, index) => <li key={index}>{moveList[index * 2]}{moveList[index * 2 + 1] ? ` ${moveList[index * 2 + 1]}` : ""}</li>)}
        </ol>
      </section>

      <section className="match-lab-card match-lab-config" aria-label="Engine match configuration">
        <div className="match-lab-config-section">
          <h3>Choose engines</h3>
          <div className="match-lab-pairing">
            {(["white", "black"]).map((side) => <label className="match-lab-field" key={side}><span>{side === "white" ? "White" : "Black"}</span><select value={matchConfig[`${side}Engine`]} disabled={running} onChange={(event) => updateEngineSelection(side, event.target.value)}><option value={MATCH_ENGINE.STOCKFISH}>Stockfish Lite 19</option><option value={MATCH_ENGINE.MAIA}>Maia-2</option><option value={MATCH_ENGINE.LICHESS}>Lichess AI</option></select></label>)}
          </div>
          <p className="match-lab-muted">Local mode runs Stockfish Lite vs Maia-2. For Lichess mode, choose Lichess AI for one color and a local engine for the other; the local engine plays for your Bot account.</p>
        </div>

        {mode === "lichess" && <div className="match-lab-config-section">
          <h3>Lichess AI</h3>
          <label className="match-lab-field"><span>AI level (1–8)</span><select value={matchConfig.lichessLevel} disabled={running} onChange={(event) => setMatchConfig((previous) => sanitizeMatchConfig({ ...previous, lichessLevel: event.target.value }))}>{Array.from({ length: 8 }, (_, index) => <option key={index + 1} value={index + 1}>Level {index + 1}</option>)}</select></label>
          <p className="match-lab-muted">Casual 5+0 game. Lichess AI plays {lichessSide}; {getEngineLabel(matchConfig[`${localSide}Engine`])} plays {localSide}. Connect a dedicated Bot account to start.</p>
          {lichessAccount ? <p className="match-lab-muted">Connected as {lichessAccount.username} · Bot account</p> : <p className="match-lab-muted">Not connected</p>}
          {lichessAccount ? <button type="button" className="match-lab-small-button" disabled={running} onClick={async () => { try { await disconnectLichess(); setLichessAccount(null); setStatus("Lichess Bot disconnected."); } catch (disconnectError) { setError(disconnectError?.message || "Could not disconnect the Lichess Bot."); } }}>Disconnect</button> : <button type="button" className="match-lab-small-button" disabled={running} onClick={async () => {
            setError("");
            try { window.location.assign(await createLichessAuthorizationUrl()); }
            catch (connectError) { setError(connectError?.message || "Could not start Lichess OAuth."); }
          }}>Connect Lichess Bot</button>}
        </div>}

        {(["white", "black"]).map((side) => <div className="match-lab-config-section" key={side}>
          <fieldset className="match-lab-settings-fieldset" disabled={running}>
          <MatchEngineSettings
            side={side}
            engine={matchConfig[`${side}Engine`]}
            settings={matchConfig[side]}
            uciOptions={stockfishOptions}
            stockfishLoading={stockfishLoading}
            onChange={(engineKey, field, value) => updateSideSettings(side, engineKey, field, value)}
            onUciButton={requestUciButton}
          />
          </fieldset>
        </div>)}

        {stockfishLoadError && <div className="match-lab-error" role="alert">{stockfishLoadError}</div>}
        <button type="button" className={`match-lab-start${running ? " match-lab-stop" : ""}`} onClick={running ? stopMatch : startMatch}>{running ? "Stop match" : "Start match"}</button>
        {storageError && <p className="match-lab-storage-error" role="alert">Settings/history could not be saved: {storageError}</p>}
      </section>

      <section className="match-lab-card match-lab-history" aria-label="Saved match history">
        <h3>Local match history</h3>
        <p className="match-lab-muted">Match history and the active board are saved in this browser. The Lichess connection is stored securely on the server and remains connected until you disconnect it or revoke it on Lichess.</p>
        {!matches.length ? <p className="match-lab-muted">Completed matches will appear here.</p> : <div className="match-lab-history-list">
          {matches.map((record) => <article className="match-lab-history-item" key={record.id}>
            <div className="match-lab-history-title"><strong>{getEngineLabel(record.whiteEngine)} vs {getEngineLabel(record.blackEngine)}</strong><br /><span>{new Date(record.createdAt).toLocaleString()} · {record.status} · {record.result}</span></div>
            <div className="match-lab-history-actions">
              <button type="button" onClick={() => openSavedMatch(record)}>Load</button>
              <button type="button" onClick={() => exportPgn(record)}>Export PGN</button>
              {record.gameUrl && <a href={record.gameUrl} target="_blank" rel="noreferrer">Lichess</a>}
              <button type="button" onClick={() => setMatches((previous) => previous.filter((item) => item.id !== record.id))}>Delete</button>
            </div>
          </article>)}
        </div>}
      </section>
    </div>
  </div>;
}
