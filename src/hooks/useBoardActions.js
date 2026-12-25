// Board actions (P30) — reset.
//
// `reset` clears a board's local chess state, move history, drawings, and the
// lastMove/lastFen tracking refs, then publishes the cleared state to the
// target's room / live board. Moved byte-for-byte from admin.jsx (the `reset`
// fn at the former 1903–1931 block) so 100% runtime behavior (Firebase write
// payloads, ordering, error-swallow via `.catch(() => {})`) is preserved.
//
// This hook owns no effects; it only returns `reset`. It is called last in
// Admin (after useEngineTeardown) which does not affect the global effect order.
export function useBoardActions({
  gamesRef,
  groundsRef,
  lastMovesRef,
  lastFensRef,
  getActionTarget,
  getHistoryState,
  resetMoveHistory,
  updateRoomBoard,
  updateLiveBoard,
  liveBoardsMap,
  user
}) {
  const reset = async (i) => {
    const chess = gamesRef.current[i];
    const resetRequestId = `reset_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    console.log(`[RESET_CLICK] boardIndex=${i} requestId=${resetRequestId} userUid=${user?.uid}`);
    chess.reset();
    resetMoveHistory(i);
    const drawings = [];
    groundsRef.current[i]?.set({
      fen: chess.fen(),
      drawable: { shapes: drawings },
      lastMove: []
    });
    lastMovesRef.current[i] = [];
    lastFensRef.current[i] = chess.fen();
    const target = getActionTarget(i);
    const roomId = target?.type === "room" ? target.id : liveBoardsMap?.[target?.id]?.roomId;
    const studentUid = target?.type === "student" && !roomId ? target.id : null;
    try {
      if (roomId) {
        console.log(`[RESET_SEND] requestId=${resetRequestId} type=room roomId=${roomId} studentUid=${studentUid} fen=${chess.fen()}`);
        await updateRoomBoard(roomId, chess.fen(), user?.uid || null, drawings, null, [], { adminAction: "reset", requestId: resetRequestId });
        console.log(`[RESET_WRITE_OK] requestId=${resetRequestId} type=room roomId=${roomId}`);
      }

      const resetUids = studentUid ? [studentUid] : [];
      for (const uid of resetUids) {
        console.log(`[RESET_SEND] requestId=${resetRequestId} type=student studentUid=${uid} expectedGeneration=${liveBoardsMap?.[uid]?._generation} fen=${chess.fen()}`);
        await updateLiveBoard({
          studentUid: uid,
          expectedGeneration: liveBoardsMap?.[uid]?._generation,
          fen: chess.fen(),
          drawings,
          lastMove: [],
          moveHistory: [],
          state: getHistoryState(i),
          adminAction: "reset",
          requestId: resetRequestId,
        });
        console.log(`[RESET_WRITE_OK] requestId=${resetRequestId} type=student studentUid=${uid}`);
      }
    } catch (error) {
      console.error(`[RESET_WRITE_FAILED] requestId=${resetRequestId} error=${String(error?.message || error?.code || error)}`);
    }
  };

  return { reset };
}
