import TacticsHeader from "./TacticsHeader.jsx";
import TacticsBoard from "./TacticsBoard.jsx";
import TacticsSetPicker from "./TacticsSetPicker.jsx";
import PromotionDialog from "./PromotionDialog.jsx";
import BoardAnnotationSync from "../shared/BoardAnnotationSync.jsx";

// Tactics page — presentational compose plus the null-rendering annotation sync listener.
// `tactics.jsx` owns the board refs and the 22-effect sequence; BoardAnnotationSync owns its
// isolated Firebase listener without changing the page hook order or rendered DOM.
export default function TacticsLayout({
  user,
  navigate,
  engineError,
  boardSize,
  handleResize,
  handleUndo,
  handleRedo,
  handleFlip,
  handlePrevious,
  handleNext,
  handleResign,
  answerLocked,
  boardControlsLocked,
  boardClickLocked,
  handleBoardClick,
  sessionStarted,
  currentPuzzle,
  handleShowAnswer,
  setShowSettings,
  showSettings,
  showGuides,
  setShowGuides,
  boardRef,
  groundRef,
  drawingsRef,
  setDrawings,
  suppressLiveWriteRef,
  selectedSet,
  puzzleSets,
  setSelectedSet,
  LICHESS_KEY,
  selectedTheme,
  setSelectedTheme,
  themes,
  minRating,
  setMinRating,
  setMinRatingAuto,
  puzzlesCount,
  incorrectCount,
  queue,
  queueIndex,
  pendingAutoLoadRef,
  promotionRequest,
  cancelPromotion,
  handlePromotionChoice
}) {
  return (
    <div className="play-page tactics-page">
      <TacticsHeader user={user} navigate={navigate} />
      {engineError ? (
        <div role="alert" aria-live="assertive" style={{ margin: "8px 12px", padding: "8px 10px", borderRadius: 8, color: "#991b1b", background: "#fee2e2", fontSize: 13 }}>
          {engineError}
        </div>
      ) : null}
      <TacticsBoard
        boardSize={boardSize}
        handleResize={handleResize}
        handleUndo={handleUndo}
        handleRedo={handleRedo}
        handleFlip={handleFlip}
        handlePrevious={handlePrevious}
        handleNext={handleNext}
        handleResign={handleResign}
        answerLocked={answerLocked}
        boardControlsLocked={boardControlsLocked}
        boardClickLocked={boardClickLocked}
        handleBoardClick={handleBoardClick}
        currentPuzzle={currentPuzzle}
        handleShowAnswer={handleShowAnswer}
        setShowSettings={setShowSettings}
        showSettings={showSettings}
        showGuides={showGuides}
        setShowGuides={setShowGuides}
        boardRef={boardRef}
      />
      <BoardAnnotationSync
        scope={user?.uid ? "student" : null}
        id={user?.uid || null}
        groundRef={groundRef}
        drawingsRef={drawingsRef}
        setDrawings={setDrawings}
        suppressRef={suppressLiveWriteRef}
      />

      <TacticsSetPicker
        boardControlsLocked={boardControlsLocked}
        sessionStarted={sessionStarted}
        selectedSet={selectedSet}
        puzzleSets={puzzleSets}
        setSelectedSet={setSelectedSet}
        LICHESS_KEY={LICHESS_KEY}
        selectedTheme={selectedTheme}
        setSelectedTheme={setSelectedTheme}
        themes={themes}
        minRating={minRating}
        setMinRating={setMinRating}
        setMinRatingAuto={setMinRatingAuto}
        puzzlesCount={puzzlesCount}
        incorrectCount={incorrectCount}
        currentPuzzle={currentPuzzle}
        queue={queue}
        queueIndex={queueIndex}
        pendingAutoLoadRef={pendingAutoLoadRef}
      />

      {promotionRequest && (
        <PromotionDialog
          cancelPromotion={cancelPromotion}
          handlePromotionChoice={handlePromotionChoice}
        />
      )}
    </div>
  );
}
