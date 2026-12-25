import { useRef, useState } from "react";
import { Chess } from "chess.js";
import { useAuth } from "../auth/AuthProvider";
import { useNavigate } from "react-router-dom";
import { logout } from "../auth/authService";
import {
  listenMoveHistory,
  updateRoomBoard,
  updateAdminLiveBoard,
  setUndoLock,
  setAnswerLock,
  setBoardControlsLock,
  normalizeFen
} from "../services/firebase";
import EngineSettingsBar from "../components/admin/EngineSettingsBar.jsx";
import HeaderBar from "../components/admin/HeaderBar.jsx";
import BoardCard from "../components/admin/BoardCard.jsx";
import AdminPerfProfiler from "../components/admin/AdminPerfProfiler.jsx";
import useMoveHistories from "../hooks/useMoveHistories.js";

import { useChessgroundBoards } from "../hooks/useChessgroundBoards.js";
import { usePresenceState } from "../hooks/usePresenceState.js";
import { useAdminPuzzleStats } from "../hooks/useAdminPuzzleStats.js";
import { useUndoLock } from "../hooks/useUndoLock.js";
import { useAnswerLock } from "../hooks/useAnswerLock.js";
import { useBoardControlsLock } from "../hooks/useBoardControlsLock.js";
import { useMatchLink } from "../hooks/useMatchLink.js";
import { useAdminEngine } from "../hooks/useAdminEngine.js";
import { useAdminEngineArrows } from "../hooks/useAdminEngineArrows.js";
import { useNotationSync } from "../hooks/useNotationSync.js";
import { usePresenceSubscriptions } from "../hooks/usePresenceSubscriptions.js";
import { useAdminWatch } from "../hooks/useAdminWatch.js";
import { useAdminDebugLogs } from "../hooks/useAdminDebugLogs.js";
import { useEngineTeardown } from "../hooks/useEngineTeardown.js";
import { useBoardActions } from "../hooks/useBoardActions.js";

import { DEFAULT_ENGINE_SETTINGS } from "../models/EngineSettings.js";
import { fenPositionKey } from "../utils/fenUtils.js";
import { getEngineStatusDetails } from "../utils/engineStatus.js";
import {
  getPresenceInfo as getPresenceInfoPure,
  getWatchedStudentName as getWatchedStudentNamePure
} from "../utils/studentLabels.js";
import { getActionTarget as getActionTargetPure } from "../utils/lockTargets.js";
import { AL, AL_BUILD_ID } from "../utils/alLogger.js";
import { requestPlayTrainingSubmissionRemoval } from "../services/playTrainingService.js";
import { backfillAdminWatchIndex } from "../services/authorizationClient.js";
import { ADMIN_MAX_BOARDS } from "../constants/adminConstants.js";
import { useAdminGameAnalysis } from "../hooks/useAdminGameAnalysis.js";
import GameAnalysisPanel from "../components/admin/GameAnalysisPanel.jsx";

/* ===== [AL] ANSWER LOCK RUNTIME INSTRUMENTATION (admin page only) ===== */
AL("MODULE_LOADED", {
  ts: Date.now(),
  buildId: AL_BUILD_ID,
  moduleUrl: typeof import.meta !== "undefined" ? import.meta.url : null,
  href: typeof window !== "undefined" ? window.location.href : null
});
/* ===== [AL] END ===== */

// Preserved verbatim (plan §2 dead/quadrature code — removal is §15, out of scope).
function getDests(chess) {
  const dests = new Map();
  if (!chess) return dests;
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const ranks = ["1", "2", "3", "4", "5", "6", "7", "8"];
  const squares = chess.SQUARES || Chess.SQUARES || files.flatMap((file) => ranks.map((rank) => `${file}${rank}`));
  squares.forEach((square) => dests.set(square, []));
  squares.forEach((square) => {
    const moves = chess.moves({ square, verbose: true });
    if (moves.length) dests.set(square, moves.map((move) => move.to));
  });
  return dests;
}

export default function Admin() {
  const gameAnalysis = useAdminGameAnalysis();
  const { user, roles } = useAuth();
  const navigate = useNavigate();
  const [watchIndexBackfill, setWatchIndexBackfill] = useState({ running: false, processed: 0, message: "" });

  const [boardCount, setBoardCount] = useState(() => {
    try {
      const raw = localStorage.getItem("admin_board_count_v2");
      if (raw === null) return 1;
      const saved = Number(raw);
      return Number.isInteger(saved) ? Math.max(1, Math.min(ADMIN_MAX_BOARDS, saved)) : 1;
    } catch {
      return 1;
    }
  });
  const BOARD_COUNT = ADMIN_MAX_BOARDS;

  const {
    histories: moveHistories,
    selectedIndices: notationSelectedIndex,
    selectedIndicesRef: notationSelectedRef,
    setHistory: setMoveHistory,
    getHistory: getMoveHistory,
    navigate: navigateMoveHistory,
    append: appendMoveHistory,
    undo: undoMoveHistory,
    reset: resetMoveHistory,
    subscribeBoard: subscribeMoveHistory,
    unsubscribeBoard: unsubscribeMoveHistory
  } = useMoveHistories({ boardCount: BOARD_COUNT, subscribe: listenMoveHistory });

  // Late-bound holders populated after the hooks that own the real refs run.
  const boardDepsRef = useRef(null);
  const syncNotationToFenRef = useRef(null);

  // L1 slot.
  const {
    boardRefs,
    boardRefSetters,
    grounds,
    games,
    sizes,
    setSizes,
    syncError: boardSyncError,
    clearSyncError: clearBoardSyncError,
    resize,
    flip,
    suppressRemoteRef,
    sizesRef
  } = useChessgroundBoards({ user, boardDepsRef, boardCount });
  const suppressRemote = suppressRemoteRef;

  // E1 slot.
  const {
    engineWorkersRef,
    analyzeTimersRef,
    keepAliveTimersRef,
    analyzeInFlightRef,
    analyzeQueuedRef,
    lastAnalyzedFenRef,
    lastAnalyzeOkRef,
    emptyAnalyzeCountRef,
    engineOnRef,
    analyzeSeqRef,
    analysisIdSeqRef,
    activeRunRef,
    engineOn,
    setEngineOn,
    engineSettings,
    setEngineSettings,
    engineSettingsRef,
    updateEngineSettings,
    bestMoves,
    setBestMoves,
    bestMovesOther,
    setBestMovesOther,
    multiPvPrimaryRef,
    multiPvOtherRef,
    multiPvPrimaryState,
    setMultiPvPrimaryState,
    multiPvOtherState,
    setMultiPvOtherState,
    showMultiPv,
    setShowMultiPv,
    enginePanelStatus,
    setEnginePanelStatus,
    enginePanelBusy,
    setEnginePanelBusy,
    clearMultiPvSide,
    clearMultiPvForBoard,
    setBoardEngineUiState,
    stopEngineAnalysis,
    ensureEngine,
    restartEngineWorker,
    scheduleAnalyze,
    analyzeBoard,
    startKeepAlive,
    stopKeepAlive,
    toggleEngine
  } = useAdminEngine({
    games
  });

  // Undo/Answer lock state still owned by Admin (consumed by useUndoLock/useAnswerLock).
  const [undoLocks, setUndoLocks] = useState({});
  const [answerLocks, setAnswerLocks] = useState({});
  const [boardControlsLocks, setBoardControlsLocks] = useState({});

  // Presence slot (no effect of its own).
  const {
    onlineUsers,
    setOnlineUsers,
    onlineTeachers,
    setOnlineTeachers,
    profileMap,
    setProfileMap,
    liveBoardsMap,
    setLiveBoardsMap,
    savedGamesMap,
    setSavedGamesMap,
    tacticsReviewsMap,
    setTacticsReviewsMap,
    tacticsReviews,
    liveGames,
    setLiveGames,
    watchableStudents,
    savedPlayGames,
    teacherName,
    resolveStudentName
  } = usePresenceState({ user, roles });

  // Puzzle-stats slot.
  const {
    studentPage,
    setStudentPage,
    studentPageRef,
    puzzleStatsByUid,
    setPuzzleStatsByUid,
    updatePuzzleStatsForUid
  } = useAdminPuzzleStats();

  // E2 / E10 / E11 slot — watch owns those effects; returns watch refs/fns.
  const {
    watches,
    setWatches,
    watchUnsubs,
    watchTargets,
    lastFensRef,
    lastMovesRef,
    selectedSavedGames,
    selectedTacticsReviews,
    setLastMoveHighlight,
    subscribeToRoom,
    subscribeToStudent,
    unsubscribeWatch,
    handleWatchChange,
    ensureStudentWatchSession,
    invalidateStudentWatchSession
  } = useAdminWatch({
    grounds,
    games,
    suppressRemote,
    scheduleAnalyze,
    syncNotationToFenRef,
    subscribeMoveHistory,
    setMoveHistory,
    resetMoveHistory,
    unsubscribeMoveHistory,
    setStudentPage,
    updatePuzzleStatsForUid,
    studentPageRef,
    user,
    liveBoardsMap,
    savedGamesMap,
    tacticsReviewsMap,
    profileMap
  });

  // Engine arrows consume the already-produced MultiPV state. They do not
  // invoke Stockfish or alter the Analysis Panel's data source.
  useAdminEngineArrows({
    grounds,
    games,
    multiPvPrimaryState,
    multiPvOtherState
  });

  // Notation slot (no effects).
  const {
    selectNotationMove,
    getHistoryState,
    syncNotationToFen
  } = useNotationSync({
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
  });
  syncNotationToFenRef.current = syncNotationToFen;

  const [viewMode, setViewMode] = useState("list");

  // Preserved verbatim (plan §2 dead/quadrature code — removal is §15, out of scope).
  const getPresenceInfo = (uid) => getPresenceInfoPure(uid, onlineUsers);

  const getWatchedStudentName = (i) =>
    getWatchedStudentNamePure(i, watchTargets, profileMap, liveBoardsMap);

  const findSequenceBetweenFens = (startFen, targetFen, maxDepth = 4) => {
    const targetKey = fenPositionKey(targetFen);
    const startChess = new Chess();
    try { startChess.load(normalizeFen(startFen)); } catch { return null; }

    const dfs = (chessState, depth, path) => {
      if (depth > maxDepth) return null;
      const key = fenPositionKey(chessState.fen());
      if (key === targetKey) return path;
      const moves = chessState.moves({ verbose: true });
      for (const m of moves) {
        const clone = new Chess();
        try { clone.load(chessState.fen()); } catch { continue; }
        const played = clone.move({ from: m.from, to: m.to, promotion: m.promotion || 'q' });
        if (!played) continue;
        const res = dfs(clone, depth + 1, path.concat(played.san));
        if (res) return res;
      }
      return null;
    };

    return dfs(startChess, 0, []);
  };

  // Late-bound deps for useChessgroundBoards L1 init.
  boardDepsRef.current = {
    watchTargets,
    getDests,
    appendMoveHistory,
    getMoveHistory,
    getHistoryState,
    scheduleAnalyze,
    liveBoardsMap,
    setLastMoveHighlight,
    lastFensRef,
    lastMovesRef
  };

  // E3 slot.
  usePresenceSubscriptions({
    user,
    onlineUsers,
    onlineTeachers,
    setOnlineUsers,
    setOnlineTeachers,
    setLiveGames,
    setProfileMap,
    setLiveBoardsMap,
    setSavedGamesMap,
    setTacticsReviewsMap
  });

  // E4 slot.
  const {
    getUndoLockUids,
    isUndoLocked,
    toggleUndoLock
  } = useUndoLock({
    undoLocks,
    setUndoLocks,
    watches,
    watchTargets,
    liveGames,
    liveBoardsMap,
    setUndoLock
  });

  // E5 / E6 / E7 slot.
  const {
    answerBtnRefSetters,
    getAnswerLockUids,
    isAnswerLocked,
    toggleAnswerLock
  } = useAnswerLock({
    answerLocks,
    setAnswerLocks,
    watches,
    watchTargets,
    liveGames,
    liveBoardsMap,
    setAnswerLock,
    user
  });

  // Board Controls Lock slot.
  const {
    getBoardControlsLockUids,
    isBoardControlsLocked,
    toggleBoardControlsLock,
    bulkUnlockBoardControls,
    lockError,
    clearLockError,
    pendingBoardIndex
  } = useBoardControlsLock({
    boardControlsLocks,
    setBoardControlsLocks,
    watches,
    watchTargets,
    liveGames,
    liveBoardsMap,
    setBoardControlsLock,
    ensureStudentWatchSession,
    invalidateStudentWatchSession,
    adminUid: user?.uid
  });

  // Match-link slot.
  const {
    matchLinks,
    setMatchLinks,
    matchLinkExpiry,
    setMatchLinkExpiry,
    matchClockMinutes,
    setMatchClockMinutes,
    creatingMatchLink,
    setCreatingMatchLink,
    createMatchLink
  } = useMatchLink({ user });

  // E8 / E9 slot.
  useAdminDebugLogs({
    liveGames,
    watchableStudents,
    profileMap,
    liveBoardsMap
  });

  // E12 slot.
  useEngineTeardown({
    analyzeTimersRef,
    keepAliveTimersRef,
    engineWorkersRef
  });

  // Last in Admin (no effects) — reset owns nothing else.
  const getActionTarget = (i) => getActionTargetPure(i, watchTargets, watches);

  const runWatchIndexBackfill = async () => {
    const cursorKey = `admin-watch-index-backfill:${user?.uid}`;
    setWatchIndexBackfill((current) => ({ ...current, running: true, message: "Building student summaries…" }));
    let cursor = null;
    let processed = 0;
    try {
      try { cursor = sessionStorage.getItem(cursorKey) || null; } catch {}
      let done = false;
      while (!done) {
        const page = await backfillAdminWatchIndex({ cursor, limit: 40 });
        processed += Number(page.processed || 0);
        cursor = page.nextCursor || null;
        done = page.done === true;
        try {
          if (done) sessionStorage.removeItem(cursorKey);
          else if (cursor) sessionStorage.setItem(cursorKey, cursor);
        } catch {}
        setWatchIndexBackfill({ running: true, processed, message: `Indexed ${processed} students…` });
      }
      setWatchIndexBackfill({ running: false, processed, message: `Ready · ${processed} students indexed` });
    } catch (error) {
      setWatchIndexBackfill({ running: false, processed, message: `Backfill paused · ${error?.message || "try again"}` });
    }
  };

  const { reset } = useBoardActions({
    gamesRef: games,
    groundsRef: grounds,
    lastMovesRef,
    lastFensRef,
    getActionTarget,
    getHistoryState,
    resetMoveHistory,
    updateRoomBoard,
    updateLiveBoard: (payload) => {
      if (payload?.adminAction === "reset") {
        console.log(`[RESET_SEND] requestId=${payload.requestId || "unknown"} type=student studentUid=${payload.studentUid} expectedGeneration=${payload.expectedGeneration ?? "null"} adminUid=${user?.uid} fen=${payload.fen}`);
      }
      return updateAdminLiveBoard(payload.studentUid, {
        fen: payload.fen,
        drawings: payload.drawings,
        lastMove: payload.lastMove,
        moveHistory: payload.moveHistory,
        state: payload.state,
        source: "admin",
        page: "admin",
        adminAction: payload.adminAction,
        requestId: payload.requestId || null
      });
    },
    liveBoardsMap,
    user
  });

  const handleLogout = async () => {
    await bulkUnlockBoardControls().catch(() => {});
    await logout();
    navigate("/", { replace: true });
  };

  const handleBoardCountChange = (rawValue) => {
    const cleanedValue = String(rawValue ?? "").trim();
    const parsed = cleanedValue === "" ? 1 : Number(cleanedValue);
    if (!Number.isInteger(parsed)) return;
    const nextCount = Math.max(1, Math.min(ADMIN_MAX_BOARDS, parsed));
    if (nextCount < boardCount) {
      for (let i = nextCount; i < boardCount; i += 1) {
        const hiddenTarget = watchTargets.current[i];
        unsubscribeWatch(i);
        if (hiddenTarget?.type === "student") updatePuzzleStatsForUid(hiddenTarget.id, null);
        if (engineOnRef.current[i]) toggleEngine(i);
        stopEngineAnalysis(i);
        stopKeepAlive(i);
        clearMultiPvForBoard(i);
        setBestMoves((previous) => previous.map((moves, index) => index === i ? [] : moves));
        setBestMovesOther((previous) => previous.map((moves, index) => index === i ? [] : moves));
        setShowMultiPv((previous) => previous.map((visible, index) => index === i ? false : visible));
        setEnginePanelStatus((previous) => previous.map((status, index) => index === i ? "stopped" : status));
        setEnginePanelBusy((previous) => previous.map((busy, index) => index === i ? false : busy));
        games.current[i] = new Chess();
        lastFensRef.current[i] = null;
        lastMovesRef.current[i] = [];
        if (grounds.current[i]) {
          try { grounds.current[i].set({ fen: games.current[i].fen(), lastMove: [], movable: { dests: getDests(games.current[i]) } }); } catch {}
        }
      }
      setWatches((previous) => previous.map((watch, index) => index >= nextCount ? "" : watch));
      setSizes((previous) => previous.map((size, index) => index >= nextCount ? 520 : size));
    }
    setBoardCount(nextCount);
    try { localStorage.setItem("admin_board_count_v2", String(nextCount)); } catch {}
  };

  if (!user) return null;

  return (
    <div className="admin-page page">
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
        <div style={{ width: "min(1080px, 96vw)", display: "flex", justifyContent: "flex-start" }}>
          <button
            onClick={() => navigate("/")}
            style={{
              padding: "6px 14px",
              borderRadius: 8,
              border: "1px solid #1f77cf",
              background: "linear-gradient(145deg, #1c7fd1, #2ea0f5)",
              color: "#fff",
              fontWeight: 600,
              boxShadow: "0 6px 14px rgba(25,117,193,0.28)"
            }}
          >
            Back
          </button>
          {roles?.platformAdmin && (
            <>
              <button onClick={() => navigate("/authorization-admin")} style={{ marginLeft: 8, padding: "6px 14px", borderRadius: 8 }}>
                Authorization Admin
              </button>
              <button type="button" disabled={watchIndexBackfill.running} onClick={runWatchIndexBackfill} title="Build or resume the compact Admin watch index from existing student boards" style={{ marginLeft: 8, padding: "6px 10px", borderRadius: 8 }}>
                {watchIndexBackfill.running ? "Indexing…" : "Build Watch Index"}
              </button>
              {watchIndexBackfill.message && <span role="status" style={{ alignSelf: "center", marginLeft: 8, color: "#475569", fontSize: 12 }}>{watchIndexBackfill.message}</span>}
            </>
          )}
        </div>
      </div>
      <HeaderBar
        viewMode={viewMode}
        boardCount={boardCount}
        matchLinks={matchLinks}
        matchLinkExpiry={matchLinkExpiry}
        matchClockMinutes={matchClockMinutes}
        onMatchClockMinutesChange={setMatchClockMinutes}
        creatingMatchLink={creatingMatchLink}
        teacherName={teacherName}
        onViewMode={setViewMode}
        onBoardCountChange={handleBoardCountChange}
        onGenerateLink={createMatchLink}
        onCopyLink={() => navigator.clipboard.writeText(`White: ${matchLinks?.white || ""}\nBlack: ${matchLinks?.black || ""}`).catch(() => {})}
        onLogout={handleLogout}
      />

      <EngineSettingsBar engineSettings={engineSettings} resetTo={DEFAULT_ENGINE_SETTINGS} onUpdate={updateEngineSettings} />

      {boardSyncError && (
        <div role="alert" aria-live="assertive" style={{ margin: "0 8px 10px", padding: "8px 12px", borderRadius: 8, border: "1px solid #dc2626", background: "#fee2e2", color: "#991b1b", fontSize: 13 }}>
          {boardSyncError}
          <button type="button" onClick={clearBoardSyncError} style={{ marginLeft: 10 }}>Dismiss</button>
        </div>
      )}

      <div style={{ marginBottom: 12, display: "flex", gap: 8, justifyContent: "flex-start", padding: "0 8px" }}>
        <button
          onClick={bulkUnlockBoardControls}
          style={{
            padding: "8px 16px",
            borderRadius: 8,
            border: "1px solid #2e7d32",
            background: "linear-gradient(145deg, #4caf50, #66bb6a)",
            color: "#fff",
            fontWeight: 600,
            fontSize: 14,
            cursor: "pointer",
            boxShadow: "0 4px 10px rgba(46, 125, 50, 0.3)"
          }}
          title="Bulk unlock all students' board controls — re-enables Tactic Selector and board controls for everyone"
        >
          🔐 Bulk Unlock All Board Controls
        </button>
        {lockError && (
          <div role="alert" aria-live="assertive" style={{ flex: 1, minWidth: 260, padding: "8px 12px", borderRadius: 8, border: "1px solid #dc2626", background: "#fee2e2", color: "#991b1b", fontSize: 13 }}>
            <strong>Board Controls Lock: </strong>{lockError}
            <button type="button" onClick={clearLockError} style={{ marginLeft: 10 }}>Dismiss</button>
          </div>
        )}
      </div>

      <div
        style={{
          display: viewMode === "grid" ? "grid" : "block",
          gridTemplateColumns: viewMode === "grid" ? "repeat(2, minmax(0, 1fr))" : undefined,
          gap: 12,
          padding: "8px 0"
        }}
      >
        {Array.from({ length: boardCount }).map((_, i) => {
          const targetUid = watchTargets.current[i]?.type === "student" ? watchTargets.current[i].id : null;
          const puzzleStats = targetUid ? puzzleStatsByUid[targetUid] : null;
          const selectedWatch = watches[i] || "";
          const watchedRoomId = selectedWatch.startsWith("room:") ? selectedWatch.slice(5) : null;
          const watchedUids = selectedWatch.startsWith("student:")
            ? [selectedWatch.slice(8)]
            : watchedRoomId
              ? Array.from(new Set([
                  ...(liveGames.find((game) => game.roomId === watchedRoomId)?.participants || []).map((participant) => typeof participant === "string" ? participant : participant?.uid).filter(Boolean),
                  ...Object.entries(liveBoardsMap || {}).filter(([, board]) => board?.roomId === watchedRoomId).map(([uid]) => uid)
                ]))
              : [];
          const trainingSessions = watchedUids.map((uid) => {
            const session = liveBoardsMap?.[uid]?.playTraining?.session;
            const opportunityAnalysisOn = session?.enabled && session?.opportunityValidationEnabled;
            const hasScore = session?.scores?.searchAccuracy?.available
              || Number.isFinite(session?.scores?.decisionMakingAccuracy);
            return (session?.enabled || session?.scoreOnly || hasScore) && (opportunityAnalysisOn || session.turnKey || session.currentOpportunity || session.decisionMove || session.decisionCandidate || hasScore)
              ? { uid, studentName: resolveStudentName(uid) || uid, session }
              : null;
          }).filter(Boolean);
          return (
          <AdminPerfProfiler key={i} id="BoardCard">
          <BoardCard
            boardIndex={i}
            boardFen={games.current[i]?.fen?.() || null}
            viewMode={viewMode}
            watches={watches}
            watchableStudents={watchableStudents}
            onlineTeachers={onlineTeachers}
            onlineUsers={onlineUsers}
            savedPlayGames={savedPlayGames}
            tacticsReviews={tacticsReviews}
            savedGamesMap={savedGamesMap}
            selectedSavedGame={selectedSavedGames[i]}
            selectedTacticsReview={selectedTacticsReviews[i]}
            liveGames={liveGames}
            liveBoardsMap={liveBoardsMap}
            resolveStudentName={resolveStudentName}
            handleWatchChange={handleWatchChange}
            sizes={sizes}
            resize={resize}
            toggleUndoLock={toggleUndoLock}
            flip={(i) => {
              flip(i);
            }}
            reset={reset}
            isUndoLocked={isUndoLocked}
            getUndoLockUids={getUndoLockUids}
            toggleAnswerLock={toggleAnswerLock}
            isAnswerLocked={isAnswerLocked}
            getAnswerLockUids={getAnswerLockUids}
            toggleBoardControlsLock={toggleBoardControlsLock}
            isBoardControlsLocked={isBoardControlsLocked}
            getBoardControlsLockUids={getBoardControlsLockUids}
            boardControlsPending={pendingBoardIndex === i}
            boardControlsLockError={lockError}
            onClearBoardControlsLockError={clearLockError}
            AL={AL}
            answerBtnRefSetters={answerBtnRefSetters}
            boardRefSetters={boardRefSetters}
            groundsRef={grounds}
            suppressRemoteRef={suppressRemoteRef}
            enginePanelStatus={enginePanelStatus}
            enginePanelBusy={enginePanelBusy}
            engineOn={engineOn}
            multiPvPrimaryState={multiPvPrimaryState}
            trainingSessions={trainingSessions}
            onRemoveTrainingMove={(request) => requestPlayTrainingSubmissionRemoval(request).catch((error) => console.error("[admin] could not request training move removal", error?.code || error))}
            showMultiPv={showMultiPv}
            toggleEngine={toggleEngine}
            stopEngineAnalysis={stopEngineAnalysis}
            analyzeBoard={analyzeBoard}
            setShowMultiPv={setShowMultiPv}
            getEngineStatusDetails={getEngineStatusDetails}
            studentPage={studentPage}
            puzzleStats={puzzleStats}
            moveHistories={moveHistories}
            notationSelectedIndex={notationSelectedIndex}
            selectNotationMove={selectNotationMove}
            notationSelectedRef={notationSelectedRef}
            getMoveHistory={getMoveHistory}
          />
          </AdminPerfProfiler>
          );
        })}
      </div>
      <GameAnalysisPanel analysis={gameAnalysis} />
    </div>
  );
}
