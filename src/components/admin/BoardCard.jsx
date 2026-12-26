import { useMemo, useRef, useState } from "react";
import WatchSelector from "./WatchSelector.jsx";
import BoardToolbar from "./BoardToolbar.jsx";
import BoardCanvas from "./BoardCanvas.jsx";
import EnginePanel from "./EnginePanel.jsx";
import MoveNotation from "../chess/MoveNotation.jsx";
import PuzzleStats from "./PuzzleStats.jsx";
import BoardAnnotationSync from "../shared/BoardAnnotationSync.jsx";
import AdminPerfProfiler from "./AdminPerfProfiler.jsx";
import { usePlayTouchAnnotations } from "../../hooks/play/usePlayTouchAnnotations.js";
import { onlyUserBoardShapes } from "../../utils/boardAnnotations.js";
import { filterMoveScoresByStudentColor } from "../../utils/moveScoreAnnotation.js";

function BoardCard({
  boardIndex,
  boardFen,
  viewMode,
  watches,
  watchableStudents,
  onlineTeachers,
  onlineUsers,
  savedPlayGames,
  tacticsReviews = [],
  savedGamesMap,
  selectedSavedGame: selectedSavedGameDetail,
  selectedTacticsReview = null,
  liveGames,
  liveBoardsMap,
  resolveStudentName,
  handleWatchChange,
  sizes,
  resize,
  toggleUndoLock,
  flip,
  reset,
  isUndoLocked,
  getUndoLockUids,
  toggleAnswerLock,
  isAnswerLocked,
  getAnswerLockUids,
  toggleBoardControlsLock,
  isBoardControlsLocked,
  getBoardControlsLockUids,
  boardControlsPending = false,
  boardControlsLockError = null,
  onClearBoardControlsLockError = null,
  AL,
  answerBtnRefSetters,
  boardRefSetters,
  groundsRef,
  suppressRemoteRef,
  enginePanelStatus,
  enginePanelBusy,
  engineOn,
  multiPvPrimaryState,
  trainingSessions,
  onRemoveTrainingMove,
  showMultiPv,
  toggleEngine,
  stopEngineAnalysis,
  analyzeBoard,
  setShowMultiPv,
  getEngineStatusDetails,
  studentPage,
  puzzleStats,
  moveHistories,
  notationSelectedIndex,
  selectNotationMove,
  notationSelectedRef,
  getMoveHistory
}) {
  const [notationVisible, setNotationVisible] = useState(true);
  const localBoardRef = useRef(null);
  const drawingsRef = useRef([]);
  const groundRef = useMemo(() => ({ get current() { return groundsRef.current?.[boardIndex] || null; } }), [groundsRef, boardIndex]);
  const assignBoardRef = (element) => {
    localBoardRef.current = element;
    boardRefSetters[boardIndex]?.(element);
  };
  const watchedTarget = String(watches[boardIndex] || "");
  const isSavedPlayTarget = watchedTarget.startsWith("saved:");
  const isTacticsReviewTarget = watchedTarget.startsWith("tactics:");
  const selectedUid = watchedTarget.startsWith("student:") ? watchedTarget.slice(8) : (isSavedPlayTarget || isTacticsReviewTarget) ? watchedTarget.split(":")[1] : null;
  const liveStudentBoard = selectedUid ? liveBoardsMap?.[selectedUid] : null;
  const activeStudentRoomId = watchedTarget.startsWith("student:") && liveStudentBoard?.page === "play"
    ? liveStudentBoard?.roomId || null
    : null;
  const annotationScope = watchedTarget.startsWith("room:") || activeStudentRoomId
    ? "room"
    : (watchedTarget.startsWith("student:") || isSavedPlayTarget) ? "student" : null;
  const annotationId = watchedTarget.startsWith("room:")
    ? watchedTarget.slice(watchedTarget.indexOf(":") + 1)
    : activeStudentRoomId || (annotationScope ? watchedTarget.slice(watchedTarget.indexOf(":") + 1) : null);
  usePlayTouchAnnotations({ boardRef: localBoardRef, groundRef, drawingsRef, userUid: selectedUid || "admin-local" });
  const selectedSavedGameId = isSavedPlayTarget ? watchedTarget.split(":")[2] : null;
  const selectedPeer = selectedUid
    ? [...(onlineUsers || []), ...(onlineTeachers || [])].find((peer) => peer.uid === selectedUid)
    : null;
  const selectedPage = selectedPeer?.page || "";
  const boardUnavailable = !isSavedPlayTarget && !isTacticsReviewTarget && selectedPage === "/admin";
  const boardIsStale = Boolean(!isSavedPlayTarget && !isTacticsReviewTarget && selectedUid && !boardUnavailable && selectedPage !== "/play" && selectedPage !== "/tactics");
  const selectedSavedGame = selectedSavedGameId
    ? selectedSavedGameDetail || savedGamesMap?.[selectedUid]?.[selectedSavedGameId] || null
    : null;
  const hasBoardSnapshot = Boolean(isTacticsReviewTarget ? (selectedTacticsReview?.startingFen || boardFen) : isSavedPlayTarget ? selectedSavedGame?.fen : liveBoardsMap?.[selectedUid]?.fen);
  const liveTrainingSession = liveStudentBoard?.playTraining?.session || null;
  const savedGameMatchesLiveSession = Boolean(
    selectedSavedGameId && liveTrainingSession?.gameId === selectedSavedGameId
  );
  const notationMoves = moveHistories[boardIndex] || [];
  const scoreSource = isSavedPlayTarget
    ? selectedSavedGame?.scoresByPly || {}
    : liveTrainingSession?.scoresByPly ?? {};
  const inferredScoreColor = Object.values(scoreSource || {}).find(
    (row) => row?.studentColor === "white" || row?.studentColor === "black"
  )?.studentColor || null;
  const studentColor = isSavedPlayTarget
    ? selectedSavedGame?.trainingColor || (savedGameMatchesLiveSession ? liveTrainingSession?.trainingColor : null) || inferredScoreColor
    : liveTrainingSession?.trainingColor || inferredScoreColor;
  const notationScoresByPly = filterMoveScoresByStudentColor(
    scoreSource,
    notationMoves,
    studentColor,
    selectedSavedGame?.startingFen || null
  );
  return (
    <div data-board-index={boardIndex} className="card compact-card" style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%", minWidth: 0, boxSizing: "border-box", marginBottom: viewMode === "list" ? 12 : undefined, position: "relative" }}>
      <h4>Board {boardIndex + 1}</h4>

      <WatchSelector
        boardIndex={boardIndex}
        boardSize={sizes[boardIndex]}
        value={watches[boardIndex]}
        watchableStudents={watchableStudents}
        onlineTeachers={onlineTeachers}
        savedPlayGames={savedPlayGames}
        tacticsReviews={tacticsReviews}
        liveGames={liveGames}
        liveBoardsMap={liveBoardsMap}
        resolveStudentName={resolveStudentName}
        onChange={handleWatchChange}
      />

      <BoardToolbar
        boardIndex={boardIndex}
        size={sizes[boardIndex]}
        onResize={(v) => resize(boardIndex, v)}
        onToggleUndoLock={() => toggleUndoLock(boardIndex)}
        onFlip={() => flip(boardIndex)}
        onReset={() => reset(boardIndex)}
        undoLocked={isUndoLocked(boardIndex)}
        undoDisabled={getUndoLockUids(boardIndex).length === 0}
        onToggleAnswerLock={() => toggleAnswerLock(boardIndex)}
        answerLocked={isAnswerLocked(boardIndex)}
        answerDisabled={getAnswerLockUids(boardIndex).length === 0}
        onToggleBoardControlsLock={() => toggleBoardControlsLock(boardIndex)}
        boardControlsLocked={isBoardControlsLocked(boardIndex)}
        boardControlsDisabled={getBoardControlsLockUids(boardIndex).length === 0}
        boardControlsPending={boardControlsPending}
        boardControlsLockError={boardControlsLockError}
        onClearBoardControlsLockError={onClearBoardControlsLockError}
        al={AL}
        setAnswerBtnRef={answerBtnRefSetters[boardIndex]}
      />

      <BoardCanvas
        boardIndex={boardIndex}
        size={sizes[boardIndex]}
        setRef={assignBoardRef}
        unavailable={boardUnavailable}
      />
      {selectedUid && !boardUnavailable && (boardIsStale || !hasBoardSnapshot) && (
        <div role="status" style={{ marginTop: -18, marginBottom: 10, padding: "6px 10px", borderRadius: 6, background: hasBoardSnapshot ? "#fef3c7" : "#e2e8f0", color: hasBoardSnapshot ? "#92400e" : "#334155", fontSize: 13, fontWeight: 600 }}>
          {hasBoardSnapshot ? "Showing the latest saved board snapshot (stale)." : "No board snapshot is available yet."}
        </div>
      )}
      <BoardAnnotationSync
        scope={annotationScope}
        id={annotationId}
        groundRef={groundsRef}
        boardIndex={boardIndex}
        suppressRef={suppressRemoteRef}
      />

      <AdminPerfProfiler id="EnginePanel">
      <EnginePanel
        boardIndex={boardIndex}
        boardFen={boardFen}
        statusDetails={getEngineStatusDetails(enginePanelStatus[boardIndex])}
        busy={enginePanelBusy[boardIndex]}
        engineOn={engineOn[boardIndex]}
        multiPvEntries={multiPvPrimaryState[boardIndex]}
        trainingSessions={trainingSessions}
        showMultiPv={showMultiPv[boardIndex]}
        onToggleEngine={() => toggleEngine(boardIndex)}
        onStopAnalysis={() => stopEngineAnalysis(boardIndex)}
        onAnalyze={() => analyzeBoard(boardIndex, true)}
        onToggleShowMultiPv={() => setShowMultiPv((prev) => { const next = [...prev]; next[boardIndex] = !next[boardIndex]; return next; })}
        onRemoveTrainingMove={onRemoveTrainingMove}
      />
      </AdminPerfProfiler>

      {/* Notation Table - separate from Engine Panel */}
      <div style={{ width: "100%", marginTop: 12 }}>
        <div className="admin-notation-heading">
          <span>Notation Table</span>
          <button
            className="admin-notation-toggle"
            type="button"
            onClick={() => setNotationVisible((visible) => !visible)}
            aria-expanded={notationVisible}
            aria-label={notationVisible ? "Hide notation" : "Expand notation"}
            title={notationVisible ? "Hide notation" : "Expand notation"}
          >
            <span aria-hidden="true">{notationVisible ? "⌃" : "⌄"}</span>
          </button>
        </div>
        {notationVisible ? (
          <MoveNotation
            moves={notationMoves}
            selectedIndex={notationSelectedIndex[boardIndex]}
            onSelect={(index) => selectNotationMove(boardIndex, index)}
            onFirst={() => selectNotationMove(boardIndex, 0)}
            onPrevious={() => selectNotationMove(boardIndex, notationSelectedRef.current[boardIndex] - 1)}
            onNext={() => selectNotationMove(boardIndex, notationSelectedRef.current[boardIndex] + 1)}
            onLast={() => selectNotationMove(boardIndex, getMoveHistory(boardIndex).length - 1)}
            scoresByPly={notationScoresByPly}
            startingFen={selectedTacticsReview?.startingFen || selectedSavedGame?.startingFen || null}
            result={selectedTacticsReview?.result || selectedSavedGame?.result || null}
          />
        ) : null}
      </div>

      {isTacticsReviewTarget && selectedTacticsReview && (
        <div data-testid={`tactics-review-card-${boardIndex}`} style={{ width: "100%", marginTop: 12, padding: "10px 12px", borderRadius: 8, background: "#f8fafc", border: "1px solid #cbd5e1", fontSize: 13 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Tactics Attempt Review</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            <span>Puzzle: <strong>#{selectedTacticsReview.puzzleId || "—"}</strong></span>
            <span>Rating: <strong>{selectedTacticsReview.rating ?? "—"}</strong></span>
            <span>Result: <strong>{selectedTacticsReview.result || "—"}</strong></span>
            <span>Score / Accuracy: <strong>{Number.isFinite(Number(selectedTacticsReview.score?.accuracy ?? selectedTacticsReview.accuracy)) ? `${selectedTacticsReview.score?.accuracy ?? selectedTacticsReview.accuracy}%` : "—"}</strong></span>
            <span>Incorrect tries: <strong>{Number(selectedTacticsReview.score?.incorrectAttempts ?? selectedTacticsReview.incorrectAttempts ?? 0)}</strong></span>
          </div>
        </div>
      )}

      <PuzzleStats
        visible={studentPage[boardIndex] === "tactics"}
        stats={puzzleStats}
      />
    </div>
  );
}

export default BoardCard;
