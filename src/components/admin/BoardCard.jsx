import { useState } from "react";
import WatchSelector from "./WatchSelector.jsx";
import BoardToolbar from "./BoardToolbar.jsx";
import BoardCanvas from "./BoardCanvas.jsx";
import EnginePanel from "./EnginePanel.jsx";
import MoveNotation from "../chess/MoveNotation.jsx";
import PuzzleStats from "./PuzzleStats.jsx";
import BoardAnnotationSync from "../shared/BoardAnnotationSync.jsx";

function BoardCard({
  boardIndex,
  boardFen,
  viewMode,
  watches,
  watchableStudents,
  savedPlayGames,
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
  const watchedTarget = String(watches[boardIndex] || "");
  const annotationScope = watchedTarget.startsWith("room:") ? "room" : watchedTarget.startsWith("student:") ? "student" : null;
  const annotationId = annotationScope ? watchedTarget.slice(watchedTarget.indexOf(":") + 1) : null;
  return (
    <div data-board-index={boardIndex} className="card compact-card" style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: viewMode === "list" ? 12 : undefined }}>
      <h4>Board {boardIndex + 1}</h4>

      <WatchSelector
        boardIndex={boardIndex}
        boardSize={sizes[boardIndex]}
        value={watches[boardIndex]}
        watchableStudents={watchableStudents}
        savedPlayGames={savedPlayGames}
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
        al={AL}
        setAnswerBtnRef={answerBtnRefSetters[boardIndex]}
      />

      <BoardCanvas
        boardIndex={boardIndex}
        size={sizes[boardIndex]}
        setRef={boardRefSetters[boardIndex]}
      />
      <BoardAnnotationSync
        scope={annotationScope}
        id={annotationId}
        groundRef={groundsRef}
        boardIndex={boardIndex}
        suppressRef={suppressRemoteRef}
      />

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
            moves={moveHistories[boardIndex] || []}
            selectedIndex={notationSelectedIndex[boardIndex]}
            onSelect={(index) => selectNotationMove(boardIndex, index)}
            onFirst={() => selectNotationMove(boardIndex, 0)}
            onPrevious={() => selectNotationMove(boardIndex, notationSelectedRef.current[boardIndex] - 1)}
            onNext={() => selectNotationMove(boardIndex, notationSelectedRef.current[boardIndex] + 1)}
            onLast={() => selectNotationMove(boardIndex, getMoveHistory(boardIndex).length - 1)}
          />
        ) : null}
      </div>

      <PuzzleStats
        visible={studentPage[boardIndex] === "tactics"}
        stats={puzzleStats}
      />
    </div>
  );
}

export default BoardCard;
