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
import { ref, set, get, update, serverTimestamp } from "firebase/database";
import { db } from "../../services/firebase";
import {
  sendChallenge as sendChallengeSvc,
  createSharedInviteRoom as createSharedInviteRoomSvc,
  ensureSharedInviteRoom as ensureSharedInviteRoomSvc,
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

export function usePlayRoomActions(deps) {
  const sendChallenge = async (targetUid, roomId = null, expiresAt = Date.now() + INVITE_EXPIRY_MS) => {
    await sendChallengeSvc({ user: deps.user, chessRef: deps.chessRef, targetUid, roomId, expiresAt });
  };

  const createSharedInviteRoom = async (initialFen) => {
    return createSharedInviteRoomSvc({ user: deps.user, initialFen });
  };

  const ensureSharedInviteRoom = async () => {
    return ensureSharedInviteRoomSvc({ user: deps.user, currentRoomRef: deps.currentRoomRef, chessRef: deps.chessRef });
  };

  const acceptChallenge = async (challengeId) => {
    await acceptChallengeSvc({
      user: deps.user,
      challengeId,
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

  const declineChallenge = async (challengeId) => {
    await declineChallengeSvc({ user: deps.user, challengeId });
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

    // Detach the local room context first so late Firebase callbacks and
    // writes cannot bring the old game back while the room is being closed.
    deps.currentRoomRef.current = null;
    deps.isParticipantRef.current = false;
    deps.spectatingRef.current = false;
    deps.roomMovePendingRef.current = false;
    deps.roomMoveEpochRef.current += 1;
    deps.boardRevRef.current = 0;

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
    deps.redoRef.current = [];
    deps.moveHistoryRef.current = [];
    deps.gameStartFenRef.current = chess?.fen?.() || DEFAULT_FEN;
    deps.drawingsRef.current = [];
    deps.resetPositionPlayState();
    deps.setSelectedPositionIndex(-1);
    deps.setFenInput("");
    try { if (typeof window !== 'undefined' && window.__playTrainingResetForNewGame) window.__playTrainingResetForNewGame({ fenLoadedStart: false }); } catch {}
    deps.updateNotation();
    deps.updateGround();
    if (deps.groundRef.current) {
      deps.groundRef.current.set({ drawable: { shapes: [] }, lastMove: [] });
    }
    deps.pushLive(chess?.fen() || DEFAULT_FEN);
    deps.stopAi();
    deps.setAiMode("none");

    if (roomId) {
      await cancelRoom(roomId, deps.user?.uid || null);
    }
  };

  const togglePlayerSelect = (uid) => {
    deps.setSelectedPlayers((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const getInviteTarget = () => {
    const targets = Array.from(deps.selectedPlayers).filter((uid) => uid && uid !== deps.user?.uid);
    return targets.length === 1 ? targets[0] : null;
  };

  const openInviteSetup = () => {
    if (!deps.user?.uid) return;
    const targetUid = getInviteTarget();
    if (!targetUid) {
      alert("Select exactly one player to invite.");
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
      deps.setEditorMode(false);
      const roomId = await ensureSharedInviteRoom();
      if (!roomId) throw new Error("Could not create an invite room.");

      const configRef = ref(db, `rooms/${roomId}/gameConfig`);
      const existingConfigSnap = await get(configRef);
      if (existingConfigSnap.exists() && existingConfigSnap.val()?.locked) {
        throw new Error("This room already has a locked game configuration. Reset the room before sending a new invite.");
      }

      const whiteUid = deps.inviteSetupColor === "white" ? deps.user.uid : deps.inviteSetupTargetUid;
      const blackUid = deps.inviteSetupColor === "white" ? deps.inviteSetupTargetUid : deps.user.uid;
      const gameConfig = {
        whiteUid,
        blackUid,
        clockMode: deps.inviteSetupClockMode,
        minutes: deps.inviteSetupClockMode === "minutes" ? Math.floor(minutes) : null,
        ms: deps.inviteSetupClockMode === "minutes" ? Math.floor(minutes) * 60000 : null,
        configuredBy: deps.user.uid,
        locked: true,
        configuredAt: serverTimestamp()
      };

      await set(configRef, gameConfig);
      const expiresAt = Date.now() + INVITE_EXPIRY_MS;
      await update(ref(db, `rooms/${roomId}/meta`), { inviteExpiresAt: expiresAt });
      await sendChallenge(deps.inviteSetupTargetUid, roomId, expiresAt);

      // Keep the event-handler refs aligned with the room we just created.
      // The room is still pending, so the move gate remains closed until the
      // opponent accepts and the status listener observes "active".
      deps.currentRoomRef.current = roomId;
      deps.roomStatusRef.current = "pending";
      deps.roomGameConfigRef.current = gameConfig;
      deps.roomGameConfigLoadedRef.current = true;
      deps.isParticipantRef.current = true;
      deps.spectatingRef.current = false;

      deps.setCurrentRoom(roomId);
      deps.setIsParticipant(true);
      deps.setSpectating(false);
      deps.setSelectedPlayers(new Set());
      deps.setShowInviteSetup(false);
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
    spectateGame,
    handleReset,
    togglePlayerSelect,
    getInviteTarget,
    openInviteSetup,
    closeInviteSetup,
    confirmInviteSetup
  };
}
