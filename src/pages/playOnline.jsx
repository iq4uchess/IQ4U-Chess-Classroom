import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Chess } from "chess.js";
import { Chessground } from "chessground";
import { signInAnonymously } from "firebase/auth";
import { get, onDisconnect, onValue, ref, remove, runTransaction, serverTimestamp, set } from "firebase/database";
import { useAuth } from "../auth/AuthProvider.jsx";
import { auth, db, applyRoomMove, claimRoomDraw, approveAction, clearRequest, normalizeFen, performUndo, rejectAction, requestAction } from "../services/firebase.js";
import { joinAdminMatchSeat } from "../services/adminMatchService.js";
import { recordClockResult } from "../services/playClockService.js";
import { getDests, deriveMoveBetweenFens } from "../utils/playChess.js";
import { getPlayJoinParams } from "../utils/playUrl.js";
import { DEFAULT_FEN } from "../constants/adminConstants.js";
import { formatClock } from "../utils/playClock.js";
import { shouldApplyAuthoritativeBoard } from "../utils/playOnlineBoardState.js";
import { resolvePlayOnlineClock } from "../utils/playOnlineClock.js";
import { finishPlayRoomAction } from "../services/authorizationClient.js";
import { usePlayTraining } from "../hooks/play/usePlayTraining.js";
import { acceptRoomVoiceCall, cleanupVoicePeer, endRoomVoiceCall, startRoomVoiceCall, toggleVoiceMic } from "../services/playVoiceService.js";
import IdentityPill from "../components/play/IdentityPill.jsx";
import LazyTrainingPanel from "../components/play/LazyTrainingPanel.jsx";
import TrainingScoreResult from "../components/shared/TrainingScoreResult.jsx";
import GameResultOverlay from "../components/play/GameResultOverlay.jsx";
import { usePlayTouchAnnotations } from "../hooks/play/usePlayTouchAnnotations.js";

const CONNECTION_LABELS = {
  signingIn: "Signing in...", joining: "Joining match...", waiting: "Waiting for opponent",
  connected: "Connected", reconnecting: "Reconnecting...", error: "Connection failed"
};
const BUTTON_STYLE = { border: "1px solid #cbd5e1", borderRadius: 6, background: "white", padding: "7px 10px", cursor: "pointer" };
function requesterLabel(uid, participants, seats) {
  const participant = participants?.[uid];
  if (participant && participant !== true) return String(participant).split("@")[0];
  const seat = Object.values(seats || {}).find((entry) => entry?.uid === uid);
  return String(seat?.email || "Opponent").split("@")[0];
}

export default function PlayOnline() {
  const navigate = useNavigate();
  const boardElementRef = useRef(null);
  const groundRef = useRef(null);
  const drawingsRef = useRef([]);
  const chessRef = useRef(new Chess());
  const matchRef = useRef({ roomId: "", uid: "", seat: "", status: "pending", firebaseConnected: false });
  const joinedKeyRef = useRef("");
  const processingRef = useRef({});
  const historyRef = useRef([]);
  const boardRevRef = useRef(-1);
  const authoritativeBoardRef = useRef({ fen: DEFAULT_FEN, rev: -1 });
  const participantsRef = useRef({});
  const seatsRef = useRef({});
  const refreshBoardControlsRef = useRef(null);
  const dismissedNoticeRef = useRef(0);
  const clockFlagRef = useRef("");
  const movePendingRef = useRef(null);
  const currentRoomRef = useRef("");
  const voicePeerRef = useRef(null);
  const localAudioStreamRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const voiceRoleRef = useRef("none");
  const voiceUnsubsRef = useRef([]);
  const voiceSeenRemoteCandidatesRef = useRef(new Set());
  const voiceAnswerAppliedRef = useRef(false);
  const voiceIncomingOfferRef = useRef(null);
  const voiceCallIdRef = useRef("");
  const autoVoiceStartKeyRef = useRef("");
  const autoVoiceAcceptKeyRef = useRef("");
  const voiceSessionIdRef = useRef("");
  const voiceSessionsRef = useRef({});
  const { user, loading: authLoading } = useAuth();
  const [roomId, setRoomId] = useState("");
  const [roomRecoveryPending, setRoomRecoveryPending] = useState(false);
  const [seat, setSeat] = useState("");
  const [roomStatus, setRoomStatus] = useState("");
  const [participants, setParticipants] = useState({});
  const [voiceSessions, setVoiceSessions] = useState({});
  const [seats, setSeats] = useState({});
  const [firebaseConnected, setFirebaseConnected] = useState(false);
  const [joinState, setJoinState] = useState("joining");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [boardSize, setBoardSize] = useState(480);
  const [boardFen, setBoardFen] = useState(DEFAULT_FEN);
  const [clockState, setClockState] = useState(null);
  const [clockLoaded, setClockLoaded] = useState(false);
  const [roomGameConfig, setRoomGameConfig] = useState(null);
  const [gameConfigLoaded, setGameConfigLoaded] = useState(false);
  const [gameResult, setGameResult] = useState(null);
  const [claimReason, setClaimReason] = useState(null);
  const [clockNow, setClockNow] = useState(Date.now());
  const [serverOffset, setServerOffset] = useState(0);
  const [moveHistory, setMoveHistory] = useState([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showGuides, setShowGuides] = useState(false);
  const [showClock, setShowClock] = useState(true);
  const [validationEnabled, setValidationEnabled] = useState(true);
  const [trainingPanelOpen, setTrainingPanelOpen] = useState(false);
  const [actionModal, setActionModal] = useState(null);
  const [voiceCallState, setVoiceCallState] = useState("idle");
  const [voiceMicEnabled, setVoiceMicEnabled] = useState(true);
  const [voiceError, setVoiceError] = useState("");
  usePlayTouchAnnotations({ boardRef: boardElementRef, groundRef, drawingsRef, userUid: user?.uid });

  participantsRef.current = participants;
  seatsRef.current = seats;
  matchRef.current = { roomId, uid: user?.uid || "", seat, status: roomStatus, firebaseConnected };
  currentRoomRef.current = roomId;
  voiceSessionsRef.current = voiceSessions;
  const currentFen = chessRef.current?.fen?.() || DEFAULT_FEN;
  const trainingGateRef = useRef(null);

  const refreshBoardControls = useCallback(() => {
    const game = chessRef.current;
    const ground = groundRef.current;
    if (!game || !ground) return;
    const match = matchRef.current;
    const ownTurn = game.turn() === (match.seat === "black" ? "b" : "w");
    const userCanMove = !movePendingRef.current && match.firebaseConnected && match.uid && match.seat && match.status === "active" && ownTurn;
    ground.set({
      turnColor: game.turn() === "b" ? "black" : "white",
      orientation: match.seat === "black" ? "black" : "white",
      movable: { free: false, color: userCanMove ? match.seat : "both", dests: userCanMove ? getDests(game) : new Map(), showDests: true },
      fen: game.fen(),
      coordinates: true,
      drawable: { enabled: true, visible: showGuides, defaultSnapToValidMove: true }
    });
  }, [showGuides]);
  refreshBoardControlsRef.current = refreshBoardControls;

  const training = usePlayTraining({
    winningAccuracyMode: "cpl",
    user,
    currentRoom: roomId || null,
    aiMode: "none",
    aiHumanColor: seat || "white",
    chessRef,
    gameEnded: roomStatus === "ended",
    moveHistory,
    notation: moveHistory.map((move) => move.san),
    roomGameConfig: null,
    trainingGateRef,
    executeLocalMove: () => false,
    executeRoomMove: ({ orig, dest, promotion = "q", trainingConfirmed = false }) => applyRemoteMove(orig, dest, promotion, trainingConfirmed)
  });

  const getVoiceContext = () => ({
    user,
    currentRoom: roomId,
    currentRoomRef,
    isParticipant: !!user?.uid && Object.prototype.hasOwnProperty.call(participants, user.uid),
    spectating: false,
    roomParticipants: Object.entries(participants).map(([uid, email]) => ({ uid, email: typeof email === "string" ? email : "" })),
    voiceCallState,
    voiceMicEnabled,
    voicePeerRef,
    voiceRoleRef,
    voiceUnsubsRef,
    voiceSeenRemoteCandidatesRef,
    voiceAnswerAppliedRef,
    voiceIncomingOfferRef,
    voiceCallIdRef,
    voiceSessionId: voiceSessionIdRef.current,
    peerVoiceSessionId: Object.entries(voiceSessionsRef.current).find(([uid]) => uid !== user?.uid)?.[1]?.id || "",
    localAudioStreamRef,
    remoteAudioRef,
    setVoiceCallState,
    setVoiceMicEnabled,
    setVoiceIncomingCaller: () => {},
    setVoiceError
  });

  const retryVoiceConnection = async () => {
    setVoiceError("");
    autoVoiceAcceptKeyRef.current = "";
    const callSnapshot = await get(ref(db, `rooms/${roomId}/voiceCall`)).catch(() => null);
    const call = callSnapshot?.exists() ? callSnapshot.val() || {} : null;
    const callerSessionId = call?.callerUid === user?.uid ? voiceSessionIdRef.current : getVoiceContext().peerVoiceSessionId;
    const calleeSessionId = call?.calleeUid === user?.uid ? voiceSessionIdRef.current : getVoiceContext().peerVoiceSessionId;
    const currentSessionsMatch = !!call && call.callerSessionId === callerSessionId && call.calleeSessionId === calleeSessionId;
    if (call?.active && call.offer && currentSessionsMatch && call.calleeUid === user?.uid) {
      acceptRoomVoiceCall(getVoiceContext(), { silent: true });
      return;
    }
    startRoomVoiceCall(getVoiceContext(), { silent: true, replaceExisting: true });
  };

  const applyRemoteMove = useCallback(async (from, to, promotion = "q", trainingConfirmed = false) => {
    const match = matchRef.current;
    const game = chessRef.current;
    if (!match.uid || !match.roomId || !match.seat || match.status !== "active" || !match.firebaseConnected) return { ok: false, reason: "match-not-ready" };
    if (movePendingRef.current) return { ok: false, reason: "move-pending" };
    const before = game.fen();
    let optimisticMove = null;
    try {
      const probe = new Chess(before);
      const move = probe.move({ from, to, promotion });
      if (!move) return { ok: false, reason: "illegal-move" };
      try { optimisticMove = game.move({ from, to, promotion }); } catch {}
      if (!optimisticMove) return { ok: false, reason: "illegal-move" };
      const optimisticFen = game.fen();
      movePendingRef.current = { roomId: match.roomId, uid: match.uid, from, to, baseFen: before, optimisticFen };
      setBoardFen(optimisticFen);
      refreshBoardControls();
      const result = await applyRoomMove(match.roomId, { from, to, promotion }, match.uid, drawingsRef.current, { awaitSideEffects: false, expectedRevision: Math.max(0, boardRevRef.current) });
      if (result?.fen) {
        const committedBoard = { fen: normalizeFen(result.fen), rev: Number(result.rev || 0) };
        const latestRevision = Math.max(
          Number.isFinite(Number(authoritativeBoardRef.current.rev)) ? Number(authoritativeBoardRef.current.rev) : -1,
          Number.isFinite(Number(boardRevRef.current)) ? Number(boardRevRef.current) : -1,
        );
        boardRevRef.current = Math.max(boardRevRef.current, committedBoard.rev);
        if (shouldApplyAuthoritativeBoard({ ...authoritativeBoardRef.current, rev: latestRevision }, committedBoard)) {
          authoritativeBoardRef.current = committedBoard;
          if (game.fen() !== committedBoard.fen) {
            game.load(committedBoard.fen);
            setBoardFen(committedBoard.fen);
            groundRef.current?.set({ fen: committedBoard.fen, lastMove: result.lastMove || [from, to] });
          } else {
            groundRef.current?.set({ lastMove: result.lastMove || [from, to] });
          }
        }
      }
      movePendingRef.current = null;
      refreshBoardControls();
      return { ok: true, move };
    } catch (moveError) {
      let canonicalFen = before;
      let canonicalRev = boardRevRef.current;
      try {
        const boardSnap = await get(ref(db, `rooms/${match.roomId}/board`));
        if (boardSnap.exists() && boardSnap.val()?.fen) {
          canonicalFen = normalizeFen(boardSnap.val().fen);
          canonicalRev = Number(boardSnap.val()?.rev || 0);
        }
      } catch {}
      if (canonicalRev < boardRevRef.current) {
        canonicalFen = authoritativeBoardRef.current.fen || before;
        canonicalRev = authoritativeBoardRef.current.rev;
      }
      try { game.load(canonicalFen); } catch {}
      authoritativeBoardRef.current = { fen: canonicalFen, rev: canonicalRev };
      boardRevRef.current = Math.max(boardRevRef.current, canonicalRev);
      setBoardFen(canonicalFen);
      groundRef.current?.set({ fen: canonicalFen });
      movePendingRef.current = null;
      refreshBoardControls();
      if (moveError?.code === "MOVE_NOT_YOUR_TURN") setNotice("Move rejected: it is not your turn on the current Firebase board.");
      else setError(`${moveError?.message || "Move was not accepted by the match."}${moveError?.code ? ` (${moveError.code})` : ""}`);
      return { ok: false, reason: moveError?.code || moveError?.message || "move-rejected" };
    }
  }, [refreshBoardControls]);

  useEffect(() => {
    const params = getPlayJoinParams();
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("iq4u_play_online_last_match_v1") || "{}"); } catch {}
    const resolvedRoom = params.room || String(saved.room || "");
    const resolvedSeat = params.seat || String(saved.seat || "");
    if (resolvedRoom && (params.join === "1" || !params.room)) {
      setRoomId(resolvedRoom);
      if (resolvedSeat === "white" || resolvedSeat === "black") setSeat(resolvedSeat);
      try { localStorage.setItem("iq4u_play_online_last_match_v1", JSON.stringify({ room: resolvedRoom, seat: resolvedSeat, savedAt: Date.now() })); } catch {}
    } else {
      setRoomRecoveryPending(true);
      setJoinState("joining");
    }
  }, []);

  useEffect(() => {
    if (!roomRecoveryPending || roomId || authLoading || !user?.uid) return;
    let cancelled = false;
    get(ref(db, `userRooms/${user.uid}`)).then(async (snapshot) => {
      const value = snapshot.val();
      const recoveredRoomId = typeof value === "string" ? value : String(value?.roomId || "");
      if (!recoveredRoomId) throw new Error("No saved PlayOnline match was found for this signed-in account. Reopen its original match link.");
      const metaSnap = await get(ref(db, `rooms/${recoveredRoomId}/meta`));
      if (!metaSnap.exists()) throw new Error("The saved PlayOnline match no longer exists. Reopen its original match link.");
      const meta = metaSnap.val() || {};
      const ownSeat = Object.entries(meta.matchSeats || {}).find(([, player]) => player?.uid === user.uid)?.[0] || "";
      if (cancelled) return;
      if (ownSeat === "white" || ownSeat === "black") setSeat(ownSeat);
      setRoomId(recoveredRoomId);
      setRoomRecoveryPending(false);
      setJoinState("joining");
      try { localStorage.setItem("iq4u_play_online_last_match_v1", JSON.stringify({ room: recoveredRoomId, seat: ownSeat, savedAt: Date.now() })); } catch {}
    }).catch((recoveryError) => {
      if (cancelled) return;
      setRoomRecoveryPending(false);
      setJoinState("error");
      setError(recoveryError?.message || "Could not restore the PlayOnline match. Reopen its original link.");
    });
    return () => { cancelled = true; };
  }, [roomRecoveryPending, roomId, authLoading, user?.uid]);

  useEffect(() => {
    if (!roomId || authLoading || user || joinState === "error") return;
    setJoinState("signingIn");
    signInAnonymously(auth).catch((joinError) => {
      if (auth.currentUser) { setError(""); setJoinState("joining"); return; }
      setJoinState("error"); setError(joinError?.message || "Could not sign in to join this match.");
    });
  }, [roomId, authLoading, user, joinState]);

  useEffect(() => {
    if (!roomId || !user?.uid || joinedKeyRef.current === `${roomId}:${user.uid}`) return;
    joinedKeyRef.current = `${roomId}:${user.uid}`;
    let cancelled = false;
    setJoinState("joining"); setError("");
    joinAdminMatchSeat({ roomId, seat: seat || undefined, user })
      .then((result) => {
        if (cancelled) return;
        setSeat(result.seat); setJoinState("waiting");
        try { localStorage.setItem("iq4u_play_online_last_match_v1", JSON.stringify({ room: roomId, seat: result.seat, savedAt: Date.now() })); } catch {}
      })
      .catch((joinError) => {
        joinedKeyRef.current = "";
        if (cancelled) return;
        setJoinState("error"); setError(joinError?.message || "Could not join this match.");
      });
    return () => { cancelled = true; };
  }, [roomId, seat, user]);

  useEffect(() => onValue(ref(db, ".info/connected"), (snap) => setFirebaseConnected(snap.val() === true)), []);
  useEffect(() => onValue(ref(db, ".info/serverTimeOffset"), (snap) => setServerOffset(Number(snap.val() || 0))), []);
  useEffect(() => {
    const timer = setInterval(() => setClockNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const clock = clockState;
    if (!roomId || !user?.uid || clock?.status !== "running" || clock.clockMode === "unlimited" || !clock.startedAt) return;
    const key = `${roomId}:${clock.revision}:${clock.activeColor}`;
    const activeKey = clock.activeColor === "black" ? "blackMs" : "whiteMs";
    const remaining = Math.max(0, Number(clock[activeKey] || 0) - Math.max(0, clockNow + serverOffset - Number(clock.startedAt)));
    if (remaining > 0 || clockFlagRef.current === key) return;
    clockFlagRef.current = key;
    recordClockResult(roomId, user.uid, clock.activeColor === "white" ? "black" : "white");
    runTransaction(ref(db, `rooms/${roomId}/clockState`), (current) => {
      if (!current || current.status !== "running" || Number(current.revision) !== Number(clock.revision)) return;
      return { ...current, [activeKey]: 0, status: "ended", startedAt: null, endedAt: serverTimestamp(), revision: Number(current.revision || 0) + 1 };
    }, { applyLocally: false }).catch(() => {});
  }, [roomId, user?.uid, clockState, clockNow, serverOffset]);

  useEffect(() => {
    if (!roomId || !user?.uid) return undefined;
    setClockLoaded(false);
    setGameConfigLoaded(false);
    setRoomGameConfig(null);
    boardRevRef.current = -1;
    authoritativeBoardRef.current = { fen: DEFAULT_FEN, rev: -1 };
    const unsubs = [];
    unsubs.push(onValue(ref(db, `rooms/${roomId}/board`), (snapshot) => {
      const board = snapshot.val();
      if (!board?.fen || !chessRef.current) return;
      try {
        const fen = normalizeFen(board.fen || DEFAULT_FEN);
        const revision = Number(board.rev || 0);
        if (revision < boardRevRef.current) return;
        const latestRevision = Math.max(
          Number.isFinite(Number(authoritativeBoardRef.current.rev)) ? Number(authoritativeBoardRef.current.rev) : -1,
          Number.isFinite(Number(boardRevRef.current)) ? Number(boardRevRef.current) : -1,
        );
        if (!shouldApplyAuthoritativeBoard({ ...authoritativeBoardRef.current, rev: latestRevision }, { fen, rev: revision })) return;
        authoritativeBoardRef.current = { fen, rev: revision };
        const pending = movePendingRef.current;
        if (pending?.roomId === roomId && pending.uid === user.uid) {
          if (fen === pending.baseFen) {
            boardRevRef.current = Math.max(boardRevRef.current, revision);
            return;
          }
          if (fen === pending.optimisticFen && board.lastActionBy === user.uid && Array.isArray(board.lastMove) && board.lastMove[0] === pending.from && board.lastMove[1] === pending.to) {
            boardRevRef.current = Math.max(boardRevRef.current, revision);
            movePendingRef.current = null;
            refreshBoardControlsRef.current?.();
            return;
          }
        }
        if (revision === boardRevRef.current && fen === chessRef.current.fen()) return;
        boardRevRef.current = revision;
        chessRef.current.load(fen);
        setBoardFen(fen);
        groundRef.current?.set({ fen, turnColor: chessRef.current.turn() === "b" ? "black" : "white", lastMove: Array.isArray(board.lastMove) ? board.lastMove : [] });
        if (Array.isArray(board.drawings)) {
          groundRef.current?.set({ drawable: { shapes: board.drawings } });
          drawingsRef.current = board.drawings;
        }
        const activePending = movePendingRef.current;
        if (activePending && activePending.roomId === roomId && activePending.uid === user.uid && board.lastActionBy === user.uid && Array.isArray(board.lastMove) && board.lastMove[0] === activePending.from && board.lastMove[1] === activePending.to) {
          movePendingRef.current = null;
        }
        refreshBoardControlsRef.current?.();
      } catch (boardError) { setError(boardError?.message || "Could not load the shared board position."); }
    }));
    unsubs.push(onValue(ref(db, `rooms/${roomId}/status`), (snapshot) => {
      const status = snapshot.exists() ? String(snapshot.val() || "pending") : "pending";
      setRoomStatus(status); matchRef.current.status = status;
      refreshBoardControlsRef.current?.();
    }));
    unsubs.push(onValue(ref(db, `rooms/${roomId}/participants`), (snapshot) => {
      const next = snapshot.exists() ? snapshot.val() || {} : {};
      participantsRef.current = next;
      setParticipants(next);
    }));
    unsubs.push(onValue(ref(db, `rooms/${roomId}/meta`), (snapshot) => {
      const meta = snapshot.val() || {};
      const nextSeats = meta.matchSeats || {};
      seatsRef.current = nextSeats;
      setSeats(nextSeats);
      const ownSeat = Object.entries(meta.matchSeats || {}).find(([, value]) => value?.uid === user.uid)?.[0];
      if (ownSeat === "white" || ownSeat === "black") setSeat(ownSeat);
    }));
    unsubs.push(onValue(ref(db, `rooms/${roomId}/gameConfig`), (snapshot) => {
      const config = snapshot.exists() ? snapshot.val() || {} : null;
      setRoomGameConfig(config);
      setGameConfigLoaded(true);
    }));
    unsubs.push(onValue(ref(db, `rooms/${roomId}/clockState`), (snapshot) => {
      setClockState(snapshot.exists() ? snapshot.val() || null : null);
      setClockLoaded(true);
    }));
    unsubs.push(onValue(ref(db, `rooms/${roomId}/history`), (snapshot) => {
      const entries = Object.entries(snapshot.val() || {}).map(([key, value]) => ({ key, ...(value || {}) }))
        .sort((a, b) => (Number(a.ts || 0) - Number(b.ts || 0)) || String(a.key).localeCompare(String(b.key)));
      const fens = entries.filter((entry) => !entry.undone).map((entry) => normalizeFen(entry.fen || DEFAULT_FEN)).filter(Boolean);
      const rebuilt = [];
      for (let i = 1; i < fens.length; i += 1) {
        const move = deriveMoveBetweenFens(fens[i - 1], fens[i]);
        if (move) rebuilt.push(move);
      }
      historyRef.current = rebuilt;
      setMoveHistory(rebuilt);
      try {
        const replay = new Chess(fens[0] || DEFAULT_FEN);
        for (const move of rebuilt) replay.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
        setClaimReason(replay.isThreefoldRepetition() ? "threefold-repetition" : replay.isDrawByFiftyMoves() ? "fifty-move" : null);
      } catch { setClaimReason(null); }
    }));
    unsubs.push(onValue(ref(db, `rooms/${roomId}/result`), (snapshot) => setGameResult(snapshot.exists() ? snapshot.val() || null : null)));
    unsubs.push(onValue(ref(db, `rooms/${roomId}/requests`), (snapshot) => {
      const reqs = snapshot.val() || {};
      const nextRoomId = reqs.lastNotice?.type === "rematch" && reqs.lastNotice.status === "accepted"
        ? String(reqs.lastNotice.rematchRoomId || "") : "";
      if (nextRoomId && nextRoomId !== roomId) {
        const nextSeat = seat === "white" ? "black" : "white";
        navigate(`/play-online?room=${encodeURIComponent(nextRoomId)}&join=1&seat=${nextSeat}`);
        return;
      }
      ["undo", "draw", "rematch"].forEach((type) => {
        const req = reqs[type];
        if (!req || req.by === user.uid || req.approvals?.[user.uid] || !req.by) return;
        if (processingRef.current[type] === String(req.ts || req.by)) return;
        processingRef.current[type] = String(req.ts || req.by);
        setActionModal({ type, uid: req.by, requesterName: requesterLabel(req.by, participantsRef.current, seatsRef.current) });
      });
      if (reqs.lastNotice?.to === user.uid && Number(reqs.lastNotice.ts || 0) > dismissedNoticeRef.current) {
        dismissedNoticeRef.current = Number(reqs.lastNotice.ts || 0);
        const labels = { undo: "Undo request", draw: "Draw offer", rematch: "Rematch request" };
        if (reqs.lastNotice.status === "cancelled") setNotice(`${labels[reqs.lastNotice.type] || "Request"} cancelled by opponent.`);
        if (reqs.lastNotice.status === "accepted") setNotice(`${labels[reqs.lastNotice.type] || "Request"} accepted.`);
        if (reqs.lastNotice.status === "resigned") {
          setNotice("Opponent resigned.");
          chessRef.current = new Chess();
          groundRef.current?.set({ fen: DEFAULT_FEN, lastMove: [] });
          refreshBoardControlsRef.current?.();
        }
      }
      if (reqs.undo?.approvals && Object.keys(reqs.undo.approvals).length >= 2 && !reqs.undo.processing) {
        performUndo(roomId).catch((undoError) => setError(undoError?.message || "Could not undo the last move."));
      }
      ["draw", "rematch"].forEach((type) => {
        const request = reqs[type];
        if (request?.approvals && Object.keys(request.approvals).length >= 2 && !request.processing) {
          finishApprovedRequest(roomId, type).catch((actionError) => setError(actionError?.message || `Could not finish ${type}.`));
        }
      });
    }));
    return () => unsubs.forEach((unsubscribe) => unsubscribe?.());
  }, [roomId, user?.uid]);

  useEffect(() => {
    const ground = Chessground(boardElementRef.current, {
      fen: chessRef.current?.fen?.() || DEFAULT_FEN, turnColor: chessRef.current?.turn?.() === "b" ? "black" : "white", orientation: seat === "black" ? "black" : "white", coordinates: true,
      movable: { free: false, color: "both", dests: new Map(), showDests: true },
      drawable: { enabled: true, visible: showGuides, defaultSnapToValidMove: true },
      events: {
        move: (from, to) => {
          const match = matchRef.current;
          const game = chessRef.current;
          const originalFen = game.fen();
          const decision = trainingGateRef.current?.({ orig: from, dest: to, promotion: "q", isRoom: true }) || { kind: "allow" };
          if (decision.kind === "capture-search") {
            decision.onCapture?.();
            groundRef.current?.set({ fen: originalFen });
            refreshBoardControls();
            return;
          }
          if (decision.kind === "block") {
            setNotice(decision.message || "This move is currently blocked by training validation.");
            groundRef.current?.set({ fen: originalFen });
            refreshBoardControls();
            return;
          }
          if (!match.uid || !match.roomId || !match.seat || match.status !== "active" || !match.firebaseConnected) {
            setNotice(`Move not sent: ${!match.uid ? "signed-in player is not ready" : !match.roomId ? "match link is missing" : !match.seat ? "seat is not assigned" : match.status !== "active" ? `match status is ${match.status}` : "Firebase is reconnecting"}.`);
            groundRef.current?.set({ fen: originalFen }); return;
          }
          if (movePendingRef.current) {
            groundRef.current?.set({ fen: originalFen });
            return;
          }
          let optimisticMove = null;
          try { optimisticMove = game.move({ from, to, promotion: "q" }); } catch {}
          if (!optimisticMove) {
            groundRef.current?.set({ fen: originalFen });
            refreshBoardControls();
            return;
          }
          const optimisticFen = game.fen();
          const pendingMove = { roomId: match.roomId, uid: match.uid, from, to, baseFen: originalFen, optimisticFen };
          movePendingRef.current = pendingMove;
          setBoardFen(optimisticFen);
          refreshBoardControls();
          (async () => {
            let canonicalFen = originalFen;
            let lastMoveError = null;
            let moveResult = null;
            let lastMoveLegalOnLatest = null;
            const maxTurnRetries = 4;
            try {
              for (let attempt = 0; attempt <= maxTurnRetries; attempt += 1) {
                try {
                  moveResult = await applyRoomMove(match.roomId, { from, to, promotion: "q" }, match.uid, drawingsRef.current, { awaitSideEffects: false, expectedRevision: Math.max(0, boardRevRef.current) });
                  if (!moveResult?.fen) throw new Error("Firebase did not return the committed board position.");
                  break;
                } catch (moveError) {
                  lastMoveError = moveError;
                  if (!(["MOVE_NOT_YOUR_TURN", "MOVE_ILLEGAL_OR_STALE"].includes(moveError?.code))) break;
                  if (moveError?.assignedColor && moveError.assignedColor !== match.seat) break;

                  const latest = await get(ref(db, `rooms/${match.roomId}/board`)).catch(() => null);
                  if (!latest?.exists() || !latest.val()?.fen) break;
                  const latestBoard = latest.val();
                  let latestRevision = Number(latestBoard?.rev || 0);
                  canonicalFen = normalizeFen(latestBoard.fen);
                  if (latestRevision < boardRevRef.current && authoritativeBoardRef.current.rev >= latestRevision) {
                    latestRevision = authoritativeBoardRef.current.rev;
                    canonicalFen = authoritativeBoardRef.current.fen;
                  } else if (latestRevision >= authoritativeBoardRef.current.rev) {
                    authoritativeBoardRef.current = { fen: canonicalFen, rev: latestRevision };
                  }
                  boardRevRef.current = Math.max(boardRevRef.current, latestRevision);
                  if (canonicalFen === pendingMove.optimisticFen && latestBoard.lastActionBy === match.uid && Array.isArray(latestBoard.lastMove) && latestBoard.lastMove[0] === from && latestBoard.lastMove[1] === to) {
                    moveResult = { fen: canonicalFen, rev: latestRevision, lastMove: latestBoard.lastMove };
                    break;
                  }
                  const latestGame = new Chess(canonicalFen);
                  const latestColor = latestGame.turn() === "b" ? "black" : "white";
                  let legalRetryMove = null;
                  try { legalRetryMove = latestGame.move({ from, to, promotion: "q" }); } catch {}
                  lastMoveLegalOnLatest = !!legalRetryMove;
                  if (!legalRetryMove) break;
                  if (canonicalFen !== pendingMove.baseFen) {
                    if (latestColor !== match.seat) break;
                    pendingMove.baseFen = canonicalFen;
                    pendingMove.optimisticFen = latestGame.fen();
                    game.load(pendingMove.optimisticFen);
                    setBoardFen(pendingMove.optimisticFen);
                    groundRef.current?.set({ fen: canonicalFen, lastMove: Array.isArray(latestBoard.lastMove) ? latestBoard.lastMove : [] });
                    groundRef.current?.move(from, to);
                  }
                  if (latestColor !== match.seat) break;

                  if (attempt === maxTurnRetries) break;
                  await new Promise((resolve) => setTimeout(resolve, Math.min(650, 100 * (attempt + 1))));
                }
              }

              if (moveResult?.fen) {
                const resultRevision = Number(moveResult.rev || 0);
                const committedBoard = { fen: normalizeFen(moveResult.fen), rev: resultRevision };
                const latestRevision = Math.max(
                  Number.isFinite(Number(authoritativeBoardRef.current.rev)) ? Number(authoritativeBoardRef.current.rev) : -1,
                  Number.isFinite(Number(boardRevRef.current)) ? Number(boardRevRef.current) : -1,
                );
                boardRevRef.current = Math.max(boardRevRef.current, resultRevision);
                if (shouldApplyAuthoritativeBoard({ ...authoritativeBoardRef.current, rev: latestRevision }, committedBoard)) {
                  authoritativeBoardRef.current = committedBoard;
                  if (game.fen() !== committedBoard.fen) {
                    game.load(committedBoard.fen);
                    setBoardFen(committedBoard.fen);
                    groundRef.current?.set({ fen: committedBoard.fen, turnColor: game.turn() === "b" ? "black" : "white", lastMove: moveResult.lastMove || [from, to] });
                  } else {
                    groundRef.current?.set({ lastMove: moveResult.lastMove || [from, to] });
                  }
                }
                setNotice("");
                setError("");
                return;
              }

              const latest = await get(ref(db, `rooms/${match.roomId}/board`)).catch(() => null);
              if (latest?.exists() && latest.val()?.fen && Number(latest.val()?.rev || 0) >= boardRevRef.current) {
                canonicalFen = normalizeFen(latest.val().fen);
                boardRevRef.current = Number(latest.val()?.rev || 0);
                authoritativeBoardRef.current = { fen: canonicalFen, rev: boardRevRef.current };
              } else {
                canonicalFen = authoritativeBoardRef.current.fen || originalFen;
              }
              try { game.load(canonicalFen); } catch {}
              setBoardFen(canonicalFen);
              const actualColor = game.turn() === "b" ? "black" : "white";
              groundRef.current?.set({ fen: canonicalFen, turnColor: actualColor });
              console.warn("[PlayOnline] Room move was not committed", {
                roomId: match.roomId,
                seat: match.seat,
                assignedColor: lastMoveError?.assignedColor || null,
                transactionBoardColor: lastMoveError?.boardColor || null,
                latestBoardColor: actualColor,
                latestBoardRev: latest?.val()?.rev ?? null,
                move: { from, to },
                errorCode: lastMoveError?.code || null
              });
              if (lastMoveError?.code === "MOVE_NOT_YOUR_TURN" && lastMoveError?.assignedColor && lastMoveError.assignedColor !== match.seat) {
                setError(`Firebase assigns this account to ${lastMoveError.assignedColor}, but this page is using the ${match.seat} seat. Reopen the matching seat link.`);
              } else if (lastMoveError?.code === "MOVE_NOT_YOUR_TURN" && actualColor === match.seat) {
                setError(`The latest board says ${actualColor} to move, but the transaction read ${lastMoveError?.boardColor || "a stale turn"}. Automatic retries ended; the board is restored. Try the move again.`);
              } else if (lastMoveError?.code === "MOVE_NOT_YOUR_TURN") {
                setNotice(`Firebase board says ${actualColor} to move. Your seat is ${match.seat}.`);
              } else if (lastMoveError?.code === "MOVE_ILLEGAL_OR_STALE" && lastMoveLegalOnLatest === false) {
                setError("Chess.js rejected this move from the latest Firebase position. The board was refreshed; choose a legal move from this position.");
              } else if (lastMoveError?.code === "MOVE_ILLEGAL_OR_STALE" && lastMoveLegalOnLatest === true) {
                setError("The move was legal on the latest board but Firebase did not commit it after automatic retries. The latest position is loaded; try once more.");
              } else if (lastMoveError) {
                setError(`${lastMoveError?.message || "Move was not accepted by the match."}${lastMoveError?.code ? ` (${lastMoveError.code})` : ""}`);
              }
            } finally {
              movePendingRef.current = null;
              refreshBoardControls();
            }
          })();
        }
      }
    });
    groundRef.current = ground;
    refreshBoardControls();
    return () => { ground.destroy(); groundRef.current = null; };
  }, []);

  useEffect(() => { refreshBoardControls(); }, [firebaseConnected, seat, roomStatus, showGuides, refreshBoardControls]);

  async function sendAction(type) {
    if (!roomId || !user?.uid) return;
    setNotice(""); setError("");
    if (type === "undo") {
      const snap = await get(ref(db, `rooms/${roomId}`));
      const room = snap.val() || {};
      const currentPosition = room.board?.fen || DEFAULT_FEN;
      const countRef = ref(db, `rooms/${roomId}/requests/undoLimits/${encodeFenKey(currentPosition)}`);
      let result = "limit";
      await runTransaction(countRef, (count) => {
        const used = Math.max(0, Number(count?.count ?? count) || 0);
        if (used >= 2 || room.requests?.undo) return;
        result = "allowed";
        return { count: used + 1, fen: currentPosition, updatedAt: serverTimestamp() };
      }, { applyLocally: false });
      if (result !== "allowed") { setNotice(room.requests?.undo ? "An undo request is already pending." : "Undo request limit reached for this position (2). "); return; }
      try { await requestAction(roomId, "undo", user.uid); setNotice("Undo request sent."); }
      catch (actionError) { setError(actionError?.message || "Could not send undo request."); }
      return;
    }
    try {
      const requestRef = ref(db, `rooms/${roomId}/requests/${type}`);
      const tx = await runTransaction(requestRef, (current) => current ? undefined : { by: user.uid, approvals: { [user.uid]: true }, ts: serverTimestamp() }, { applyLocally: false });
      if (!tx.committed) { setNotice(`A ${type} request is already pending.`); return; }
      setNotice(`${type === "draw" ? "Draw offer" : "Rematch request"} sent.`);
    } catch (actionError) { setError(actionError?.message || `Could not send ${type} request.`); }
  }

  async function answerAction(approve) {
    const prompt = actionModal;
    if (!prompt || !user?.uid) return;
    setActionModal(null);
    const type = prompt.type;
    try {
      if (approve) {
        await approveAction(roomId, type, user.uid);
        setNotice(`${type === "draw" ? "Draw offer" : type === "undo" ? "Undo request" : "Rematch request"} approved.`);
      } else {
        await rejectAction(roomId, type, user.uid);
        await set(ref(db, `rooms/${roomId}/requests/lastNotice`), {
          type, status: "cancelled", by: user.uid, to: prompt.uid, ts: Date.now()
        });
        setNotice(`${type === "draw" ? "Draw offer" : type === "undo" ? "Undo request" : "Rematch request"} cancelled.`);
      }
    } catch (actionError) { setError(actionError?.message || "Could not update the request."); }
  }

  async function resign() {
    if (!roomId || !user?.uid || !window.confirm("Resign this match?")) return;
    try {
      await finishPlayRoomAction({ roomId, action: "resign" });
      setNotice("You resigned. The board has been reset for you.");
      chessRef.current = new Chess();
      groundRef.current?.set({ fen: DEFAULT_FEN, lastMove: [] });
      refreshBoardControls();
    } catch (actionError) { setError(actionError?.message || "Could not resign from this match."); }
  }

  async function claimDraw() {
    if (!claimReason || !roomId) return;
    try {
      await claimRoomDraw({ roomId, reason: claimReason, expectedRevision: Math.max(0, boardRevRef.current) });
      setError("");
    } catch (claimError) {
      setError(claimError?.message || "That draw claim is no longer available.");
    }
  }

  const isConnected = firebaseConnected && roomStatus === "active" && Object.keys(participants).length >= 2;
  const connectionLabel = joinState === "error" ? CONNECTION_LABELS.error : !firebaseConnected
    ? (roomStatus ? CONNECTION_LABELS.reconnecting : CONNECTION_LABELS.signingIn)
    : isConnected ? CONNECTION_LABELS.connected : roomStatus === "active" ? "Syncing players..." : CONNECTION_LABELS.waiting;
  const dotColor = isConnected ? "#16a34a" : joinState === "error" ? "#dc2626" : "#f59e0b";
  const voicePeerUids = Object.keys(participants).sort();
  const voiceCallerUid = voicePeerUids[0] || "";
  const voiceStatusText = voiceCallState === "connected" ? "Connected"
    : voiceCallState === "connecting" ? "Connecting voice..."
      : voiceCallState === "calling" ? "Starting voice..."
        : voiceCallState === "error" ? "Voice unavailable"
          : isConnected ? "Waiting for voice connection" : "Waiting for both players";
  const baseClock = resolvePlayOnlineClock(clockState, roomGameConfig);
  const clockReady = clockLoaded && gameConfigLoaded;
  const activeClockKey = baseClock.activeColor === "black" ? "blackMs" : "whiteMs";
  const opponentClock = baseClock.status === "running" && baseClock.clockMode !== "unlimited" && baseClock.startedAt
    ? { ...baseClock, [activeClockKey]: Math.max(0, Number(baseClock[activeClockKey] || 0) - Math.max(0, clockNow + serverOffset - Number(baseClock.startedAt))) }
    : baseClock;
  const visibleTrainingTurn = training.activeTurn?.completedTurn || training.activeTurn || training.lastCompletedTurn;
  const latestSearchAccuracy = visibleTrainingTurn?.searchAccuracy || null;
  const decision = visibleTrainingTurn?.decision || training.lastCompletedTurn?.decision || {};
  const hasTrainingScore = training.trainingEnabled || latestSearchAccuracy?.available || Number.isFinite(decision.dmScore);
  const activeColor = boardFen.split(/\s+/)[1] === "b" ? "black" : "white";
  const isOwnTurn = seat === activeColor;

  useEffect(() => {
    if (!isConnected || !roomId || !user?.uid) return undefined;
    const sessionId = `${Date.now()}_${user.uid}_${Math.random().toString(36).slice(2, 9)}`;
    const sessionsPath = `rooms/${roomId}/voiceSessions`;
    const ownSessionRef = ref(db, `${sessionsPath}/${user.uid}`);
    voiceSessionIdRef.current = sessionId;
    setVoiceSessions({});
    const unsubscribe = onValue(ref(db, sessionsPath), (snapshot) => {
      setVoiceSessions(snapshot.exists() ? snapshot.val() || {} : {});
    });
    let cancelled = false;
    onDisconnect(ownSessionRef).remove()
      .then(() => {
        if (!cancelled) return set(ownSessionRef, { id: sessionId, updatedAt: serverTimestamp() });
        return undefined;
      })
      .catch((sessionError) => {
        if (!cancelled) setVoiceError(sessionError?.message || "Could not prepare voice reconnection.");
      });
    return () => {
      cancelled = true;
      unsubscribe?.();
      if (voiceSessionIdRef.current === sessionId) voiceSessionIdRef.current = "";
      cleanupVoicePeer(getVoiceContext());
    };
  }, [isConnected, roomId, user?.uid]);

  useEffect(() => {
    if (!isConnected || !user?.uid || voicePeerUids.length !== 2 || user.uid !== voiceCallerUid) return;
    const ownSessionId = voiceSessions[user.uid]?.id || "";
    const peerUid = voicePeerUids.find((uid) => uid !== user.uid) || "";
    const peerSessionId = voiceSessions[peerUid]?.id || "";
    if (!ownSessionId || ownSessionId !== voiceSessionIdRef.current || !peerSessionId) return;
    voiceSessionIdRef.current = ownSessionId;
    const attemptKey = `${roomId}:${user.uid}:${ownSessionId}:${peerUid}:${peerSessionId}`;
    if (autoVoiceStartKeyRef.current === attemptKey) return;
    autoVoiceStartKeyRef.current = attemptKey;
    startRoomVoiceCall(getVoiceContext(), { silent: true, replaceExisting: true });
  }, [isConnected, roomId, user?.uid, voiceCallerUid, voicePeerUids.join(":"), voiceSessions]);

  useEffect(() => {
    if (!isConnected || !roomId || !user?.uid) return undefined;
    const voiceRef = ref(db, `rooms/${roomId}/voiceCall`);
    const unsubscribe = onValue(voiceRef, (snapshot) => {
      const call = snapshot.exists() ? snapshot.val() || {} : null;
      if (!call?.active || call.endedAt) {
        if (voicePeerRef.current) cleanupVoicePeer(getVoiceContext());
        if (voiceCallState !== "error") setVoiceCallState("idle");
        return;
      }
      if (!call.offer || call.calleeUid !== user.uid || call.answer) return;
      const localSessionId = voiceSessionsRef.current[user.uid]?.id || "";
      const callerSessionId = voiceSessionsRef.current[call.callerUid]?.id || "";
      if (!localSessionId || localSessionId !== voiceSessionIdRef.current || !callerSessionId || call.calleeSessionId !== localSessionId || call.callerSessionId !== callerSessionId) return;
      const callKey = String(call.callId || call.createdAt || call.offer.sdp || "voice-call");
      if (voicePeerRef.current && voiceCallIdRef.current !== callKey) cleanupVoicePeer(getVoiceContext());
      if (voicePeerRef.current || autoVoiceAcceptKeyRef.current === callKey) return;
      autoVoiceAcceptKeyRef.current = callKey;
      voiceIncomingOfferRef.current = call.offer;
      acceptRoomVoiceCall(getVoiceContext(), { silent: true });
    });
    return () => unsubscribe?.();
  }, [isConnected, roomId, user?.uid, voiceCallState]);

  useEffect(() => () => cleanupVoicePeer(getVoiceContext()), []);

  return (
    <main style={{ minHeight: "100vh", background: "#f4f6fb", padding: "18px 16px 36px", boxSizing: "border-box" }}>
      <div style={{ width: "min(960px, 96vw)", margin: "0 auto" }}>
        <button onClick={() => navigate("/")} style={{ padding: "7px 14px", borderRadius: 8, border: "1px solid #1f77cf", background: "#2588dc", color: "white", fontWeight: 600 }}>Back</button>
        <IdentityPill email={user?.email || user?.displayName || (user ? "Guest player" : "Signing in...")} />
        <audio ref={remoteAudioRef} autoPlay playsInline style={{ display: "none" }} />
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, margin: "14px 0" }}>
          <div><h1 style={{ margin: 0, fontSize: 22 }}>PlayOnline</h1><div style={{ marginTop: 4, color: "#566174", fontSize: 13 }}>{seat ? `${seat[0].toUpperCase()}${seat.slice(1)} seat` : "Match board"}{seat && roomStatus === "active" ? ` · ${isOwnTurn ? "Your turn" : "Opponent's turn"}` : ""}</div></div>
          <div role="status" aria-live="polite" data-testid="room-connection-status" title={error || undefined} style={{ display: "inline-flex", alignItems: "center", gap: 7, border: "1px solid #dce2eb", borderRadius: 999, background: "white", padding: "7px 11px", color: joinState === "error" ? "#b42318" : isConnected ? "#166534" : "#805b00", fontSize: 13 }}><span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: "50%", background: dotColor }} />{connectionLabel}</div>
        </header>
        {error && <div role="alert" style={{ margin: "0 0 12px", padding: "10px 12px", border: "1px solid #fecaca", borderRadius: 8, background: "#fff1f2", color: "#991b1b", fontSize: 13 }}>{error}<button onClick={() => setError("")} style={{ float: "right" }}>Dismiss</button></div>}
        {notice && <div role="status" aria-live="polite" style={{ margin: "0 0 12px", padding: "9px 12px", border: "1px solid #bfdbfe", borderRadius: 8, background: "#eff6ff", color: "#1e40af", fontSize: 13 }}>{notice}<button onClick={() => setNotice("")} style={{ float: "right" }}>Dismiss</button></div>}
        <section aria-label="Live voice chat" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: 10, marginBottom: 12, border: "1px solid #d7deea", borderRadius: 8, background: "white" }}>
          <span>Live Chat: <strong aria-live="polite">{voiceStatusText}</strong></span>
          {voiceCallState === "connected" && <button style={BUTTON_STYLE} onClick={() => toggleVoiceMic(getVoiceContext())}>{voiceMicEnabled ? "Mute Mic" : "Unmute Mic"}</button>}
          {isConnected && (voiceCallState === "error" || voiceCallState === "idle") && <button style={BUTTON_STYLE} onClick={retryVoiceConnection}>Retry voice</button>}
          {voiceError && <span role="alert" style={{ flexBasis: "100%", color: "#b42318", fontSize: 13 }}>{voiceError}</span>}
          {!isConnected && <span style={{ color: "#64748b", fontSize: 12 }}>Voice starts automatically when both players join.</span>}
        </section>
        <nav aria-label="Match actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }}>
          {claimReason && roomStatus === "active" && <button style={BUTTON_STYLE} onClick={claimDraw}>Claim {claimReason === "fifty-move" ? "50-move" : "threefold repetition"} draw</button>}
          <button style={BUTTON_STYLE} disabled={!isConnected || moveHistory.length < 1} onClick={() => sendAction("undo")}>Undo</button>
          <button style={BUTTON_STYLE} disabled={!isConnected} onClick={() => sendAction("draw")}>Offer draw</button>
          <button style={BUTTON_STYLE} disabled={!isConnected} onClick={resign}>Resign</button>
          <button style={BUTTON_STYLE} disabled={!isConnected} onClick={() => sendAction("rematch")}>Rematch</button>
          <button style={BUTTON_STYLE} onClick={() => setShowSettings((value) => !value)} aria-expanded={showSettings}>Settings</button>
          <button style={BUTTON_STYLE} onClick={() => setTrainingPanelOpen(true)}>Open Training Panel</button>
        </nav>
        {showSettings && <section aria-label="PlayOnline settings" style={{ display: "flex", gap: 16, flexWrap: "wrap", padding: 12, marginBottom: 12, border: "1px solid #d7deea", borderRadius: 8, background: "white" }}>
          <label><input type="checkbox" checked={validationEnabled} onChange={(event) => { setValidationEnabled(event.target.checked); training.setOpportunityValidationEnabled(event.target.checked); }} /> Opportunity validation</label>
          <label><input type="checkbox" checked={showClock} onChange={(event) => setShowClock(event.target.checked)} /> Show clock</label>
          <label><input type="checkbox" checked={showGuides} onChange={(event) => setShowGuides(event.target.checked)} /> Guide lines</label>
          <span aria-hidden="true" style={{ flexBasis: "100%", height: 1, background: "#e2e8f0" }} />
          <strong>Training Mode</strong>
          <button style={{ ...BUTTON_STYLE, background: training.trainingEnabled ? "#16a34a" : "#dc2626", color: "white" }} onClick={() => { training.setTrainingEnabled(!training.trainingEnabled); if (!training.trainingEnabled) setTrainingPanelOpen(true); }}>{training.trainingEnabled ? "ON" : "OFF"}</button>
          <label>Level <input type="number" min="1" max="20" value={training.trainingLevel} onChange={(event) => training.setTrainingLevel(Math.max(1, Math.min(20, Number(event.target.value) || 1)))} style={{ width: 58 }} /></label>
          {training.trainingEnabled && <span aria-live="polite" style={{ fontSize: 12, color: "#526174" }}>Phase: {training.phase} · Score updates with training validation</span>}
        </section>}
        {showClock && <section aria-label="Chess clock" style={{ display: "flex", justifyContent: "center", gap: 24, margin: "14px 0", padding: 12, borderRadius: 8, background: "#102540", color: "white", fontVariantNumeric: "tabular-nums" }}>
          {clockReady ? <>
            <span style={{ textAlign: "center", whiteSpace: "nowrap" }}>Black <strong>{opponentClock.clockMode === "unlimited" ? "Unlimited" : formatClock(opponentClock.blackMs)}</strong></span>
            <span style={{ textAlign: "center", whiteSpace: "nowrap" }}>White <strong>{opponentClock.clockMode === "unlimited" ? "Unlimited" : formatClock(opponentClock.whiteMs)}</strong></span>
            <span style={{ textAlign: "center", whiteSpace: "nowrap" }}>{opponentClock.status === "running" ? `${opponentClock.activeColor} to move clock` : opponentClock.status || "ready"}</span>
          </> : <span>Loading clock…</span>}
        </section>}
        <div style={{ display: "grid", gridTemplateColumns: hasTrainingScore ? "minmax(0, 1fr) minmax(240px, 300px)" : "minmax(0, 1fr)", gap: 16, alignItems: "start", marginTop: 18 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", justifyContent: "center" }}><div style={{ position: "relative", width: boardSize, height: boardSize, maxWidth: "calc(100vw - 48px)", maxHeight: "calc(100vw - 48px)" }}><div ref={boardElementRef} className={`chessboard-container${showGuides ? "" : " no-guides"}`} style={{ width: "100%", height: "100%", touchAction: "none", userSelect: "none" }} /><GameResultOverlay result={gameResult} playerColor={seat} /></div></div>
            <section aria-label="Move notation" style={{ margin: "14px auto 0", width: "min(100%, 640px)", minHeight: 48, maxHeight: 150, overflowY: "auto", padding: 10, border: "1px solid #d7deea", borderRadius: 8, background: "white", boxSizing: "border-box" }}>
              <strong style={{ display: "block", marginBottom: 7, fontSize: 13 }}>Moves</strong>
              {moveHistory.length ? <div style={{ display: "flex", flexWrap: "wrap", gap: "5px 9px", fontSize: 13 }}>{moveHistory.map((move, index) => <span key={`${index}-${move.san}`} style={{ display: "inline-flex", gap: 4 }}><span style={{ color: "#64748b" }}>{index % 2 === 0 ? `${Math.floor(index / 2) + 1}.` : ""}</span><span>{move.san}</span></span>)}</div> : <span style={{ color: "#64748b", fontSize: 13 }}>No moves yet</span>}
            </section>
          </div>
          {hasTrainingScore && <aside aria-label="Training score" style={{ minWidth: 0, padding: 12, background: "white", border: "1px solid #d7deea", borderRadius: 8 }}>
            <TrainingScoreResult title="Training Score" showEngineDetails={false} scores={{ showAll: training.trainingEnabled, searchAccuracy: latestSearchAccuracy ? { available: latestSearchAccuracy.available === true, accuracy: Number.isFinite(latestSearchAccuracy.accuracy) ? latestSearchAccuracy.accuracy : null, uniqueCorrectFound: Number(latestSearchAccuracy.uniqueCorrectFound) || 0, actualOpportunityCount: latestSearchAccuracy.actualOpportunityCount ?? null, randomWrongAttempts: Number(latestSearchAccuracy.randomWrongAttempts) || 0, illegalAttempts: Number(latestSearchAccuracy.illegalAttempts) || 0 } : null, decisionMakingAccuracy: Number.isFinite(decision.dmScore) ? decision.dmScore : null, qualityTag: decision.qualityTag || null, qualityPending: decision.dmScoreStatus === "evaluating", engineLossCp: decision.engineLossCp, qualityBestEvalCp: decision.qualityBestEvalCp, qualityStudentEvalCp: decision.qualityStudentEvalCp, studentMoveSan: decision.studentMoveSan || null, cpl: decision.cpl, decisionDepth: decision.depth, decisionStatus: decision.dmScoreStatus || null, decisionPending: decision.dmScoreStatus === "evaluating", cplPending: decision.dmScoreStatus === "evaluating" }} />
            <div style={{ marginTop: 10, fontSize: 12, color: "#475569" }}>Training: {training.trainingEnabled ? "On" : "Off"} · Level {training.trainingLevel}<br />Phase: {training.phase}</div>
          </aside>}
        </div>
        <div style={{ margin: "18px auto 0", width: "min(480px, 96vw)" }}><label htmlFor="playonline-board-size" style={{ display: "block", textAlign: "center", fontSize: 13, color: "#536174", marginBottom: 5 }}>Board size</label><input id="playonline-board-size" type="range" min="280" max="640" value={boardSize} onChange={(event) => setBoardSize(Number(event.target.value))} style={{ width: "100%" }} /></div>
      </div>
      <LazyTrainingPanel playTraining={training} open={trainingPanelOpen} onClose={() => setTrainingPanelOpen(false)} />
      {actionModal && <div role="dialog" aria-modal="true" aria-label="Action approval" style={{ position: "fixed", inset: 0, zIndex: 9998, background: "#0008", display: "grid", placeItems: "center" }}><div style={{ padding: 22, borderRadius: 12, background: "white", minWidth: 300 }}><h2 style={{ marginTop: 0 }}>{actionModal.requesterName} requested {actionModal.type.toUpperCase()}</h2><p>Approve to apply this action for both players.</p><div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}><button style={BUTTON_STYLE} onClick={() => answerAction(true)}>Approve</button><button style={BUTTON_STYLE} onClick={() => answerAction(false)}>Reject</button></div></div></div>}
    </main>
  );
}

function encodeFenKey(fen) {
  let hash = 2166136261;
  for (let index = 0; index < String(fen).length; index += 1) hash = Math.imul(hash ^ String(fen).charCodeAt(index), 16777619);
  return `fen_${(hash >>> 0).toString(16)}`;
}

async function finishApprovedRequest(roomId, type) {
  await finishPlayRoomAction({ roomId, action: type });
}
