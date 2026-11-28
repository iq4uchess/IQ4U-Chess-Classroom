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
import { writeBoardAnnotations } from "../../services/firebase.js";
import { onlyUserBoardShapes } from "../../utils/boardAnnotations.js";
import { Chessground } from "chessground";
import { ref, get } from "firebase/database";
import { db, updateLiveBoard, updateRoomBoard, applyRoomMove, normalizeFen } from "../../services/firebase";
import { fetchRoomBoard } from "../../services/playRoomService.js";
import { getDests } from "../../utils/playChess.js";
import { getRoomMovePermission as computeRoomMovePermission } from "../../utils/playRoomPerm.js";

export function usePlayBoardCore(triggerAiMoveSoon, deps) {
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

  const pushLive = (fen) => {
    // Chessground's move callback is bound once at board mount, often before
    // Firebase auth has finished loading. Read the live UID from its mirrored
    // ref so a student's first move is not silently dropped by a stale closure.
    const uid = deps.userUidRef.current;
    if (!uid) return;
    if (deps.suppressLiveWriteRef.current) return;
    if (deps.currentRoomRef.current) return;
    const currentHistory = deps.moveHistoryRef.current.map((move, index) => ({
      ...move,
      moveId: move.moveId || `ply-${index + 1}`,
      ply: index + 1
    }));
    try {
      localStorage.setItem(`iq4u_play_fen_${uid}`, JSON.stringify({
        fen,
        startingFen: deps.gameStartFenRef.current || fen,
        moveHistory: currentHistory,
        updatedAt: Date.now()
      }));
      const sessionKey = `iq4u_play_session_${uid}`;
      const previous = JSON.parse(localStorage.getItem(sessionKey) || "{}") || {};
      localStorage.setItem(sessionKey, JSON.stringify({
        ...previous,
        roomId: null,
        localFen: fen,
        localStartingFen: deps.gameStartFenRef.current || fen,
        localMoveHistory: currentHistory,
        localRedo: deps.redoRef.current || [],
        localDrawings: deps.drawingsRef.current || []
      }));
    } catch {}
    const lastMove = currentHistory[currentHistory.length - 1] || null;
    const lastMoveArr = lastMove?.from && lastMove?.to ? [lastMove.from, lastMove.to] : [];
    const state = {
      currentPly: currentHistory.length,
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
    updateLiveBoard(uid, {
      fen,
      drawings: deps.drawingsRef.current || [],
      source: "student",
      page: "play",
      roomId: deps.currentRoomRef.current || null,
      lastMove: lastMoveArr,
      lastSan: lastMove?.san || null,
      lastUci: lastMoveArr.length === 2 ? `${lastMoveArr[0]}${lastMoveArr[1]}` : null,
      moveHistory: currentHistory,
      savedPlay: {
        fen,
        drawings: deps.drawingsRef.current || [],
        source: "student",
        page: "play",
        roomId: null,
        lastMove: lastMoveArr,
        lastSan: lastMove?.san || null,
        lastUci: lastMoveArr.length === 2 ? `${lastMoveArr[0]}${lastMoveArr[1]}` : null,
        moveHistory: currentHistory,
        updatedAt: Date.now()
      },
      state
    }).catch(() => {});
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
      || (!deps.editorModeRef.current && chess.isGameOver());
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

  const applyMove = (orig, dest, promotion) => {
    if (deps.gameEndedRef.current) return false;
    const chess = deps.chessRef.current;
    if (!chess) return false;
    if (!deps.editorModeRef.current && chess.isGameOver()) {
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
    pushLive(chess.fen());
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
    if (!deps.editorModeRef.current && chess.isGameOver()) {
      updateGround();
      return;
    }

    const activeRoom = deps.currentRoomRef.current;
    const trainingGate = !deps.editorModeRef.current && typeof deps.trainingGateRef?.current === 'function'
      ? deps.trainingGateRef.current({ orig, dest, promotion: 'q', isRoom: !!activeRoom })
      : null;
    if (trainingGate?.kind === 'capture-search') {
      // Board-safe: capture submission intent on clone/original context via training hook; never mutate live board.
      try { trainingGate.onCapture?.(); } catch {}
      updateGround();
      return;
    }
    if (trainingGate?.kind === 'block') {
      updateGround();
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
      deps.setPromotionRequest({ orig, dest, color: chess.turn() === "w" ? "white" : "black", room: !!activeRoom });
      return;
    }

    if (activeRoom) {
      syncRoomMove(orig, dest, "q");
      return;
    }

    applyMove(orig, dest, "q");
  };

  const initBoard = () => {
    const chess = new Chess();
    deps.chessRef.current = chess;
    if (!deps.moveHistoryRef.current.length) deps.gameStartFenRef.current = chess.fen();
    deps.groundRef.current?.destroy?.();

    const allowFree = !!deps.editorMode;
    const allowRoomBoth = !!deps.currentRoomRef.current;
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
        dests: allowFree ? new Map() : (allowRoomBoth ? getDests(chess) : getDests(chess)),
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
          writeBoardAnnotations({
            scope,
            id,
            shapes: onlyUserBoardShapes(shapes),
            by: deps.userUidRef.current,
          }).catch(() => {});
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
      if (gate?.kind === 'capture-search') { try { gate.onCapture?.(); } catch {} updateGround(); return Promise.resolve({ ok: false, reason: 'training-captured' }); }
      if (gate?.kind === 'block') { updateGround(); return Promise.resolve({ ok: false, reason: gate.reason || 'training-blocked' }); }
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
    if (chess.isGameOver()) {
      updateGround();
      return Promise.resolve({ ok: false, reason: "game-over" });
    }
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
