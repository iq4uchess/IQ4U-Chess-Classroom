// Play board core state + refs + functions (extracted from src/pages/play.jsx in refactor phase H7).
//
// Owns the board/AI/room reconciliation functions: updateNotation, updateGround, applyMove,
// handlePlayerMove, initBoard, pushLive, syncRoomBoard, syncRoomMove, applyRemoteBoardState,
// hydrateRoomBoardFromServer, syncChessFromGround, resetPositionPlayState, getRoomMovePermission.
// It is EFFECT-FREE and receives `triggerAiMoveSoon` (the stable per-render function returned by
// `usePlayAiEngine`, per blueprint §3/§4).
//
// Closure-capture contract (preserves the original `Play()` semantics byte-for-byte, including the
// known quirks D1/D2/B4): every cross-hook value (refs, state setters, and the three raw state
// reads `editorMode`/`currentRoom`/`user`) is passed through the single `deps` object that is
// captured by the render in which each function is created. Because `initBoard` is created fresh
// every render and is invoked only from the E02 `[]` mount effect, the Chessground `events.*`
// closures capture the MOUNT-render `deps` — exactly like the original mount-render `Play()`
// closures (so `updateGround`'s `!!editorMode`, `initBoard`'s `!!editorMode`, the `dropOff`
// `if (!editorMode) return` guard, and `handlePlayerMove`'s `!currentRoom` all read the mount-time
// values). Direct calls from the other effects capture the render in which those effects were
// (re)created, matching the original. No value is read through a `depsRef` indirection, so no
// behavior is "fixed" by accident.
import { Chess } from "chess.js";
import { useRef } from "react";
import { isAutomaticGameOver } from "../../utils/gameOutcome.js";
import { writeBoardAnnotations } from "../../services/firebase.js";
import { onlyUserBoardShapes } from "../../utils/boardAnnotations.js";
import { Chessground } from "chessground";
import { finalizePreviousPlayGameCall } from "../../services/playTrainingService.js";
import { ref, get, update } from "firebase/database";
import { db, updateLiveBoard, updateRoomBoard, updateRoomDrawings, applyRoomMove, normalizeFen } from "../../services/firebase";
import { fetchRoomBoard } from "../../services/playRoomService.js";
import { getDests } from "../../utils/playChess.js";
import { getRoomMovePermission as computeRoomMovePermission } from "../../utils/playRoomPerm.js";

const MAX_SAVED_PLAY_GAME_ARCHIVE_BYTES = 400 * 1024;

export function usePlayBoardCore(triggerAiMoveSoon, deps) {
  const legalDestsRef = useRef(null);
  const savedGamePersistTimersRef = useRef(new Map());
  const savedGamePersistWritesRef = useRef(new Map());

  const notifyTrainingMoveCommitted = ({ originalFen, ply, move, isRoom = false } = {}) => {
    try {
      deps.trainingMoveCommittedRef?.current?.({ originalFen, ply, move, isRoom });
    } catch {}
  };

  const getRoomMovePermission = () => computeRoomMovePermission({
    currentRoomRef: deps.currentRoomRef,
    isParticipantRef: deps.isParticipantRef,
    spectatingRef: deps.spectatingRef,
    roomGameConfigLoadedRef: deps.roomGameConfigLoadedRef,
    roomStatusRef: deps.roomStatusRef,
    roomGameConfigRef: deps.roomGameConfigRef,
    userUidRef: deps.userUidRef,
    chessRef: deps.chessRef
  });

  const updateNotation = () => {
    const chess = deps.chessRef.current;
    if (!chess) return;
    let moves = chess.history({ verbose: true });
    const previous = deps.moveHistoryRef.current || [];
    const previousLast = previous[previous.length - 1];
    let startingFen = deps.gameStartFenRef.current;
    let rebuild;
    const currentFen = chess.fen();
    const replayLine = (fen, line, expectedFen) => {
      chess.load(normalizeFen(fen));
      for (const savedMove of line) {
        const replayed = chess.move({ from: savedMove.from, to: savedMove.to, promotion: savedMove.promotion || "q" });
        if (!replayed) throw new Error("Saved move history is no longer legal from its starting FEN.");
      }
      if (expectedFen && chess.fen() !== normalizeFen(expectedFen)) {
        throw new Error("Saved move history does not reach the current board position.");
      }
    };

    // FEN loads clear chess.js history. If the board was reloaded at the last
    // known position, replay the saved line; if a move was just made from that
    // loaded position, join it to the saved line before rebuilding chess.js.
    if (moves.length && previous.length && moves[0].before === previousLast?.fen) {
      rebuild = [...previous, ...moves];
      startingFen = deps.gameStartFenRef.current || previous[0]?.before || previous[0]?.fen;
      try {
        replayLine(startingFen, rebuild, currentFen);
        moves = chess.history({ verbose: true });
      } catch {
        try { chess.load(normalizeFen(currentFen)); } catch {}
        rebuild = moves;
        startingFen = moves[0]?.before || chess.fen();
      }
    } else if (moves.length) {
      rebuild = moves;
      startingFen = moves[0]?.before || chess.fen();
    } else if (previous.length && previousLast?.fen === chess.fen()) {
      rebuild = previous;
      startingFen = startingFen || previous[0]?.before || previous[0]?.fen;
      try {
        replayLine(startingFen, rebuild, currentFen);
        moves = chess.history({ verbose: true });
      } catch {
        try { chess.load(normalizeFen(currentFen)); } catch {}
        rebuild = [];
        startingFen = currentFen;
      }
    } else {
      rebuild = [];
      startingFen = chess.fen();
    }

    deps.gameStartFenRef.current = startingFen || chess.fen();
    rebuild = rebuild.map((m) => ({
      san: m.san,
      fen: m.after,
      before: m.before,
      from: m.from,
      to: m.to,
      promotion: m.promotion || null
    }));
    deps.setNotation(rebuild.map((m) => m.san));
    deps.moveHistoryRef.current = rebuild;
    deps.setMoveHistory(rebuild);
    deps.setSelectedMoveIndex(rebuild.length - 1);
    if (deps.groundRef.current) {
      const last = rebuild[rebuild.length - 1];
      if (last?.from && last?.to) {
        deps.groundRef.current.set({ lastMove: [last.from, last.to] });
      } else {
        deps.groundRef.current.set({ lastMove: [] });
      }
    }
    try {
      deps.setNoLegalMoves(chess.moves().length === 0);
    } catch {
      deps.setNoLegalMoves(false);
    }
  };

  const restoreLocalMoveHistory = (startingFen, moveHistory, targetFen) => {
    const chess = deps.chessRef.current;
    if (!chess || !startingFen || !Array.isArray(moveHistory)) return false;
    try {
      chess.load(normalizeFen(startingFen));
      for (const move of moveHistory) {
        if (!move?.from || !move?.to || !chess.move({ from: move.from, to: move.to, promotion: move.promotion || "q" })) {
          return false;
        }
      }
      if (targetFen && chess.fen() !== normalizeFen(targetFen)) return false;
      deps.gameStartFenRef.current = normalizeFen(startingFen);
      deps.moveHistoryRef.current = [];
      updateNotation();
      return true;
    } catch {
      return false;
    }
  };

  const syncChessFromGround = () => {
    const chess = deps.chessRef.current;
    const ground = deps.groundRef.current;
    if (!chess || !ground) return;
    const typeMap = {
      pawn: "p",
      knight: "n",
      bishop: "b",
      rook: "r",
      queen: "q",
      king: "k"
    };
    try {
      chess.clear();
      for (const [square, piece] of ground.state.pieces.entries()) {
        const type = typeMap[piece.role];
        if (!type) continue;
        const color = piece.color === "white" ? "w" : "b";
        chess.put({ type, color }, square);
      }
    } catch {}
  };

  const pushLive = (fen, finished = false, { startNewGame = false } = {}) => {
    if (finished) deps.redoRef.current = [];
    // Chessground's move callback is bound once at board mount, often before
    // Firebase auth has finished loading. Read the live UID from its mirrored
    // ref so a student's first move is not silently dropped by a stale closure.
    const uid = deps.userUidRef.current;
    if (!uid) return;
    if (deps.suppressLiveWriteRef.current) return;
    if (deps.currentRoomRef.current) return;
    const historySnapshot = deps.moveHistoryRef.current || [];
    let savedGameId = null;
    let isNewSavedGame = false;
    let savedStartedAt = 0;
    let priorFinishedGameId = null;
    let priorGameFinished = false;
    try {
      const gameIdKey = `iq4u_play_saved_game_id_${uid}`;
      const previousPlyKey = `iq4u_play_saved_game_ply_${uid}`;
      const startedAtKey = `iq4u_play_saved_game_started_${uid}`;
      const endedKey = `iq4u_play_saved_game_ended_${uid}`;
      const priorEnded = localStorage.getItem(endedKey) === "1";
      priorGameFinished = priorEnded;
      savedGameId = localStorage.getItem(gameIdKey);
      if ((priorEnded || startNewGame) && savedGameId) {
        priorFinishedGameId = savedGameId;
        savedGameId = null;
      }
      isNewSavedGame = !savedGameId;
      if (isNewSavedGame) {
        savedGameId = `play_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        localStorage.removeItem(endedKey);
      }
      savedStartedAt = isNewSavedGame ? 0 : Number(localStorage.getItem(startedAtKey)) || 0;
      if (!savedStartedAt) {
        savedStartedAt = Date.now();
        localStorage.setItem(startedAtKey, String(savedStartedAt));
      }
      localStorage.setItem(gameIdKey, savedGameId);
      localStorage.setItem(previousPlyKey, String(historySnapshot.length));
      if (finished) localStorage.setItem(endedKey, "1");
    } catch {}
      if (priorFinishedGameId && priorFinishedGameId !== savedGameId) {
      finalizePreviousPlayGameCall({ gameId: priorFinishedGameId, reason: priorGameFinished ? "completed" : "left" })
        .catch((error) => console.warn("[play game] Previous local game finalization failed", error?.code || error?.message || error));
    }
    const lastMove = historySnapshot[historySnapshot.length - 1] || null;
    const lastMoveArr = lastMove?.from && lastMove?.to ? [lastMove.from, lastMove.to] : [];
    const state = {
      currentPly: historySnapshot.length,
      currentFen: fen,
      revision: ++deps.liveSyncRevisionRef.current,
      lastMove: lastMoveArr
    };
    // Persist the canonical move at the TOP LEVEL of the live board (not only
    // nested under `state`). The Admin watch reads `board.lastMove` directly;
    // `applyRoomMove` already does this for room games. Without a top-level
    // `lastMove` here, the Admin falls back to inferLastMove(fenA, fenB), which
    // only works when the incoming fen is exactly one ply from the previously
    // seen fen. Under Firebase's latest-snapshot delivery (fast games vs
    // Stockfish or rapid opponents) the Admin can receive a fen multiple plies
    // ahead, so inferLastMove returns null and the move is never highlighted.
    const canonicalGame = {
      gameId: savedGameId,
      startingFen: deps.gameStartFenRef.current || null,
      ...(finished ? { status: "finished", finished: true, completedAt: Date.now() }
        : { status: "active", finished: false, completedAt: null }),
      ...(savedStartedAt ? { startedAt: savedStartedAt } : {}),
      fen,
      drawings: deps.drawingsRef.current || [],
      source: "student",
      page: "play",
      roomId: deps.currentRoomRef.current || null,
      lastMove: lastMoveArr,
      lastSan: lastMove?.san || null,
      lastUci: lastMoveArr.length === 2 ? `${lastMoveArr[0]}${lastMoveArr[1]}` : null,
      moveHistory: null,
      updatedAt: Date.now()
    };
    updateLiveBoard(uid, {
      fen,
      drawings: deps.drawingsRef.current || [],
      source: "student",
      page: "play",
      gameId: savedGameId,
      roomId: deps.currentRoomRef.current || null,
      lastMove: lastMoveArr,
      lastSan: lastMove?.san || null,
      lastUci: lastMoveArr.length === 2 ? `${lastMoveArr[0]}${lastMoveArr[1]}` : null,
      state,
      updatedAt: canonicalGame.updatedAt
    });
    // History serialization, localStorage writes and full archive size checks
    // are intentionally deferred until after this move has painted. Rapid moves
    // for this student/game coalesce to the newest snapshot instead of queuing
    // redundant full-history writes.
    if (savedGameId) {
      const persistKey = `${uid}:${savedGameId}`;
      const timers = savedGamePersistTimersRef.current;
      const previousTimer = timers.get(persistKey);
      if (previousTimer) clearTimeout(previousTimer);
      const startingFen = deps.gameStartFenRef.current || fen;
      const drawings = deps.drawingsRef.current || [];
      const redo = finished ? [] : (deps.redoRef.current || []);
      const persistArchive = () => {
        timers.delete(persistKey);
        const currentHistory = historySnapshot.map((move, index) => ({
          ...move,
          moveId: move.moveId || `ply-${index + 1}`,
          ply: index + 1
        }));
        try {
          localStorage.setItem(`iq4u_play_fen_${uid}`, JSON.stringify({
            fen,
            startingFen,
            moveHistory: currentHistory,
            updatedAt: Date.now()
          }));
          const sessionKey = `iq4u_play_session_${uid}`;
          const previous = JSON.parse(localStorage.getItem(sessionKey) || "{}") || {};
          localStorage.setItem(sessionKey, JSON.stringify({
            ...previous,
            roomId: null,
            localFen: fen,
            localStartingFen: startingFen,
            localMoveHistory: currentHistory,
            localRedo: redo,
            localDrawings: drawings
          }));
        } catch {}
        const gameArchive = {
          ...canonicalGame,
          moveHistory: currentHistory
        };
        const recordBytes = new TextEncoder().encode(JSON.stringify({ ...gameArchive, retentionBytes: 0 })).length;
        if (recordBytes <= MAX_SAVED_PLAY_GAME_ARCHIVE_BYTES) {
          const archiveWrite = update(ref(db, `liveBoards/${uid}/savedPlayGames/${savedGameId}`), gameArchive);
          savedGamePersistWritesRef.current.set(persistKey, archiveWrite);
          archiveWrite.then(
            () => { if (savedGamePersistWritesRef.current.get(persistKey) === archiveWrite) savedGamePersistWritesRef.current.delete(persistKey); },
            () => { if (savedGamePersistWritesRef.current.get(persistKey) === archiveWrite) savedGamePersistWritesRef.current.delete(persistKey); }
          );
          if (finished) {
            archiveWrite
              .then(() => finalizePreviousPlayGameCall({ gameId: savedGameId, reason: "completed" }))
              .catch((error) => console.warn("[play game] Finished game archival failed", error?.code || error?.message || error));
          }
        } else if (import.meta.env.DEV) {
          console.warn("[play game] Canonical game exceeded its 400 KiB bound and was not saved.", { savedGameId, recordBytes });
        }
      };
      if (finished) persistArchive();
      else {
        const timer = setTimeout(persistArchive, 50);
        timers.set(persistKey, timer);
      }
    }
  };

  const finalizeCurrentLocalGame = async ({ finished = false } = {}) => {
    const uid = deps.userUidRef.current;
    if (!uid || deps.currentRoomRef.current) return { ok: false, action: "not-local-game" };
    let gameId = null;
    try { gameId = localStorage.getItem(`iq4u_play_saved_game_id_${uid}`); } catch {}
    const chess = deps.chessRef.current;
    const moveHistory = Array.isArray(deps.moveHistoryRef.current) ? deps.moveHistoryRef.current : [];
    if (!gameId || !chess || moveHistory.length === 0) return { ok: false, action: "no-active-local-game" };
    const gameFinished = finished || !!deps.gameEndedRef.current || isAutomaticGameOver(chess);
    const persistKey = `${uid}:${gameId}`;
    const pendingTimer = savedGamePersistTimersRef.current.get(persistKey);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      savedGamePersistTimersRef.current.delete(persistKey);
    }
    const pendingWrite = savedGamePersistWritesRef.current.get(persistKey);
    if (pendingWrite) {
      try { await pendingWrite; } catch {}
    }
    const now = Date.now();
    const result = await finalizePreviousPlayGameCall({
      gameId,
      reason: gameFinished ? "completed" : "left",
      fallbackGame: {
        gameId,
        startingFen: deps.gameStartFenRef.current || null,
        fen: chess.fen(),
        moveHistory: [...moveHistory],
        status: gameFinished ? "finished" : "left",
        finished: gameFinished,
        ...(gameFinished ? { completedAt: now } : { leftAt: now }),
        updatedAt: now,
        source: "student",
        page: "play"
      }
    });
    if (result?.ok) {
      try { localStorage.setItem(`iq4u_play_saved_game_ended_${uid}`, "1"); } catch {}
    }
    return result;
  };

  const resetPositionPlayState = () => {
    deps.setGameEnded(false);
    deps.setClockState(null);
    deps.setClockStartedByUid("");
  };

  const updateGround = () => {
    const chess = deps.chessRef.current;
    const ground = deps.groundRef.current;
    if (!chess || !ground) return;
    const isGameOver = !!deps.gameEndedRef.current
      || (!deps.editorModeRef.current && isAutomaticGameOver(chess));
    const allowFree = !!deps.editorMode && !deps.currentRoomRef.current && !isGameOver;
    const roomPermission = getRoomMovePermission();
    const activeRoom = !!deps.currentRoomRef.current;
    const allowRoomMove = activeRoom && roomPermission.allowed && !isGameOver;
    let dests;
    if (isGameOver || allowFree) {
      dests = new Map();
    } else if (activeRoom) {
      dests = allowRoomMove ? getDests(chess) : new Map();
    } else {
      dests = getDests(chess);
    }
    legalDestsRef.current = { fen: chess.fen(), dests };
    const liveOrientation = deps.orientationRef.current || "white";
    const liveShowGuides = !!deps.showGuidesRef.current;
    ground.set({
      fen: chess.fen(),
      turnColor: chess.turn() === "w" ? "white" : "black",
      orientation: liveOrientation,
      movable: {
        free: allowFree,
        color: activeRoom && roomPermission.color ? roomPermission.color : "both",
        dests,
        showDests: liveShowGuides
      },
      draggable: {
        enabled: !isGameOver,
        deleteOnDropOff: !!deps.editorMode && !isGameOver
      }
    });
    try {
      ground.set({ movable: { showDests: liveShowGuides } });
      ground.state?.dom?.bounds?.clear?.();
      ground.redrawAll?.();
    } catch {}
  };

  const restoreTrainingSearchPreview = (originalFen, chess) => {
    const ground = deps.groundRef.current;
    if (!ground) {
      updateGround();
      return;
    }

    const cached = legalDestsRef.current;
    const dests = cached?.fen === originalFen ? cached.dests : getDests(chess);
    const isGameOver = !!deps.gameEndedRef.current || isAutomaticGameOver(chess);
    const activeRoom = !!deps.currentRoomRef.current;
    const roomPermission = getRoomMovePermission();
    const allowRoomMove = activeRoom && roomPermission.allowed && !isGameOver;
    const moveHistory = deps.moveHistoryRef.current || [];
    const lastMove = moveHistory[moveHistory.length - 1];
    const animation = ground.state?.animation;

    try {
      ground.set({
        fen: originalFen,
        turnColor: chess.turn() === "w" ? "white" : "black",
        orientation: deps.orientationRef.current || "white",
        lastMove: lastMove?.from && lastMove?.to ? [lastMove.from, lastMove.to] : null,
        movable: {
          free: false,
          color: activeRoom && roomPermission.color ? roomPermission.color : "both",
          dests: isGameOver ? new Map() : activeRoom ? (allowRoomMove ? dests : new Map()) : dests,
          showDests: !!deps.showGuidesRef.current,
        },
        draggable: { enabled: !isGameOver, deleteOnDropOff: false },
        drawable: { shapes: deps.drawingsRef.current || [] },
        animation: { enabled: false },
      });
      ground.set({
        animation: {
          enabled: animation?.enabled !== false,
          ...(Number.isFinite(animation?.duration) ? { duration: animation.duration } : {}),
        },
      });
      legalDestsRef.current = { fen: originalFen, dests };
    } catch {
      updateGround();
    }
  };

  const applyMove = (orig, dest, promotion) => {
    if (deps.gameEndedRef.current) return false;
    const chess = deps.chessRef.current;
    if (!chess) return false;
    if (!deps.editorModeRef.current && isAutomaticGameOver(chess)) {
      updateGround();
      return false;
    }
    const originalFen = chess.fen();
    let move = null;
    try {
      move = chess.move({ from: orig, to: dest, promotion: promotion || "q" });
    } catch {
      move = null;
    }
    if (!move) {
      const piece = chess.get(orig);
      if (piece) {
        try {
          const parts = originalFen.split(" ");
          if (parts.length >= 2) {
            parts[1] = piece.color;
            chess.load(parts.join(" "));
            move = chess.move({ from: orig, to: dest, promotion: promotion || "q" });
          }
        } catch {}
      }
    }
    if (!move) {
      try { chess.load(originalFen); } catch {}
      updateGround();
      try {
        deps.setNoLegalMoves(chess.moves().length === 0);
      } catch {
        deps.setNoLegalMoves(false);
      }
      return false;
    }
    if (!move) {
      updateGround();
      return false;
    }
    deps.redoRef.current = [];
    if (deps.groundRef.current) {
      deps.groundRef.current.set({ lastMove: [move.from, move.to] });
    }
    updateNotation();
    updateGround();
    pushLive(chess.fen(), isAutomaticGameOver(chess));
    syncRoomBoard(chess.fen(), deps.drawingsRef.current || []);
    return true;
  };

  const handlePlayerMove = (orig, dest) => {
    if (deps.gameEndedRef.current) {
      updateGround();
      return;
    }
    const chess = deps.chessRef.current;
    if (!chess) return;
    if (!deps.editorModeRef.current && isAutomaticGameOver(chess)) {
      updateGround();
      return;
    }

    const originalFen = chess.fen();
    const ply = deps.moveHistoryRef.current.length;
    const activeRoom = deps.currentRoomRef.current;
    let moveFenForScore = originalFen;
    const trainingGate = !deps.editorModeRef.current && typeof deps.trainingGateRef?.current === 'function'
      ? deps.trainingGateRef.current({ orig, dest, promotion: 'q', isRoom: !!activeRoom })
      : null;
    if (trainingGate?.kind === 'capture-search') {
      // Board-safe: capture submission intent on clone/original context via training hook; never mutate live board.
      try { trainingGate.onCapture?.(); } catch {}
      restoreTrainingSearchPreview(originalFen, chess);
      return;
    }
    if (trainingGate?.kind === 'block') {
      restoreTrainingSearchPreview(originalFen, chess);
      return;
    }

    if (deps.editorModeRef.current && !deps.currentRoomRef.current) {
      const piece = chess.get(orig);
      if (!piece) return;
      chess.remove(orig);
      chess.remove(dest);
      chess.put(piece, dest);
      deps.redoRef.current = [];
      deps.moveHistoryRef.current = [];
      deps.gameStartFenRef.current = chess.fen();
      updateNotation();
      updateGround();
      pushLive(chess.fen());
      return;
    }

    if (activeRoom && !getRoomMovePermission().allowed) {
      updateGround();
      return;
    }

    let moves = chess.moves({ square: orig, verbose: true });
    if (!moves.length && !deps.currentRoom) {
      try {
        const parts = chess.fen().split(" ");
        if (parts.length >= 2) {
          parts[1] = parts[1] === "w" ? "b" : "w";
          const clone = new Chess();
          clone.load(parts.join(" "));
          moves = clone.moves({ square: orig, verbose: true });
          if (moves.length) moveFenForScore = clone.fen();
        }
      } catch {}
    }
    const needsPromotion = moves.some((m) => m.to === dest && m.promotion);
    if (needsPromotion) {
      if (trainingGate?.kind === 'capture-search') {
        // Search/DM capture must not mutate board; promotion choice UI is Phase 7. Block with no mutation.
        updateGround();
        return;
      }
      // Chessground has already moved the pawn visually. Restore the canonical
      // pre-move position while the user chooses a promotion piece.
      updateGround();
      deps.setPromotionRequest({ orig, dest, originalFen: moveFenForScore, ply, color: chess.turn() === "w" ? "white" : "black", room: !!activeRoom });
      return;
    }

    if (activeRoom) {
      syncRoomMove(orig, dest, "q");
      return;
    }

    let moveForScore = null;
    try { moveForScore = new Chess(moveFenForScore).move({ from: orig, to: dest, promotion: "q" }); } catch {}
    if (applyMove(orig, dest, "q") && moveForScore) {
      notifyTrainingMoveCommitted({ originalFen: moveFenForScore, ply, move: moveForScore });
    }
  };

  const initBoard = () => {
    const chess = new Chess();
    deps.chessRef.current = chess;
    if (!deps.moveHistoryRef.current.length) deps.gameStartFenRef.current = chess.fen();
    deps.groundRef.current?.destroy?.();

    const allowFree = !!deps.editorMode;
    const initialDests = allowFree ? new Map() : getDests(chess);
    legalDestsRef.current = { fen: chess.fen(), dests: initialDests };
    deps.groundRef.current = Chessground(deps.boardRef.current, {
      fen: chess.fen(),
      turnColor: chess.turn() === "w" ? "white" : "black",
      orientation: deps.orientationRef.current || "white",
      coordinates: true,
      draggable: {
        enabled: true,
        deleteOnDropOff: !!deps.editorMode
      },
      movable: {
        free: allowFree,
        color: "both",
        dests: initialDests,
        showDests: !!deps.showGuidesRef.current
      },
      selectable: {
        enabled: true
      },
      drawable: {
        enabled: true,
        visible: true,
        onChange: (shapes) => {
          deps.drawingsRef.current = shapes || [];
          if (deps.suppressLiveWriteRef.current) return;
          const scope = deps.currentRoomRef.current ? "room" : "student";
          const id = deps.currentRoomRef.current || deps.userUidRef.current;
          const userShapes = onlyUserBoardShapes(shapes);
          writeBoardAnnotations({
            scope,
            id,
            shapes: userShapes,
            by: deps.userUidRef.current,
          }).catch((err) => {
            console.warn("[boardAnnotation] Play write failed", err?.code || err);
          });
          // Keep rooms/<roomId>/board.drawings as the canonical fast path so
          // applyRemoteBoardState can apply drawings on the receiving end.
          if (scope === "room") {
            updateRoomDrawings(id, userShapes, deps.userUidRef.current).catch(() => {});
          }
        }
      },
      events: {
        move: (orig, dest) => { handlePlayerMove(orig, dest); },
        change: () => {
          if (!deps.editorModeRef.current) return;
          if (deps.suppressChangeRef.current) return;
          syncChessFromGround();
          deps.redoRef.current = [];
          deps.moveHistoryRef.current = [];
          deps.gameStartFenRef.current = deps.chessRef.current?.fen?.() || null;
          resetPositionPlayState();
          updateNotation();
          updateGround();
          pushLive(deps.chessRef.current?.fen() || "");
          syncRoomBoard(deps.chessRef.current?.fen() || "", deps.drawingsRef.current || []);
          if (deps.aiModeRef && deps.aiModeRef.current !== "none") triggerAiMoveSoon();
        },
        dropOff: (orig) => {
          if (!deps.editorMode) return;
          const piece = chess.get(orig);
          if (!piece) return;
          chess.remove(orig);
          deps.redoRef.current = [];
          deps.moveHistoryRef.current = [];
          deps.gameStartFenRef.current = chess.fen();
          resetPositionPlayState();
          updateNotation();
          updateGround();
          pushLive(chess.fen());
          if (deps.aiModeRef && deps.aiModeRef.current !== "none") triggerAiMoveSoon();
        }
      }
    });
    updateNotation();
  };

  const applyRemoteBoardState = (roomId, board) => {
    if (!roomId || deps.currentRoomRef.current !== roomId) return;
    const ground = deps.groundRef.current;
    if (!deps.aiModeRef || deps.aiModeRef.current !== "none") return;
    if (!board?.fen) return;
    const chess = deps.chessRef.current;
    if (!chess) return;
    const incomingFen = board.fen;

    try {
      deps.suppressChangeRef.current = true;
      if (chess.fen() !== incomingFen) {
        chess.load(normalizeFen(incomingFen));
        if (!deps.currentRoomRef.current) updateNotation();
      }
      updateGround();
      if (deps.groundRef.current) {
        if (Array.isArray(board.lastMove) && board.lastMove.length === 2) {
          deps.groundRef.current.set({ lastMove: board.lastMove });
        } else {
          deps.groundRef.current.set({ lastMove: [] });
        }
        const drawings = board.drawings ?? [];
        deps.groundRef.current.set({ drawable: { shapes: drawings } });
        deps.drawingsRef.current = drawings;
      }
      deps.setRoomFenError(false);
      deps.setLastRead({ roomId, at: Date.now() });
      deps.boardRevRef.current = Number(board.rev || 0);
      if (deps.trainingGateRef?.current && typeof deps.trainingInvalidateActiveTurn === 'function') {
        deps.trainingInvalidateActiveTurn({ reason: 'remote-board-state' });
      }
    } catch {
      deps.setRoomFenError(true);
    } finally {
      deps.suppressChangeRef.current = false;
    }
  };

  const hydrateRoomBoardFromServer = async (roomId) => {
    if (!roomId || !deps.aiModeRef || deps.aiModeRef.current !== "none") return;
    try {
      const board = await fetchRoomBoard(roomId);
      if (board === undefined) return;
      applyRemoteBoardState(roomId, board);
    } catch {
      // ignore and rely on the live listener to recover
    }
  };

  const syncRoomBoard = (fen, drawings = null) => {
    const roomId = deps.currentRoomRef.current;
    const by = deps.userUidRef.current;
    if (!roomId || !by) return;
    if (deps.spectatingRef.current && !deps.isParticipantRef.current) return;
    if (!fen) return;
    const expectedRev = Number(deps.boardRevRef.current || 0);
    deps.setLastWrite({ roomId, ok: "pending", at: Date.now() });
    updateRoomBoard(roomId, fen, by, drawings || [], expectedRev)
      .then((nextRev) => {
        deps.boardRevRef.current = Number(nextRev || expectedRev + 1);
        deps.setLastWrite({ roomId, ok: true, at: Date.now() });
      })
      .catch((err) => {
        const isStale = err?.code === "BOARD_STALE";
        deps.setLastWrite({
          roomId,
          ok: false,
          err: isStale ? "stale-write-rejected" : (err?.message || String(err)),
          at: Date.now()
        });
        if (isStale && deps.currentRoomRef.current === roomId) {
          get(ref(db, `rooms/${roomId}/board`))
            .then((snap) => {
              if (!snap.exists()) return;
              applyRemoteBoardState(roomId, snap.val());
            })
            .catch(() => {});
        }
      });
  };

  const syncRoomMove = (orig, dest, promotion = "q", opts = {}) => {
    const roomId = deps.currentRoomRef.current;
    const by = deps.userUidRef.current;
    if (!roomId || !by) return Promise.resolve({ ok: false, reason: "no-room" });
    if (!opts.trainingConfirmed && typeof deps.trainingGateRef?.current === 'function') {
      const gate = deps.trainingGateRef.current({ orig, dest, promotion, isRoom: true });
      if (gate?.kind === 'capture-search' || gate?.kind === 'block') {
        if (gate.kind === 'capture-search') { try { gate.onCapture?.(); } catch {} }
        const chess = deps.chessRef.current;
        if (chess) restoreTrainingSearchPreview(chess.fen(), chess);
        else updateGround();
        return Promise.resolve({ ok: false, reason: gate.kind === 'capture-search' ? 'training-captured' : (gate.reason || 'training-blocked') });
      }
    }
    if (!getRoomMovePermission().allowed) {
      updateGround();
      return Promise.resolve({ ok: false, reason: "not-allowed" });
    }
    if (deps.roomMovePendingRef.current) {
      updateGround();
      return Promise.resolve({ ok: false, reason: "pending" });
    }

    // Chessground moves the piece optimistically, but chess.js is the source for
    // notation, turn state and the next legal move. Keep it in step immediately
    // while the room transaction is in flight; a rejected transaction below
    // reloads the canonical room FEN and rolls this optimistic move back.
    const chess = deps.chessRef.current;
    if (!chess) return Promise.resolve({ ok: false, reason: "no-board" });
    if (isAutomaticGameOver(chess)) {
      updateGround();
      return Promise.resolve({ ok: false, reason: "game-over" });
    }
    const originalFen = chess.fen();
    const ply = deps.moveHistoryRef.current.length;
    let optimisticMove = null;
    try { optimisticMove = chess.move({ from: orig, to: dest, promotion: promotion || "q" }); } catch {}
    if (!optimisticMove) {
      updateGround();
      return Promise.resolve({ ok: false, reason: "illegal-local-move" });
    }

    const requestEpoch = deps.roomMoveEpochRef.current;
    deps.roomMovePendingRef.current = true;
    deps.redoRef.current = [];
    updateNotation();
    updateGround();

    const drawings = deps.drawingsRef.current || [];
    deps.setLastWrite({ roomId, ok: "pending", at: Date.now() });
    return applyRoomMove(roomId, { from: orig, to: dest, promotion }, by, drawings, {
      expectedRevision: Number(deps.boardRevRef.current || 0)
    })
      .then((nextState) => {
        if (deps.roomMoveEpochRef.current !== requestEpoch) return { ok: false, reason: "superseded-by-reset" };
        if (deps.currentRoomRef.current !== roomId) return { ok: false, reason: 'room-changed' };
        if (nextState?.fen) {
          applyRemoteBoardState(roomId, {
            fen: nextState.fen,
            drawings,
            rev: nextState.rev,
            lastMove: Array.isArray(nextState.lastMove) ? nextState.lastMove : [orig, dest]
          });
        }
        if (deps.groundRef.current) {
          deps.groundRef.current.set({ lastMove: [orig, dest] });
        }
        deps.boardRevRef.current = Number(nextState?.rev || (deps.boardRevRef.current || 0) + 1);
        deps.setLastWrite({ roomId, ok: true, at: Date.now() });
        if (!opts.trainingConfirmed) {
          notifyTrainingMoveCommitted({ originalFen, ply, move: optimisticMove, isRoom: true });
        }
        return { ok: true, nextState };
      })
      .catch((err) => {
        if (deps.roomMoveEpochRef.current !== requestEpoch) return { ok: false, reason: "superseded-by-reset" };
        const isStale = err?.code === "MOVE_ILLEGAL_OR_STALE";
        deps.setLastWrite({
          roomId,
          ok: false,
          err: isStale ? "move-rejected-stale-or-illegal" : (err?.message || String(err)),
          at: Date.now()
        });
        if (deps.currentRoomRef.current === roomId) {
          get(ref(db, `rooms/${roomId}/board`))
            .then((snap) => {
              if (!snap.exists()) return;
              applyRemoteBoardState(roomId, snap.val());
            })
            .catch(() => {});
        }
        return { ok: false, reason: isStale ? 'stale-or-illegal' : (err?.code || err?.message || 'error') };
      })
      .finally(() => {
        if (deps.roomMoveEpochRef.current === requestEpoch) deps.roomMovePendingRef.current = false;
      });
  };

  return {
    getRoomMovePermission,
    updateNotation,
    restoreLocalMoveHistory,
    syncChessFromGround,
    pushLive,
    finalizeCurrentLocalGame,
    resetPositionPlayState,
    updateGround,
    applyMove,
    handlePlayerMove,
    initBoard,
    applyRemoteBoardState,
    hydrateRoomBoardFromServer,
    syncRoomBoard,
    syncRoomMove
  };
}
