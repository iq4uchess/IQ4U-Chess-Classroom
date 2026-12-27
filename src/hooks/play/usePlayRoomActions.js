// Play room action handlers (extracted from src/pages/play.jsx in refactor phase H8).
//
// Owns the room/invite/challenge action functions: sendChallenge, createSharedInviteRoom,
// ensureSharedInviteRoom, acceptChallenge, declineChallenge, spectateGame, handleReset,
// togglePlayerSelect, getInviteTarget, openInviteSetup, closeInviteSetup, confirmInviteSetup.
// It is EFFECT-FREE. The pure Firebase orchestration already lives in src/services/playRoomService.js
// (phase SVC5); these thin wrappers match the original `Play()` forwarding exactly.
//
// Closure-capture contract (preserves the original `Play()` semantics byte-for-byte): every
// cross-hook value (refs, state setters, and the raw state reads `currentRoom`/`selectedPlayers`/
// `inviteSetup*`) is passed through the single `deps` object captured by the render in which each
// function is created. Because the functions are recreated every render and are only invoked from
// event handlers / the JSX render (never from a mount-only effect), they read the current-render
// values — identical to the original `const fn = () => {}` closures that were also recreated each
// render. No value is read through a depsRef indirection, so no behavior is "fixed" by accident.
import {
  sendChallenge as sendChallengeSvc,
  createSharedInviteRoom as createSharedInviteRoomSvc,
  ensureSharedInviteRoom as ensureSharedInviteRoomSvc,
  getPendingOutgoingPlayInvite as getPendingOutgoingPlayInviteSvc,
  acceptChallenge as acceptChallengeSvc,
  declineChallenge as declineChallengeSvc,
  spectateGame as spectateGameSvc,
  cancelRoom
} from "../../services/playRoomService.js";
import {
  DEFAULT_FEN,
  DEFAULT_CLOCK_MINUTES,
  INVITE_EXPIRY_MS
} from "../../constants/playConstants.js";
import { sendPlayInvite as sendPlayInviteRequest, cancelPlayInvite as cancelPlayInviteRequest } from "../../services/authorizationClient.js";

export function usePlayRoomActions(deps) {
  const sendChallenge = async (targetUid, roomId = null, expiresAt = Date.now() + INVITE_EXPIRY_MS) => {
    await sendChallengeSvc({ user: deps.user, chessRef: deps.chessRef, targetUid, roomId, expiresAt });
  };

  const createSharedInviteRoom = async (initialFen) => {
    return createSharedInviteRoomSvc({ user: deps.user, initialFen });
  };

  const ensureSharedInviteRoom = async () => {
    return ensureSharedInviteRoomSvc({ user: deps.user, chessRef: deps.chessRef });
  };

  const acceptChallenge = async (inviteId) => {
    return acceptChallengeSvc({
      user: deps.user,
      inviteId,
      currentRoomRef: deps.currentRoomRef,
      roomStatusRef: deps.roomStatusRef,
      roomGameConfigRef: deps.roomGameConfigRef,
      roomGameConfigLoadedRef: deps.roomGameConfigLoadedRef,
      isParticipantRef: deps.isParticipantRef,
      spectatingRef: deps.spectatingRef,
      setEditorMode: deps.setEditorMode,
      setRoomStatus: deps.setRoomStatus,
      setCurrentRoom: deps.setCurrentRoom,
      setIsParticipant: deps.setIsParticipant,
      setSpectating: deps.setSpectating
    });
  };

  const declineChallenge = async (inviteId) => {
    return declineChallengeSvc({ user: deps.user, inviteId });
  };

  const cancelOutgoingInvite = async (invite = deps.outgoingInvite) => {
    if (!deps.user?.uid) return true;
    try {
      const currentInvite = invite?.inviteId
        ? invite
        : await getPendingOutgoingPlayInviteSvc({ user: deps.user });
      if (!currentInvite?.inviteId) return true;
      await cancelPlayInviteRequest({ inviteId: currentInvite.inviteId });
      deps.setOutgoingInvite(null);
      return true;
    } catch (error) {
      console.error("[play] invitation cancellation failed", error?.code || error);
      alert(error?.message || "Could not cancel this invite. Please try again.");
      return false;
    }
  };

  const spectateGame = async (roomId) => {
    await spectateGameSvc({
      user: deps.user,
      roomId,
      setEditorMode: deps.setEditorMode,
      setCurrentRoom: deps.setCurrentRoom,
      setIsParticipant: deps.setIsParticipant,
      setSpectating: deps.setSpectating
    });
  };

  const handleReset = async () => {
    if (deps.boardControlsLockedRef.current) return;
    const roomId = deps.currentRoomRef.current || deps.currentRoom;
    const wasGameEnded = !!deps.gameEndedRef.current;
    if (!roomId && typeof deps.finalizeCurrentLocalGame === "function") {
      try {
        await deps.finalizeCurrentLocalGame({ finished: wasGameEnded });
      } catch (error) {
        console.warn("[play game] Reset finalization failed; preserving the saved game for recovery", error?.code || error?.message || error);
      }
    }
    const inviteClosed = await cancelOutgoingInvite();

    // Close/detach the Firebase room before clearing local state so the
    // userRooms listener cannot immediately attach the still-pending room again.
    const roomClosed = await cancelRoom(roomId, deps.user?.uid || null, {
      spectating: deps.spectatingRef.current
    });

    // Detach the local room context after the server has ended/detached it so
    // late Firebase callbacks cannot bring the old game back.
    deps.currentRoomRef.current = null;
    deps.roomStatusRef.current = "";
    deps.roomGameConfigRef.current = null;
    deps.roomGameConfigLoadedRef.current = false;
    deps.isParticipantRef.current = false;
    deps.spectatingRef.current = false;
    deps.roomMovePendingRef.current = false;
    deps.roomMoveEpochRef.current += 1;
    deps.boardRevRef.current = 0;
    deps.gameEndedRef.current = false;

    deps.cleanupVoicePeer();
    deps.setVoiceIncomingCaller("");
    deps.setVoiceCallState("idle");
    deps.setCurrentRoom(null);
    deps.setUserRoomId(null);
    deps.setIsParticipant(false);
    deps.setPaired(false);
    deps.setSpectating(false);
    deps.setRoomParticipants([]);
    deps.setRoomRequests({});
    deps.setRoomStatus("");

    const chess = deps.chessRef.current;
    if (chess) chess.reset();
    deps.setClockState(null);
    deps.setClockStartedByUid("");
    deps.setGameEnded(false);
    deps.redoRef.current = [];
    deps.moveHistoryRef.current = [];
    deps.gameStartFenRef.current = chess?.fen?.() || DEFAULT_FEN;
    deps.drawingsRef.current = [];
    deps.resetPositionPlayState();
    deps.setSelectedPositionIndex(-1);
    deps.setFenInput("");
    try { if (typeof window !== 'undefined' && window.__playTrainingResetForNewGame) window.__playTrainingResetForNewGame({ fenLoadedStart: false, keepIdentity: !deps.gameEndedRef.current }); } catch {}
    deps.updateNotation();
    deps.updateGround();
    if (deps.groundRef.current) {
      deps.groundRef.current.set({ drawable: { shapes: [] }, lastMove: [] });
    }
    deps.pushLive(chess?.fen() || DEFAULT_FEN, false, { startNewGame: true });
    deps.stopAi();
    deps.setAiMode("none");

    if (!roomClosed || !inviteClosed) {
      alert("Board reset locally, but the online game or invitation could not be closed. Reconnect and try Reset again.");
    }
  };

  const openInviteSetup = (targetUid) => {
    if (!deps.user?.uid) return;
    if (!targetUid || targetUid === deps.user.uid) return;
    if (deps.outgoingInvite?.inviteId) {
      alert("You already have an invitation waiting. Cancel it before inviting another player.");
      return;
    }
    if (deps.currentRoom && deps.roomStatus === "active") {
      alert("Exit your current online game before sending another invite.");
      return;
    }
    deps.setInviteSetupTargetUid(targetUid);
    deps.setInviteSetupColor("white");
    deps.setInviteSetupClockMode("minutes");
    deps.setInviteSetupMinutes(String(DEFAULT_CLOCK_MINUTES));
    deps.setInviteSetupError("");
    deps.setShowInviteSetup(true);
  };

  const closeInviteSetup = () => {
    if (deps.inviteSetupSubmitting) return;
    deps.setShowInviteSetup(false);
    deps.setInviteSetupError("");
  };

  const confirmInviteSetup = async () => {
    if (!deps.user?.uid || !deps.inviteSetupTargetUid || deps.inviteSetupSubmitting) return;

    const minutes = Number(deps.inviteSetupMinutes);
    if (
      deps.inviteSetupClockMode === "minutes" &&
      (!Number.isFinite(minutes) || minutes < 1 || !Number.isInteger(minutes))
    ) {
      deps.setInviteSetupError("Enter a whole number of minutes greater than 0.");
      return;
    }

    deps.setInviteSetupSubmitting(true);
    deps.setInviteSetupError("");

    try {
      const inviterColor = deps.inviteSetupColor === "black" ? "black" : "white";
      const sent = await sendPlayInviteRequest({
        targetUid: deps.inviteSetupTargetUid,
        inviterColor,
        clockMode: deps.inviteSetupClockMode,
        minutes: deps.inviteSetupClockMode === "minutes" ? Math.floor(minutes) : null,
        initialFen: deps.chessRef.current?.fen?.() || DEFAULT_FEN
      });
      const inviteId = sent?.inviteId;
      if (!inviteId) throw new Error("The invitation could not be created. Please try again.");
      deps.setShowInviteSetup(false);
      deps.setInviteSetupTargetUid("");
    } catch (err) {
      deps.setInviteSetupError(err?.message || "Could not send the invite. Please try again.");
    } finally {
      deps.setInviteSetupSubmitting(false);
    }
  };

  return {
    sendChallenge,
    createSharedInviteRoom,
    ensureSharedInviteRoom,
    acceptChallenge,
    declineChallenge,
    cancelOutgoingInvite,
    spectateGame,
    handleReset,
    openInviteSetup,
    closeInviteSetup,
    confirmInviteSetup
  };
}
