import { useRef } from "react";

export function usePlayBoardRefs() {
  const boardRef = useRef(null);
  const chessRef = useRef(null);
  const groundRef = useRef(null);
  const redoRef = useRef([]);
  const drawingsRef = useRef([]);
  const liveBoardUnsubRef = useRef(null);
  const suppressLiveWriteRef = useRef(false);
  const suppressChangeRef = useRef(false);
  const roomMovePendingRef = useRef(false);
  const roomMoveEpochRef = useRef(0);
  const boardRevRef = useRef(0);
  const spectatingRef = useRef(false);
  const isParticipantRef = useRef(false);
  const gameEndedRef = useRef(false);
  const promptedActionRef = useRef({ undo: null, redo: null });
  const requesterNameCacheRef = useRef(new Map());
  const clockServerOffsetRef = useRef(0);
  const orientationRef = useRef("white");
  const showGuidesRef = useRef(false);
  const moveHistoryRef = useRef([]);
  const gameStartFenRef = useRef(null);
  const liveSyncRevisionRef = useRef(0);
  const undoLockedRef = useRef(false);
  const boardControlsLockedRef = useRef(false);
  const editorDragPieceRef = useRef(null);
  const currentRoomRef = useRef(null);
  const roomGameConfigRef = useRef(null);
  const roomGameConfigLoadedRef = useRef(false);
  const roomStatusRef = useRef("");
  const userUidRef = useRef(null);
  const editorModeRef = useRef(false);
  const inviteJoinDoneRef = useRef(false);
  const sessionRestoredRef = useRef(false);
  const restoredSessionKeyRef = useRef("");
  const trainingGateRef = useRef(null);
  const trainingExecuteMoveRef = useRef(null);
  const trainingMoveCommittedRef = useRef(null);

  return {
    boardRef,
    chessRef,
    groundRef,
    redoRef,
    drawingsRef,
    liveBoardUnsubRef,
    suppressLiveWriteRef,
    suppressChangeRef,
    roomMovePendingRef,
    roomMoveEpochRef,
    boardRevRef,
    spectatingRef,
    isParticipantRef,
    gameEndedRef,
    promptedActionRef,
    requesterNameCacheRef,
    clockServerOffsetRef,
    orientationRef,
    showGuidesRef,
    moveHistoryRef,
    gameStartFenRef,
    liveSyncRevisionRef,
    undoLockedRef,
    boardControlsLockedRef,
    editorDragPieceRef,
    currentRoomRef,
    roomGameConfigRef,
    roomGameConfigLoadedRef,
    roomStatusRef,
    userUidRef,
    editorModeRef,
    inviteJoinDoneRef,
    sessionRestoredRef,
    restoredSessionKeyRef,
    trainingGateRef,
    trainingExecuteMoveRef,
    trainingMoveCommittedRef
  };
}
