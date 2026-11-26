import { DEFAULT_FEN } from "../constants/adminConstants.js";
import { fenPositionKey } from "../utils/fenUtils.js";

// Notation <-> board synchronization helpers (P25).
// Pure logic given the refs/functions supplied by `Admin`; declares no state,
// no refs and no effects, so the global hook/effect order is unaffected.
export function useNotationSync({
  games,
  grounds,
  notationSelectedRef,
  navigateMoveHistory,
  getMoveHistory,
  setMoveHistory,
  getDests,
  normalizeFen,
  scheduleAnalyze,
  lastFensRef,
  lastMovesRef
}) {
  const selectNotationMove = (boardIndex, index) => {
    const navigation = navigateMoveHistory(boardIndex, index);
    const moves = navigation.history;
    const selectedIndex = navigation.index;
    const chess = games.current[boardIndex];
    if (!chess) return;
    const selectedMove = selectedIndex >= 0 ? moves[selectedIndex] : null;
    try {
      chess.load(normalizeFen(selectedMove?.fen || DEFAULT_FEN));
    } catch {
      return;
    }
    grounds.current[boardIndex]?.set({
      fen: chess.fen(),
      turnColor: chess.turn() === "w" ? "white" : "black",
      movable: { dests: getDests(chess) },
      lastMove: selectedMove?.from && selectedMove?.to ? [selectedMove.from, selectedMove.to] : []
    });
    lastFensRef.current[boardIndex] = chess.fen();
    lastMovesRef.current[boardIndex] = selectedMove?.from && selectedMove?.to
      ? [selectedMove.from, selectedMove.to]
      : [];
    scheduleAnalyze(boardIndex);
  };

  const getHistoryState = (boardIndex) => {
    const chess = games.current[boardIndex];
    const selectedIndex = notationSelectedRef.current[boardIndex];
    const last = getMoveHistory(boardIndex)[selectedIndex] || null;
    return {
      currentPly: Math.max(0, selectedIndex + 1),
      currentFen: chess?.fen?.() || DEFAULT_FEN,
      revision: Date.now(),
      lastMove: last?.from && last?.to ? [last.from, last.to] : []
    };
  };

  const syncNotationToFen = (boardIndex, fen) => {
    const moves = getMoveHistory(boardIndex);
    const index = moves.findIndex((move) => fenPositionKey(move.fen) === fenPositionKey(fen));
    const isStartingPosition = fenPositionKey(fen) === fenPositionKey(DEFAULT_FEN);
    const selectedIndex = index >= 0 ? index : (isStartingPosition ? -1 : (moves.length ? moves.length - 1 : -1));
    notationSelectedRef.current[boardIndex] = selectedIndex;
    setMoveHistory(boardIndex, moves, selectedIndex);
  };

  return {
    selectNotationMove,
    getHistoryState,
    syncNotationToFen
  };
}
