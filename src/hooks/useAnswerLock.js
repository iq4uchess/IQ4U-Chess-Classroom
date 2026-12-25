import { useEffect, useMemo, useRef } from "react";
import { ref, onValue } from "firebase/database";
import { AL, AL_BUILD_ID } from "../utils/alLogger.js";
import {
  getActionTarget as getActionTargetPure,
  getRoomParticipantUids as getRoomParticipantUidsPure
} from "../utils/lockTargets.js";
import { db, listenLocksForUids } from "../services/firebase.js";
import { getWatchedStudentUids } from "../utils/lockTargets.js";
import { ADMIN_MAX_BOARDS } from "../constants/adminConstants.js";

export function useAnswerLock({
  answerLocks,
  setAnswerLocks,
  watches,
  watchTargets,
  liveGames,
  liveBoardsMap,
  setAnswerLock,
  user
}) {
  const answerBtnRefs = useRef([]); // [AL] live DOM nodes for the Answer Lock buttons
  const answerBtnRefSetters = useMemo(() => Array.from({ length: ADMIN_MAX_BOARDS }, (_, i) => (el) => { answerBtnRefs.current[i] = el; }), []);
  const alRenderSeq = useRef(0); // [AL]
  const alClickSeq = useRef(0); // [AL]
  const alFbSeq = useRef(0); // [AL]

  // Answer Lock state (admin <-> student sync via answerLocks/{uid})
  useEffect(() => {
    AL("LISTENER_SUBSCRIBE", {
      ts: Date.now(),
      buildId: AL_BUILD_ID,
      listenAnswerLocksType: typeof listenAnswerLocks,
      setAnswerLockType: typeof setAnswerLock
    });
    let unsub;
    try {
      const uids = getWatchedStudentUids(watchTargets, watches, liveGames, liveBoardsMap);
      unsub = listenLocksForUids("answerLocks", uids, (locks) => {
        const seq = ++alFbSeq.current;
        AL("FIREBASE_UPDATE", {
          ts: Date.now(),
          fbSeq: seq,
          rawArg: locks,
          rawArgType: typeof locks,
          rawArgIsNull: locks === null,
          rawKeys: locks && typeof locks === "object" ? Object.keys(locks) : null,
          rawValueTypes:
            locks && typeof locks === "object"
              ? Object.fromEntries(Object.entries(locks).map(([k, v]) => [k, `${typeof v}:${String(v)}`]))
              : null
        });
        setAnswerLocks(locks || {});
        AL("FIREBASE_UPDATE_SETSTATE_CALLED", { ts: Date.now(), fbSeq: seq, valuePassedToSetState: locks || {} });
      });
    } catch (e) {
      AL("LISTENER_SUBSCRIBE_THREW", { ts: Date.now(), name: e?.name, message: e?.message, code: e?.code });
    }
    AL("LISTENER_SUBSCRIBE_RETURNED", { ts: Date.now(), unsubType: typeof unsub });
    return () => {
      AL("LISTENER_UNSUBSCRIBE", { ts: Date.now() });
      try { unsub?.(); } catch {}
    };
  }, [watches, liveGames, liveBoardsMap, watchTargets]);

  // [AL] Independent raw read of the DB path, bypassing the service wrapper.
  useEffect(() => {
    const uids = getWatchedStudentUids(watchTargets, watches, liveGames, liveBoardsMap);
    const unsubs = uids.map((uid) => onValue(ref(db, `answerLocks/${uid}`), (snap) => {
      AL("RAW_DB_SNAPSHOT", { ts: Date.now(), path: `answerLocks/${uid}`, exists: snap.exists(), val: snap.val(), adminUid: user?.uid || null });
    }, (err) => {
      AL("RAW_DB_ERROR", { ts: Date.now(), path: `answerLocks/${uid}`, code: err?.code, message: err?.message, adminUid: user?.uid || null });
    }));
    return () => unsubs.forEach((unsub) => { try { unsub(); } catch {} });
  }, [user?.uid, watches, liveGames, liveBoardsMap, watchTargets]);

  // [AL] Post-commit snapshot: state, isAnswerLocked(i), and the ACTUAL DOM button text.
  useEffect(() => {
    const seq = ++alRenderSeq.current;
    const boards = [];
    for (let i = 0; i < ADMIN_MAX_BOARDS; i++) {
      const el = answerBtnRefs.current[i] || null;
      let uids = null;
      let uidsError = null;
      try { uids = getAnswerLockUids(i); } catch (e) { uidsError = `${e?.name}: ${e?.message}`; }
      let locked = null;
      let lockedError = null;
      try { locked = isAnswerLocked(i); } catch (e) { lockedError = `${e?.name}: ${e?.message}`; }
      boards.push({
        board: i,
        watchesValue: watches[i],
        watchTargetRef: watchTargets.current?.[i] || null,
        uids,
        uidsError,
        uidsCount: Array.isArray(uids) ? uids.length : null,
        perUidStateValue: Array.isArray(uids)
          ? Object.fromEntries(uids.map((u) => [u, `${typeof answerLocks?.[u]}:${String(answerLocks?.[u])}`]))
          : null,
        isAnswerLockedReturn: locked,
        isAnswerLockedType: typeof locked,
        lockedError,
        domButtonExists: !!el,
        domButtonText: el ? el.textContent : null,
        domButtonTitle: el ? el.getAttribute("title") : null,
        domButtonDisabled: el ? el.disabled : null,
        domCodePoints: el ? Array.from(el.textContent || "").map((c) => c.codePointAt(0)) : null
      });
    }
    AL("AFTER_RENDER", {
      ts: Date.now(),
      renderSeq: seq,
      buildId: AL_BUILD_ID,
      answerLocksState: answerLocks,
      answerLocksStateType: typeof answerLocks,
      answerLocksKeys: answerLocks ? Object.keys(answerLocks) : null,
      boards
    });
  });

  /* ================= ANSWER LOCK ================= */
  // Resolve every student uid affected by board i's Answer Lock toggle.
  // A student target locks that student; a room target locks both players.
  const getAnswerLockUids = (i) => {
    const target = getActionTargetPure(i, watchTargets, watches);
    if (!target?.id) return [];
    if (target.type === "room") return getRoomParticipantUidsPure(target.id, liveGames, liveBoardsMap);
    const roomId = liveBoardsMap?.[target.id]?.roomId;
    if (roomId) {
      const uids = getRoomParticipantUidsPure(roomId, liveGames, liveBoardsMap);
      if (uids.length) return uids;
    }
    return [target.id];
  };

  const isAnswerLocked = (i) => {
    const uids = getAnswerLockUids(i);
    if (!uids.length) return false;
    return uids.every((uid) => answerLocks?.[uid] === true);
  };

  const toggleAnswerLock = (i) => {
    const clickSeq = ++alClickSeq.current;
    const el = answerBtnRefs.current[i] || null;
    const target = getActionTargetPure(i, watchTargets, watches);
    const uids = getAnswerLockUids(i);
    const currentLocked = isAnswerLocked(i);
    AL("CLICK_ENTER_toggleAnswerLock", {
      ts: Date.now(),
      clickSeq,
      board: i,
      target,
      uids,
      uidsCount: uids.length,
      answerLocksStateAtClick: answerLocks,
      perUidStateAtClick: Object.fromEntries(uids.map((u) => [u, `${typeof answerLocks?.[u]}:${String(answerLocks?.[u])}`])),
      isAnswerLockedAtClick: currentLocked,
      domButtonTextAtClick: el ? el.textContent : null,
      domButtonDisabledAtClick: el ? el.disabled : null
    });
    if (!uids.length) {
      AL("CLICK_ABORT_NO_UIDS", { ts: Date.now(), clickSeq, board: i, target });
      return;
    }
    const next = !isAnswerLocked(i);
    AL("CLICK_WRITE_INTENT", { ts: Date.now(), clickSeq, board: i, uids, valueBeingWritten: next });
    uids.forEach((uid) => {
      const t0 = Date.now();
      setAnswerLock(uid, next)
        .then(() => {
          AL("FIREBASE_WRITE_RESOLVED", {
            ts: Date.now(),
            clickSeq,
            uid,
            valueWritten: next,
            elapsedMs: Date.now() - t0
          });
        })
        .catch((e) => {
          AL("FIREBASE_WRITE_REJECTED", {
            ts: Date.now(),
            clickSeq,
            uid,
            valueAttempted: next,
            elapsedMs: Date.now() - t0,
            errName: e?.name,
            errCode: e?.code,
            errMessage: e?.message
          });
        });
    });
    setTimeout(() => {
      const el2 = answerBtnRefs.current[i] || null;
      AL("CLICK_PLUS_1500MS", {
        ts: Date.now(),
        clickSeq,
        board: i,
        domButtonText: el2 ? el2.textContent : null,
        domButtonTitle: el2 ? el2.getAttribute("title") : null,
        domCodePoints: el2 ? Array.from(el2.textContent || "").map((c) => c.codePointAt(0)) : null
      });
    }, 1500);
  };

  return {
    answerBtnRefSetters,
    getAnswerLockUids,
    isAnswerLocked,
    toggleAnswerLock
  };
}
