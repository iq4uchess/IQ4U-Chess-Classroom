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
    try {
      if (roomId) {
        await updateRoomBoard(roomId, chess.fen(), user?.uid || null, drawings, null, [], { adminAction: "reset" });
      }

      const resetUids = target?.type === "student" && !roomId
        ? [target.id]
        : [];
      await Promise.all(resetUids.map((uid) => updateLiveBoard({
        studentUid: uid,
        expectedGeneration: liveBoardsMap?.[uid]?._generation,
        fen: chess.fen(),
        drawings,
        lastMove: [],
        moveHistory: [],
        state: getHistoryState(i),
        adminAction: "reset",
      })));
    } catch (error) {
      console.error("[admin.reset] Failed to reset the Play board", error);
    }
  };

  return { reset };
}
