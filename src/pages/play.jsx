import { useRef, useState, useEffect } from "react";
import { Chess } from "chess.js";
import { Chessground } from "chessground";
import { db } from "../services/firebase";
import {
  ref,
  onValue,
  off,
  set,
  update,
  remove,
  get,
  serverTimestamp
} from "firebase/database";
import {
  approveAction,
  rejectAction,
  performUndo,
  performRedo,
  updateLiveBoard,
  listenLiveBoard,
  normalizeFen
} from "../services/firebase";
import {
  setClockFromInputSynced as setClockFromInputSyncedSvc,
  handleClockStartPause as handleClockStartPauseSvc
} from "../services/playClockService.js";
import "./styles/play.css";
import positions from "../assets/positions";
import PlayLayout from "../components/play/PlayLayout.jsx";
import LazyTrainingPanel from "../components/play/LazyTrainingPanel.jsx";

import {
  DEFAULT_CLOCK_MINUTES,
  DEFAULT_CLOCK_MS,
  ADMIN_LIVE_SYNC_MAX_AGE_MS
} from "../constants/playConstants.js";
import { transitionRoomStatus } from "../services/playRoomService.js";
import { deriveMoveBetweenFens } from "../utils/playChess.js";
import { formatClock, getClockMinutesValue, getClockMsForMinutes } from "../utils/playClock.js";
import {
  getPlayerDisplayName,
  emailToName,
  getInviteColorForUser,
  getInviteTimeLabel
} from "../utils/playFormat.js";
import { describeRtcError } from "../utils/playVoiceRtc.js";
import {
  getVoicePeerUid as getVoicePeerUidSvc,
  cleanupVoicePeer as cleanupVoicePeerSvc,
  endRoomVoiceCall as endRoomVoiceCallSvc,
  startRoomVoiceCall as startRoomVoiceCallSvc,
  acceptRoomVoiceCall as acceptRoomVoiceCallSvc,
  rejectRoomVoiceCall as rejectRoomVoiceCallSvc,
  toggleVoiceMic as toggleVoiceMicSvc
} from "../services/playVoiceService.js";
import { usePlayIdentity } from "../hooks/play/usePlayIdentity.js";
import { usePlayBoardRefs } from "../hooks/play/usePlayBoardRefs.js";
import { usePlayDebugState } from "../hooks/play/usePlayDebugState.js";
import { usePlayClockState } from "../hooks/play/usePlayClockState.js";
import { usePlayVoiceState } from "../hooks/play/usePlayVoiceState.js";
import { usePlayAiEngine } from "../hooks/play/usePlayAiEngine.js";
import { usePlayBoardCore } from "../hooks/play/usePlayBoardCore.js";
import { usePlayRoomActions } from "../hooks/play/usePlayRoomActions.js";
import { usePlayHandlers } from "../hooks/play/usePlayHandlers.js";
import { usePlaySessionPersist } from "../hooks/play/usePlaySessionPersist.js";
import { usePlayChessground } from "../hooks/play/usePlayChessground.js";
import { usePlayAdminMirror } from "../hooks/play/usePlayAdminMirror.js";
import { usePlayRoomCtx } from "../hooks/play/usePlayRoomCtx.js";
import { usePlayAiRoomGuard } from "../hooks/play/usePlayAiRoomGuard.js";
import { usePlayRefMirrors } from "../hooks/play/usePlayRefMirrors.js";
import { usePlayEditorRoomGuard } from "../hooks/play/usePlayEditorRoomGuard.js";
import { usePlayParticipantCheck } from "../hooks/play/usePlayParticipantCheck.js";
import { usePlayInviteJoin } from "../hooks/play/usePlayInviteJoin.js";
import { usePlayPresence } from "../hooks/play/usePlayPresence.js";
import { usePlayChallenges } from "../hooks/play/usePlayChallenges.js";
import { usePlayLiveGames } from "../hooks/play/usePlayLiveGames.js";
import { usePlayAutoAttach } from "../hooks/play/usePlayAutoAttach.js";
import { usePlayRoomListeners } from "../hooks/play/usePlayRoomListeners.js";
import { usePlayAiDrivers } from "../hooks/play/usePlayAiDrivers.js";
import { usePlayClockTick } from "../hooks/play/usePlayClockTick.js";
import { usePlayChallengePrompt } from "../hooks/play/usePlayChallengePrompt.js";
import { usePlayActionPrompt } from "../hooks/play/usePlayActionPrompt.js";
import { usePlayVoiceListener } from "../hooks/play/usePlayVoiceListener.js";
import { usePlayUndoLock } from "../hooks/play/usePlayUndoLock.js";
import { usePlayBoardControlsLock } from "../hooks/play/usePlayBoardControlsLock.js";
import { usePlayTraining } from "../hooks/play/usePlayTraining.js";
import { usePlayTouchAnnotations } from "../hooks/play/usePlayTouchAnnotations.js";
import { getGameOutcome, getDrawReasonLabel } from "../utils/gameOutcome.js";
import GameResultOverlay from "../components/play/GameResultOverlay.jsx";
import { claimRoomDraw } from "../services/firebase.js";

export default function Play() {
  const { user, navigate } = usePlayIdentity();
  const {
    boardRef, chessRef, groundRef, redoRef, drawingsRef, liveBoardUnsubRef,
    suppressLiveWriteRef, suppressChangeRef, roomMovePendingRef, roomMoveEpochRef, boardRevRef,
    spectatingRef, isParticipantRef, gameEndedRef, promptedActionRef,
    requesterNameCacheRef, clockServerOffsetRef, orientationRef, showGuidesRef,
    moveHistoryRef, gameStartFenRef, liveSyncRevisionRef, undoLockedRef, boardControlsLockedRef, editorDragPieceRef,
    currentRoomRef, roomGameConfigRef, roomGameConfigLoadedRef, roomStatusRef,
    userUidRef, editorModeRef, inviteJoinDoneRef, sessionRestoredRef, restoredSessionKeyRef,
    trainingGateRef, trainingExecuteMoveRef, trainingMoveCommittedRef
  } = usePlayBoardRefs();

  const [boardSize, setBoardSize] = useState(420);
  const [fenInput, setFenInput] = useState("");
  const [positionsList] = useState(positions);
  // Default to no selected position so starting position is used by default
  const [selectedPositionIndex, setSelectedPositionIndex] = useState(-1);
  const [notation, setNotation] = useState([]);
  const [moveHistory, setMoveHistory] = useState([]);
  const [selectedMoveIndex, setSelectedMoveIndex] = useState(-1);
  const [promotionRequest, setPromotionRequest] = useState(null);
  const [orientation, setOrientation] = useState("white");
  const [showSettings, setShowSettings] = useState(false);
  const [claimedDraw, setClaimedDraw] = useState(null);
  const [showGuides, setShowGuides] = useState(false);
  const {
    clockState,
    setClockState,
    clockMinutesInput,
    setClockMinutesInput,
    clockStartedByUid,
    setClockStartedByUid,
    gameEnded,
    setGameEnded,
    clockEnabled,
    setClockEnabled
  } = usePlayClockState();
  const [undoLocked, setUndoLocked] = useState(false);
  const [boardControlsLocked, setBoardControlsLocked] = useState(false);
  const [editorMode, setEditorMode] = useState(false);
  const [editorPiece, setEditorPiece] = useState("wP");
  const [trainingPanelOpen, setTrainingPanelOpen] = useState(false);

  // Play online
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [profilesMap, setProfilesMap] = useState({});
  const [liveGames, setLiveGames] = useState([]);
  const [playOnlineMode, setPlayOnlineMode] = useState("");
  const [currentRoom, setCurrentRoom] = useState(null);
  const [roomStatus, setRoomStatus] = useState("");
  const [roomParticipants, setRoomParticipants] = useState([]);
  const [isParticipant, setIsParticipant] = useState(false);
  const [paired, setPaired] = useState(false);
  const [inviteJoinStatus, setInviteJoinStatus] = useState({ state: "idle", error: "" });
  const [roomRequests, setRoomRequests] = useState({});
  const [pendingActionPrompt, setPendingActionPrompt] = useState(null);
  const [pendingChallengePrompt, setPendingChallengePrompt] = useState(null);
  const [incomingChallenges, setIncomingChallenges] = useState([]);
  const [outgoingInvite, setOutgoingInvite] = useState(null);
  const [showInviteSetup, setShowInviteSetup] = useState(false);
  const [inviteSetupTargetUid, setInviteSetupTargetUid] = useState("");
  const [inviteSetupColor, setInviteSetupColor] = useState("white");
  const [inviteSetupClockMode, setInviteSetupClockMode] = useState("minutes");
  const [inviteSetupMinutes, setInviteSetupMinutes] = useState(String(DEFAULT_CLOCK_MINUTES));
  const [inviteSetupSubmitting, setInviteSetupSubmitting] = useState(false);
  const [inviteSetupError, setInviteSetupError] = useState("");
  const [spectating, setSpectating] = useState(false);
  const [userRoomId, setUserRoomId] = useState(null);
  const { setLastWrite, setLastRead, setRoomFenError, setPresenceStatus } = usePlayDebugState();
  const [noLegalMoves, setNoLegalMoves] = useState(false);

  // AI
  const {
    aiMode,
    setAiMode,
    aiHumanColor,
    setAiHumanColor,
    aiLevel,
    setAiLevel,
    aiSettingsTouchedRef,
    aiThinkingRef,
    aiModeRef,
    levelOptions,
    maiaPreloadState,
    stockfishStatus,
    retryMaiaPreload,
    preloadMaiaModel,
    requestBestMove,
    stopAi,
    maybeMakeAiMove,
    triggerAiMoveSoon,
    getAiTurnStatus,
    setAiDeps
  } = usePlayAiEngine();
  const PLAY_SESSION_KEY = `iq4u_play_session_${user?.uid || "anon"}`;
  const readOpportunityDetectionPreference = (storageKey) => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      return typeof saved?.opportunityDetectionEnabled === "boolean" ? saved.opportunityDetectionEnabled : true;
    } catch { return true; }
  };
  const [opportunityDetectionPreference, setOpportunityDetectionPreference] = useState(() => ({
    key: PLAY_SESSION_KEY,
    value: readOpportunityDetectionPreference(PLAY_SESSION_KEY),
  }));
  const opportunityDetectionEnabled = opportunityDetectionPreference.key === PLAY_SESSION_KEY
    ? opportunityDetectionPreference.value
    : readOpportunityDetectionPreference(PLAY_SESSION_KEY);
  const persistOpportunityDetectionPreference = (enabled) => {
    const next = !!enabled;
    setOpportunityDetectionPreference({ key: PLAY_SESSION_KEY, value: next });
    try {
      const saved = JSON.parse(localStorage.getItem(PLAY_SESSION_KEY) || "null");
      localStorage.setItem(PLAY_SESSION_KEY, JSON.stringify({ ...(saved && typeof saved === "object" ? saved : {}), opportunityDetectionEnabled: next }));
    } catch {}
  };
  const {
    voiceCallState,
    setVoiceCallState,
    voiceMicEnabled,
    setVoiceMicEnabled,
    voiceIncomingCaller,
    setVoiceIncomingCaller,
    remoteAudioRef,
    localAudioStreamRef,
    voicePeerRef,
    voiceRoleRef,
    voiceUnsubsRef,
    voiceSeenRemoteCandidatesRef,
    voiceAnswerAppliedRef,
    voiceIncomingOfferRef
  } = usePlayVoiceState();

  // Phase H7: board reconciliation functions moved to usePlayBoardCore (see src/hooks/play/usePlayBoardCore.js).
  // The hook receives `triggerAiMoveSoon` (from usePlayAiEngine) and a single `deps` object of refs,
  // state setters, and the three raw state reads (editorMode/currentRoom/user). Functions are created
  // fresh each render and captured exactly as the original `Play()` closures were (mount capture for
  // the Chessground events path), preserving behavior byte-for-byte including quirks D1/D2/B4.
  const boardCore = usePlayBoardCore(triggerAiMoveSoon, {
    boardRef,
    chessRef,
    groundRef,
    redoRef,
    drawingsRef,
    suppressLiveWriteRef,
    suppressChangeRef,
    roomMovePendingRef,
    roomMoveEpochRef,
    boardRevRef,
    spectatingRef,
    isParticipantRef,
    gameEndedRef,
    orientationRef,
    showGuidesRef,
    moveHistoryRef,
    gameStartFenRef,
    liveSyncRevisionRef,
    currentRoomRef,
    roomGameConfigRef,
    roomGameConfigLoadedRef,
    roomStatusRef,
    userUidRef,
    editorModeRef,
    aiModeRef,
    trainingGateRef,
    trainingMoveCommittedRef,
    setNotation,
    setMoveHistory,
    setSelectedMoveIndex,
    setNoLegalMoves,
    setGameEnded,
    setClockState,
    setClockStartedByUid,
    setPromotionRequest,
    setRoomFenError,
    setLastRead,
    setLastWrite,
    editorMode,
    currentRoom,
    user
  });
  const {
    updateNotation,
    updateGround,
    applyMove,
    handlePlayerMove,
    initBoard,
    pushLive,
    syncRoomBoard,
    syncRoomMove,
    resetPositionPlayState,
    applyRemoteBoardState,
    hydrateRoomBoardFromServer
  } = boardCore;

  const setClockFromInputSynced = async () => {
    const mins = getClockMinutesValue(clockMinutesInput);
    const ms = getClockMsForMinutes(mins);
    await setClockFromInputSyncedSvc({
      mins,
      ms,
      clockState,
      currentRoom,
      user,
      setClockState,
      setClockStartedByUid,
      setGameEnded,
      clockServerOffsetRef
    });
  };

  const resolvePlayerDisplayName = async (uid) => {
    if (!uid) return "A player";
    const cached = requesterNameCacheRef.current.get(uid);
    if (cached) return cached;

    let email = roomParticipants.find((p) => p.uid === uid)?.email || profilesMap?.[uid] || "";
    const name = email
      ? (email.includes("@") ? email.split("@")[0] : email)
      : getPlayerDisplayName(uid, roomParticipants, profilesMap);
    requesterNameCacheRef.current.set(uid, name);
    return name;
  };


  // E01 — session persist (beforeunload + explicit save). Slot 1 of usePlaySessionPersist.
  usePlaySessionPersist({
    mode: "unload",
    chessRef,
    moveHistoryRef,
    gameStartFenRef,
    moveHistoryLength: moveHistory.length,
    aiMode,
    currentRoom,
    isParticipant,
    spectating,
    aiHumanColor,
    aiLevel,
    orientation,
    showGuides,
    opportunityDetectionEnabled,
    redoRef,
    drawingsRef,
    clockState,
    clockMinutesInput,
    PLAY_SESSION_KEY
  });


  // E02 — board init + destroy on unmount. Slot "init" of usePlayChessground.
  usePlayChessground({ slot: "init", initBoard, groundRef });

  // Signal to Admin (read-only watcher) that this client is on the Play page.
  // This enables automatic switching: when the student moves from the Tactic
  // Trainer to the Play page, the Admin returns to normal board analysis.
  // E03 — mark this client as on the Play page (admin mirror). Slot "mark" of usePlayAdminMirror.
  usePlayAdminMirror({ slot: "mark", user, suppressLiveWriteRef, currentRoom });

  // E04, E05, E06, E07 — room ctx reset/ident/status/spectating. Slot "reset" of usePlayRoomCtx.
  usePlayRoomCtx({
    slot: "reset",
    currentRoom,
    currentRoomRef,
    roomGameConfigRef,
    roomGameConfigLoadedRef,
    roomStatusRef,
    boardRevRef,
    roomMovePendingRef,
    roomMoveEpochRef,
    promptedActionRef,
    requesterNameCacheRef,
    moveHistoryRef,
    gameStartFenRef,
    chessRef,
    setNotation,
    setMoveHistory,
    setSelectedMoveIndex,
    setRoomStatus,
    setClockMinutesInput,
    setClockState,
    setClockStartedByUid,
    user,
    userUidRef,
    roomStatus,
    updateGround,
    spectating,
    spectatingRef
  });

  // E08, E09 — AI mode ref mirror + room reset when leaving AI mode. Slot of usePlayAiRoomGuard.
  usePlayAiRoomGuard({
    aiModeRef,
    aiMode,
    currentRoom,
    setCurrentRoom,
    setIsParticipant,
    setSpectating,
    setPaired
  });

  // E10, E11 — participant/ended ref mirrors. Slot "partic" of usePlayRoomCtx.
  usePlayRoomCtx({
    slot: "partic",
    isParticipant,
    isParticipantRef,
    gameEnded,
    gameEndedRef
  });

  // E12, E13, E14 — ref mirrors for orientation/showGuides/editorMode. Slot of usePlayRefMirrors.
  usePlayRefMirrors({
    orientationRef,
    orientation,
    showGuidesRef,
    showGuides,
    editorModeRef,
    editorMode
  });

  // E15 — force editorMode off when a room is joined. Slot of usePlayEditorRoomGuard.
  usePlayEditorRoomGuard({
    currentRoom,
    setEditorMode
  });

  // E16 — room membership check. Slot of usePlayParticipantCheck.
  usePlayParticipantCheck({
    currentRoom,
    user,
    spectating,
    setCurrentRoom,
    setIsParticipant
  });

  // E17 + E18 — session persist (churn) and restore (user). Slot 2 of usePlaySessionPersist.
  usePlaySessionPersist({
    mode: "persist-restore",
    userUid: user?.uid,
    PLAY_SESSION_KEY,
    chessRef,
    moveHistoryRef,
    gameStartFenRef,
    currentRoom,
    isParticipant,
    spectating,
    aiHumanColor,
    aiLevel,
    aiMode,
    orientation,
    showGuides,
    opportunityDetectionEnabled,
    redoRef,
    drawingsRef,
    clockState,
    clockMinutesInput,
    notationLength: notation.length,
    currentFen: chessRef.current?.fen?.() || null,
    restoredSessionKeyRef,
    sessionRestoredRef,
    setCurrentRoom,
    setIsParticipant,
    setSpectating,
    aiSettingsTouchedRef,
    setAiHumanColor,
    setAiLevel,
    setAiMode,
    triggerAiMoveSoon,
    setOrientation,
    setShowGuides,
    setOpportunityDetectionEnabled: persistOpportunityDetectionPreference,
    setClockMinutesInput,
    setClockState,
    groundRef,
    updateNotation,
    restoreLocalMoveHistory: boardCore.restoreLocalMoveHistory,
    updateGround
  });

  // E19, E20 — anonymous sign-in on invite link + join room from link. Slot of usePlayInviteJoin.
  usePlayInviteJoin({
    user,
    inviteJoinDoneRef,
    setEditorMode,
    setAiMode,
    setCurrentRoom,
    setIsParticipant,
    setSpectating,
    setPaired,
    setInviteJoinStatus
  });

  // E21, E22, E23 — redraw effects. Slot "redraw" of usePlayChessground.
  usePlayChessground({
    slot: "redraw",
    updateGround,
    groundRef,
    editorMode,
    orientation,
    currentRoom,
    gameEnded,
    showGuides,
    boardSize
  });

  // E24, E25, E26 — presence write/heartbeat + online-users list + profiles list. Slot of usePlayPresence.
  usePlayPresence({
    user,
    profilesMap,
    setOnlineUsers,
    setPresenceStatus,
    setProfilesMap
  });

  // E27 — challenges inbox listener. Slot of usePlayChallenges.
  usePlayChallenges({
    user,
    setIncomingChallenges,
    setOutgoingInvite
  });

  // E28 — live games list loader. Slot of usePlayLiveGames.
  usePlayLiveGames({ setLiveGames });

  // E29, E30 — auto-attach to latest room / explicit user room mapping. Slot of usePlayAutoAttach.
  usePlayAutoAttach({
    user,
    aiMode,
    aiModeRef,
    spectating,
    currentRoom,
    userRoomId,
    setCurrentRoom,
    setAiMode,
    setIsParticipant,
    setSpectating,
    setPaired,
    setRoomStatus,
    setUserRoomId
  });

  // E31, E32 — room listeners + serverTimeOffset. Slot of usePlayRoomListeners.
  usePlayRoomListeners({
    user,
    aiMode,
    currentRoom,
    currentRoomRef,
    roomStatusRef,
    roomGameConfigRef,
    roomGameConfigLoadedRef,
    isParticipantRef,
    spectatingRef,
    chessRef,
    promptedActionRef,
    gameEndedRef,
    clockServerOffsetRef,
    setRoomStatus,
    setCurrentRoom,
    setIsParticipant,
    setPaired,
    setSpectating,
    setRoomParticipants,
    setRoomRequests,
    setPendingActionPrompt,
    setNotation,
    setMoveHistory,
    moveHistoryRef,
    gameStartFenRef,
    setSelectedMoveIndex,
    setClockState,
    setClockStartedByUid,
    setGameEnded,
    hydrateRoomBoardFromServer,
    applyRemoteBoardState,
    updateGround,
    resolvePlayerDisplayName,
    performUndo,
    performRedo,
    transitionRoomStatus,
    deriveMoveBetweenFens
  });

  // E33 — admin liveBoard listener (suppressLiveWriteRef). Slot "listen" of usePlayAdminMirror.
  usePlayAdminMirror({
    slot: "listen",
    user,
    suppressLiveWriteRef,
    liveBoardUnsubRef,
    aiMode,
    aiModeRef,
    currentRoomRef,
    chessRef,
    moveHistoryRef,
    gameStartFenRef,
    groundRef,
    drawingsRef,
    redoRef,
    roomMovePendingRef,
    roomMoveEpochRef,
    resetPositionPlayState,
    setSelectedMoveIndex,
    updateGround,
    updateNotation
  });



  // Bind the cross-hook dependencies the AI move driver needs (now in
  // src/hooks/play/usePlayAiEngine.js, phase H6) — applyMove/requestBestMove and the room/board
  // state + refs. Filled each render after those identifiers exist so the functions read current
  // values, identical to the original closure capture. Avoids a TDZ read of applyMove/requestBestMove
  // at the hook-call site.
  setAiDeps({ chessRef, currentRoomRef, gameEndedRef, promotionRequest, currentRoom, requestBestMove, applyMove });

  // E34, E35 — AI move driver + 350ms poll. Slot of usePlayAiDrivers.
  usePlayAiDrivers({
    notation,
    aiMode,
    aiHumanColor,
    aiLevel,
    promotionRequest,
    currentRoom,
    gameEnded,
    maybeMakeAiMove,
    preloadMaiaModel,
    stopAi
  });

  // E36 — clock tick interval. Slot of usePlayClockTick.
  usePlayClockTick({
    clockState,
    editorMode,
    gameEnded,
    currentRoom,
    user,
    clockServerOffsetRef,
    roomGameConfigRef,
    setClockState,
    setGameEnded
  });

  // Phase 6 — Opportunity Training workflow hooks (additive). Positioned after E36 and before E37
  // to preserve existing Play hook/effect ordering and keep clock tick behavior unchanged.
  const playTraining = usePlayTraining({
    winningAccuracyMode: 'cpl',
    opportunityDetectionEnabled,
    persistOpportunityDetectionPreference,
    PLAY_SESSION_KEY,
    user,
    currentRoom,
    aiMode,
    aiHumanColor,
    chessRef,
    gameEnded,
    moveHistory,
    notation,
    roomGameConfig: roomGameConfigRef.current,
    trainingGateRef,
    updateGround,
    executeLocalMove: (orig, dest, promotion = 'q') => applyMove(orig, dest, promotion),
    executeRoomMove: ({ orig, dest, promotion = 'q', trainingConfirmed = false }) => syncRoomMove(orig, dest, promotion, { trainingConfirmed })
  });
  trainingMoveCommittedRef.current = playTraining.scoreCommittedMove;
  try { window.__playTrainingDiscardIncompleteDraft = playTraining.discardIncompleteDraft; } catch {}
  try { window.__playTrainingOnFenLoaded = playTraining.markFenLoadedStart; } catch {}
  try { window.__playTrainingResetForNewGame = playTraining.resetTrainingForNewGame; } catch {}
  try { boardCore.trainingInvalidateActiveTurn = playTraining.invalidateActiveTurn; } catch {}

  // E37 — pending challenge prompt loader (source position before E38). Slot of usePlayChallengePrompt.
  usePlayChallengePrompt({
    incomingChallenges,
    profilesMap,
    setPendingChallengePrompt
  });

  // E38 — pending action prompt auto-dismiss (source position after E37, before E39). Slot of usePlayActionPrompt.
  usePlayActionPrompt({
    roomRequests,
    pendingActionPrompt,
    user,
    setPendingActionPrompt
  });

  const voiceCtx = () => ({
    user,
    currentRoom,
    aiMode,
    isParticipant,
    spectating,
    roomParticipants,
    profilesMap,
    voiceCallState,
    voiceMicEnabled,
    voicePeerRef,
    voiceRoleRef,
    voiceUnsubsRef,
    voiceSeenRemoteCandidatesRef,
    voiceAnswerAppliedRef,
    voiceIncomingOfferRef,
    localAudioStreamRef,
    remoteAudioRef,
    currentRoomRef,
    setVoiceCallState,
    setVoiceMicEnabled,
    setVoiceIncomingCaller
  });

  const getVoicePeerUid = () => getVoicePeerUidSvc(voiceCtx());
  const cleanupVoicePeer = () => cleanupVoicePeerSvc(voiceCtx());

  // Phase H8: room/invite/challenge action handlers moved to usePlayRoomActions
  // (see src/hooks/play/usePlayRoomActions.js). The hook is called after `stopAi`
  // and `cleanupVoicePeer` are defined so its `deps` can bind them;
  // it is still positioned after `usePlayBoardCore` and before `usePlayHandlers` (blueprint §4).
  const roomActions = usePlayRoomActions({
    user,
    chessRef,
    moveHistoryRef,
    gameStartFenRef,
    currentRoomRef,
    roomStatusRef,
    roomGameConfigRef,
    roomGameConfigLoadedRef,
    gameEndedRef,
    finalizeCurrentLocalGame: boardCore.finalizeCurrentLocalGame,
    groundRef,
    isParticipantRef,
    spectatingRef,
    roomMovePendingRef,
    roomMoveEpochRef,
    boardRevRef,
    redoRef,
    drawingsRef,
    setEditorMode,
    setRoomStatus,
    setClockState,
    setClockStartedByUid,
    setGameEnded,
    setCurrentRoom,
    setIsParticipant,
    setSpectating,
    setUserRoomId,
    setPaired,
    setRoomParticipants,
    setRoomRequests,
    setSelectedPositionIndex,
    setFenInput,
    setVoiceIncomingCaller,
    setVoiceCallState,
    setOutgoingInvite,
    setInviteSetupTargetUid,
    setInviteSetupColor,
    setInviteSetupClockMode,
    setInviteSetupMinutes,
    setInviteSetupError,
    setShowInviteSetup,
    setInviteSetupSubmitting,
    setAiMode,
    currentRoom,
    roomStatus,
    outgoingInvite,
    onlineUsers,
    inviteSetupSubmitting,
    inviteSetupTargetUid,
    inviteSetupClockMode,
    inviteSetupMinutes,
    inviteSetupColor,
    boardControlsLockedRef,
    updateNotation,
    updateGround,
    pushLive,
    resetPositionPlayState,
    stopAi,
    cleanupVoicePeer
  });
  const {
    acceptChallenge,
    declineChallenge,
    cancelOutgoingInvite,
    spectateGame,
    handleReset,
    openInviteSetup,
    closeInviteSetup,
    confirmInviteSetup
  } = roomActions;

  // Phase H9: board/UI action handlers moved to usePlayHandlers
  // (see src/hooks/play/usePlayHandlers.js). Called after usePlayRoomActions (blueprint §4);
  // it receives the board-core functions, the AI engine helpers (triggerAiMoveSoon/aiThinkingRef/
  // aiMode), the editor/board refs, and the relevant state values via a single `deps` object, so
  // the per-render closure capture matches the original `Play()` exactly. The 42-effect sequence
  // is unchanged.
  const handlers = usePlayHandlers({
    undoLockedRef,
    boardControlsLockedRef,
    gameEndedRef,
    chessRef,
    moveHistoryRef,
    gameStartFenRef,
    redoRef,
    drawingsRef,
    groundRef,
    boardRef,
    editorDragPieceRef,
    currentRoom,
    isParticipant,
    paired,
    roomRequests,
    moveHistory,
    orientation,
    fenInput,
    positionsList,
    aiMode,
    aiHumanColor,
    editorMode,
    user,
    setOrientation,
    setSelectedMoveIndex,
    setFenInput,
    setSelectedPositionIndex,
    updateNotation,
    updateGround,
    pushLive,
    syncRoomBoard,
    resetPositionPlayState,
    triggerAiMoveSoon,
    aiThinkingRef,
    trainingDiscardIncompleteDraft: (ctx) => { try { window.__playTrainingDiscardIncompleteDraft?.(ctx); } catch {} },
    trainingOnFenLoaded: (fen) => { try { window.__playTrainingOnFenLoaded?.(fen); } catch {} }
  });
  const {
    handleUndo,
    handleRedo,
    handleClear,
    handleFlip,
    handleNotationSelect,
    handleLoadFen,
    loadPosition,
    handleBoardDrop
  } = handlers;

  const endRoomVoiceCall = (opts) => endRoomVoiceCallSvc(voiceCtx(), opts);
  const startRoomVoiceCall = () => startRoomVoiceCallSvc(voiceCtx());
  const acceptRoomVoiceCall = () => acceptRoomVoiceCallSvc(voiceCtx());
  const rejectRoomVoiceCall = () => rejectRoomVoiceCallSvc(voiceCtx());
  const toggleVoiceMic = () => toggleVoiceMicSvc(voiceCtx());

  // E39 + E40 — voice-call listener + peer cleanup on unmount (source position after E38, before E41). Slot of usePlayVoiceListener.
  usePlayVoiceListener({
    currentRoom,
    user,
    aiMode,
    roomParticipants,
    profilesMap,
    voiceCallState,
    voiceCtx,
    cleanupVoicePeer
  });

  // E41 + E42 — undo-lock mirror + undoLocks/{uid} listener (final effects; source position after E40). Slot of usePlayUndoLock.
  usePlayUndoLock({
    undoLockedRef,
    undoLocked,
    setUndoLocked,
    user
  });

  // E43 + E44 — board-controls-lock mirror + boardControlsLocks/{uid} listener (final effects; source position after E42). Slot of usePlayBoardControlsLock.
  usePlayBoardControlsLock({
    boardControlsLockedRef,
    boardControlsLocked,
    setBoardControlsLocked,
    user
  });

  usePlayTouchAnnotations({
    boardRef,
    groundRef,
    drawingsRef,
    userUid: user?.uid,
  });

  const roomResult = roomRequests?.gameResult;
  const gameOutcome = roomResult
    ? { kind: roomResult.winnerColor ? "win" : "draw", reason: roomResult.type, winnerColor: roomResult.winnerColor, ts: roomResult.ts }
    : claimedDraw || getGameOutcome(chessRef.current);
  const claimCurrentDraw = async () => {
    if (gameOutcome?.kind !== "claimable") return;
    if (currentRoom) {
      try { await claimRoomDraw({ roomId: currentRoom, reason: gameOutcome.reason, expectedRevision: Math.max(0, boardRevRef.current) }); }
      catch { return; }
    }
    setClaimedDraw({ type: gameOutcome.reason, winnerColor: null, ts: Date.now() });
  };

  const handleClockStartPause = async () => {
    await handleClockStartPauseSvc({
      clockState,
      gameEnded,
      currentRoom,
      user,
      chessRef,
      setClockState,
      setClockStartedByUid,
      roomGameConfigRef
    });
  };

  const handleApprovePendingAction = () => {
    if (!pendingActionPrompt || !user?.uid) return;
    approveAction(pendingActionPrompt.roomId, pendingActionPrompt.type, user.uid).catch(() => {});
    setPendingActionPrompt(null);
  };

  const handleRejectPendingAction = async () => {
    if (!pendingActionPrompt) return;
    const prompt = pendingActionPrompt;
    setPendingActionPrompt(null);
    if (prompt.type !== "undo") return;
    try {
      await rejectAction(prompt.roomId, prompt.type, user?.uid);
    } catch (err) {
      console.error("[play] failed to reject undo", err?.code || err);
    }
  };

  const handleApproveChallengePrompt = async () => {
    if (!pendingChallengePrompt) return;
    const inviteId = pendingChallengePrompt.id;
    const accepted = await acceptChallenge(inviteId);
    if (accepted) setPendingChallengePrompt(null);
  };

  const handleRejectChallengePrompt = async () => {
    if (!pendingChallengePrompt) return;
    const inviteId = pendingChallengePrompt.id;
    const declined = await declineChallenge(inviteId);
    if (declined) setPendingChallengePrompt(null);
  };

  const handlePromotionSelect = (request, promotion) => {
    if (!request) return;
    if (request.room) {
      syncRoomMove(request.orig, request.dest, promotion);
    } else {
      const originalFen = request.originalFen || chessRef.current?.fen?.();
      let move = null;
      try {
        if (originalFen) move = new Chess(originalFen).move({ from: request.orig, to: request.dest, promotion });
      } catch {}
      const applied = applyMove(request.orig, request.dest, promotion);
      if (applied && move) {
        try {
          playTraining.scoreCommittedMove({
            originalFen: move.before || originalFen,
            ply: request.ply ?? moveHistory.length,
            move,
          });
        } catch {}
      }
    }
    setPromotionRequest(null);
  };

  const handleGuidesChange = (event) => {
    const enabled = !!event?.target?.checked;
    showGuidesRef.current = enabled;
    setShowGuides(enabled);
    try {
      const ground = groundRef.current;
      ground?.state?.dom?.bounds?.clear?.();
      ground?.set?.({ movable: { showDests: enabled } });
      ground?.redrawAll?.();
    } catch {}
  };

  const handleNewLocalGame = () => {
    if (boardControlsLockedRef.current || currentRoomRef.current) return;
    const chess = chessRef.current;
    const prevHistory = Array.isArray(moveHistoryRef.current) ? [...moveHistoryRef.current] : [];
    const fallbackGame = chess ? {
      fen: chess.fen(),
      startingFen: gameStartFenRef.current || chess.fen(),
      moveHistory: prevHistory,
      trainingColor: playTraining?.trainingColor || orientationRef.current || "white"
    } : null;
    stopAi();
    setAiMode("none");
    setEditorMode(false);
    if (chess) chess.reset();
    redoRef.current = [];
    moveHistoryRef.current = [];
    const resetFen = chess?.fen?.() || normalizeFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    gameStartFenRef.current = resetFen;
    drawingsRef.current = [];
    resetPositionPlayState();
    setSelectedPositionIndex(-1);
    setFenInput("");
    const nextGameId = playTraining.startNewLocalTrainingGame({
      fenLoadedStart: false,
      finalizePrevious: true,
      fallbackGame
    });
    if (user?.uid) {
      try {
        localStorage.removeItem(`iq4u_play_fen_${user.uid}`);
        const sessionKey = `iq4u_play_session_${user.uid}`;
        const prevSession = JSON.parse(localStorage.getItem(sessionKey) || "{}") || {};
        localStorage.setItem(sessionKey, JSON.stringify({
          ...prevSession,
          localFen: resetFen,
          localStartingFen: resetFen,
          localMoveHistory: [],
          localRedo: [],
          localDrawings: [],
          trainingLocalGameId: nextGameId
        }));
      } catch {}
      updateLiveBoard(user.uid, {
        fen: resetFen,
        drawings: [],
        source: "student",
        page: "play",
        gameId: nextGameId,
        roomId: null,
        lastMove: [],
        lastSan: null,
        lastUci: null,
        updatedAt: Date.now()
      }).catch(() => {});
    }
    updateNotation();
    updateGround();
  };

  const voiceStatusText = voiceCallState === "connected"
    ? "Connected"
    : voiceCallState === "connecting"
      ? "Connecting..."
      : voiceCallState === "calling"
        ? "Live Chat..."
        : voiceCallState === "incoming"
          ? "Incoming call"
          : voiceCallState === "error"
            ? "Live Chat error"
            : "Idle";

  return (
    <>
    <PlayLayout
      navigate={navigate}
      user={user}
      remoteAudioRef={remoteAudioRef}
      boardSize={boardSize}
      setBoardSize={setBoardSize}
      currentRoom={currentRoom}
      roomStatus={roomStatus}
      paired={paired}
      inviteJoinStatus={inviteJoinStatus}
      clockState={clockState}
      clockEnabled={clockEnabled}
      clockMode={clockState?.clockMode || roomGameConfigRef.current?.clockMode || "minutes"}
      clockMinutesInput={clockMinutesInput}
      gameEnded={gameEnded}
      DEFAULT_CLOCK_MS={DEFAULT_CLOCK_MS}
      formatClock={formatClock}
      setClockMinutesInput={setClockMinutesInput}
      setClockFromInputSynced={setClockFromInputSynced}
      handleClockStartPause={handleClockStartPause}
      setClockState={setClockState}
      setClockStartedByUid={setClockStartedByUid}
      updateGround={updateGround}
      showSettings={showSettings}
      showGuides={showGuides}
      setClockEnabled={setClockEnabled}
      opportunityDetectionEnabled={playTraining?.opportunityDetectionEnabled ?? opportunityDetectionEnabled}
      setOpportunityDetectionEnabled={playTraining?.setOpportunityDetectionEnabled}
      opportunityValidationEnabled={playTraining?.opportunityValidationEnabled ?? false}
      setOpportunityValidationEnabled={playTraining?.setOpportunityValidationEnabled}
      gameOutcome={gameOutcome}
      onClaimDraw={claimCurrentDraw}
      playerColor={orientation}
      editorMode={editorMode}
      undoLocked={undoLocked}
      boardControlsLocked={boardControlsLocked}
      handleUndo={handleUndo}
      handleRedo={handleRedo}
      handleFlip={handleFlip}
      handleReset={handleReset}
      handleClear={handleClear}
      setShowSettings={setShowSettings}
      handleGuidesChange={handleGuidesChange}
      setEditorMode={setEditorMode}
      editorPiece={editorPiece}
      setEditorPiece={setEditorPiece}
      editorDragPieceRef={editorDragPieceRef}
      boardRef={boardRef}
      groundRef={groundRef}
      drawingsRef={drawingsRef}
      suppressLiveWriteRef={suppressLiveWriteRef}
      noLegalMoves={noLegalMoves}
      handleBoardDrop={handleBoardDrop}
      moveHistory={moveHistory}
      selectedMoveIndex={selectedMoveIndex}
      handleNotationSelect={handleNotationSelect}
      selectedPositionIndex={selectedPositionIndex}
      positionsList={positionsList}
      setSelectedPositionIndex={setSelectedPositionIndex}
      loadPosition={loadPosition}
      onlineUsers={onlineUsers}
      userUid={user?.uid}
      outgoingInvite={outgoingInvite}
      inviteDisabled={!!currentRoom && roomStatus === "active"}
      playOnlineMode={playOnlineMode}
      liveGames={liveGames}
      incomingChallenges={incomingChallenges}
      emailToName={emailToName}
      openInviteSetup={openInviteSetup}
      cancelOutgoingInvite={cancelOutgoingInvite}
      setPlayOnlineMode={setPlayOnlineMode}
      spectateGame={spectateGame}
      aiHumanColor={aiHumanColor}
      aiLevel={aiLevel}
      levelOptions={levelOptions}
      aiMode={aiMode}
      maiaPreloadState={maiaPreloadState}
      stockfishStatus={stockfishStatus}
      retryMaiaPreload={retryMaiaPreload}
      aiSettingsTouchedRef={aiSettingsTouchedRef}
      getAiTurnStatus={getAiTurnStatus}
      voiceStatusText={voiceStatusText}
      voiceCallState={voiceCallState}
      voiceIncomingCaller={voiceIncomingCaller}
      voiceMicEnabled={voiceMicEnabled}
      setAiHumanColor={setAiHumanColor}
      setAiLevel={setAiLevel}
      setCurrentRoom={setCurrentRoom}
      currentRoomRef={currentRoomRef}
      setIsParticipant={setIsParticipant}
      setPaired={setPaired}
      setSpectating={setSpectating}
      setUserRoomId={setUserRoomId}
      setGameEnded={setGameEnded}
      triggerAiMoveSoon={triggerAiMoveSoon}
      stopAi={stopAi}
      setAiMode={setAiMode}
      acceptRoomVoiceCall={acceptRoomVoiceCall}
      rejectRoomVoiceCall={rejectRoomVoiceCall}
      startRoomVoiceCall={startRoomVoiceCall}
      endRoomVoiceCall={endRoomVoiceCall}
      toggleVoiceMic={toggleVoiceMic}
      fenInput={fenInput}
      handleLoadFen={handleLoadFen}
      setFenInput={setFenInput}
      showInviteSetup={showInviteSetup}
      inviteSetupTargetUid={inviteSetupTargetUid}
      inviteSetupColor={inviteSetupColor}
      setInviteSetupColor={setInviteSetupColor}
      inviteSetupClockMode={inviteSetupClockMode}
      setInviteSetupClockMode={setInviteSetupClockMode}
      inviteSetupMinutes={inviteSetupMinutes}
      setInviteSetupMinutes={setInviteSetupMinutes}
      inviteSetupError={inviteSetupError}
      inviteSetupSubmitting={inviteSetupSubmitting}
      closeInviteSetup={closeInviteSetup}
      confirmInviteSetup={confirmInviteSetup}
      pendingChallengePrompt={pendingChallengePrompt}
      getInviteColorForUser={getInviteColorForUser}
      getInviteTimeLabel={getInviteTimeLabel}
      handleApproveChallengePrompt={handleApproveChallengePrompt}
      handleRejectChallengePrompt={handleRejectChallengePrompt}
      pendingActionPrompt={pendingActionPrompt}
      handleApprovePendingAction={handleApprovePendingAction}
      handleRejectPendingAction={handleRejectPendingAction}
      promotionRequest={promotionRequest}
      setPromotionRequest={setPromotionRequest}
      onPromotionSelect={handlePromotionSelect}
      applyMove={applyMove}
      syncRoomMove={syncRoomMove}
      playTraining={playTraining}
      trainingPanelOpen={trainingPanelOpen}
      setTrainingPanelOpen={setTrainingPanelOpen}
      onNewLocalGame={handleNewLocalGame}
    />
    <LazyTrainingPanel
      playTraining={playTraining}
      open={trainingPanelOpen}
      onClose={() => setTrainingPanelOpen(false)}
    />
    </>
  );
}
