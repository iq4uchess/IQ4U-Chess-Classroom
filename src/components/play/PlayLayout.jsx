// Play page layout (presentational only — extracted from src/pages/play.jsx in refactor phase F1).
//
// This is the thin final-compose layer described in blueprint §3.5 / §16. It owns NO logic: every
// value and callback is passed in as a prop from `play.jsx` (the orchestrator) and forwarded to the
// 18 presentational components in `src/components/play/*`. The JSX below is relocated byte-for-byte
// from the original `Play()` return so the rendered DOM, `className`, inline `style`, `data-testid`,
// `title`, element ordering and modal z-index stacking are identical (`tests/helpers.js` contract
// preserved). No behavior is changed (Global Behavior Preservation Rule §0).
import BackBar from "./BackBar.jsx";
import IdentityPill from "./IdentityPill.jsx";
import StatusBadge from "./StatusBadge.jsx";
import ChessClockPanel from "./ChessClockPanel.jsx";
import BoardSizeSlider from "./BoardSizeSlider.jsx";
import BoardControls from "./BoardControls.jsx";
import EditorPaletteSet from "./EditorPaletteSet.jsx";
import BoardCanvas from "./BoardCanvas.jsx";
import TrainingScoreResult from "../shared/TrainingScoreResult.jsx";
import MoveList from "./MoveList.jsx";
import PositionsCard from "./PositionsCard.jsx";
import PlayOnlineCard from "./PlayOnlineCard.jsx";
import AiCard from "./AiCard.jsx";
import TrainingCard from "./TrainingCard.jsx";
import BoardAnnotationSync from "../shared/BoardAnnotationSync.jsx";
import FenLoadRow from "./FenLoadRow.jsx";
import TimeOverModal from "./TimeOverModal.jsx";
import InviteSetupModal from "./InviteSetupModal.jsx";
import IncomingChallengeModal from "./IncomingChallengeModal.jsx";
import ActionApprovalModal from "./ActionApprovalModal.jsx";
import PromotionModal from "./PromotionModal.jsx";
import GameResultOverlay from "./GameResultOverlay.jsx";
import { getDrawReasonLabel } from "../../utils/gameOutcome.js";
import { resolveLatestDecision } from "../../utils/playTrainingSession.js";

export default function PlayLayout(props) {
  const {
    navigate,
    user,
    remoteAudioRef,
    boardSize,
    setBoardSize,
    currentRoom,
    roomStatus,
    paired,
    inviteJoinStatus,
    clockState,
    clockEnabled,
    clockMode,
    clockMinutesInput,
    gameEnded,
    DEFAULT_CLOCK_MS,
    formatClock,
    setClockMinutesInput,
    setClockFromInputSynced,
    handleClockStartPause,
    setClockState,
    setClockStartedByUid,
    updateGround,
    showSettings,
    showGuides,
    setClockEnabled,
    opportunityDetectionEnabled,
    setOpportunityDetectionEnabled,
    opportunityValidationEnabled,
    setOpportunityValidationEnabled,
    gameOutcome,
    onClaimDraw,
    playerColor,
    editorMode,
    undoLocked,
    boardControlsLocked,
    handleUndo,
    handleRedo,
    handleFlip,
    handleReset,
    handleClear,
    setShowSettings,
    handleGuidesChange,
    setEditorMode,
    editorPiece,
    setEditorPiece,
    editorDragPieceRef,
    boardRef,
    groundRef,
    drawingsRef,
    suppressLiveWriteRef,
    noLegalMoves,
    handleBoardDrop,
    moveHistory,
    selectedMoveIndex,
    handleNotationSelect,
    selectedPositionIndex,
    positionsList,
    setSelectedPositionIndex,
    loadPosition,
    onlineUsers,
    userUid,
    outgoingInvite,
    inviteDisabled,
    playOnlineMode,
    liveGames,
    incomingChallenges,
    emailToName,
    openInviteSetup,
    cancelOutgoingInvite,
    setPlayOnlineMode,
    spectateGame,
    aiHumanColor,
    aiLevel,
    levelOptions,
    aiMode,
    maiaPreloadState,
    stockfishStatus,
    retryMaiaPreload,
    getAiTurnStatus,
    voiceStatusText,
    voiceCallState,
    voiceIncomingCaller,
    voiceMicEnabled,
    aiSettingsTouchedRef,
    setAiHumanColor,
    setAiLevel,
    setCurrentRoom,
    currentRoomRef,
    setIsParticipant,
    setPaired,
    setSpectating,
    setUserRoomId,
    setGameEnded,
    triggerAiMoveSoon,
    stopAi,
    setAiMode,
    acceptRoomVoiceCall,
    rejectRoomVoiceCall,
    startRoomVoiceCall,
    endRoomVoiceCall,
    toggleVoiceMic,
    fenInput,
    handleLoadFen,
    setFenInput,
    showInviteSetup,
    inviteSetupTargetUid,
    inviteSetupColor,
    setInviteSetupColor,
    inviteSetupClockMode,
    setInviteSetupClockMode,
    inviteSetupMinutes,
    setInviteSetupMinutes,
    inviteSetupError,
    inviteSetupSubmitting,
    closeInviteSetup,
    confirmInviteSetup,
    pendingChallengePrompt,
    getInviteColorForUser,
    getInviteTimeLabel,
    handleApproveChallengePrompt,
    handleRejectChallengePrompt,
    pendingActionPrompt,
    handleApprovePendingAction,
    handleRejectPendingAction,
    promotionRequest,
    setPromotionRequest,
    onPromotionSelect,
    applyMove,
    syncRoomMove,
    playTraining,
    trainingPanelOpen,
    setTrainingPanelOpen,
    onNewLocalGame,
  } = props;

  const visibleTrainingResult = playTraining?.activeTurn?.completedTurn
    || playTraining?.activeTurn
    || playTraining?.lastCompletedTurn;
  const activeSearchAccuracy = visibleTrainingResult?.searchAccuracy || null;
  const decisionScoreCandidates = [
    playTraining?.activeTurn?.decision,
    playTraining?.activeTurn?.completedTurn?.decision,
    visibleTrainingResult?.decision,
    playTraining?.lastCompletedTurn?.decision,
  ].filter(Boolean);
  const latestDecision = resolveLatestDecision(decisionScoreCandidates);
  const getLatestDecisionScore = (key, fallbackKey = null) => (
    Number.isFinite(latestDecision?.[key]) ? latestDecision[key]
      : (fallbackKey && Number.isFinite(latestDecision?.[fallbackKey]) ? latestDecision[fallbackKey] : null)
  );
  const getLatestDecisionField = (key) => latestDecision?.[key] ?? null;
  const latestDecisionResult = latestDecision && (latestDecision.dmScoreStatus || latestDecision.dmScoreError)
    ? latestDecision
    : null;
  const decisionEvaluationPending = playTraining?.phase === "evaluating"
    || latestDecision?.dmScoreStatus === "evaluating";
  const decisionMakingAccuracyForDisplay = decisionEvaluationPending
    ? null
    : getLatestDecisionScore("dmScore");
  const latestDecisionQualityTag = latestDecision?.qualityTag || null;
  const latestStudentMoveSan = latestDecision?.studentMoveSan || null;
  const searchAccuracySource = activeSearchAccuracy;
  const scoresByPly = {};
  for (const record of playTraining?.completedTurnRecords || []) {
    if (record?.studentColor && record.studentColor !== playTraining?.trainingColor) continue;
    const keyPly = String(record?.turnKey || "").match(/:ply:(\d+):/);
    const rawPly = record?.ply != null && Number.isFinite(Number(record.ply)) ? Number(record.ply) : Number(keyPly?.[1]);
    if (!Number.isInteger(rawPly) || rawPly < 0 || rawPly >= moveHistory.length) continue;
    const historyMove = moveHistory[rawPly];
    const decisionMove = record?.decisionMove;
    if (record?.originalFen && historyMove?.before && record.originalFen !== historyMove.before) continue;
    if (decisionMove?.from && decisionMove?.to
      && (decisionMove.from !== historyMove?.from
        || decisionMove.to !== historyMove?.to
        || String(decisionMove.promotion || "") !== String(historyMove?.promotion || ""))) continue;
    const current = scoresByPly[rawPly];
    if (!current || Number(record?.completedAt || record?.savedAt || 0) >= Number(current.completedAt || current.savedAt || 0)) {
      scoresByPly[rawPly] = record;
    }
  }
  const searchAccuracyForDisplay = playTraining?.trainingEnabled
    ? {
        available: searchAccuracySource?.available === true,
        accuracy: Number.isFinite(searchAccuracySource?.accuracy) ? searchAccuracySource.accuracy : null,
        uniqueCorrectFound: Number(searchAccuracySource?.uniqueCorrectFound) || 0,
        actualOpportunityCount: Number.isFinite(searchAccuracySource?.actualOpportunityCount)
          ? searchAccuracySource.actualOpportunityCount
          : null,
        randomWrongAttempts: Number(searchAccuracySource?.randomWrongAttempts) || 0,
        illegalAttempts: Number(searchAccuracySource?.illegalAttempts) || 0,
      }
    : searchAccuracySource;
  return (
    <div className="play-page">
      <BackBar onBack={() => navigate("/")} />
      <IdentityPill email={user?.email} />
      <audio ref={remoteAudioRef} autoPlay playsInline />
      <div className="board-wrapper" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <div
          style={{
            width: boardSize,
            maxWidth: "calc(100vw - 48px)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 8,
            marginBottom: 8
          }}
        >
          <StatusBadge currentRoom={currentRoom} roomStatus={roomStatus} paired={paired} inviteJoinStatus={inviteJoinStatus} />
          {clockEnabled && <ChessClockPanel
            clockState={clockState}
            clockMinutesInput={clockMinutesInput}
            gameEnded={gameEnded}
            currentRoom={currentRoom}
            userUid={user?.uid}
            defaultClockMs={DEFAULT_CLOCK_MS}
            formatClock={formatClock}
            onMinutesChange={(e) => setClockMinutesInput(e.target.value)}
            onSet={setClockFromInputSynced}
            onStartPause={handleClockStartPause}
            onReset={() => {
               if (clockState?.status === "paused" && clockState.pauseReason === "undo") return;
               if (clockState && clockState.status === "running") return;
              setClockState(null);
              setClockStartedByUid("");
              setClockMinutesInput("40");
              updateGround();
            }}
            boardControlsLocked={boardControlsLocked}
            clockMode={clockMode}
          />}
        </div>
        <BoardSizeSlider
          boardSize={boardSize}
          onSizeChange={(e) => setBoardSize(Number(e.target.value))}
        />

        <BoardControls
          undoLocked={undoLocked}
          showSettings={showSettings}
          showGuides={showGuides}
          clockEnabled={clockEnabled}
          opportunityDetectionEnabled={opportunityDetectionEnabled}
          opportunityValidationEnabled={opportunityValidationEnabled}
          editorMode={editorMode}
          gameEnded={gameEnded}
          boardControlsLocked={boardControlsLocked}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onFlip={handleFlip}
          onReset={handleReset}
          onClear={handleClear}
          onToggleSettings={() => setShowSettings((v) => !v)}
          onGuidesChange={handleGuidesChange}
          onClockEnabledChange={(e) => setClockEnabled(e.target.checked)}
          onOpportunityDetectionChange={(e) => setOpportunityDetectionEnabled(e.target.checked)}
          onOpportunityValidationChange={(e) => setOpportunityValidationEnabled(e.target.checked)}
          onToggleEditorMode={() => { if (gameEnded) return; setEditorMode((v) => !v); }}
        />

        {editorMode && !boardControlsLocked && (
          <EditorPaletteSet
            color="black"
            editorPiece={editorPiece}
            onSelectPiece={(code) => setEditorPiece(code)}
            onDragStartPiece={(code) => {
              editorDragPieceRef.current = code;
            }}
          />
        )}

        <div className={`play-board-result-layout${playTraining?.trainingEnabled ? " is-training" : ""}`}>
          <div className="play-board-result-canvas" style={{ position: "relative", width: boardSize, maxWidth: "calc(100vw - 48px)" }}>
            {gameOutcome?.kind === "claimable" && <button type="button" onClick={onClaimDraw}>Claim {getDrawReasonLabel(gameOutcome.reason)}</button>}
            <BoardCanvas
              boardRef={boardRef}
              showGuides={showGuides}
              boardSize={boardSize}
              editorMode={editorMode}
              noLegalMoves={noLegalMoves}
              onDrop={handleBoardDrop}
            />
            {gameOutcome && gameOutcome.kind !== "claimable" && <GameResultOverlay result={{ type: gameOutcome.reason, winnerColor: gameOutcome.winnerColor, ts: gameOutcome.ts || gameOutcome.reason }} playerColor={playerColor} />}
            <BoardAnnotationSync
              scope={currentRoom ? "room" : "student"}
              id={currentRoom || user?.uid}
              groundRef={groundRef}
              drawingsRef={drawingsRef}
              suppressRef={suppressLiveWriteRef}
            />
          </div>
          {(playTraining?.trainingEnabled || activeSearchAccuracy?.available || decisionEvaluationPending
            || Number.isFinite(getLatestDecisionScore("dmScore"))) ? (
            <div className="play-training-stats">
              <TrainingScoreResult
                title="Latest Result"
                showEngineDetails={false}
                scores={{
                  showAll: !!playTraining?.trainingEnabled,
                  searchAccuracy: searchAccuracyForDisplay,
                  decisionMakingAccuracy: decisionMakingAccuracyForDisplay,
                  qualityTag: decisionEvaluationPending ? null : latestDecisionQualityTag,
                  qualityPending: decisionEvaluationPending,
                  qualityTagError: getLatestDecisionField("qualityTagError"),
                  engineLossCp: getLatestDecisionScore("engineLossCp"),
                  qualityBestEvalCp: getLatestDecisionScore("qualityBestEvalCp"),
                  qualityStudentEvalCp: getLatestDecisionScore("qualityStudentEvalCp"),
                  qualityBestRawScore: getLatestDecisionField("qualityBestRawScore"),
                  qualityStudentRawScore: getLatestDecisionField("qualityStudentRawScore"),
                  qualityBestDepth: getLatestDecisionScore("qualityBestDepth"),
                  qualityStudentDepth: getLatestDecisionScore("qualityStudentDepth"),
                  qualitySearchDepthLimit: getLatestDecisionScore("qualitySearchDepthLimit"),
                  qualitySearchMode: getLatestDecisionField("qualitySearchMode"),
                  sharedAnalysis: getLatestDecisionField("sharedAnalysis"),
                  consistencyError: getLatestDecisionField("consistencyError"),
                  mateComparison: getLatestDecisionField("mateComparison"),
                  studentMoveUci: getLatestDecisionField("studentMoveUci"),
                  studentMoveSan: latestStudentMoveSan,
                  cpl: getLatestDecisionScore("cpl"),
                  winningAccuracyCpl: getLatestDecisionScore("winningAccuracyCpl"),
                  winningAccuracyBestRawScore: getLatestDecisionField("winningAccuracyBestRawScore"),
                  winningAccuracyStudentRawScore: getLatestDecisionField("winningAccuracyStudentRawScore"),
                  winningAccuracyStatus: getLatestDecisionField("winningAccuracyStatus"),
                  requestedDepth: getLatestDecisionScore("requestedDepth"),
                  bestCompletedDepth: getLatestDecisionScore("bestCompletedDepth"),
                  bestReportedDepth: getLatestDecisionScore("bestReportedDepth"),
                  studentCompletedDepth: getLatestDecisionScore("studentCompletedDepth"),
                  studentReportedDepth: getLatestDecisionScore("studentReportedDepth"),
                  decisionDepth: getLatestDecisionScore("depth"),
                  cplDifference: getLatestDecisionScore("cplDifference", "cpl"),
                  decisionStatus: latestDecisionResult?.dmScoreStatus || null,
                  decisionError: latestDecisionResult?.dmScoreError || null,
                  decisionPending: decisionEvaluationPending,
                  cplPending: decisionEvaluationPending,
                }}
              />
            </div>
          ) : null}
        </div>

        {editorMode && !boardControlsLocked && (
          <EditorPaletteSet
            color="white"
            editorPiece={editorPiece}
            onSelectPiece={(code) => setEditorPiece(code)}
            onDragStartPiece={(code) => {
              editorDragPieceRef.current = code;
            }}
          />
        )}

        <MoveList
          boardSize={boardSize}
          moveHistory={moveHistory}
          scoresByPly={scoresByPly}
          selectedMoveIndex={selectedMoveIndex}
          gameEnded={gameEnded}
          onSelectMove={handleNotationSelect}
        />

      </div>

      {/* Play Online */}
      <div className="play-options" style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "flex-start", gap: 16, marginTop: 20 }}>
        {!boardControlsLocked && (
          <PositionsCard
            selectedPositionIndex={selectedPositionIndex}
            positionsList={positionsList}
            onSelectPosition={(e) => {
              const idx = Number(e.target.value);
              setSelectedPositionIndex(idx);
              if (idx >= 0) loadPosition(idx);
            }}
          />
        )}
        <PlayOnlineCard
          onlineUsers={onlineUsers}
          userUid={userUid}
          outgoingInvite={outgoingInvite}
          inviteDisabled={inviteDisabled}
          playOnlineMode={playOnlineMode}
          liveGames={liveGames}
          incomingChallenges={incomingChallenges}
          emailToName={emailToName}
          onInvite={openInviteSetup}
          onCancelInvite={cancelOutgoingInvite}
          onModeChange={(e) => setPlayOnlineMode(e.target.value)}
          onSpectate={() => spectateGame(playOnlineMode.split(":")[1])}
        />

        {/* Play vs AI */}
        <AiCard
          aiHumanColor={aiHumanColor}
          aiLevel={aiLevel}
          levelOptions={levelOptions}
          aiMode={aiMode}
          maiaPreloadState={maiaPreloadState}
          stockfishStatus={stockfishStatus}
          onRetryMaiaPreload={retryMaiaPreload}
          currentRoom={currentRoom}
          getAiTurnStatus={getAiTurnStatus}
          voiceStatusText={voiceStatusText}
          voiceCallState={voiceCallState}
          voiceIncomingCaller={voiceIncomingCaller}
          voiceMicEnabled={voiceMicEnabled}
          onColorChange={(e) => {
            aiSettingsTouchedRef.current = true;
            setAiHumanColor(e.target.value);
          }}
          onLevelChange={(e) => {
            aiSettingsTouchedRef.current = true;
            setAiLevel(e.target.value);
          }}
          onToggleAi={() => {
            try { if (typeof window !== 'undefined' && window.__playTrainingResetForNewGame) window.__playTrainingResetForNewGame({ fenLoadedStart: false, keepIdentity: true }); } catch {}
            setEditorMode(false);
             setCurrentRoom(null);
             currentRoomRef.current = null;
             setIsParticipant(false);
             setPaired(false);
             setSpectating(false);
             setUserRoomId(null);
             setGameEnded(false);
             setClockState(null);
             setClockStartedByUid("");
             if (aiMode !== "vs") {
              setAiMode("vs");
              triggerAiMoveSoon();
            } else {
              // Stop AI mode
              stopAi();
              setAiMode("none");
            }
          }}
          onAcceptVoice={acceptRoomVoiceCall}
          onRejectVoice={rejectRoomVoiceCall}
          onStartVoice={startRoomVoiceCall}
          onEndVoice={() => endRoomVoiceCall({ notifyRoom: true })}
          onToggleMic={toggleVoiceMic}
        />

        <TrainingCard
          trainingEnabled={!!playTraining?.trainingEnabled}
          trainingLevel={playTraining?.trainingLevel ?? 3}
          phaseLabel={playTraining?.phase || 'idle'}
          isIncompleteSearchDraft={!!playTraining?.isIncompleteSearchDraft}
          onToggleTraining={() => {
            if (playTraining?.trainingEnabled) {
              playTraining?.setTrainingEnabled?.(false);
            } else {
              playTraining?.setTrainingEnabled?.(true);
              setTrainingPanelOpen?.(true);
            }
          }}
          onLevelChange={(lvl) => playTraining?.setTrainingLevel?.(lvl)}
          onOpenPanel={() => setTrainingPanelOpen?.(true)}
          onNewLocalGame={!currentRoom && !boardControlsLocked ? onNewLocalGame : null}
        />

      </div>

      {!boardControlsLocked && (
        <FenLoadRow
          fenInput={fenInput}
          gameEnded={gameEnded}
          onFenChange={(e) => setFenInput(e.target.value)}
          onLoadFen={handleLoadFen}
        />
      )}

       {clockState && clockState.status === "ended" && (
         <TimeOverModal
           activeColor={clockState.activeColor}
           onDismiss={() => setClockState(null)}
           onOk={() => setClockState(null)}
         />
       )}

       {showInviteSetup && (
        <InviteSetupModal
          inviteTargetName={emailToName(onlineUsers.find((p) => p.uid === inviteSetupTargetUid)?.email || inviteSetupTargetUid)}
          inviteSetupColor={inviteSetupColor}
          onColorChange={(e) => setInviteSetupColor(e.target.value)}
          inviteSetupClockMode={inviteSetupClockMode}
          onClockModeChange={(e) => setInviteSetupClockMode(e.target.value)}
          inviteSetupMinutes={inviteSetupMinutes}
          onMinutesChange={(e) => setInviteSetupMinutes(e.target.value)}
          inviteSetupError={inviteSetupError}
          inviteSetupSubmitting={inviteSetupSubmitting}
          onCancel={closeInviteSetup}
          onSubmit={confirmInviteSetup}
        />
      )}


      {pendingChallengePrompt && (
        <IncomingChallengeModal
          requesterName={pendingChallengePrompt.requesterName}
          gameConfig={pendingChallengePrompt.gameConfig}
          userUid={user?.uid}
          getInviteColorForUser={getInviteColorForUser}
          getInviteTimeLabel={getInviteTimeLabel}
          onApprove={handleApproveChallengePrompt}
          onReject={handleRejectChallengePrompt}
        />
      )}

      {pendingActionPrompt && (
        <ActionApprovalModal
          requesterName={pendingActionPrompt.requesterName}
          type={pendingActionPrompt.type}
          onApprove={handleApprovePendingAction}
          onReject={handleRejectPendingAction}
        />
      )}

      {promotionRequest && (
        <PromotionModal
          onDismiss={() => {
            updateGround();
            setPromotionRequest(null);
          }}
          onSelectPiece={(p) => onPromotionSelect?.(promotionRequest, p)}
        />
      )}
    </div>
  );
}
