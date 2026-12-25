// Play room-listeners effects (extracted from src/pages/play.jsx in refactor phase E14).
//
// Owns two CONTIGUOUS room-listener effects: E31 (the eight room listeners — board/status/
// gameConfig/participants/requests/meta/history/clockState — plus the per-ref `off`-equivalent
// `unsub()` cleanup, deps `[currentRoom, user?.uid, aiMode]`) and E32 (the `.info/serverTimeOffset`
// listener that seeds `clockServerOffsetRef`, deps `[currentRoom, user?.uid]`).
//
// Effect-order contract (blueprint §4 / §7 / §12): E31 and E32 are CONTIGUOUS in the original
// 42-effect sequence (right after E29/E30 of `usePlayAutoAttach`, immediately before E33 of
// `usePlayAdminMirror`). Because they are adjacent, this hook is called exactly ONCE at the E31
// source position (after `usePlayAutoAttach`, before the `usePlayAdminMirror` "listen" slot) and
// both effects are declared inside that single call so the 42-effect sequence is byte-identical
// (Global Behavior Preservation Rule §0, which overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";
import { ref, onValue, get, runTransaction } from "firebase/database";
import { db } from "../../services/firebase";
import { DEFAULT_FEN } from "../../constants/playConstants.js";

export function usePlayRoomListeners(deps) {
  const {
    user,
    aiMode,
    currentRoom,
    currentRoomRef,
    roomStatusRef,
    roomGameConfigRef,
    roomGameConfigLoadedRef,
    isParticipantRef,
    spectatingRef,
    promptedActionRef,
    chessRef,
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
  } = deps;

  const isAttachedRoom = () => currentRoomRef.current === currentRoom;

  // Room listeners
  useEffect(() => {
    if (!currentRoom) return;
    if (aiMode !== "none") return;
    currentRoomRef.current = currentRoom;
    hydrateRoomBoardFromServer(currentRoom).catch(() => {});

    const boardR = ref(db, `rooms/${currentRoom}/board`);
    const statusR = ref(db, `rooms/${currentRoom}/status`);
    const gameConfigR = ref(db, `rooms/${currentRoom}/gameConfig`);
    const partR = ref(db, `rooms/${currentRoom}/participants`);
    const reqR = ref(db, `rooms/${currentRoom}/requests`);
    const resultR = ref(db, `rooms/${currentRoom}/result`);
    const metaR = ref(db, `rooms/${currentRoom}/meta`);
    const histR = ref(db, `rooms/${currentRoom}/history`);
      const clockResultR = ref(db, `rooms/${currentRoom}/clockResult`);
      const clockStateR = ref(db, `rooms/${currentRoom}/clockState`);
    const requestExpiryTimers = new Map();
    let authoritativeResult = null;

    const unsubBoard = onValue(boardR, (snap) => {
      if (!snap.exists()) return;
      if (!isAttachedRoom()) return;
      const board = snap.val();
      applyRemoteBoardState(currentRoom, board);
    });

    const unsubResult = onValue(resultR, (snap) => {
      if (!isAttachedRoom()) return;
      authoritativeResult = snap.exists() ? snap.val() || null : null;
      setRoomRequests((current) => ({ ...(current || {}), gameResult: authoritativeResult }));
    });

    const unsubStatus = onValue(statusR, (snap) => {
      if (currentRoomRef.current !== currentRoom) return;
      const status = snap.exists() ? String(snap.val() || "active") : "active";
      roomStatusRef.current = status;
      setRoomStatus(status);
      updateGround();
      if (["rejected", "cancelled", "expired"].includes(status)) {
        currentRoomRef.current = null;
        roomStatusRef.current = "";
        roomGameConfigRef.current = null;
        roomGameConfigLoadedRef.current = false;
        isParticipantRef.current = false;
        spectatingRef.current = false;
        setCurrentRoom(null);
        setRoomStatus("");
        setIsParticipant(false);
        setPaired(false);
        setSpectating(false);
        setRoomParticipants([]);
        setRoomRequests({});
        setPendingActionPrompt(null);
        setClockState(null);
        setClockStartedByUid("");
        setGameEnded(false);
        gameEndedRef.current = false;
        moveHistoryRef.current = [];
        gameStartFenRef.current = DEFAULT_FEN;
        chessRef.current?.reset();
        setMoveHistory([]);
        setNotation([]);
        setSelectedMoveIndex(-1);
        updateGround();
      }
    });

    const unsubGameConfig = onValue(gameConfigR, (snap) => {
      if (!isAttachedRoom()) return;
      const config = snap.exists() ? snap.val() || null : null;
      roomGameConfigRef.current = config?.locked ? config : null;
      roomGameConfigLoadedRef.current = true;
      updateGround();
    });

    const unsubParts = onValue(partR, (snap) => {
      if (!isAttachedRoom()) return;
      if (!snap.exists()) {
        // Keep last-known participant state on transient empty snapshots.
        return;
      }
      const list = Object.entries(snap.val()).map(([uid, email]) => ({ uid, email }));
      setRoomParticipants(list);
      const am = list.some((p) => p.uid === user?.uid);
      setIsParticipant(am);
      if (am) setSpectating(false);
      setPaired(am && list.length >= 2);
    });

    const unsubReq = onValue(reqR, (snap) => {
      if (!isAttachedRoom()) return;
      if (!snap.exists()) {
        setRoomRequests({});
        promptedActionRef.current = { undo: null, redo: null };
        setPendingActionPrompt(null);
        return;
      }
      const reqs = snap.val();
      setRoomRequests({ ...(reqs || {}), gameResult: authoritativeResult });

      for (const [type, timer] of requestExpiryTimers) {
        if (!reqs?.[type] || String(reqs[type]?.ts || "") !== timer.ts) {
          clearTimeout(timer.id);
          requestExpiryTimers.delete(type);
        }
      }
      for (const type of ["undo", "redo", "draw", "rematch"]) {
        const request = reqs?.[type];
        const timestamp = Number(request?.ts || 0);
        if (!Number.isFinite(timestamp) || timestamp <= 0 || requestExpiryTimers.get(type)?.ts === String(request.ts)) continue;
        const delay = Math.max(0, 60_000 - (Date.now() - timestamp));
        const expectedTs = String(request.ts);
        const id = setTimeout(() => {
          runTransaction(ref(db, `rooms/${currentRoom}/requests/${type}`), (current) => {
            if (!current || String(current.ts || "") !== expectedTs
              || Date.now() - Number(current.ts || 0) < 60_000) return;
            return null;
          }, { applyLocally: false }).catch(() => {});
          requestExpiryTimers.delete(type);
        }, delay);
        requestExpiryTimers.set(type, { id, ts: expectedTs });
      }

      const maybePromptApproval = async (type) => {
        const req = reqs?.[type];
        if (!req) {
          promptedActionRef.current[type] = null;
          return;
        }
        if (Date.now() - Number(req.ts || 0) >= 60_000) return;
        if (!user?.uid) return;
        if (req.by === user.uid) return;
        const approvals = req.approvals || {};
        if (approvals[user.uid]) return;

        const partsSnap = await get(partR);
        if (!isAttachedRoom()) return;
        const parts = partsSnap.exists() ? Object.keys(partsSnap.val()) : [];
        if (!parts.includes(user.uid)) return;

        const signature = `${currentRoom}:${type}:${req.by || ""}:${String(req.ts ?? "")}`;
        if (promptedActionRef.current[type] === signature) return;
        promptedActionRef.current[type] = signature;

        const requesterName = await resolvePlayerDisplayName(req.by);
        setPendingActionPrompt({
          roomId: currentRoom,
          type,
          requesterUid: req.by || "",
          requesterName,
          signature
        });
      };

      const maybePerform = async (type) => {
        if (!isAttachedRoom()) return;
        const req = reqs?.[type];
        if (!req) return;
        if (Date.now() - Number(req.ts || 0) >= 60_000) return;
        const partsSnap = await get(partR);
        if (!isAttachedRoom()) return;
        const parts = partsSnap.exists() ? Object.keys(partsSnap.val()) : [];
        const approvals = req.approvals || {};
        if (parts.length > 0 && Object.keys(approvals).length >= parts.length) {
          if (type === "undo") await performUndo(currentRoom);
          if (type === "redo") await performRedo(currentRoom);
        }
      };

      maybePromptApproval("undo").catch(() => {});
      maybePromptApproval("redo").catch(() => {});
      maybePerform("undo").catch(() => {});
      maybePerform("redo").catch(() => {});
    });

    const unsubMeta = onValue(metaR, (snap) => {
      if (!isAttachedRoom()) return;
      if (!snap.exists()) return;
      const meta = snap.val();
      if (meta?.closedAt) {
        setCurrentRoom(null);
        setIsParticipant(false);
        setPaired(false);
        setSpectating(false);
        return;
      }
      const expiresAt = Number(meta?.inviteExpiresAt || 0);
      if (expiresAt && Date.now() >= expiresAt) {
        transitionRoomStatus(currentRoom, ["pending"], "expired").catch(() => {});
      }
    });

    const unsubHist = onValue(histR, (snap) => {
      if (!isAttachedRoom()) return;
      // Empty snapshots can be transient while a room is initializing or reconnecting.
      // E04 clears the line on a real room switch, so preserve the last confirmed history here.
      if (!snap.exists()) return;
      const entries = Object.entries(snap.val() || {})
        .map(([key, value]) => ({ key, ...(value || {}) }))
        .filter((entry) => !entry.undone)
        .sort((a, b) => {
          const ta = Number(a.ts || 0);
          const tb = Number(b.ts || 0);
          if (ta !== tb) return ta - tb;
          return String(a.key).localeCompare(String(b.key));
        });

      const fens = entries
        .map((e) => (e.fen === "startpos" ? DEFAULT_FEN : e.fen))
        .filter((f) => !!f);
      if (fens.length <= 1) {
        moveHistoryRef.current = [];
        gameStartFenRef.current = fens[0] || null;
        setNotation([]);
        setMoveHistory([]);
        setSelectedMoveIndex(-1);
        return;
      }

      const rebuilt = [];
      for (let i = 1; i < fens.length; i += 1) {
        const move = deriveMoveBetweenFens(fens[i - 1], fens[i]);
        if (move) rebuilt.push(move);
      }
      moveHistoryRef.current = rebuilt;
      gameStartFenRef.current = rebuilt[0]?.before || fens[0] || null;
      setMoveHistory(rebuilt);
      setNotation(rebuilt.map((m) => m.san));
      if (!gameEndedRef.current) setSelectedMoveIndex(rebuilt.length - 1);
    });

      const unsubClockState = onValue(clockStateR, (snap) => {
       if (!isAttachedRoom()) return;
       if (!snap.exists()) {
         setClockState(null);
         setClockStartedByUid("");
         return;
       }
       const cs = snap.val() || {};
       setClockState(cs);
       setClockStartedByUid(cs.startedBy || "");
        setGameEnded(cs.status === "ended");
     });

     return () => {
       if (typeof unsubBoard === "function") unsubBoard();
       if (typeof unsubStatus === "function") unsubStatus();
        if (typeof unsubGameConfig === "function") unsubGameConfig();
        if (typeof unsubParts === "function") unsubParts();
        if (typeof unsubReq === "function") unsubReq();
        if (typeof unsubResult === "function") unsubResult();
        if (typeof unsubMeta === "function") unsubMeta();
        if (typeof unsubHist === "function") unsubHist();
         if (typeof unsubClockState === "function") unsubClockState();
       for (const timer of requestExpiryTimers.values()) clearTimeout(timer.id);
       requestExpiryTimers.clear();
       };
  }, [currentRoom, user?.uid, aiMode]);

  useEffect(() => {
    if (!currentRoom || !user?.uid) return;
    const offsetRef = ref(db, ".info/serverTimeOffset");
    const unsub = onValue(offsetRef, (snap) => {
      clockServerOffsetRef.current = Number(snap.val() || 0);
    });
    return () => { try { unsub(); } catch {} };
  }, [currentRoom, user?.uid]);
}
